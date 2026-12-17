"""HubSpot target: a small CRM v3 client, schema validation and the create/update plan."""

from __future__ import annotations

import json
import logging
import re
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field

from tasks.crm_sync.datasets import DatasetSpec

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

_DIGITS = re.compile(r"\D+")


def phone_key(value: str | None) -> str:
    """Last 10 digits, so +1 (305) 555-1234 and 3055551234 compare equal."""
    digits = _DIGITS.sub("", value or "")
    return digits[-10:] if len(digits) >= 10 else ""


@dataclass
class Plan:
    creates: list[dict] = field(default_factory=list)
    updates: list[dict] = field(default_factory=list)  # {"id", "properties"}
    unchanged: int = 0
    matched_by_phone: int = 0


def _merge(row: dict[str, str], current: dict, spec: DatasetSpec) -> dict[str, str]:
    """Properties to send for an existing record: facts always, the rest only into blanks."""
    out: dict[str, str] = {}
    for name, value in row.items():
        if not value:
            continue  # never blank out a field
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
    result = Plan()
    by_phone: dict[str, list[dict]] = {}
    if spec.match_by_phone:
        for record in unkeyed:
            props = record["properties"]
            for phone in {phone_key(props.get("phone")), phone_key(props.get("mobilephone"))}:
                if phone:
                    by_phone.setdefault(phone, []).append(record)
    claimed: set[str] = set()

    for row in rows:
        key = row[spec.id_property]
        record = existing.get(key)
        if record is None and spec.match_by_phone:
            candidates = by_phone.get(phone_key(row.get("phone")), [])
            if len(candidates) == 1 and candidates[0]["id"] not in claimed:
                record = candidates[0]
                claimed.add(record["id"])
                result.matched_by_phone += 1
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
