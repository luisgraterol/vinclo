"""HubSpot target: a small CRM v3 client, schema validation and the create/update plan."""

from __future__ import annotations

import json
import logging
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field

from tasks.crm_sync.datasets import DatasetSpec, owned_properties

log = logging.getLogger(__name__)

API = "https://api.hubapi.com"
BATCH = 100  # HubSpot batch endpoints accept at most 100 inputs
ENUM_TYPES = {"enumeration", "bool"}


class HubSpotError(RuntimeError):
    pass


class HubSpotClient:
    def __init__(self, token: str, *, retries: int = 5) -> None:
        self._token = token
        self._retries = retries

    def request(self, method: str, path: str, body: dict | None = None) -> dict:
        data = json.dumps(body).encode() if body is not None else None
        for attempt in range(self._retries + 1):
            req = urllib.request.Request(
                API + path,
                data=data,
                method=method,
                headers={
                    "Authorization": f"Bearer {self._token}",
                    "Content-Type": "application/json",
                },
            )
            try:
                with urllib.request.urlopen(req, timeout=60) as resp:
                    raw = resp.read()
                    return json.loads(raw) if raw else {}
            except urllib.error.HTTPError as exc:
                retryable = exc.code == 429 or exc.code >= 500
                if not retryable or attempt == self._retries:
                    detail = exc.read().decode(errors="replace")[:1000]
                    raise HubSpotError(f"{method} {path} -> {exc.code}: {detail}") from exc
                wait = float(exc.headers.get("Retry-After") or 2**attempt)
                log.warning("%s %s -> %s, retrying in %.0fs", method, path, exc.code, wait)
                time.sleep(wait)
        raise AssertionError("unreachable")

    # ---------------------------------------------------------------- schema

    def properties(self, object_type: str) -> dict[str, dict]:
        result = self.request("GET", f"/crm/v3/properties/{object_type}")
        return {p["name"]: p for p in result.get("results", [])}

    def create_property(self, object_type: str, definition: dict) -> None:
        self.request("POST", f"/crm/v3/properties/{object_type}", definition)

    # ---------------------------------------------------------------- records

    def read_by_ids(
        self, object_type: str, id_property: str, ids: list[str], properties: list[str]
    ) -> dict[str, dict]:
        """Existing records by unique property value -> {id_value: {"id", "properties"}}."""
        found: dict[str, dict] = {}
        for chunk in _chunks(ids):
            result = self.request(
                "POST",
                f"/crm/v3/objects/{object_type}/batch/read",
                {
                    "idProperty": id_property,
                    "inputs": [{"id": i} for i in chunk],
                    "properties": properties,
                },
            )
            for record in result.get("results", []):
                key = record["properties"].get(id_property)
                if key:
                    found[key] = record
        return found

    def without_property(
        self, object_type: str, prop: str | None, properties: list[str]
    ) -> list[dict]:
        """Every record that has no value for `prop`, or every record when `prop` is None."""
        records: list[dict] = []
        after: str | None = None
        while True:
            body: dict = {"properties": properties, "limit": 200}
            if prop:
                no_value = {"propertyName": prop, "operator": "NOT_HAS_PROPERTY"}
                body["filterGroups"] = [{"filters": [no_value]}]
            if after:
                body["after"] = after
            result = self.request("POST", f"/crm/v3/objects/{object_type}/search", body)
            records.extend(result.get("results", []))
            after = result.get("paging", {}).get("next", {}).get("after")
            if not after:
                return records

    def create(self, object_type: str, inputs: list[dict]) -> int:
        for chunk in _chunks(inputs):
            self.request(
                "POST",
                f"/crm/v3/objects/{object_type}/batch/create",
                {"inputs": [{"properties": p} for p in chunk]},
            )
        return len(inputs)

    def update(self, object_type: str, inputs: list[dict]) -> int:
        for chunk in _chunks(inputs):
            self.request("POST", f"/crm/v3/objects/{object_type}/batch/update", {"inputs": chunk})
        return len(inputs)


def _chunks(items: list, size: int = BATCH) -> list[list]:
    return [items[i : i + size] for i in range(0, len(items), size)]


# -------------------------------------------------------------------- validation


def validate(
    rows: list[dict[str, str]], columns: list[str], spec: DatasetSpec, props: dict[str, dict]
) -> list[str]:
    """Problems that would make the load wrong. HubSpot's configuration is the reference."""
    problems: list[str] = []
    wanted = set(columns) | set(spec.create_defaults) | {spec.id_property}
    for name in sorted(wanted):
        if name not in props:
            problems.append(f"property {name!r} does not exist in HubSpot")
    id_def = props.get(spec.id_property)
    if id_def is not None and not id_def.get("hasUniqueValue"):
        problems.append(f"property {spec.id_property!r} must require unique values")
    for name in sorted(wanted):
        definition = props.get(name)
        if not definition or definition.get("type") not in ENUM_TYPES:
            continue
        allowed = {o["value"] for o in definition.get("options", [])}
        values = {r.get(name, "") for r in rows} | {spec.create_defaults.get(name, "")}
        bad = sorted(v for v in values if v and v not in allowed)
        if bad:
            problems.append(f"{name}: values not in HubSpot options {sorted(allowed)}: {bad[:5]}")
    keys = [r.get(spec.id_property, "") for r in rows]
    if not all(keys):
        problems.append(f"{keys.count('')} rows have no {spec.id_property}")
    if len(set(keys)) != len(keys):
        problems.append(f"{len(keys) - len(set(keys))} rows repeat a {spec.id_property}")
    return problems


# -------------------------------------------------------------------- plan


@dataclass
class Plan:
    creates: list[dict] = field(default_factory=list)
    updates: list[dict] = field(default_factory=list)  # {"id", "properties"}
    unchanged: int = 0
    matched: int = 0  # attached to an existing record that had no id yet
    covered: int = 0  # skipped: an existing record already holds several of these rows
    ambiguous: int = 0  # skipped: matches several existing records


def created_by_sync(current: dict, spec: DatasetSpec) -> bool:
    prop, value = spec.created_by
    return current.get(prop) == value


def untouched(current: dict, spec: DatasetSpec) -> bool:
    """A record the sync created and nobody has started to work."""
    return created_by_sync(current, spec) and current.get(spec.status_property) == spec.new_status


def _merge(row: dict[str, str], current: dict, spec: DatasetSpec) -> dict[str, str]:
    """Properties to send for an existing record: facts always, the rest only into blanks.

    On a record the sync did not create, only its own properties are written.
    """
    ours = created_by_sync(current, spec)
    owned = owned_properties(spec)
    out: dict[str, str] = {}
    follows_file = untouched(current, spec)
    if follows_file:
        # Nobody has worked this record yet: the file decides, empty values included.
        for name in spec.owned_while_new:
            if name in row and row[name] != (current.get(name) or ""):
                out[name] = row[name]
    for name, value in row.items():
        if follows_file and name in spec.owned_while_new:
            continue  # handled above
        if not value:
            continue  # never blank out a field
        if not ours and name not in owned:
            continue  # someone else's record: leave their fields alone
        now = current.get(name) or ""
        if name in spec.always:
            if value != now:
                out[name] = value
        elif not now:
            out[name] = value
    return out


def plan(
    rows: list[dict[str, str]],
    spec: DatasetSpec,
    existing: dict[str, dict],
    unkeyed: list[dict],
    create_defaults: dict[str, str],
) -> Plan:
    """Create, update or skip each row. Never duplicates a record people already work on.

    A row without a keyed record is matched to unkeyed records by `spec.match_ids`:
    one row <-> one record: attach (the record gets the id property);
    one record <-> several rows (an older list grouped them): skip the rows, the record stays;
    one row <-> several records: skip it, a person has to merge them.
    """
    result = Plan()
    index: dict[str, set[str]] = {}
    records = {r["id"]: r for r in unkeyed}
    if spec.match_ids:
        for record in unkeyed:
            for ident in spec.match_ids(record["properties"]):
                index.setdefault(ident, set()).add(record["id"])

    def candidates(row: dict[str, str]) -> set[str]:
        if not spec.match_ids or row[spec.id_property] in existing:
            return set()
        return set().union(*(index.get(i, set()) for i in spec.match_ids(row)))

    row_matches = [candidates(row) for row in rows]
    rows_per_record: dict[str, int] = {}
    for found in row_matches:
        for rid in found:
            rows_per_record[rid] = rows_per_record.get(rid, 0) + 1

    for row, found in zip(rows, row_matches, strict=True):
        record = existing.get(row[spec.id_property])
        if record is None and found:
            if len(found) > 1:
                result.ambiguous += 1
                continue
            rid = next(iter(found))
            if rows_per_record[rid] > 1:
                result.covered += 1
                continue
            record = records[rid]
            result.matched += 1
        if record is None:
            props = {k: v for k, v in row.items() if v}
            props.update({k: v for k, v in create_defaults.items() if v})
            result.creates.append(props)
            continue
        changes = _merge(row, record["properties"], spec)
        if changes:
            result.updates.append({"id": record["id"], "properties": changes})
        else:
            result.unchanged += 1
    return result
