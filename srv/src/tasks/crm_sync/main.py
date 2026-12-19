"""`crm-sync` task CLI: load a curated dataset from downstream into the CRM.

Reads `exports/<dataset>/<dataset>-latest.csv`, checks it against the CRM's configuration
(which takes precedence) and creates or updates one record per row. Facts from the public
sources are refreshed every run; fields people work on are never overwritten.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import logging
import os
import sys
import tempfile
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from common.logs import setup_logging
from common.paths import latest_export_key
from common.storage import storage_from_uri
from tasks.crm_sync.datasets import DATASETS, phone_key
from tasks.crm_sync.hubspot import HubSpotClient, created_by_sync, plan, untouched, validate

log = logging.getLogger("crm-sync")

LAST_SEEN = "vinclo_last_seen"


def parse_args(argv: list[str] | None) -> argparse.Namespace:
    p = argparse.ArgumentParser(prog="crm-sync", description=__doc__)
    p.add_argument("--dataset", choices=sorted(DATASETS), help="dataset to load")
    p.add_argument("--target", choices=["hubspot"], default="hubspot")
    p.add_argument("--list", action="store_true", help="list available datasets")
    p.add_argument("--dry-run", action="store_true", help="report the plan, write nothing")
    p.add_argument("--limit", type=int, help="load only the first N rows (trial runs)")
    p.add_argument(
        "--create-missing-properties",
        action="store_true",
        help="create the dataset's new properties that do not exist yet (never edits others)",
    )
    p.add_argument("--max-age-days", type=int, default=8, help="refuse an older export")
    p.add_argument("--downstream", default=os.environ.get("DOWNSTREAM_URI"))
    args = p.parse_args(argv)
    if not args.list:
        if not args.dataset:
            p.error("missing --dataset (or use --list)")
        if not args.downstream:
            p.error("missing --downstream or DOWNSTREAM_URI")
    return args


def read_export(downstream_uri: str, dataset: str) -> tuple[list[str], list[dict[str, str]]]:
    storage = storage_from_uri(downstream_uri)
    text = storage.read_bytes(latest_export_key(dataset)).decode("utf-8")
    reader = csv.DictReader(io.StringIO(text))
    return list(reader.fieldnames or []), list(reader)


def is_stale(rows: list[dict[str, str]], today: date, max_age_days: int) -> bool:
    newest = max((r.get(LAST_SEEN, "") for r in rows), default="")
    if not newest:
        return False  # dataset without a date column: nothing to check
    return date.fromisoformat(newest) < today - timedelta(days=max_age_days)


CALLSHEET_KEYS = {"leads": "exports/callsheet/callsheet-latest.csv"}


def read_callsheet(downstream_uri: str, dataset: str) -> list[dict[str, str]]:
    key = CALLSHEET_KEYS.get(dataset)
    storage = storage_from_uri(downstream_uri)
    if not key or key not in storage.list_keys(key):
        return []
    return list(csv.DictReader(io.StringIO(storage.read_bytes(key).decode("utf-8"))))


def reconcile(
    client: HubSpotClient,
    spec,
    rows: list[dict[str, str]],
    callsheet: list[dict[str, str]],
    read_props: list[str],
    held: set[str] | None = None,
) -> tuple[list[str], list[str]]:
    """Read HubSpot back; return (errors, to review).

    Errors: a record the sync owns and nobody has worked (Lead Status still NEW) whose phone
    differs from the file, or from the call sheet. The sync should have fixed it.
    To review: call sheet owners the sync cannot keep in step, because they have no contact of
    their own (an older manual contact groups them) or their contact was made by hand with
    another phone. A person has to look at those. Their keys are added to `held` when given.
    """
    keys = sorted({r[spec.id_property] for r in rows})
    sent = set(keys)
    sheet = {r[spec.id_property]: r for r in callsheet if r[spec.id_property] in sent}
    records = client.read_by_ids(spec.object_type, spec.id_property, keys, read_props)
    wanted = {r[spec.id_property]: r for r in rows}
    errors: list[str] = []
    review: list[str] = []
    for key, record in records.items():
        props = record["properties"]
        if untouched(props, spec) and phone_key(props.get("phone")) != phone_key(
            wanted[key].get("phone")
        ):
            errors.append(f"{key}: HubSpot phone differs from the verified file")
    for key in sorted(sheet):
        record = records.get(key)
        who = sheet[key].get("owner_of_record", key)
        if record is None:
            review.append(f"{who} ({key}): in the call sheet, no contact of its own in HubSpot")
            held_back = True
        elif created_by_sync(record["properties"], spec):
            continue  # covered above (or a person took over the record)
        elif phone_key(record["properties"].get("phone")) != phone_key(sheet[key]["phone"]):
            review.append(f"{who} ({key}): manual contact with another phone than the call sheet")
            held_back = True
        else:
            held_back = False
        if held_back and held is not None:
            held.add(key)
    return errors, review


def publish_callsheet(
    downstream_uri: str, callsheet: list[dict[str, str]], held: set[str], id_property: str
) -> list[dict[str, str]] | None:
    """Update our columns of the Google Sheet; return the units written (None: skipped).

    Only reached once HubSpot matches the file. Owners a person still has to look at are left
    out, so Rafa never calls a number HubSpot does not carry. Needs SHEET_ID, GOOGLE_AUDIENCE and
    GOOGLE_SERVICE_ACCOUNT; without them nothing is published.
    """
    sheet_id = os.environ.get("SHEET_ID")
    audience = os.environ.get("GOOGLE_AUDIENCE")
    account = os.environ.get("GOOGLE_SERVICE_ACCOUNT")
    if not (sheet_id and audience and account):
        log.info(
            "call sheet not published: SHEET_ID / GOOGLE_AUDIENCE / GOOGLE_SERVICE_ACCOUNT unset"
        )
        return None
    from common.google import SheetsClient, sheets_token
    from tasks.crm_sync.sheet import publish

    if not callsheet:
        log.warning("call sheet is empty: leaving the Google Sheet as it is")
        return None
    rows = [r for r in callsheet if r[id_property] not in held]
    header = list(callsheet[0].keys())
    client = SheetsClient(sheets_token(audience, account), sheet_id)
    tab = os.environ.get("SHEET_TAB", "Call sheet")
    publish(client, tab, header, rows, storage_from_uri(downstream_uri))
    log.info("published %d units to the Google Sheet (%d held back)", len(rows), len(held))
    return rows


STATS_KEY = "exports/callsheet/published-stats.json"
STATS_KEPT = 12  # publications


def record_publication(
    downstream_uri: str, published: list[dict[str, str]], id_property: str, now: datetime
) -> None:
    """Add this publication's counts to the file the admin Monitor reads (lib/admin/callsheet.ts).

    Counts only, no personal data. A second run on the same day replaces the first one's entry.
    """
    storage = storage_from_uri(downstream_uri)
    history = []
    if STATS_KEY in storage.list_keys(STATS_KEY):
        history = json.loads(storage.read_bytes(STATS_KEY))["history"]
    entry = {
        "published_at": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "owners": len({r[id_property] for r in published}),
        "units": len(published),
    }
    today = entry["published_at"][:10]
    history = [h for h in history if h["published_at"][:10] != today] + [entry]
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "stats.json"
        path.write_text(json.dumps({"history": history[-STATS_KEPT:]}), encoding="utf-8")
        storage.put_file(path, STATS_KEY, "application/json")


def run(args: argparse.Namespace, client: HubSpotClient | None = None) -> int:
    spec = DATASETS[args.dataset]
    columns, rows = read_export(args.downstream, args.dataset)
    if not rows:
        log.error("export of %s is empty", args.dataset)
        return 2
    if is_stale(rows, datetime.now(UTC).date(), args.max_age_days):
        log.error(
            "export of %s is older than %d days: not loading it", args.dataset, args.max_age_days
        )
        return 2
    if args.limit:
        rows = rows[: args.limit]

    if client is None:
        token = os.environ.get("HUBSPOT_TOKEN")
        if not token:
            log.error("missing HUBSPOT_TOKEN")
            return 2
        client = HubSpotClient(token)

    props = client.properties(spec.object_type)
    id_exists = spec.id_property in props  # false only before the first real run
    missing_new = [d for d in spec.new_properties if d["name"] not in props]
    if missing_new and args.create_missing_properties:
        group = props.get("vinclo_market", {}).get("groupName", "contactinformation")
        for definition in missing_new:
            if args.dry_run:
                log.info("would create property %s", definition["name"])
                props[definition["name"]] = definition
                continue
            client.create_property(spec.object_type, {**definition, "groupName": group})
            log.info("created property %s", definition["name"])
        if not args.dry_run:
            props = client.properties(spec.object_type)

    problems = validate(rows, columns, spec, props)
    if problems:
        for problem in problems:
            log.error("schema: %s", problem)
        return 1

    defaults = dict(spec.create_defaults)
    owner_id = os.environ.get("HUBSPOT_DEFAULT_OWNER_ID")
    if owner_id:
        defaults["hubspot_owner_id"] = owner_id

    read_props = sorted(
        set(columns) | {"mobilephone", "contact_source", spec.created_by[0], spec.status_property}
    )
    keys = [r[spec.id_property] for r in rows]
    existing: dict[str, dict] = {}
    if id_exists:
        existing = client.read_by_ids(spec.object_type, spec.id_property, keys, read_props)
    unkeyed: list[dict] = []
    if spec.match_ids:
        no_key = spec.id_property if id_exists else None  # no id property yet: every record
        unkeyed = client.without_property(spec.object_type, no_key, read_props)
    todo = plan(rows, spec, existing, unkeyed, defaults)
    log.info(
        "%s: %d rows -> %d create, %d update (%d attached to existing records), %d unchanged, "
        "%d skipped (already grouped in an existing record), %d skipped (match several records)",
        args.dataset,
        len(rows),
        len(todo.creates),
        len(todo.updates),
        todo.matched,
        todo.unchanged,
        todo.covered,
        todo.ambiguous,
    )
    if args.dry_run:
        for sample in todo.creates[:2]:
            log.info("sample create: %s", sample)
        for sample in todo.updates[:2]:
            log.info("sample update: %s", sample)
        log.info("dry run: nothing written")
        return 0

    client.create(spec.object_type, todo.creates)
    client.update(spec.object_type, todo.updates)
    sheet_rows = read_callsheet(args.downstream, args.dataset)
    held: set[str] = set()
    errors, review = reconcile(client, spec, rows, sheet_rows, read_props, held)
    for line in review:
        log.warning("needs a person: %s", line)
    if errors:
        for line in errors[:15]:
            log.error("out of sync: %s", line)
        log.error("%d records differ from the verified file", len(errors))
        return 3
    log.info("HubSpot matches the file; %d call sheet owners need review", len(review))
    if sheet_rows:
        try:
            published = publish_callsheet(args.downstream, sheet_rows, held, spec.id_property)
        except Exception as exc:  # the CRM is already in step; surface the failure, do not hide it
            log.error("could not publish the call sheet: %s", exc)
            return 4
        if published is not None:
            try:
                record_publication(args.downstream, published, spec.id_property, datetime.now(UTC))
            except Exception as exc:  # only the Monitor's count is stale: not worth failing the run
                log.warning("could not record the call sheet counts: %s", exc)
    return 0


def main(argv: list[str] | None = None) -> int:
    setup_logging()
    args = parse_args(argv)
    if args.list:
        for name in sorted(DATASETS):
            print(name)
        return 0
    return run(args)


if __name__ == "__main__":
    sys.exit(main())
