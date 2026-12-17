"""Minimal HubSpot CRM v3 client and the earnings-gap upsert logic (standard library only)."""

from __future__ import annotations

import json
import logging
import re
import urllib.error
import urllib.request
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

log = logging.getLogger(__name__)

API_BASE = "https://api.hubapi.com"
TIMEOUT_SECONDS = 10

NOTE_TO_CONTACT = 202
TASK_TO_CONTACT = 204

READ_PROPERTIES = ("phone", "mobilephone", "firstname", "lastname", "hs_language", "address")

# transport(method, url, headers, body) -> (status, response bytes). Raises URLError/OSError.
Transport = Callable[[str, str, dict[str, str], bytes | None], tuple[int, bytes]]


class HubSpotRetryable(Exception):  # noqa: N818 - Step Functions matches this exact name
    """Transient failure (429, 5xx, network, timeout). Step Functions retries on this name."""


class HubSpotRequestError(Exception):
    """Permanent failure (4xx). Not retried."""


def urllib_transport(
    method: str, url: str, headers: dict[str, str], body: bytes | None
) -> tuple[int, bytes]:
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_SECONDS) as resp:  # noqa: S310
            return resp.status, resp.read()
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read()


class HubSpotClient:
    def __init__(self, token: str, transport: Transport = urllib_transport):
        self._token = token
        self._transport = transport

    def request(self, method: str, path: str, payload: dict | None = None) -> tuple[int, Any]:
        """Return (status, parsed JSON). 404 is returned; other 4xx raise."""
        headers = {
            "Authorization": f"Bearer {self._token}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        }
        body = json.dumps(payload).encode() if payload is not None else None
        try:
            status, raw = self._transport(method, f"{API_BASE}{path}", headers, body)
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            raise HubSpotRetryable(f"{method} {path}: network error: {type(e).__name__}") from e
        data: Any = None
        if raw:
            try:
                data = json.loads(raw)
            except ValueError:
                data = None
        if status == 429 or status >= 500:
            raise HubSpotRetryable(f"{method} {path}: HTTP {status}")
        if status == 404:
            return status, data
        if status >= 400:
            raise HubSpotRequestError(_describe_error(method, path, status, data))
        return status, data


def _describe_error(method: str, path: str, status: int, data: Any) -> str:
    text = json.dumps(data) if data is not None else ""
    if status == 400 and "PROPERTY_DOESNT_EXIST" in text:
        names = sorted(
            set(re.findall(r"Property \\?\"?([A-Za-z0-9_]+)\\?\"? does not exist", text))
        )
        if not names and isinstance(data, dict):
            for err in data.get("errors", []):
                names.extend(err.get("context", {}).get("propertyName", []))
        listed = ", ".join(names) if names else "unknown (see HubSpot response)"
        return (
            f"{method} {path}: HubSpot rejected unknown properties: {listed}. "
            "Run `python -m tasks.earnings_gap.setup_properties --apply` to create them."
        )
    message = data.get("message") if isinstance(data, dict) else None
    return f"{method} {path}: HTTP {status}: {message or 'request rejected'}"


# ---------------------------------------------------------------- helpers


def _ms_epoch(iso: str) -> str:
    dt = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    return str(int(dt.timestamp() * 1000))


def _split_name(name: str | None) -> tuple[str, str]:
    parts = (name or "").strip().split(None, 1)
    return (parts[0] if parts else "", parts[1] if len(parts) > 1 else "")


def _phone_variants(phone: str) -> list[str]:
    variants = [phone]
    if phone.startswith("+1") and len(phone) == 12:
        variants.append(phone[2:])
    return variants


def _assoc(to_id: str, type_id: int) -> list[dict]:
    return [
        {
            "to": {"id": to_id},
            "types": [{"associationCategory": "HUBSPOT_DEFINED", "associationTypeId": type_id}],
        }
    ]


def _validate(event: dict) -> None:
    if not isinstance(event, dict):
        raise ValueError("event must be an object")
    if not event.get("phone"):
        raise ValueError("phone is required")
    listing = event.get("listing")
    if not isinstance(listing, dict) or not (listing.get("url") or listing.get("input")):
        raise ValueError("listing is required")
    if not event.get("requestId") or not event.get("submittedAt"):
        raise ValueError("requestId and submittedAt are required")


# ---------------------------------------------------------------- upsert


def find_contact(client: HubSpotClient, event: dict) -> tuple[dict | None, str | None]:
    ref = event.get("ref")
    if ref:
        status, data = client.request(
            "GET",
            f"/crm/v3/objects/contacts/{ref}?properties={','.join(READ_PROPERTIES)}",
        )
        if status != 404 and data:
            return data, "ref"
    groups = [
        {"filters": [{"propertyName": prop, "operator": "EQ", "value": value}]}
        for value in _phone_variants(event["phone"])
        for prop in ("phone", "mobilephone")
    ]
    _, data = client.request(
        "POST",
        "/crm/v3/objects/contacts/search",
        {"filterGroups": groups, "properties": list(READ_PROPERTIES), "limit": 1},
    )
    results = (data or {}).get("results") or []
    if results:
        return results[0], "phone"
    return None, None


def _base_properties(event: dict) -> dict[str, str]:
    listing = event["listing"]
    stamp = _ms_epoch(event["submittedAt"])
    props = {
        "vinclo_airbnb_listing_url": listing.get("url") or listing.get("input") or "",
        "vinclo_airbnb_listing_id": listing.get("id") or "",
        "vinclo_earnings_gap_requested_at": stamp,
        "vinclo_contact_consent_at": stamp,
        "vinclo_contact_consent_version": (event.get("consent") or {}).get("version") or "",
    }
    if event.get("contactPreference"):
        props["vinclo_contact_preference"] = event["contactPreference"]
    return props


def _fill_candidates(event: dict) -> dict[str, str]:
    first, last = _split_name(event.get("name"))
    cand = {
        "mobilephone": event["phone"],
        "firstname": first,
        "lastname": last,
        "hs_language": event.get("lang") or "",
        "address": event.get("address") or "",
    }
    return {k: v for k, v in cand.items() if v}


def upsert_contact(client: HubSpotClient, event: dict, config: dict) -> tuple[str, str]:
    existing, matched_by = find_contact(client, event)
    props = _base_properties(event)
    if config.get("lead_status"):
        props["hs_lead_status"] = config["lead_status"]
    candidates = _fill_candidates(event)
    if existing:
        current = existing.get("properties") or {}
        for key, value in candidates.items():
            if not current.get(key):
                props[key] = value
        contact_id = str(existing["id"])
        client.request("PATCH", f"/crm/v3/objects/contacts/{contact_id}", {"properties": props})
        return contact_id, matched_by or "phone"
    props.update(candidates)
    if config.get("owner_id"):
        props["hubspot_owner_id"] = config["owner_id"]
    _, data = client.request("POST", "/crm/v3/objects/contacts", {"properties": props})
    return str(data["id"]), "created"


def note_exists(client: HubSpotClient, contact_id: str, request_id: str) -> bool:
    _, data = client.request(
        "POST",
        "/crm/v3/objects/notes/search",
        {
            "filterGroups": [
                {
                    "filters": [
                        {
                            "propertyName": "hs_note_body",
                            "operator": "CONTAINS_TOKEN",
                            "value": request_id,
                        },
                        {
                            "propertyName": "associations.contact",
                            "operator": "EQ",
                            "value": contact_id,
                        },
                    ]
                }
            ],
            "properties": ["hs_note_body"],
            "limit": 10,
        },
    )
    return any(
        request_id in ((r.get("properties") or {}).get("hs_note_body") or "")
        for r in (data or {}).get("results", [])
    )


def _note_body(event: dict) -> str:
    listing = event["listing"]
    consent = event.get("consent") or {}
    lines = [
        "Earnings Gap: listing received from the website",
        f"Listing: {listing.get('url') or listing.get('input')}",
        f"Phone: {event['phone']}",
        f"Contact preference: {event.get('contactPreference') or 'any'}",
        f"Name: {event.get('name') or '-'}",
        f"Language: {event.get('lang') or '-'}",
    ]
    if event.get("address"):
        lines.append(f"Address: {event['address']}")
    lines += [
        f"Consent ({consent.get('version', '-')}): {consent.get('text', '-')}",
        f"Request ID: {event['requestId']}",
    ]
    return "\n".join(lines)


def add_note_and_task(client: HubSpotClient, contact_id: str, event: dict, config: dict) -> bool:
    """Create the note and the call task. Returns False when this request was already handled."""
    if note_exists(client, contact_id, event["requestId"]):
        return False
    now_ms = str(int(datetime.now(UTC).timestamp() * 1000))
    client.request(
        "POST",
        "/crm/v3/objects/notes",
        {
            "properties": {"hs_timestamp": now_ms, "hs_note_body": _note_body(event)},
            "associations": _assoc(contact_id, NOTE_TO_CONTACT),
        },
    )
    task_props = {
        "hs_task_subject": "Call now: Earnings Gap listing received",
        "hs_task_body": f"Request {event['requestId']}",
        "hs_timestamp": now_ms,
        "hs_task_priority": "HIGH",
        "hs_task_type": "CALL",
        "hs_task_status": "NOT_STARTED",
    }
    if config.get("owner_id"):
        task_props["hubspot_owner_id"] = config["owner_id"]
    client.request(
        "POST",
        "/crm/v3/objects/tasks",
        {"properties": task_props, "associations": _assoc(contact_id, TASK_TO_CONTACT)},
    )
    return True


def process(client: HubSpotClient, event: dict, config: dict) -> dict:
    _validate(event)
    contact_id, matched_by = upsert_contact(client, event, config)
    created = add_note_and_task(client, contact_id, event, config)
    log.info(
        "earnings-gap requestId=%s contactId=%s matchedBy=%s followUpCreated=%s",
        event["requestId"],
        contact_id,
        matched_by,
        created,
    )
    portal = config.get("portal_id")
    url = f"https://app.hubspot.com/contacts/{portal}/record/0-1/{contact_id}" if portal else None
    return {"contactId": contact_id, "matchedBy": matched_by, "contactUrl": url}
