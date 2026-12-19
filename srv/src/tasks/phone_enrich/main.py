"""`phone-enrich` task CLI: verified phones for the leads, and the call sheet built from them.

Rules (the call sheet, the leads export that `crm-sync` loads, and HubSpot all come from them):

- A phone is usable only if it passed the DNC / litigator scrub in the last 30 days (the FTC's
  31-day safe harbor). Public-record phones (DBPR) are scrubbed too, not trusted.
- A phone shared by two or more different owners is dropped for all of them: it is the office
  line of a property-management company, not the owner.
- Owners with no usable phone are traced in Tracerfy (advanced trace, from the first unit's
  address) and their new numbers go through the same two rules. Every answer is cached
  (`enrichment/`), so a trace or a scrub is paid once.
- `leads-latest.csv` gets `phone` = the first usable number (or empty) and Tier A / B to match.
- A market in `HELD_MARKETS` costs nothing and stays off the call sheet: its owners are neither
  traced nor scrubbed until it is removed from there.
- The call sheet (`exports/callsheet/callsheet-latest.csv`) has one row per unit, only for units
  with a usable phone, a street address, a city, bedrooms and bathrooms. Everything left out goes
  to `exports/callsheet/excluded-latest.csv` with its reason.
"""

from __future__ import annotations

import argparse
import csv
import io
import logging
import os
import re
import sys
import tempfile
from collections import Counter, defaultdict
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from common.logs import setup_logging
from common.paths import export_key, latest_export_key
from common.storage import Storage, storage_from_uri
from tasks.crm_sync.datasets import phone_key
from tasks.phone_enrich.tracerfy import TracerfyClient

log = logging.getLogger("phone-enrich")

PHONES_KEY = "enrichment/phones/phones-latest.csv"
DNC_KEY = "enrichment/dnc/dnc-latest.csv"
CALLSHEET_KEY = "exports/callsheet/callsheet-latest.csv"
EXCLUDED_KEY = "exports/callsheet/excluded-latest.csv"
STATES = {"miami": "FL", "nashville": "TN"}
# Nashville waits for legal's answer on Tennessee's telephone-solicitation rules (state Do Not
# Call registration). Remove it from here to start tracing and calling.
HELD_MARKETS = frozenset({"nashville"})
PHONE_COLUMNS = [
    "primary_phone",
    *(f"mobile_{i}" for i in range(1, 6)),
    *(f"landline_{i}" for i in range(1, 4)),
]
MAX_TRACED_PHONES = 3
PHONES_COLUMNS = ["vinclo_lead_key", "traced_at", *(f"phone_{i}" for i in (1, 2, 3))]
DNC_COLUMNS = ["phone", "is_clean", "checked_at"]
RETRY_MISS_DAYS = 90  # an owner with no phone found is traced again after this long
DNC_MAX_AGE_DAYS = 30  # a verification older than this is repeated
SCRUB_CHUNK = 5000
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
    "phone_2",
    "phone_3",
    "verified_on",
    "units_owned",
    "lives_far",
    "ref",
    "vinclo_lead_key",
]
EXCLUDED_COLUMNS = [
    "market",
    "city",
    "building",
    "unit",
    "bedrooms",
    "bathrooms",
    "owner_of_record",
    "reason",
    "vinclo_lead_key",
]
DATED_EXPORT = re.compile(r"/year=(?P<y>\d{4})/month=(?P<m>\d{2})/day=(?P<d>\d{2})/")
NO_ADDRESS = "missing address"
NO_ROOMS = "missing bedrooms or bathrooms"
HELD = "market on hold"
NO_PHONE = "no phone found"
SHARED = "phone shared by several owners (property manager)"
DNC = "phone on DNC / litigator list"


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    p = argparse.ArgumentParser(prog="phone-enrich", description=__doc__)
    p.add_argument("--dataset", choices=["leads"], help="dataset to enrich")
    p.add_argument("--downstream", default=os.environ.get("DOWNSTREAM_URI"))
    p.add_argument("--max-leads", type=int, default=500, help="cost guard: owners traced per run")
    p.add_argument(
        "--max-verify", type=int, default=2000, help="cost guard: phones scrubbed per run"
    )
    p.add_argument("--dry-run", action="store_true", help="say what would be paid for; pay nothing")
    args = p.parse_args(argv)
    if not args.dataset:
        p.error("missing --dataset")
    if not args.downstream:
        p.error("missing --downstream or DOWNSTREAM_URI")
    return args


# --------------------------------------------------------------------------- storage


def read_csv(storage: Storage, key: str) -> tuple[list[str], list[dict[str, str]]]:
    reader = csv.DictReader(io.StringIO(storage.read_bytes(key).decode("utf-8")))
    return list(reader.fieldnames or []), list(reader)


def read_optional(storage: Storage, key: str) -> list[dict[str, str]]:
    return read_csv(storage, key)[1] if key in storage.list_keys(key) else []


def write_csv(storage: Storage, key: str, columns: list[str], rows: list[dict[str, str]]) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "out.csv"
        with path.open("w", newline="", encoding="utf-8") as fh:
            writer = csv.DictWriter(fh, fieldnames=columns, extrasaction="ignore")
            writer.writeheader()
            writer.writerows(rows)
        storage.put_file(path, key, "text/csv")


def read_owners(storage: Storage, today: date) -> tuple[list[str], list[dict[str, str]]]:
    """The newest dated normalize output, untouched by an earlier run (`leads-latest.csv` is
    rewritten below, so reading it back would lose the public-record and shared phones).
    Newest, not today's: a run after midnight UTC must not fall back to its own output."""
    dated = {}
    for key in storage.list_keys(export_key("leads", today).rsplit("/year=", 1)[0] + "/"):
        found = DATED_EXPORT.search(key)
        if found and key.endswith("/leads.csv"):
            day = date(int(found["y"]), int(found["m"]), int(found["d"]))
            if day <= today:
                dated[day] = key
    return read_csv(storage, dated[max(dated)] if dated else latest_export_key("leads"))


# --------------------------------------------------------------------------- rules


class Phones:
    """Candidate phones of every owner, which of them are shared, and which are verified."""

    def __init__(
        self,
        owners: list[dict[str, str]],
        traced: dict[str, dict[str, str]],
        dnc: dict[str, dict[str, str]],
        today: date,
    ) -> None:
        self.dnc = dnc
        self.today = today
        self.by_owner: dict[str, list[str]] = {}
        for owner in owners:
            key = owner["vinclo_lead_key"]
            entry = traced.get(key, {})
            numbers = [phone_key(owner.get("phone"))] + [
                phone_key(entry.get(f"phone_{i}")) for i in (1, 2, 3)
            ]
            self.by_owner[key] = [n for n in dict.fromkeys(numbers) if n]
        owners_of: dict[str, set[str]] = defaultdict(set)
        for key, numbers in self.by_owner.items():
            for number in numbers:
                owners_of[number].add(key)
        self.shared = {n for n, keys in owners_of.items() if len(keys) > 1}

    def is_verified(self, phone: str) -> bool:
        row = self.dnc.get(phone)
        if not row or row["is_clean"] != "Y":
            return False
        return date.fromisoformat(row["checked_at"]) > self.today - timedelta(days=DNC_MAX_AGE_DAYS)

    def needs_scrub(self, eligible: set[str]) -> list[str]:
        """Unshared candidates of eligible owners with no fresh verdict. Shared numbers are never
        used and owners with no complete unit never reach the sheet: do not pay for either."""
        seen = {n for k in eligible for n in self.by_owner.get(k, [])} - self.shared
        return sorted(n for n in seen if not self.is_fresh(n))

    def is_fresh(self, phone: str) -> bool:
        row = self.dnc.get(phone)
        return bool(row) and date.fromisoformat(row["checked_at"]) > self.today - timedelta(
            days=DNC_MAX_AGE_DAYS
        )

    def pending(self, key: str) -> bool:
        """An unshared candidate still waits for its verdict: do not trace the owner yet."""
        return any(
            n not in self.shared and not self.is_fresh(n) for n in self.by_owner.get(key, [])
        )

    def usable(self, key: str) -> list[str]:
        return [
            n for n in self.by_owner.get(key, []) if n not in self.shared and self.is_verified(n)
        ]

    def why_not(self, key: str) -> str:
        numbers = self.by_owner.get(key, [])
        if not numbers:
            return NO_PHONE
        if all(n in self.shared for n in numbers):
            return SHARED
        return DNC


def needs_trace(key: str, phones: Phones, traced: dict[str, dict[str, str]], today: date) -> bool:
    """Owners with no usable phone that were never traced (or traced long ago and found none)."""
    if phones.usable(key):
        return False
    entry = traced.get(key)
    if entry is None:
        return True
    if any(entry[f"phone_{i}"] for i in (1, 2, 3)):
        return False  # traced: its numbers are shared or on DNC, tracing again will not help
    return date.fromisoformat(entry["traced_at"]) <= today - timedelta(days=RETRY_MISS_DAYS)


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


def traced_entries(results: list[dict[str, str]], today: date) -> dict[str, dict[str, str]]:
    entries: dict[str, dict[str, str]] = {}
    for row in results:
        key = row.get("label") or ""
        if not key:
            continue
        numbers = [phone_key(row.get(c)) for c in PHONE_COLUMNS]
        numbers = [n for n in dict.fromkeys(numbers) if n][:MAX_TRACED_PHONES]
        entry = {"vinclo_lead_key": key, "traced_at": today.isoformat()}
        for i in (1, 2, 3):
            entry[f"phone_{i}"] = numbers[i - 1] if len(numbers) >= i else ""
        entries[key] = entry
    return entries


def dnc_entries(results: list[dict[str, str]], today: date) -> dict[str, dict[str, str]]:
    entries = {}
    for row in results:
        number = phone_key(row.get("phone"))
        if number:
            clean = "Y" if row.get("is_clean", "").strip().upper().startswith("Y") else "N"
            entries[number] = {"phone": number, "is_clean": clean, "checked_at": today.isoformat()}
    return entries


# --------------------------------------------------------------------------- outputs


def prioritize(owners: list[dict[str, str]], units: list[dict[str, str]]) -> list[dict[str, str]]:
    """Owners with the most complete units first: same trace cost, more rows for the sheet."""
    count = Counter(u["vinclo_lead_key"] for u in units if is_complete(u))
    return sorted(owners, key=lambda o: -count[o["vinclo_lead_key"]])


def is_complete(unit: dict[str, str]) -> bool:
    return bool(unit["building"] and unit["city"] and unit["bedrooms"] and unit["bathrooms"])


def callsheet(
    units: list[dict[str, str]],
    owners: dict[str, dict[str, str]],
    phones: Phones,
) -> tuple[list[dict[str, str]], list[dict[str, str]]]:
    kept: list[dict[str, str]] = []
    excluded: list[dict[str, str]] = []
    for unit in units:
        key = unit["vinclo_lead_key"]
        if not (unit["building"] and unit["city"]):
            reason = NO_ADDRESS
        elif not (unit["bedrooms"] and unit["bathrooms"]):
            reason = NO_ROOMS
        elif unit["market"] in HELD_MARKETS:
            reason = HELD
        elif not phones.usable(key):
            reason = phones.why_not(key)
        else:
            reason = ""
        if reason:
            excluded.append({**{c: unit.get(c, "") for c in EXCLUDED_COLUMNS}, "reason": reason})
            continue
        numbers = phones.usable(key)
        kept.append(
            {
                **{c: unit.get(c, "") for c in CALLSHEET_COLUMNS},
                "phone": numbers[0],
                "phone_2": numbers[1] if len(numbers) > 1 else "",
                "phone_3": numbers[2] if len(numbers) > 2 else "",
                "verified_on": phones.dnc[numbers[0]]["checked_at"],
            }
        )
    return kept, excluded


def apply_to_owners(owners: list[dict[str, str]], phones: Phones) -> int:
    """`phone` = the first usable number, Tier A only with one; returns how many have one."""
    with_phone = 0
    for owner in owners:
        usable = phones.usable(owner["vinclo_lead_key"])
        owner["phone"] = usable[0] if usable else ""
        owner["vinclo_tier"] = "a" if usable else "b"
        with_phone += bool(usable)
    return with_phone


# --------------------------------------------------------------------------- run


def scrub(client: TracerfyClient, numbers: list[str], today: date) -> dict[str, dict[str, str]]:
    found: dict[str, dict[str, str]] = {}
    for i in range(0, len(numbers), SCRUB_CHUNK):
        found.update(dnc_entries(client.dnc_scrub(numbers[i : i + SCRUB_CHUNK]), today))
    missing = set(numbers) - set(found)
    if missing:
        log.warning("%d numbers came back without a DNC verdict: left unverified", len(missing))
    return found


def run(args: argparse.Namespace, client: TracerfyClient | None = None) -> int:
    storage = storage_from_uri(args.downstream)
    today = datetime.now(UTC).date()
    owner_cols, owners = read_owners(storage, today)
    _, units = read_csv(storage, latest_export_key("lead_units"))
    traced = {r["vinclo_lead_key"]: r for r in read_optional(storage, PHONES_KEY)}
    dnc = {r["phone"]: r for r in read_optional(storage, DNC_KEY)}

    first_unit: dict[str, dict[str, str]] = {}
    for unit in units:
        first_unit.setdefault(unit["vinclo_lead_key"], unit)
    # Owners with at least one complete unit, in a market we call: the only ones worth paying for.
    known = {o["vinclo_lead_key"] for o in owners if o["vinclo_market"] not in HELD_MARKETS}
    eligible = {u["vinclo_lead_key"] for u in units if is_complete(u)} & known

    def get_client() -> TracerfyClient:
        nonlocal client
        client = client or TracerfyClient(os.environ["TRACERFY_TOKEN"])
        return client

    budget = {"verify": args.max_verify}

    def verify() -> Phones:
        phones = Phones(owners, traced, dnc, today)
        pending = phones.needs_scrub(eligible)
        log.info("%d phones to verify (1 credit each)", len(pending))
        if len(pending) > budget["verify"]:
            log.warning("verifying only %d of %d (--max-verify)", budget["verify"], len(pending))
            pending = pending[: budget["verify"]]
        budget["verify"] -= len(pending)
        if pending and not args.dry_run:
            dnc.update(scrub(get_client(), pending, today))
            write_csv(storage, DNC_KEY, DNC_COLUMNS, list(dnc.values()))
            phones = Phones(owners, traced, dnc, today)
        return phones

    phones = verify()
    todo = [
        o
        for o in owners
        if o["vinclo_lead_key"] in eligible
        and not phones.pending(o["vinclo_lead_key"])
        and needs_trace(o["vinclo_lead_key"], phones, traced, today)
    ]
    todo = prioritize(todo, units)
    log.info(
        "%d owners, %d eligible; %d of them with no usable phone and not traced yet",
        len(owners),
        len(eligible),
        len(todo),
    )
    if len(todo) > args.max_leads:
        log.warning("tracing only the first %d of %d (--max-leads)", args.max_leads, len(todo))
        todo = todo[: args.max_leads]
    batch = trace_rows(todo, first_unit)
    if batch and args.dry_run:
        log.info("dry run: would trace %d owners (%d credits)", len(batch), 2 * len(batch))
    elif batch:
        results = get_client().trace(batch)
        found = traced_entries(results, today)
        for item in batch:  # a row Tracerfy dropped is cached as a miss: not paid again
            found.setdefault(
                item["label"],
                {"vinclo_lead_key": item["label"], "traced_at": today.isoformat()}
                | {f"phone_{i}": "" for i in (1, 2, 3)},
            )
        traced.update(found)
        write_csv(storage, PHONES_KEY, PHONES_COLUMNS, list(traced.values()))
        log.info(
            "traced %d owners: %d with a phone",
            len(batch),
            sum(1 for e in found.values() if e["phone_1"]),
        )
        phones = verify()  # new numbers: shared check again, then DNC

    with_phone = apply_to_owners(owners, phones)
    log.info("%d of %d owners have a verified phone", with_phone, len(owners))
    write_csv(storage, latest_export_key("leads"), owner_cols, owners)
    by_key = {o["vinclo_lead_key"]: o for o in owners}
    kept, excluded = callsheet(units, by_key, phones)
    write_csv(storage, CALLSHEET_KEY, CALLSHEET_COLUMNS, kept)
    write_csv(storage, EXCLUDED_KEY, EXCLUDED_COLUMNS, excluded)
    reasons: dict[str, int] = defaultdict(int)
    for row in excluded:
        reasons[row["reason"]] += 1
    log.info("call sheet: %d units; left out: %s", len(kept), dict(reasons))
    return 0


def main(argv: list[str] | None = None) -> int:
    setup_logging()
    return run(parse_args(argv))


if __name__ == "__main__":
    sys.exit(main())
