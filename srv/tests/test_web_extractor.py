from datetime import date
from types import SimpleNamespace

import pytest

from common.jsonl import read_records
from common.storage import LocalStorage
from conftest import FakeResponse
from tasks.web_extractor import main as cli
from tasks.web_extractor.base import JobContext
from tasks.web_extractor.jobs import dbpr_fl_lodging
from tasks.web_extractor.jobs import nashville_assessor as assessor
from tasks.web_extractor.jobs.dbpr_fl_lodging import DbprFlLodging, decode
from tasks.web_extractor.jobs.miami_dade_parcels import (
    MiamiDadeParcels,
    dbpr_targets,
    house_number,
)
from tasks.web_extractor.jobs.nashville_str_permits import PAGE_SIZE, NashvilleStrPermits
from tasks.web_extractor.registry import all_jobs


def test_jobs_are_registered():
    assert {
        "nashville-str-permits",
        "nashville-assessor",
        "dbpr-fl-lodging",
        "miami-dade-parcels",
        "sunbiz-fl",
    } <= set(all_jobs())


def test_nashville_paginates_until_no_more(fake_context_factory):
    pages = [
        {
            "features": [{"attributes": {"Permit__": str(i)}} for i in range(PAGE_SIZE)],
            "exceededTransferLimit": True,
        },
        {"features": [{"attributes": {"Permit__": "last"}}]},
    ]
    ctx, _ = fake_context_factory(lambda url, params: FakeResponse(pages.pop(0)))
    items = list(NashvilleStrPermits().extract(ctx))
    assert len(items) == PAGE_SIZE + 1
    assert [p["resultOffset"] for _, p in ctx.calls] == [0, PAGE_SIZE]


def test_nashville_raises_on_arcgis_error(fake_context_factory):
    ctx, _ = fake_context_factory(lambda url, params: FakeResponse({"error": {"code": 400}}))
    try:
        list(NashvilleStrPermits().extract(ctx))
    except RuntimeError as exc:
        assert "ArcGIS" in str(exc)
    else:
        raise AssertionError("should have raised")


TODAY = date(2026, 12, 19)


def permit(parcel, number, subtype="CAZ10A003"):
    return {
        "data": {
            "Permit__": number,
            "Permit_Status": "ISSUED",
            "Permit_SubType": subtype,
            "Expiration_Date": 1900000000000,
            "Parcel": parcel,
        }
    }


def card_page(parcel):
    return (
        f'<a href="x?parcelID={parcel}">Map</a> Card 1 of 1 <a>Card 1: RESD CONDO</a>'
        '<label for="a">Number of Beds:</label> 2</li>'
        '<label for="b">Number of Baths:</label> 2</li>'
        '<label for="c">Number of Half Baths:</label> 1</li>'
    ).encode()


def assessor_site(url, params):
    """Parcel "P7" is account 7; parcels starting with "X" are not on the site."""
    if "Summary" in url:
        return FakeResponse(body=card_page("P" + url.rsplit("/", 1)[1]))
    parcel = params["SingleSearchCriteria"]
    if parcel.startswith("X"):
        return FakeResponse(body=b"no results")
    return FakeResponse(body=f"OnSearchGridSelectAccount({parcel[1:]},false)".encode())


@pytest.fixture
def run_assessor(fake_context_factory, monkeypatch):
    monkeypatch.setattr(assessor, "PAUSE_SECONDS", 0)

    def run(permits, previous=(), site=assessor_site, today=TODAY):
        raw = {"nashville-str-permits": permits, "nashville-assessor": list(previous)}
        ctx, _ = fake_context_factory(site, raw=raw)
        ctx.run_date = today
        items = list(assessor.NashvilleAssessor().extract(ctx))
        return ctx, {i.data["parcel"]: i for i in items}

    return run


def as_records(items):
    return [{"source_url": i.source_url, "data": i.data} for i in items.values()]


def test_assessor_reads_baths_only_for_single_unit_rentals(run_assessor):
    permits = [
        permit("P1", "1"),
        permit("P2", "2", subtype="CAZ10A001"),  # owner occupied
        permit("P3", "3"),  # apartment building: two permits on one parcel
        permit("P3", "4"),
        permit("X9", "5"),
    ]
    _, items = run_assessor(permits)
    assert set(items) == {"P1", "X9"}
    card = items["P1"].data
    assert (card["bedrooms"], card["bathrooms"], card["half_bathrooms"]) == ("2", "2", "1")
    assert (card["building_type"], card["cards"]) == ("RESD CONDO", "1")
    assert items["P1"].source_url.endswith("/Summary/1")
    assert items["X9"].data["account"] == ""


def test_assessor_reuses_known_cards_and_drops_old_parcels(run_assessor):
    _, first = run_assessor([permit("P1", "1"), permit("X2", "2"), permit("P3", "3")])
    again = [permit("P1", "1"), permit("X2", "2"), permit("P4", "4")]
    ctx, items = run_assessor(again, as_records(first))
    assert set(items) == {"P1", "X2", "P4"}
    assert len(ctx.calls) == 2  # only P4: one search, one card
    # Misses are retried sooner than cards are refreshed.
    ctx, _ = run_assessor(again, as_records(items), today=date(2027, 2, 1))
    assert [p["SingleSearchCriteria"] for _, p in ctx.calls if p] == ["X2"]


def test_assessor_caps_lookups_per_run(run_assessor, monkeypatch):
    monkeypatch.setattr(assessor, "MAX_LOOKUPS", 2)
    permits = [permit(f"P{n}", str(n)) for n in range(1, 6)]
    _, items = run_assessor(permits)
    assert set(items) == {"P1", "P2"}
    _, items = run_assessor(permits, as_records(items))
    assert set(items) == {"P1", "P2", "P3", "P4"}


def test_assessor_outage_keeps_progress_but_a_full_block_fails(run_assessor):
    def down(url, params):
        raise RuntimeError("HTTP 403")

    permits = [permit(f"P{n}", str(n)) for n in range(1, 10)]
    with pytest.raises(RuntimeError, match="5 failures in a row"):
        run_assessor(permits, site=down)

    def down_after_two(url, params):
        if params and params["SingleSearchCriteria"] not in ("P1", "P2"):
            raise RuntimeError("HTTP 403")
        return assessor_site(url, params)

    _, items = run_assessor(permits, site=down_after_two)
    assert set(items) == {"P1", "P2"}


def test_assessor_keeps_a_stale_card_when_its_refresh_fails(run_assessor):
    _, first = run_assessor([permit("P1", "1")])

    def down(url, params):
        raise RuntimeError("HTTP 500")

    _, items = run_assessor(
        [permit("P1", "1")], as_records(first), site=down, today=date(2028, 1, 1)
    )
    assert items["P1"].data["bathrooms"] == "2"


def dbpr_csv(rows: int) -> str:
    header = ",".join(sorted(dbpr_fl_lodging.REQUIRED_COLUMNS))
    line = ",".join(["PEÑA LLC"] * len(dbpr_fl_lodging.REQUIRED_COLUMNS))
    return "\n".join([header] + [line] * rows) + "\n"


def test_dbpr_parses_csv(fake_context_factory):
    body = dbpr_csv(dbpr_fl_lodging.MIN_ROWS).encode("cp1252")
    ctx, _ = fake_context_factory(lambda url, params: FakeResponse(body=body))
    items = list(DbprFlLodging().extract(ctx))
    assert len(items) == dbpr_fl_lodging.MIN_ROWS
    assert items[0].data["Licensee Name"] == "PEÑA LLC"
    assert items[0].source_url.endswith("hrlodge1.csv")


@pytest.mark.parametrize(
    ("text", "message"),
    [
        ("<!DOCTYPE html><title>Just a moment...</title>", "not the expected CSV"),
        ("", "not the expected CSV"),
        (dbpr_csv(5), "5 rows, expected at least"),
        (dbpr_csv(5) + "cut,off", "wrong number of fields"),
    ],
)
def test_dbpr_bad_file_stores_nothing(fake_context_factory, tmp_path, text, message):
    _, factory = fake_context_factory(lambda url, params: FakeResponse(body=text.encode()))
    with pytest.raises(RuntimeError, match=message):
        cli.run("dbpr-fl-lodging", str(tmp_path), date(2026, 12, 19), context_factory=factory)
    assert not [p for p in tmp_path.rglob("*") if p.is_file()]


def test_cloudflare_challenge_is_named_and_not_retried():
    calls = []

    class Request:
        def get(self, url, **_):
            calls.append(url)
            return SimpleNamespace(ok=False, status=403, headers={"cf-mitigated": "challenge"})

    with pytest.raises(RuntimeError, match="Cloudflare challenge"):
        JobContext(None, Request()).get("https://example.test/file.csv")
    assert len(calls) == 1


def test_decode_prefers_utf8():
    assert decode("ñ".encode()) == "ñ"


def test_house_number():
    assert house_number("1340 COLLINS AVE") == "1340"
    assert house_number("PENTHOUSE A") is None
    assert house_number(None) is None


def test_dbpr_targets_groups_numbers_by_zip():
    raw = {
        "dbpr-fl-lodging": [
            {
                "data": {
                    "License Type Code": "2006",
                    "Location County": "Dade",
                    "Location Street Address": "100 OCEAN DR",
                    "Location Zip Code": "33139",
                }
            },
            {
                "data": {
                    "License Type Code": "2007",
                    "Location County": "Dade",
                    "Location Street Address": "200 PALM AVE",
                    "Location Zip Code": "33139-1",
                }
            },
            {
                "data": {
                    "License Type Code": "2001",
                    "Location County": "Dade",  # hotel, skipped
                    "Location Street Address": "300 COLLINS AVE",
                    "Location Zip Code": "33139",
                }
            },
            {
                "data": {
                    "License Type Code": "2006",
                    "Location County": "Monroe",  # not Dade
                    "Location Street Address": "1 KEY RD",
                    "Location Zip Code": "33040",
                }
            },
        ]
    }
    ctx, _ = _make(raw=raw)
    assert dbpr_targets(ctx) == {"33139": {"100", "200"}}


def test_miami_parcels_extract_dedups_by_folio(fake_context_factory):
    raw = {
        "dbpr-fl-lodging": [
            {
                "data": {
                    "License Type Code": "2006",
                    "Location County": "Dade",
                    "Location Street Address": "100 OCEAN DR",
                    "Location Zip Code": "33139",
                }
            },
        ]
    }
    page = {
        "features": [
            {"attributes": {"FOLIO": "F1", "TRUE_SITE_ADDR_NO_UNIT": "100 OCEAN DR"}},
            {"attributes": {"FOLIO": "F1", "TRUE_SITE_ADDR_NO_UNIT": "100 OCEAN DR"}},  # dup
        ]
    }
    ctx, _ = fake_context_factory(lambda url, form: FakeResponse(page), raw=raw)
    items = list(MiamiDadeParcels().extract(ctx))
    assert len(items) == 1
    assert items[0].data["FOLIO"] == "F1"


def test_run_writes_raw_file(tmp_path, fake_context_factory):
    page = {"features": [{"attributes": {"Permit__": "1"}}]}
    _, factory = fake_context_factory(lambda url, params: FakeResponse(page))
    code = cli.run("nashville-str-permits", str(tmp_path), date(2026, 12, 1), factory)
    assert code == 0
    [key] = LocalStorage(tmp_path).list_keys("raw/nashville-str-permits/date=2026-12-01/")
    assert next(read_records(LocalStorage(tmp_path), key))["data"] == {"Permit__": "1"}


def test_run_fails_when_job_returns_nothing(tmp_path, fake_context_factory):
    _, factory = fake_context_factory(lambda url, params: FakeResponse({"features": []}))
    assert cli.run("nashville-str-permits", str(tmp_path), date(2026, 12, 1), factory) == 2


def _make(raw):
    from conftest import FakeContext

    ctx = FakeContext(lambda url, form: FakeResponse({"features": []}), raw=raw)
    return ctx, None
