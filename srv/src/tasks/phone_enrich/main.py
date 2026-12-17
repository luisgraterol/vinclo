"""`phone-enrich` task CLI: find phone numbers for leads that have none, and build the call sheet.

1. Reads the owners (`exports/leads/leads-latest.csv`) and their units
   (`exports/lead_units/lead_units-latest.csv`).
2. Traces the owners without a phone in Tracerfy (advanced trace, from the first unit's address),
   scrubs the numbers against the DNC lists, and keeps every answer in a cache
   (`enrichment/phones/phones-latest.csv`) so an owner is paid for once, not every week.
3. Puts the first callable (not DNC, not a litigator) number of the cache into the owners' `phone`
   and Tier A, in `leads-latest.csv`, which `crm-sync` loads next.
4. Writes the call sheet (`exports/callsheet/callsheet-latest.csv`): one row per unit, sorted by
   city, building, bedrooms and baths, with the owner's phones and their DNC status.
"""

from __future__ import annotations

import argparse
import csv
import io
import logging
import os
import sys
import tempfile
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from common.logs import setup_logging
from common.paths import latest_export_key
from common.storage import Storage, storage_from_uri
from tasks.crm_sync.datasets import phone_key
from tasks.phone_enrich.tracerfy import TracerfyClient

log = logging.getLogger("phone-enrich")

PHONES_KEY = "enrichment/phones/phones-latest.csv"
CALLSHEET_KEY = "exports/callsheet/callsheet-latest.csv"
STATES = {"miami": "FL", "nashville": "TN"}
PHONE_COLUMNS = [
    "primary_phone",
    *(f"mobile_{i}" for i in range(1, 6)),
    *(f"landline_{i}" for i in range(1, 4)),
]
CACHE_COLUMNS = ["vinclo_lead_key", "traced_at", "phone_1", "phone_2", "phone_3", "callable"]
RETRY_MISS_DAYS = 90  # a lead with no phone is traced again after this long
MAX_PHONES = 3
CALLSHEET_COLUMNS = [
    "market",
    "city",
    "building",
    "unit",
    "bedrooms",
    "bathrooms",
    "owner_of_record",
    "contact_first_name",
    "contact_last_name",
    "phone",
    "phone_source",
    "phone_2",
    "phone_3",
    "dnc_status",
    "units_owned",
    "lives_far",
    "ref",
    "vinclo_lead_key",
]


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    p = argparse.ArgumentParser(prog="phone-enrich", description=__doc__)
    p.add_argument("--dataset", choices=["leads"], help="dataset to enrich")
    p.add_argument("--downstream", default=os.environ.get("DOWNSTREAM_URI"))
    p.add_argument("--max-leads", type=int, default=500, help="cost guard: new owners per run")
    p.add_argument("--dry-run", action="store_true", help="say what would be traced; pay nothing")
    args = p.parse_args(argv)
    if not args.dataset:
        p.error("missing --dataset")
    if not args.downstream:
        p.error("missing --downstream or DOWNSTREAM_URI")
    return args


def read_csv(storage: Storage, key: str) -> tuple[list[str], list[dict[str, str]]]:
    reader = csv.DictReader(io.StringIO(storage.read_bytes(key).decode("utf-8")))
    return list(reader.fieldnames or []), list(reader)


def read_cache(storage: Storage) -> dict[str, dict[str, str]]:
    if PHONES_KEY not in storage.list_keys(PHONES_KEY):
        return {}
    return {r["vinclo_lead_key"]: r for r in read_csv(storage, PHONES_KEY)[1]}


def write_csv(storage: Storage, key: str, columns: list[str], rows: list[dict[str, str]]) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "out.csv"
        with path.open("w", newline="", encoding="utf-8") as fh:
            writer = csv.DictWriter(fh, fieldnames=columns, extrasaction="raise")
            writer.writeheader()
            writer.writerows(rows)
        storage.put_file(path, key, "text/csv")


def needs_trace(row: dict[str, str], cache: dict[str, dict[str, str]], today: date) -> bool:
    """No phone in the public sources and no answer in the cache (or an old miss)."""
    if row.get("phone", "").strip():
        return False
    cached = cache.get(row["vinclo_lead_key"])
    if cached is None:
        return True
    if cached["phone_1"]:
        return False  # a hit is kept: phones do not change weekly
    return date.fromisoformat(cached["traced_at"]) <= today - timedelta(days=RETRY_MISS_DAYS)


def trace_rows(owners: list[dict[str, str]], first_unit: dict[str, dict[str, str]]) -> list[dict]:
    rows = []
    for owner in owners:
        unit = first_unit.get(owner["vinclo_lead_key"])
        if not unit or not unit["building"]:
            continue
        address = f"{unit['building']} UNIT {unit['unit']}" if unit["unit"] else unit["building"]
        rows.append(
            {
                "label": owner["vinclo_lead_key"],
                "address": address,
                "city": unit["city"],
                "state": STATES[owner["vinclo_market"]],
                "zip": unit["zip"],
            }
        )
    return rows


def parse_results(
    results: list[dict[str, str]], dnc: list[dict[str, str]], today: date, label_column: str
) -> dict[str, dict[str, str]]:
    """Cache rows by lead key. Callable phones (not DNC, not litigator) come first."""
    clean = {
        phone_key(r["phone"]): r.get("is_clean", "").strip().upper().startswith("Y") for r in dnc
    }
    cache: dict[str, dict[str, str]] = {}
    for row in results:
        key = row.get(label_column) or ""
        if not key:
            continue
        phones = [p for p in dict.fromkeys(phone_key(row.get(c)) for c in PHONE_COLUMNS) if p]
        # Unknown to the scrub counts as not callable: never call a number we could not check.
        ok = [p for p in phones if clean.get(p, False)]
        blocked = [p for p in phones if p not in ok]
        ordered = (ok + blocked)[:MAX_PHONES]
        cache[key] = {
            "vinclo_lead_key": key,
            "traced_at": today.isoformat(),
            "phone_1": ordered[0] if ordered else "",
            "phone_2": ordered[1] if len(ordered) > 1 else "",
            "phone_3": ordered[2] if len(ordered) > 2 else "",
            "callable": str(len(ok)),  # how many of the numbers (in order) may be called
        }
    return cache


def callable_phones(entry: dict[str, str]) -> list[str]:
    n = int(entry["callable"] or 0)
    return [entry[f"phone_{i}"] for i in range(1, MAX_PHONES + 1) if entry[f"phone_{i}"]][:n]


def apply_cache(owners: list[dict[str, str]], cache: dict[str, dict[str, str]]) -> int:
    """Fill `phone` (and Tier A) from the first callable cached number; returns how many."""
    filled = 0
    for owner in owners:
        entry = cache.get(owner["vinclo_lead_key"])
        if owner.get("phone", "").strip() or not entry:
            continue
        phones = callable_phones(entry)
        if phones:
            owner["phone"], owner["vinclo_tier"] = phones[0], "a"
            filled += 1
    return filled


def callsheet_rows(
    units: list[dict[str, str]],
    owners: dict[str, dict[str, str]],
    cache: dict[str, dict[str, str]],
) -> list[dict[str, str]]:
    rows = []
    for unit in units:
        owner = owners.get(unit["vinclo_lead_key"], {})
        entry = cache.get(unit["vinclo_lead_key"])
        phones = callable_phones(entry) if entry else []
        owner_phone = owner.get("phone", "")
        if entry and entry["phone_1"] and not phones:
            status, source, phones = "all numbers on DNC / litigator: do not call", "tracerfy", []
        elif owner_phone and not (entry and phones and owner_phone == phones[0]):
            status, source, phones = "unchecked (public record)", "public record", [owner_phone]
        elif phones:
            status, source = "clean", "tracerfy"
        else:
            status, source = "no phone", ""
        rows.append(
            {
                **{c: unit.get(c, "") for c in CALLSHEET_COLUMNS if c in unit},
                "phone": phones[0] if phones else "",
                "phone_source": source,
                "phone_2": phones[1] if len(phones) > 1 else "",
                "phone_3": phones[2] if len(phones) > 2 else "",
                "dnc_status": status,
            }
        )
    return [{c: r.get(c, "") for c in CALLSHEET_COLUMNS} for r in rows]


def run(args: argparse.Namespace, client: TracerfyClient | None = None) -> int:
    storage = storage_from_uri(args.downstream)
    today = datetime.now(UTC).date()
    owner_cols, owners = read_csv(storage, latest_export_key("leads"))
    _, units = read_csv(storage, latest_export_key("lead_units"))
    cache = read_cache(storage)

    first_unit: dict[str, dict[str, str]] = {}
    for unit in units:
        first_unit.setdefault(unit["vinclo_lead_key"], unit)

    todo = [o for o in owners if needs_trace(o, cache, today)]
    log.info("%d owners, %d without phone and not in cache", len(owners), len(todo))
    if len(todo) > args.max_leads:
        log.warning("tracing only the first %d of %d (--max-leads)", args.max_leads, len(todo))
        todo = todo[: args.max_leads]
    batch = trace_rows(todo, first_unit)

    if batch and args.dry_run:
        log.info("dry run: would trace %d owners (%d credits)", len(batch), 2 * len(batch))
    elif batch:
        client = client or TracerfyClient(os.environ["TRACERFY_TOKEN"])
        queue_id, results = client.trace(batch)
        dnc = (
            client.dnc_scrub_queue(queue_id)
            if any(r.get(c) for r in results for c in PHONE_COLUMNS)
            else []
        )
        found = parse_results(results, dnc, today, "label")
        # Rows of the batch that Tracerfy dropped are cached as misses so they are not re-paid.
        for item in batch:
            found.setdefault(
                item["label"],
                {
                    "vinclo_lead_key": item["label"],
                    "traced_at": today.isoformat(),
                    "phone_1": "",
                    "phone_2": "",
                    "phone_3": "",
                    "callable": "0",
                },
            )
        cache.update(found)
        write_csv(storage, PHONES_KEY, CACHE_COLUMNS, list(cache.values()))
        hits = sum(1 for e in found.values() if e["phone_1"])
        log.info("traced %d owners: %d with a phone", len(batch), hits)

    filled = apply_cache(owners, cache)
    log.info("phone filled from the cache for %d owners", filled)
    write_csv(storage, latest_export_key("leads"), owner_cols, owners)
    by_key = {o["vinclo_lead_key"]: o for o in owners}
    sheet = callsheet_rows(units, by_key, cache)
    write_csv(storage, CALLSHEET_KEY, CALLSHEET_COLUMNS, sheet)
    log.info("call sheet: %d units", len(sheet))
    return 0


def main(argv: list[str] | None = None) -> int:
    setup_logging()
    return run(parse_args(argv))


if __name__ == "__main__":
    sys.exit(main())
