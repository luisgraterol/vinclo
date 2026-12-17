import csv
import io
from datetime import date

from common.storage import LocalStorage
from tasks.normalize.datasets.leads import UNIT_COLUMNS, build_units
from tasks.phone_enrich import main as st
from tasks.phone_enrich.tracerfy import multipart

TODAY = date(2026, 12, 21)


class FakeClient:
    def __init__(self):
        self.traced = []

    def trace(self, rows):
        self.traced = rows
        out = []
        for r in rows:
            out.append(
                {
                    "label": r["label"],
                    "primary_phone": "(305) 555-0001" if r["label"] == "mia-a" else "",
                    "mobile_1": "3055550002" if r["label"] == "mia-a" else "",
                }
            )
        return 7, out

    def dnc_scrub_queue(self, queue_id):
        assert queue_id == 7
        return [
            {"phone": "3055550001", "is_clean": "N"},
            {"phone": "3055550002", "is_clean": "Y"},
        ]


def write(storage_dir, key, columns, rows):
    path = storage_dir / key
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=columns)
        w.writeheader()
        w.writerows(rows)


def read(storage_dir, key):
    return list(csv.DictReader(io.StringIO((storage_dir / key).read_text())))


def seed(tmp_path):
    owner = {"vinclo_lead_key": "mia-a", "vinclo_market": "miami", "phone": "", "vinclo_tier": "b"}
    with_phone = {**owner, "vinclo_lead_key": "mia-b", "phone": "3055559999", "vinclo_tier": "a"}
    write(tmp_path, "exports/leads/leads-latest.csv", list(owner), [owner, with_phone])
    unit = dict.fromkeys(UNIT_COLUMNS, "")
    unit.update(
        market="miami", city="MIAMI BEACH", building="100 OCEAN DR", unit="5",
        bedrooms="2", bathrooms="2", zip="33139", vinclo_lead_key="mia-a",
    )  # fmt: skip
    other = {**unit, "vinclo_lead_key": "mia-b", "building": "200 OCEAN DR"}
    write(tmp_path, "exports/lead_units/lead_units-latest.csv", UNIT_COLUMNS, [unit, other])


def args(tmp_path, **kw):
    return type("A", (), {"downstream": str(tmp_path), "max_leads": 500, "dry_run": False, **kw})


def test_traces_only_owners_without_phone_and_prefers_callable_numbers(tmp_path):
    seed(tmp_path)
    client = FakeClient()
    assert st.run(args(tmp_path), client) == 0
    assert [r["label"] for r in client.traced] == ["mia-a"]
    assert client.traced[0]["address"] == "100 OCEAN DR UNIT 5"
    assert client.traced[0]["state"] == "FL"
    owners = {r["vinclo_lead_key"]: r for r in read(tmp_path, "exports/leads/leads-latest.csv")}
    assert owners["mia-a"]["phone"] == "3055550002"  # the DNC number is skipped
    assert owners["mia-a"]["vinclo_tier"] == "a"
    sheet = {r["vinclo_lead_key"]: r for r in read(tmp_path, st.CALLSHEET_KEY)}
    assert sheet["mia-a"]["phone"] == "3055550002"
    assert sheet["mia-a"]["dnc_status"] == "clean"
    assert sheet["mia-b"]["dnc_status"].startswith("unchecked")


def test_second_run_is_free(tmp_path):
    seed(tmp_path)
    st.run(args(tmp_path), FakeClient())
    client = FakeClient()
    st.run(args(tmp_path), client)
    assert client.traced == []  # cached: nothing to pay for


def test_all_numbers_on_dnc_stay_off_the_crm(tmp_path):
    seed(tmp_path)

    class AllDnc(FakeClient):
        def dnc_scrub_queue(self, queue_id):
            return [
                {"phone": "3055550001", "is_clean": "N"},
                {"phone": "3055550002", "is_clean": "N"},
            ]

    st.run(args(tmp_path), AllDnc())
    owners = {r["vinclo_lead_key"]: r for r in read(tmp_path, "exports/leads/leads-latest.csv")}
    assert owners["mia-a"]["phone"] == ""
    sheet = {r["vinclo_lead_key"]: r for r in read(tmp_path, st.CALLSHEET_KEY)}
    assert "do not call" in sheet["mia-a"]["dnc_status"]


def test_old_misses_are_retried():
    owner = {"vinclo_lead_key": "k", "phone": ""}
    miss = {"k": {"phone_1": "", "traced_at": "2026-01-01"}}
    assert st.needs_trace(owner, miss, TODAY)
    assert not st.needs_trace(owner, {"k": {"phone_1": "", "traced_at": "2026-12-01"}}, TODAY)


def test_multipart_has_every_field():
    body, ctype = multipart({"a": "1", "b": "2"})
    assert ctype.startswith("multipart/form-data; boundary=")
    assert b'name="a"' in body and b'name="b"' in body


def test_lead_units_one_row_per_unit(tmp_path):
    import test_leads as tl
    from conftest import write_raw

    dbpr_rows = [tl.dbpr("1446 OCEAN LLC", "1446 OCEAN DR", f"UNIT {n}") for n in (1, 2)]
    parcels = [
        tl.parcel(f"F{n}", "1446 OCEAN DR", str(n), "1446 OCEAN LLC", beds=n + 1) for n in (1, 2)
    ]
    write_raw(tmp_path, "dbpr-fl-lodging", tl.RUN, "060000-aaaaaa", dbpr_rows)
    write_raw(tmp_path, "miami-dade-parcels", tl.RUN, "060000-bbbbbb", parcels)
    columns, rows = build_units(LocalStorage(tmp_path), tl.RUN)
    assert columns == UNIT_COLUMNS
    assert [(r["building"], r["unit"], r["bedrooms"]) for r in rows] == [
        ("1446 OCEAN DR", "1", "2"),
        ("1446 OCEAN DR", "2", "3"),
    ]
    assert rows[0]["city"] == "MIAMI BEACH"
    assert rows[0]["vinclo_lead_key"] == rows[1]["vinclo_lead_key"]


def test_tracerfy_result_headers_are_normalized():
    from tasks.phone_enrich.tracerfy import TracerfyClient

    rows = TracerfyClient._rows(
        "label,address,Mobile-1,Landline-1\nk,1 MAIN,3055550002,3055550003\n"
    )
    assert rows == [
        {"label": "k", "address": "1 MAIN", "mobile_1": "3055550002", "landline_1": "3055550003"}
    ]


def test_is_clean_accepts_yes_no_as_tracerfy_sends_it():
    results = [{"label": "k", "primary_phone": "3055550001", "mobile_1": "3055550002"}]
    dnc = [
        {"phone": "3055550001", "is_clean": "No"},
        {"phone": "3055550002", "is_clean": "Yes"},
    ]
    entry = st.parse_results(results, dnc, TODAY, "label")["k"]
    assert (entry["phone_1"], entry["phone_2"], entry["callable"]) == (
        "3055550002",
        "3055550001",
        "1",
    )
