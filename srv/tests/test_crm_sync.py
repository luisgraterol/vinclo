import argparse
import csv
import json
from datetime import UTC, datetime

from tasks.crm_sync.datasets import LEADS, phone_key
from tasks.crm_sync.hubspot import plan, validate
from tasks.crm_sync.main import STATS_KEY, record_publication, run

TODAY = datetime.now(UTC).date().isoformat()

PROPS = {
    "vinclo_lead_key": {"type": "string", "hasUniqueValue": True},
    "firstname": {"type": "string"},
    "phone": {"type": "string"},
    "vinclo_tier": {"type": "enumeration", "options": [{"value": "a"}, {"value": "b"}]},
    "vinclo_property": {"type": "string"},
    "vinclo_last_seen": {"type": "date"},
    "hs_lead_status": {"type": "enumeration", "options": [{"value": "NEW"}]},
    "contact_source": {"type": "enumeration", "options": [{"value": "cold_list"}]},
}
COLUMNS = ["vinclo_lead_key", "firstname", "phone", "vinclo_tier", "vinclo_property"]


def row(key="mia-1", **kw):
    base = {
        "vinclo_lead_key": key,
        "firstname": "John",
        "phone": "3055551234",
        "vinclo_tier": "a",
        "vinclo_property": "1 OCEAN DR",
        "contact_source": "cold_list",
    }
    return {**base, **kw}


def record(rid, **props):
    return {"id": rid, "properties": props}


def synced(rid, **props):
    """A record crm-sync created (HubSpot marks it with the Service Key name)."""
    return record(rid, hs_object_source_detail_1="crm-sync", **props)


def test_validate_uses_hubspot_as_reference():
    assert validate([row()], COLUMNS, LEADS, PROPS) == []
    problems = validate([row(vinclo_tier="A")], COLUMNS + ["unknown"], LEADS, PROPS)
    assert any("'unknown' does not exist" in p for p in problems)
    assert any("vinclo_tier" in p and "'A'" in p for p in problems)
    not_unique = {**PROPS, "vinclo_lead_key": {"type": "string"}}
    assert any("unique" in p for p in validate([row()], COLUMNS, LEADS, not_unique))
    assert any("repeat" in p for p in validate([row(), row()], COLUMNS, LEADS, PROPS))


def test_new_record_gets_create_defaults():
    todo = plan(
        [row(vinclo_tier="")], LEADS, {}, [], {"hs_lead_status": "NEW", "hubspot_owner_id": "7"}
    )
    assert todo.creates == [
        {
            "vinclo_lead_key": "mia-1",
            "firstname": "John",
            "phone": "3055551234",
            "vinclo_property": "1 OCEAN DR",
            "contact_source": "cold_list",
            "hs_lead_status": "NEW",
            "hubspot_owner_id": "7",
        }
    ]


def test_existing_record_keeps_work_done_by_people():
    current = synced(
        "11",
        vinclo_lead_key="mia-1",
        firstname="Johnny",  # corrected by hand
        phone="",
        vinclo_tier="b",  # changed by hand
        vinclo_property="OLD ADDRESS",
    )
    todo = plan([row()], LEADS, {"mia-1": current}, [], {"hs_lead_status": "NEW"})
    assert todo.creates == []
    # Source facts refreshed, blanks filled, hand edits and create defaults untouched.
    assert todo.updates == [
        {
            "id": "11",
            "properties": {
                "phone": "3055551234",
                "vinclo_property": "1 OCEAN DR",
                "contact_source": "cold_list",
            },
        }
    ]


def test_unchanged_record_is_not_sent():
    current = synced("11", **row())
    todo = plan([row()], LEADS, {"mia-1": current}, [], {})
    assert todo.updates == [] and todo.unchanged == 1


def test_manual_contact_is_matched_by_phone_not_duplicated():
    manual = record("22", firstname="Lynda", phone="+1 (305) 555-1234", mobilephone="")
    todo = plan([row()], LEADS, {}, [manual], {"hs_lead_status": "NEW"})
    assert todo.creates == [] and todo.matched == 1
    assert todo.updates == [{"id": "22", "properties": {"vinclo_lead_key": "mia-1"}}]


def test_phone_key():
    assert phone_key("+1 (305) 555-1234") == phone_key("3055551234") == "3055551234"
    assert phone_key("555-1234") == ""


class FakeClient:
    def __init__(self, existing=None):
        self.existing = existing or {}
        self.created, self.updated = [], []

    def properties(self, _):
        return {**PROPS, "vinclo_owner_of_record": {"type": "string"}}

    def read_by_ids(self, *_):
        return self.existing

    def without_property(self, *_):
        return []

    def create(self, _, inputs):
        self.created.extend(inputs)

    def update(self, _, inputs):
        self.updated.extend(inputs)


def write_export(tmp_path, rows):
    path = tmp_path / "exports/leads/leads-latest.csv"
    path.parent.mkdir(parents=True)
    with path.open("w", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def args(tmp_path, **kw):
    base = dict(
        dataset="leads",
        downstream=str(tmp_path),
        dry_run=False,
        limit=None,
        create_missing_properties=False,
        max_age_days=8,
    )
    return argparse.Namespace(**{**base, **kw})


def test_run_loads_and_respects_dry_run(tmp_path):
    write_export(tmp_path, [row(vinclo_last_seen=TODAY), row("mia-2", vinclo_last_seen=TODAY)])
    client = FakeClient()
    assert run(args(tmp_path, dry_run=True), client) == 0
    assert client.created == []
    assert run(args(tmp_path, limit=1), client) == 0
    assert [c["vinclo_lead_key"] for c in client.created] == ["mia-1"]


def test_run_refuses_stale_export_and_schema_mismatch(tmp_path):
    write_export(tmp_path, [row(vinclo_last_seen="2020-01-01")])
    assert run(args(tmp_path), FakeClient()) == 2
    (tmp_path / "exports/leads/leads-latest.csv").unlink()
    (tmp_path / "exports/leads").rmdir()
    (tmp_path / "exports").rmdir()
    write_export(tmp_path, [row(vinclo_tier="A", vinclo_last_seen=TODAY)])
    client = FakeClient()
    assert run(args(tmp_path), client) == 1
    assert client.created == []


def test_contact_from_an_older_list_is_matched_by_folio_or_owner():
    old = record(
        "33",
        contact_source="cold_list",
        vinclo_market="miami",
        company="SUN LLC",
        vinclo_property="100 OCEAN DR MIAMI BEACH FL 33139 (Folio 0232340570130)",
    )
    by_folio = row(phone="", vinclo_property="100 OCEAN DR UNIT 5 · Folio 0232340570130")
    todo = plan([by_folio], LEADS, {}, [old], {})
    assert todo.matched == 1 and todo.updates[0]["id"] == "33"
    by_name = row(phone="", vinclo_market="miami", vinclo_owner_of_record="Sun, L.L.C.")
    assert plan([by_name], LEADS, {}, [old], {}).matched == 1


def test_record_grouping_several_rows_is_kept_and_rows_are_not_created():
    grouped = record(
        "44",
        contact_source="cold_list",
        vinclo_market="nashville",
        company="FERN 20A LLC | FERN 20B LLC",
    )
    rows = [
        row("nsh-1", phone="", vinclo_market="nashville", vinclo_owner_of_record="FERN 20A LLC"),
        row("nsh-2", phone="", vinclo_market="nashville", vinclo_owner_of_record="FERN 20B LLC"),
        row("nsh-3", phone="", vinclo_market="nashville", vinclo_owner_of_record="OTHER LLC"),
    ]
    todo = plan(rows, LEADS, {}, [grouped], {})
    assert todo.covered == 2 and todo.updates == []
    assert [c["vinclo_lead_key"] for c in todo.creates] == ["nsh-3"]


def test_row_matching_several_records_is_skipped():
    a = record("1", phone="3055551234")
    b = record("2", phone="", mobilephone="305-555-1234")
    todo = plan([row()], LEADS, {}, [a, b], {})
    assert todo.ambiguous == 1 and todo.creates == [] and todo.updates == []


def test_record_created_by_people_only_gets_the_sync_properties():
    rafa = record(
        "55",
        vinclo_lead_key="mia-1",
        firstname="",  # blank, but not ours to fill
        vinclo_property="1 OCEAN DR (Folio 0232340570130)",  # his format, kept
        vinclo_tier="b",
    )
    full = row(vinclo_owner_of_record="SUN LLC", vinclo_last_seen="2026-12-14", city="NEW YORK")
    todo = plan([full], LEADS, {"mia-1": rafa}, [], {"hs_lead_status": "NEW"})
    assert todo.updates == [
        {
            "id": "55",
            "properties": {"vinclo_owner_of_record": "SUN LLC", "vinclo_last_seen": "2026-12-14"},
        }
    ]


def test_untouched_record_follows_the_file_even_to_empty():
    current = synced("11", **row(phone="3055550000", vinclo_tier="a"), hs_lead_status="NEW")
    todo = plan([row(phone="", vinclo_tier="b")], LEADS, {"mia-1": current}, [], {})
    assert todo.updates == [{"id": "11", "properties": {"phone": "", "vinclo_tier": "b"}}]


def test_record_a_person_started_working_keeps_its_phone():
    current = synced("11", **row(phone="3055550000"), hs_lead_status="ATTEMPTED_TO_CONTACT")
    todo = plan([row(phone="", vinclo_tier="b")], LEADS, {"mia-1": current}, [], {})
    assert todo.updates == [] and todo.unchanged == 1


def test_record_not_created_by_the_sync_is_never_rewritten():
    current = record("11", **row(phone="3055550000"), hs_lead_status="NEW")
    todo = plan([row(phone="", vinclo_tier="b")], LEADS, {"mia-1": current}, [], {})
    assert all("phone" not in u["properties"] for u in todo.updates)


def write_callsheet(tmp_path, rows):
    path = tmp_path / "exports/callsheet/callsheet-latest.csv"
    path.parent.mkdir(parents=True)
    with path.open("w", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def test_run_fails_when_hubspot_and_call_sheet_disagree(tmp_path):
    write_export(tmp_path, [row(vinclo_last_seen=TODAY)])
    write_callsheet(tmp_path, [{"vinclo_lead_key": "mia-1", "phone": "3055551234"}])
    # HubSpot kept an old phone on a record nobody worked, and the sync could not fix it.
    stuck = synced("11", **row(phone="3055559999", vinclo_last_seen=TODAY), hs_lead_status="NEW")

    class Stuck(FakeClient):
        def update(self, _, inputs):  # the write is lost
            pass

    assert run(args(tmp_path), Stuck({"mia-1": stuck})) == 3


def test_run_passes_when_everything_matches(tmp_path):
    write_export(tmp_path, [row(vinclo_last_seen=TODAY)])
    write_callsheet(tmp_path, [{"vinclo_lead_key": "mia-1", "phone": "3055551234"}])
    ok = synced("11", **row(vinclo_last_seen=TODAY), hs_lead_status="NEW")
    assert run(args(tmp_path), FakeClient({"mia-1": ok})) == 0


def test_call_sheet_owner_without_a_contact_is_flagged_for_a_person(tmp_path, caplog):
    write_export(tmp_path, [row(vinclo_last_seen=TODAY)])
    write_callsheet(
        tmp_path,
        [{"vinclo_lead_key": "mia-1", "phone": "3055551234", "owner_of_record": "ACME LLC"}],
    )
    assert run(args(tmp_path), FakeClient()) == 0  # the sync cannot fix it: a person has to
    assert "needs a person" in caplog.text and "ACME LLC" in caplog.text


def test_manual_contact_with_another_phone_is_flagged_not_failed(tmp_path, caplog):
    write_export(tmp_path, [row(vinclo_last_seen=TODAY)])
    write_callsheet(tmp_path, [{"vinclo_lead_key": "mia-1", "phone": "3055551234"}])
    manual = record("11", **row(phone="3055550000", vinclo_last_seen=TODAY), hs_lead_status="NEW")
    assert run(args(tmp_path), FakeClient({"mia-1": manual})) == 0
    assert "manual contact" in caplog.text


class FakeSheets:
    """Records what would be published; the real update is tested in test_sheet.py."""

    written: list = []

    def __init__(self, token, sheet_id):
        self.token, self.id = token, sheet_id


def fake_publish(client, tab, columns, rows, storage):
    FakeSheets.written.append((client.id, tab, columns, rows))


def publish_env(monkeypatch):
    import common.google as google

    FakeSheets.written = []
    monkeypatch.setenv("SHEET_ID", "sheet-1")
    monkeypatch.setenv("GOOGLE_AUDIENCE", "//iam.googleapis.com/x")
    monkeypatch.setenv("GOOGLE_SERVICE_ACCOUNT", "sa@x.iam.gserviceaccount.com")
    monkeypatch.setattr(google, "SheetsClient", FakeSheets)
    monkeypatch.setattr("tasks.crm_sync.sheet.publish", fake_publish)
    monkeypatch.setattr(google, "sheets_token", lambda audience, account: "tok")


def test_publishes_the_call_sheet_once_hubspot_matches(tmp_path, monkeypatch):
    publish_env(monkeypatch)
    write_export(tmp_path, [row(vinclo_last_seen=TODAY)])
    write_callsheet(tmp_path, [{"vinclo_lead_key": "mia-1", "phone": "3055551234"}])
    ok = synced("11", **row(vinclo_last_seen=TODAY), hs_lead_status="NEW")
    assert run(args(tmp_path), FakeClient({"mia-1": ok})) == 0
    assert FakeSheets.written == [
        (
            "sheet-1",
            "Call sheet",
            ["vinclo_lead_key", "phone"],
            [{"vinclo_lead_key": "mia-1", "phone": "3055551234"}],
        )
    ]


def test_records_the_published_counts(tmp_path, monkeypatch):
    publish_env(monkeypatch)
    write_export(tmp_path, [row(vinclo_last_seen=TODAY)])
    unit = {"vinclo_lead_key": "mia-1", "phone": "3055551234"}
    held = {"vinclo_lead_key": "mia-2", "phone": "3055550000"}
    write_callsheet(tmp_path, [unit, unit, held])
    ok = synced("11", **row(vinclo_last_seen=TODAY), hs_lead_status="NEW")
    monkeypatch.setattr(
        "tasks.crm_sync.main.reconcile", lambda *a: (a[-1].add("mia-2") or [], ["mia-2"])
    )
    assert run(args(tmp_path), FakeClient({"mia-1": ok})) == 0
    [entry] = json.loads((tmp_path / STATS_KEY).read_text())["history"]
    assert (entry["owners"], entry["units"]) == (1, 2)  # what the Sheet has, not what was held


def test_publication_history_has_one_entry_per_day_and_is_capped(tmp_path):
    rows = [{"k": "a"}]
    for day in range(1, 15):
        record_publication(str(tmp_path), rows, "k", datetime(2026, 12, day, 11, tzinfo=UTC))
    record_publication(str(tmp_path), rows * 3, "k", datetime(2026, 12, 14, 15, tzinfo=UTC))
    history = json.loads((tmp_path / STATS_KEY).read_text())["history"]
    assert len(history) == 12
    assert [h["units"] for h in history[-2:]] == [1, 3]


def test_failing_to_record_the_counts_does_not_fail_the_run(tmp_path, monkeypatch, caplog):
    publish_env(monkeypatch)
    write_export(tmp_path, [row(vinclo_last_seen=TODAY)])
    write_callsheet(tmp_path, [{"vinclo_lead_key": "mia-1", "phone": "3055551234"}])
    (tmp_path / STATS_KEY).write_text("not json")
    ok = synced("11", **row(vinclo_last_seen=TODAY), hs_lead_status="NEW")
    assert run(args(tmp_path), FakeClient({"mia-1": ok})) == 0
    assert "could not record" in caplog.text


def test_holds_back_owners_a_person_must_look_at(tmp_path, monkeypatch):
    publish_env(monkeypatch)
    write_export(tmp_path, [row(vinclo_last_seen=TODAY)])
    write_callsheet(tmp_path, [{"vinclo_lead_key": "mia-1", "phone": "3055551234"}])
    assert run(args(tmp_path), FakeClient()) == 0  # no contact of its own
    assert FakeSheets.written[0][3] == []


def test_does_not_publish_when_hubspot_is_out_of_sync(tmp_path, monkeypatch):
    publish_env(monkeypatch)
    write_export(tmp_path, [row(vinclo_last_seen=TODAY)])
    write_callsheet(tmp_path, [{"vinclo_lead_key": "mia-1", "phone": "3055551234"}])
    stuck = synced("11", **row(phone="3055559999", vinclo_last_seen=TODAY), hs_lead_status="NEW")

    class Stuck(FakeClient):
        def update(self, _, inputs):
            pass

    assert run(args(tmp_path), Stuck({"mia-1": stuck})) == 3
    assert FakeSheets.written == []


def test_publish_failure_fails_the_run(tmp_path, monkeypatch):
    publish_env(monkeypatch)

    def boom(*_):
        raise RuntimeError("403")

    monkeypatch.setattr("tasks.crm_sync.sheet.publish", boom)
    write_export(tmp_path, [row(vinclo_last_seen=TODAY)])
    write_callsheet(tmp_path, [{"vinclo_lead_key": "mia-1", "phone": "3055551234"}])
    ok = synced("11", **row(vinclo_last_seen=TODAY), hs_lead_status="NEW")
    assert run(args(tmp_path), FakeClient({"mia-1": ok})) == 4


def test_aws_subject_token_is_a_signed_get_caller_identity():
    import json
    import urllib.parse

    from botocore.credentials import Credentials

    from common.google import aws_subject_token

    token = aws_subject_token("//iam/aud", "us-east-1", Credentials("AKIAX", "secret", "sess"))
    data = json.loads(urllib.parse.unquote(token))
    assert data["method"] == "POST"
    assert (
        data["url"]
        == "https://sts.us-east-1.amazonaws.com?Action=GetCallerIdentity&Version=2011-06-15"
    )
    keys = {h["key"] for h in data["headers"]}
    assert {"Authorization", "host", "x-goog-cloud-target-resource", "x-amz-security-token"} <= keys
