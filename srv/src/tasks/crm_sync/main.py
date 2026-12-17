"""`crm-sync` task CLI: load a curated dataset from downstream into the CRM.

Reads `exports/<dataset>/<dataset>-latest.csv`, checks it against the CRM's configuration
(which takes precedence) and creates or updates one record per row. Facts from the public
sources are refreshed every run; fields people work on are never overwritten.
"""

from __future__ import annotations

import argparse
import csv
import io
import logging
import os
import sys
from datetime import UTC, date, datetime, timedelta

from common.logs import setup_logging
from common.paths import latest_export_key
from common.storage import storage_from_uri
from tasks.crm_sync.datasets import DATASETS, phone_key
from tasks.crm_sync.hubspot import HubSpotClient, plan, untouched, validate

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
) -> list[str]:
    """Read HubSpot back and list what disagrees with the file or the call sheet.

    - Every call sheet owner must exist in HubSpot, with the call sheet's phone while nobody has
      started working the record.
    - Every untouched record the sync owns must carry the file's phone.
    """
    keys = sorted({r[spec.id_property] for r in rows})
    sent = set(keys)
    sheet = {r[spec.id_property]: r for r in callsheet if r[spec.id_property] in sent}
    records = client.read_by_ids(spec.object_type, spec.id_property, keys, read_props)
    wanted = {r[spec.id_property]: r for r in rows}
    out: list[str] = []
    for key in sorted(sheet):
        record = records.get(key)
        if record is None:
            out.append(f"{key}: in the call sheet, not in HubSpot")
        elif untouched(record["properties"], spec) and phone_key(
            record["properties"].get("phone")
        ) != phone_key(sheet[key]["phone"]):
            out.append(f"{key}: call sheet phone {sheet[key]['phone']}, HubSpot has another")
    for key, record in records.items():
        if key in sheet or not untouched(record["properties"], spec):
            continue
        if phone_key(record["properties"].get("phone")) != phone_key(wanted[key].get("phone")):
            out.append(f"{key}: HubSpot has a phone the file does not (or vice versa)")
    return out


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
    mismatches = reconcile(
        client, spec, rows, read_callsheet(args.downstream, args.dataset), read_props
    )
    if mismatches:
        for line in mismatches[:15]:
            log.error("out of sync: %s", line)
        log.error("%d records differ from the file or the call sheet", len(mismatches))
        return 3
    log.info("done: HubSpot matches the file and the call sheet")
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
