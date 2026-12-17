import json

import pytest

from tasks.earnings_gap import handler as handler_mod
from tasks.earnings_gap import setup_properties
from tasks.earnings_gap.hubspot import (
    HubSpotClient,
    HubSpotRequestError,
    HubSpotRetryable,
    process,
)

EVENT = {
    "requestId": "11111111-2222-3333-4444-555555555555",
    "submittedAt": "2026-12-16T15:42:10.000Z",
    "lang": "es",
    "ref": None,
    "listing": {
        "input": "x",
        "kind": "rooms",
        "id": "912345678",
        "url": "https://www.airbnb.com/rooms/912345678",
    },
    "phone": "+13055550142",
    "name": "Maria Torres Diaz",
    "address": None,
    "consent": {"accepted": True, "version": "v1", "text": "ok"},
}
CONFIG = {"owner_id": "166705723", "portal_id": "999", "lead_status": None}


class Fake:
    """Routes (method, path) to (status, json). Records calls."""

    def __init__(self, routes):
        self.routes = routes
        self.calls = []

    def __call__(self, method, url, headers, body):
        path = url.removeprefix("https://api.hubapi.com")
        payload = json.loads(body) if body else None
        self.calls.append((method, path, payload))
        matches = [k for k in self.routes if k[0] == method and path.startswith(k[1])]
        if matches:
            status, data = self.routes[max(matches, key=lambda k: len(k[1]))]
            return status, json.dumps(data).encode()
        raise AssertionError(f"unrouted {method} {path}")

    def find(self, method, prefix):
        return [c for c in self.calls if c[0] == method and c[1].startswith(prefix)]


def routes(over=None):
    r = {
        ("POST", "/crm/v3/objects/contacts/search"): (200, {"results": []}),
        ("POST", "/crm/v3/objects/contacts"): (201, {"id": "77"}),
        ("PATCH", "/crm/v3/objects/contacts/"): (200, {}),
        ("POST", "/crm/v3/objects/notes/search"): (200, {"results": []}),
        ("POST", "/crm/v3/objects/notes"): (201, {"id": "n1"}),
        ("POST", "/crm/v3/objects/tasks"): (201, {"id": "t1"}),
    }
    r.update(over or {})
    return r


def run(fake, event=EVENT, config=CONFIG):
    return process(HubSpotClient("tok", fake), event, config)


def test_match_by_ref():
    fake = Fake(
        routes({("GET", "/crm/v3/objects/contacts/48"): (200, {"id": "48", "properties": {}})})
    )
    out = run(fake, {**EVENT, "ref": "48"})
    assert out == {
        "contactId": "48",
        "matchedBy": "ref",
        "contactUrl": "https://app.hubspot.com/contacts/999/record/0-1/48",
    }
    assert fake.find("PATCH", "/crm/v3/objects/contacts/48")
    assert not fake.find("POST", "/crm/v3/objects/contacts/search")


def test_ref_404_falls_back_to_phone():
    fake = Fake(
        routes(
            {
                ("GET", "/crm/v3/objects/contacts/48"): (404, {}),
                ("POST", "/crm/v3/objects/contacts/search"): (
                    200,
                    {"results": [{"id": "5", "properties": {}}]},
                ),
            }
        )
    )
    out = run(fake, {**EVENT, "ref": "48"})
    assert (out["contactId"], out["matchedBy"]) == ("5", "phone")
    search = fake.find("POST", "/crm/v3/objects/contacts/search")[0][2]
    values = {f["filters"][0]["value"] for f in search["filterGroups"]}
    assert values == {"+13055550142", "3055550142"}


def test_create_with_owner():
    fake = Fake(routes())
    out = run(fake)
    assert out["matchedBy"] == "created" and out["contactId"] == "77"
    props = fake.find("POST", "/crm/v3/objects/contacts")[-1][2]["properties"]
    assert props["hubspot_owner_id"] == "166705723"
    assert props["firstname"] == "Maria" and props["lastname"] == "Torres Diaz"
    assert props["vinclo_airbnb_listing_id"] == "912345678"
    assert props["vinclo_earnings_gap_requested_at"] == "1797435730000"
    task = fake.find("POST", "/crm/v3/objects/tasks")[0][2]
    assert task["properties"]["hs_task_priority"] == "HIGH"
    assert task["associations"][0]["types"][0]["associationTypeId"] == 204


def test_fill_only_if_empty():
    existing = {"id": "5", "properties": {"firstname": "Ana", "mobilephone": "", "lastname": ""}}
    fake = Fake(
        routes({("POST", "/crm/v3/objects/contacts/search"): (200, {"results": [existing]})})
    )
    run(fake, config={**CONFIG, "lead_status": "ENGAGED"})
    props = fake.find("PATCH", "/crm/v3/objects/contacts/5")[0][2]["properties"]
    assert "firstname" not in props
    assert props["lastname"] == "Torres Diaz" and props["mobilephone"] == "+13055550142"
    assert props["hs_lead_status"] == "ENGAGED"
    assert "hubspot_owner_id" not in props


def test_429_is_retryable():
    fake = Fake(routes({("POST", "/crm/v3/objects/contacts/search"): (429, {})}))
    with pytest.raises(HubSpotRetryable):
        run(fake)


def test_network_error_is_retryable():
    def boom(*a):
        raise TimeoutError

    with pytest.raises(HubSpotRetryable):
        process(HubSpotClient("t", boom), EVENT, CONFIG)


def test_400_missing_property():
    body = {
        "message": 'Property "vinclo_x" does not exist',
        "category": "VALIDATION_ERROR",
        "errors": [{"code": "PROPERTY_DOESNT_EXIST", "context": {"propertyName": ["vinclo_x"]}}],
    }
    fake = Fake(routes({("POST", "/crm/v3/objects/contacts"): (400, body)}))
    with pytest.raises(HubSpotRequestError, match="vinclo_x"):
        run(fake)


def test_idempotent_skips_note_and_task():
    note = {"properties": {"hs_note_body": f"Request ID: {EVENT['requestId']}"}}
    fake = Fake(routes({("POST", "/crm/v3/objects/notes/search"): (200, {"results": [note]})}))
    run(fake)
    assert not fake.find("POST", "/crm/v3/objects/notes/")[1:]
    assert not fake.find("POST", "/crm/v3/objects/tasks")


def test_validation():
    with pytest.raises(ValueError):
        run(Fake({}), {**EVENT, "phone": ""})
    with pytest.raises(ValueError):
        run(Fake({}), {**EVENT, "listing": None})


def test_token_env_override_and_cache(monkeypatch):
    monkeypatch.setattr(handler_mod, "_token_cache", None)
    monkeypatch.setenv("HUBSPOT_TOKEN", " abc \n")
    assert handler_mod._load_token() == "abc"
    monkeypatch.setenv("HUBSPOT_TOKEN", "other")
    assert handler_mod._load_token() == "abc"
    monkeypatch.setattr(handler_mod, "_token_cache", None)


def test_token_from_parameter_store(monkeypatch):
    monkeypatch.setattr(handler_mod, "_token_cache", None)
    monkeypatch.delenv("HUBSPOT_TOKEN", raising=False)
    monkeypatch.setenv("HUBSPOT_TOKEN_PARAMETER", "/vinclo/crm-sync/hubspot-token")
    seen = {}

    class Resp:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def read(self):
            return b'{"Parameter": {"Value": "svc-key"}}'

    def fake_open(req, timeout):
        seen["url"] = req.full_url
        return Resp()

    monkeypatch.setattr(handler_mod.urllib.request, "urlopen", fake_open)
    assert handler_mod._load_token() == "svc-key"
    assert "name=%2Fvinclo%2Fcrm-sync%2Fhubspot-token" in seen["url"]
    assert "withDecryption=true" in seen["url"]
    monkeypatch.setattr(handler_mod, "_token_cache", None)


def test_setup_properties_dry_run():
    fake = Fake({("GET", "/crm/v3/properties/contacts/"): (404, {})})
    actions = setup_properties.run(HubSpotClient("t", fake), apply=False)
    assert len(actions) == 6 and all(a.startswith("would") for a in actions)
    assert not fake.find("POST", "/")


def test_contact_preference_written_and_in_note():
    from tasks.earnings_gap import hubspot

    event = {**EVENT, "contactPreference": "sms"}
    assert hubspot._base_properties(event)["vinclo_contact_preference"] == "sms"
    assert "Contact preference: sms" in hubspot._note_body(event)


def test_contact_preference_skipped_when_null():
    from tasks.earnings_gap import hubspot

    event = {**EVENT, "contactPreference": None}
    assert "vinclo_contact_preference" not in hubspot._base_properties(event)
    assert "Contact preference: any" in hubspot._note_body(event)


def test_setup_properties_creates_preference_enumeration():
    fake = Fake(
        {
            ("GET", "/crm/v3/properties/contacts/vinclo_contact_preference"): (404, {}),
            ("GET", "/crm/v3/properties/contacts/"): (200, {}),
            ("POST", "/crm/v3/properties/contacts"): (201, {}),
        }
    )
    setup_properties.run(HubSpotClient("t", fake), apply=True)
    body = next(c[2] for c in fake.calls if c[0] == "POST")
    assert body["type"] == "enumeration" and body["fieldType"] == "select"
    assert [o["value"] for o in body["options"]] == ["whatsapp", "sms", "call"]
