from datetime import date

from common.storage import LocalStorage
from conftest import write_raw
from tasks.normalize.datasets.leads import COLUMNS, build, lead_key, split_person

RUN = date(2026, 12, 1)
DBPR_URL = "https://www2.myfloridalicense.com/sto/file_download/extracts/hrlodge1.csv"


def dbpr(
    licensee,
    street,
    unit="",
    *,
    type_code="2006",
    county="Dade",
    city="MIAMI BEACH",
    expiry="12/31/2030",
    phone="3055551234",
):
    return {
        "source_url": DBPR_URL,
        "data": {
            "License Type Code": type_code,
            "Licensee Name": licensee,
            "Location County": county,
            "Location Street Address": street,
            "Location Address Line 2": unit,
            "Location City": city,
            "Location Zip Code": "33139",
            "License Expiry Date": expiry,
            "Primary Phone Number": phone,
            "Secondary Phone Number": phone,
        },
    }


def parcel(
    folio,
    street,
    unit,
    owner,
    *,
    beds=2,
    baths=2,
    dor="RESIDENTIAL - CONDOMINIUM",
    mail_city="NEW YORK",
    site_city="MIAMI BEACH",
):
    return {
        "source_url": f"county?FOLIO={folio}",
        "data": {
            "FOLIO": folio,
            "TRUE_SITE_ADDR_NO_UNIT": street,
            "TRUE_SITE_UNIT": unit,
            "TRUE_SITE_CITY": site_city,
            "TRUE_SITE_ZIP_CODE": "33139-0000",
            "TRUE_MAILING_ADDR1": "1 MAIN ST",
            "TRUE_MAILING_CITY": mail_city,
            "TRUE_MAILING_STATE": "NY",
            "TRUE_MAILING_ZIP_CODE": "10001",
            "TRUE_OWNER1": owner,
            "BEDROOM_COUNT": beds,
            "BATHROOM_COUNT": baths,
            "HALF_BATHROOM_COUNT": 0,
            "DOR_DESC": dor,
        },
    }


def sunbiz(name, officer_name):
    return {
        "source_url": "sftp://sunbiz",
        "data": {
            "name": name,
            "officers": [
                {
                    "title": "MGR",
                    "name": officer_name,
                    "address": "",
                    "city": "",
                    "state": "",
                    "zip": "",
                }
            ],
        },
    }


def nash(owner, subtype="CAZ10A003"):
    return {
        "source_url": "https://services2.arcgis.com/x/query",
        "data": {
            "Permit__": "1",
            "Permit_Status": "ISSUED",
            "Permit_SubType": subtype,
            "Expiration_Date": 1900000000000,
            "Permit_Owner_Name": owner,
            "Permit_Owner_Addr2": "5 PEACH ST",
            "Permit_Owner_City": "ATLANTA",
            "Permit_Owner_State": "GA",
            "Permit_Owner_Zip": "30301",
            "Address": "1029 DELMAS AVE",
            "City": "NASHVILLE",
            "State": "TN",
            "ZIP": "37216",
        },
    }


def build_leads(tmp_path, dbpr_rows, parcels, sunbiz_rows=(), nash_rows=()):
    up = tmp_path
    write_raw(up, "dbpr-fl-lodging", RUN, "060000-aaaaaa", dbpr_rows)
    write_raw(up, "miami-dade-parcels", RUN, "060000-bbbbbb", parcels)
    if sunbiz_rows:
        write_raw(up, "sunbiz-fl", RUN, "060000-cccccc", sunbiz_rows)
    if nash_rows:
        write_raw(up, "nashville-str-permits", RUN, "060000-dddddd", nash_rows)
    columns, rows = build(LocalStorage(up), RUN)
    assert columns == COLUMNS
    return rows


def by_owner(rows, name):
    return next(r for r in rows if r["vinclo_owner_of_record"] == name)


def test_miami_join_applies_spec_filters(tmp_path):
    big = [dbpr("BIG LLC", f"{n}0 WEST AVE", "UNIT 1") for n in range(1, 7)]
    big_parcels = [parcel(f"B{n}", f"{n}0 WEST AVE", "1", "BIG LLC") for n in range(1, 7)]
    rows = build_leads(
        tmp_path,
        dbpr_rows=[
            dbpr("SUN LLC", "100 OCEAN DR", "UNIT 5"),  # match + entity
            dbpr("CARLOS GOMEZ", "200 PALM AVE", type_code="2007", city="MIAMI"),  # dwelling
            dbpr("FISHER ISLAND CLUB INC", "1 FISHER ISLAND DR", "UNIT 101"),  # licensed to owner
            dbpr("AMB LLC", "300 BAY RD", "UNIT 2"),  # ambiguous parcel
            dbpr("HOTEL LLC", "400 COLLINS AVE", "UNIT 1"),  # non-residential
            dbpr("OLD LLC", "500 WEST AVE", "UNIT 9", expiry="01/01/2020"),  # expired
            dbpr("MONROE LLC", "1 KEY RD", county="Monroe"),  # outside Dade
            *big,  # 6 units -> dropped
        ],
        parcels=[
            parcel("F1", "100 OCEAN DR", "5", "SUN LLC"),
            parcel(
                "F2",
                "200 PALM AVE",
                "",
                "CARLOS GOMEZ",
                dor="RESIDENTIAL - SINGLE FAMILY",
                site_city="MIAMI",
                mail_city="HOUSTON",
            ),
            parcel("F3", "1 FISHER ISLAND DR", "101", "JANE SMITH", mail_city="MIAMI BEACH"),
            parcel("F4A", "300 BAY RD", "2", "OWNER A"),
            parcel("F4B", "300 BAY RD", "2", "OWNER B"),  # same key -> ambiguous
            parcel("F5", "400 COLLINS AVE", "1", "HOTEL LLC", dor="HOTEL OR MOTEL : HOTEL"),
            parcel("F6", "500 WEST AVE", "9", "OLD LLC"),
            *big_parcels,
        ],
        sunbiz_rows=[sunbiz("SUN LLC", "JOHN DOE")],
    )
    owners = {r["vinclo_owner_of_record"] for r in rows if r["vinclo_market"] == "miami"}
    assert owners == {"SUN LLC", "CARLOS GOMEZ", "JANE SMITH"}


def test_miami_entity_row_with_officer(tmp_path):
    rows = build_leads(
        tmp_path,
        [dbpr("SUN LLC", "100 OCEAN DR", "UNIT 5")],
        [parcel("F1", "100 OCEAN DR", "5", "SUN LLC", beds=2, baths=2)],
        sunbiz_rows=[sunbiz("SUN LLC", "JOHN DOE")],
    )
    r = by_owner(rows, "SUN LLC")
    assert r["vinclo_market"] == "miami"
    assert r["vinclo_lead_key"].startswith("mia-")
    assert r["company"] == "SUN LLC"
    assert (r["firstname"], r["lastname"]) == ("John", "Doe")
    assert (
        r["vinclo_property"] == "100 OCEAN DR UNIT 5, MIAMI BEACH FL 33139 (2 bd / 2 ba) · Folio F1"
    )
    assert r["phone"] == "3055551234"  # not duplicated
    assert (r["address"], r["city"], r["state"], r["zip"]) == (
        "1 MAIN ST",
        "NEW YORK",
        "NY",
        "10001",
    )
    assert r["vinclo_lives_far"] == "true"
    assert r["vinclo_ownership_check"] == "verified"
    assert r["vinclo_licence_signal"] == "self_licensed"
    assert r["vinclo_tier"] == "a"
    assert r["vinclo_units_owned"] == "1"
    assert r["vinclo_last_seen"] == "2026-12-01"
    assert r["contact_source"] == "cold_list" and r["vinclo_contact_type"] == "Owner"
    assert DBPR_URL in r["vinclo_source_urls"] and "county?FOLIO=F1" in r["vinclo_source_urls"]


def test_miami_owner_with_several_units_is_one_row(tmp_path):
    rows = build_leads(
        tmp_path,
        [dbpr("1446 OCEAN LLC", "1446 OCEAN DR", f"UNIT {n}") for n in (1, 2, 3)],
        [parcel(f"F{n}", "1446 OCEAN DR", str(n), "1446 OCEAN LLC") for n in (1, 2, 3)],
    )
    assert len(rows) == 1
    r = rows[0]
    assert r["vinclo_units_owned"] == "3"
    assert r["vinclo_property"].count("1446 OCEAN DR UNIT") == 3
    assert (r["firstname"], r["lastname"]) == ("", "")  # no officer found: never guessed


def test_miami_individual_owner_splits_name(tmp_path):
    rows = build_leads(
        tmp_path,
        [dbpr("CARLOS GOMEZ", "200 PALM AVE", type_code="2007", city="MIAMI")],
        [
            parcel(
                "F2",
                "200 PALM AVE",
                "",
                "CARLOS GOMEZ",
                dor="RESIDENTIAL - SINGLE FAMILY",
                site_city="MIAMI",
                mail_city="HOUSTON",
            )
        ],
    )
    r = by_owner(rows, "CARLOS GOMEZ")
    assert r["company"] == ""
    assert (r["firstname"], r["lastname"]) == ("Carlos", "Gomez")


def test_miami_licensed_to_another_party(tmp_path):
    rows = build_leads(
        tmp_path,
        [dbpr("FISHER ISLAND CLUB INC", "1 FISHER ISLAND DR", "UNIT 101")],
        [parcel("F3", "1 FISHER ISLAND DR", "101", "JANE SMITH", mail_city="MIAMI BEACH")],
    )
    r = by_owner(rows, "JANE SMITH")
    assert r["vinclo_ownership_check"] == "mismatch"
    assert r["vinclo_licence_signal"] == "licensed_to_another_party"
    assert r["vinclo_lives_far"] == "false"  # owner mailing city equals property city


def test_nashville_still_produced_and_sorted(tmp_path):
    rows = build_leads(
        tmp_path,
        [dbpr("SUN LLC", "100 OCEAN DR", "UNIT 5")],
        [parcel("F1", "100 OCEAN DR", "5", "SUN LLC")],
        nash_rows=[nash("WITHOUTLIMITS LLC")],
    )
    markets = [r["vinclo_market"] for r in rows]
    assert "miami" in markets and "nashville" in markets
    assert markets == sorted(markets)  # sorted by market first
    nrow = by_owner(rows, "WITHOUTLIMITS LLC")
    assert nrow["vinclo_market"] == "nashville" and nrow["company"] == "WITHOUTLIMITS LLC"
    assert nrow["vinclo_ownership_check"] == "unverifiable"
    assert nrow["vinclo_tier"] == "b"


def test_empty_when_nothing_matches(tmp_path):
    rows = build_leads(
        tmp_path,
        [dbpr("HOTEL LLC", "400 COLLINS AVE", "UNIT 1")],
        [parcel("F5", "400 COLLINS AVE", "1", "HOTEL LLC", dor="HOTEL OR MOTEL : HOTEL")],
    )
    assert rows == []


def test_split_person_handles_county_formats():
    assert split_person("AGUSTIN F ENRIQUEZ") == ("Agustin", "Enriquez")
    assert split_person("ALAIN CARRIER LE") == ("Alain", "Carrier")
    assert split_person("LUIS FUENTES &W AMY D") == ("Luis", "Fuentes")
    assert split_person("JORGE L GARCIA ESPINOSA") == ("Jorge", "Garcia Espinosa")
    assert split_person("REECE, MICHAEL D.") == ("Michael", "Reece")
    assert split_person("AGARWAL, RISHI & GARIMA") == ("Rishi", "Agarwal")
    assert split_person("ALBERTO OSVALDO S MARTINS JTRS") == ("", "")  # ambiguous
    assert split_person("MARIA JOSE DE LA CRUZ") == ("", "")  # ambiguous: never guess


def test_lead_key_is_stable_and_separates_namesakes():
    a = lead_key("miami", "JOHN SMITH", "1 MAIN ST", "10001")
    assert a == lead_key("miami", "john  smith", "1 Main Street", "10001-1234")
    assert a != lead_key("miami", "JOHN SMITH", "9 ELM ST", "60601")  # a different John Smith
    # An entity is the same contact wherever its mail goes.
    assert lead_key("miami", "SUN LLC", "1 A ST", "1") == lead_key("miami", "Sun, L.L.C.", "", "")
    assert lead_key("miami", "SUN LLC", "", "") != lead_key("nashville", "SUN LLC", "", "")


def test_stale_source_is_used_with_a_warning(tmp_path, caplog):
    write_raw(
        tmp_path,
        "dbpr-fl-lodging",
        date(2026, 11, 1),
        "060000-aaaaaa",
        [dbpr("SUN LLC", "100 OCEAN DR", "UNIT 5")],
    )
    write_raw(
        tmp_path,
        "miami-dade-parcels",
        RUN,
        "060000-bbbbbb",
        [parcel("F1", "100 OCEAN DR", "5", "SUN LLC")],
    )
    with caplog.at_level("WARNING"):
        _, rows = build(LocalStorage(tmp_path), RUN)
    assert len(rows) == 1
    assert "dbpr-fl-lodging: using the extraction of 2026-11-01 (30 days old)" in caplog.text
