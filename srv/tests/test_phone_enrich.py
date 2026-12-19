import csv
import io
from datetime import UTC, datetime

from common.storage import LocalStorage
from tasks.normalize.datasets.leads import UNIT_COLUMNS, build_units
from tasks.phone_enrich import main as st
from tasks.phone_enrich.tracerfy import multipart

TODAY = datetime.now(UTC).date()


class FakeClient:
    """Tracerfy stand-in. `book` maps a lead key to the phones the trace finds; `dirty` are
    the numbers the DNC scrub rejects."""

    def __init__(self, book=None, dirty=()):
        self.book, self.dirty = book or {}, set(dirty)
        self.traced, self.scrubbed = [], []

    def trace(self, rows):
        self.traced += [r["label"] for r in rows]
        return [
            {
                "label": r["label"],
                **{f"mobile_{i}": p for i, p in enumerate(self.book.get(r["label"], []), 1)},
            }
            for r in rows
        ]

    def dnc_scrub(self, phones):
        self.scrubbed += phones
        return [{"phone": p, "is_clean": "No" if p in self.dirty else "Yes"} for p in phones]


def write(storage_dir, key, columns, rows):
    path = storage_dir / key
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=columns)
        w.writeheader()
        w.writerows(rows)


def read(storage_dir, key):
    return list(csv.DictReader(io.StringIO((storage_dir / key).read_text())))


def owner(key, phone="", market="miami"):
    return {"vinclo_lead_key": key, "vinclo_market": market, "phone": phone, "vinclo_tier": "b"}


def unit(
    key, building="100 OCEAN DR", n="5", beds="2", baths="2", city="MIAMI BEACH", market="miami"
):
    return {
        **dict.fromkeys(UNIT_COLUMNS, ""),
        "market": market, "city": city, "building": building, "unit": n, "zip": "33139",
        "bedrooms": beds, "bathrooms": baths, "vinclo_lead_key": key,
    }  # fmt: skip


def seed(tmp_path, owners, units):
    write(tmp_path, "exports/leads/leads-latest.csv", list(owners[0]), owners)
    write(tmp_path, "exports/lead_units/lead_units-latest.csv", UNIT_COLUMNS, units)


def args(tmp_path, **kw):
    return type(
        "A",
        (),
        {"downstream": str(tmp_path), "max_leads": 500, "max_verify": 2000, "dry_run": False, **kw},
    )


def sheet(tmp_path):
    return {r["vinclo_lead_key"]: r for r in read(tmp_path, st.CALLSHEET_KEY)}


def excluded(tmp_path):
    return {r["vinclo_lead_key"]: r["reason"] for r in read(tmp_path, st.EXCLUDED_KEY)}


def test_public_phone_is_verified_before_it_reaches_the_sheet(tmp_path):
    seed(tmp_path, [owner("a", "3055550001")], [unit("a")])
    client = FakeClient()
    st.run(args(tmp_path), client)
    assert client.scrubbed == ["3055550001"]
    assert sheet(tmp_path)["a"]["phone"] == "3055550001"
    assert read(tmp_path, "exports/leads/leads-latest.csv")[0]["vinclo_tier"] == "a"


def test_held_market_costs_nothing_and_stays_off_the_sheet(tmp_path, monkeypatch):
    owners = [owner("a", "3055550001"), owner("n", "6155550001", market="nashville")]
    owners.append(owner("m", market="nashville"))
    units = [unit("a"), *(unit(k, city="NASHVILLE", market="nashville") for k in ("n", "m"))]
    seed(tmp_path, owners, units)
    client = FakeClient(book={"m": ["6155550002"]})
    st.run(args(tmp_path), client)
    assert client.traced == [] and client.scrubbed == ["3055550001"]
    assert set(sheet(tmp_path)) == {"a"}
    assert excluded(tmp_path) == {"n": st.HELD, "m": st.HELD}

    monkeypatch.setattr(st, "HELD_MARKETS", frozenset())
    seed(tmp_path, owners, units)
    st.run(args(tmp_path), client)
    assert client.traced == ["m"] and set(sheet(tmp_path)) == {"a", "n", "m"}


def test_dirty_public_phone_is_dropped_everywhere_and_the_owner_is_traced(tmp_path):
    seed(tmp_path, [owner("a", "3055550001")], [unit("a")])
    client = FakeClient(book={"a": ["3055550002"]}, dirty={"3055550001"})
    st.run(args(tmp_path), client)
    assert client.traced == ["a"]
    assert sheet(tmp_path)["a"]["phone"] == "3055550002"
    assert read(tmp_path, "exports/leads/leads-latest.csv")[0]["phone"] == "3055550002"


def test_phone_shared_by_two_owners_is_a_property_manager(tmp_path):
    seed(
        tmp_path,
        [owner("a", "3055550001"), owner("b", "3055550001"), owner("c", "3055550003")],
        [unit("a"), unit("b", building="200 OCEAN DR"), unit("c", building="300 OCEAN DR")],
    )
    client = FakeClient()
    st.run(args(tmp_path), client)
    assert "3055550001" not in client.scrubbed  # not worth paying for
    assert set(sheet(tmp_path)) == {"c"}
    assert excluded(tmp_path)["a"] == st.SHARED and excluded(tmp_path)["b"] == st.SHARED
    assert {
        o["vinclo_lead_key"]: o["phone"] for o in read(tmp_path, "exports/leads/leads-latest.csv")
    }["a"] == ""


def test_a_traced_number_that_collides_with_another_owner_is_dropped(tmp_path):
    seed(
        tmp_path, [owner("a", "3055550001"), owner("b")], [unit("a"), unit("b", building="9 X ST")]
    )
    st.run(args(tmp_path), FakeClient(book={"b": ["3055550001"]}))
    assert sheet(tmp_path) == {} and excluded(tmp_path)["a"] == st.SHARED


def test_units_missing_address_or_rooms_never_reach_the_sheet(tmp_path):
    seed(
        tmp_path,
        [owner("a", "3055550001")],
        [
            unit("a", n="1"),
            unit("a", n="2", beds=""),
            unit("a", n="3", baths=""),
            unit("a", n="4", building=""),
        ],
    )
    st.run(args(tmp_path), FakeClient())
    assert [r["unit"] for r in read(tmp_path, st.CALLSHEET_KEY)] == ["1"]
    assert [r["reason"] for r in read(tmp_path, st.EXCLUDED_KEY)] == [
        st.NO_ROOMS,
        st.NO_ROOMS,
        st.NO_ADDRESS,
    ]


def test_owners_without_a_phone_are_left_out_and_listed(tmp_path):
    seed(tmp_path, [owner("a")], [unit("a")])
    st.run(args(tmp_path), FakeClient())
    assert read(tmp_path, st.CALLSHEET_KEY) == []
    assert excluded(tmp_path) == {"a": st.NO_PHONE}


def test_second_run_pays_nothing(tmp_path):
    seed(
        tmp_path, [owner("a", "3055550001"), owner("b")], [unit("a"), unit("b", building="9 X ST")]
    )
    st.run(args(tmp_path), FakeClient(book={"b": ["3055550002"]}))
    client = FakeClient()
    st.run(args(tmp_path), client)
    assert (
        client.traced == [] and client.scrubbed == []
    )  # same day: public phones kept by normalize
    assert set(sheet(tmp_path)) == {"a", "b"}


def test_verification_expires_after_30_days(tmp_path):
    seed(tmp_path, [owner("a", "3055550001")], [unit("a")])
    write(
        tmp_path,
        st.DNC_KEY,
        st.DNC_COLUMNS,
        [{"phone": "3055550001", "is_clean": "Y", "checked_at": "2020-01-01"}],
    )
    client = FakeClient()
    st.run(args(tmp_path), client)
    assert client.scrubbed == ["3055550001"]


def test_old_misses_are_retried():
    phones = st.Phones([owner("k")], {}, {}, TODAY)
    miss = {"k": {"phone_1": "", "phone_2": "", "phone_3": "", "traced_at": "2026-01-01"}}
    assert st.needs_trace("k", phones, miss, TODAY)
    recent = {"k": {**miss["k"], "traced_at": "2026-12-01"}}
    assert not st.needs_trace("k", phones, recent, TODAY)


def test_tracerfy_result_headers_are_normalized():
    from tasks.phone_enrich.tracerfy import TracerfyClient

    rows = TracerfyClient._rows(
        "label,address,Mobile-1,Landline-1\nk,1 MAIN,3055550002,3055550003\n"
    )
    assert rows == [
        {"label": "k", "address": "1 MAIN", "mobile_1": "3055550002", "landline_1": "3055550003"}
    ]


def test_is_clean_accepts_yes_no_as_tracerfy_sends_it():
    entries = st.dnc_entries(
        [{"phone": "(305) 555-0001", "is_clean": "No"}, {"phone": "3055550002", "is_clean": "Yes"}],
        TODAY,
    )
    assert (entries["3055550001"]["is_clean"], entries["3055550002"]["is_clean"]) == ("N", "Y")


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


def test_nothing_is_paid_for_owners_that_cannot_reach_the_sheet(tmp_path):
    seed(
        tmp_path,
        [owner("a", "3055550001"), owner("b", "3055550002")],
        [unit("a"), unit("b", beds="")],
    )
    client = FakeClient(book={"b": ["3055550003"]})
    st.run(args(tmp_path), client)
    assert client.scrubbed == ["3055550001"] and client.traced == []


def test_max_verify_caps_the_scrub(tmp_path):
    seed(
        tmp_path,
        [owner("a", "3055550001"), owner("b", "3055550002")],
        [unit("a"), unit("b", building="9 X ST")],
    )
    client = FakeClient()
    st.run(args(tmp_path, max_verify=1), client)
    assert len(client.scrubbed) == 1 and len(sheet(tmp_path)) == 1


def test_write_csv_drops_columns_an_older_cache_carried(tmp_path):
    from common.storage import storage_from_uri
    from tasks.phone_enrich.main import PHONES_COLUMNS, read_csv, write_csv

    storage = storage_from_uri(str(tmp_path))
    old = dict.fromkeys(PHONES_COLUMNS, "") | {"vinclo_lead_key": "mia-1", "callable": "4"}
    write_csv(storage, "enrichment/phones/phones-latest.csv", PHONES_COLUMNS, [old])
    columns, rows = read_csv(storage, "enrichment/phones/phones-latest.csv")
    assert columns == PHONES_COLUMNS and rows[0]["vinclo_lead_key"] == "mia-1"


def test_read_owners_uses_the_newest_dated_export_not_the_rewritten_latest(tmp_path):
    from datetime import date

    from common.storage import storage_from_uri
    from tasks.phone_enrich.main import read_owners

    def put(rel, text):
        path = tmp_path / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)

    put("exports/leads/year=2026/month=12/day=14/leads.csv", "vinclo_lead_key\nold\n")
    put("exports/leads/year=2026/month=12/day=17/leads.csv", "vinclo_lead_key\nnew\n")
    put("exports/leads/leads-latest.csv", "vinclo_lead_key\nrewritten\n")
    _, rows = read_owners(storage_from_uri(str(tmp_path)), date(2026, 12, 18))
    assert [r["vinclo_lead_key"] for r in rows] == ["new"]


def test_prioritize_puts_owners_with_more_complete_units_first():
    from tasks.phone_enrich.main import prioritize

    def unit(key, ok=True):
        return {
            "vinclo_lead_key": key,
            "building": "B",
            "city": "C",
            "bedrooms": "2" if ok else "",
            "bathrooms": "2" if ok else "",
        }

    units = [unit("a"), unit("b"), unit("b"), unit("b", ok=False), unit("c"), unit("c"), unit("c")]
    owners = [{"vinclo_lead_key": k} for k in "abc"]
    assert [o["vinclo_lead_key"] for o in prioritize(owners, units)] == ["c", "b", "a"]
