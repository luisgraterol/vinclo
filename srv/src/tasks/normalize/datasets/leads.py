"""`leads` dataset: A1 owner outreach list for Miami and Nashville, ready for HubSpot.

Miami is built by joining DBPR vacation-rental licenses (the short-term-rental signal) to the
Miami-Dade parcel roll (the real owner, mailing address, bed/bath counts, land use), unit by unit.
Nashville comes from the permit roll (owner, bedrooms) plus the county assessor (baths).

HubSpot's configuration takes precedence: every column is a HubSpot contact property (internal
name) and every enumeration value is one of that property's internal option values, so the
`crm-sync` task loads the file as-is. One row per owner (a HubSpot contact), keyed by
`vinclo_lead_key`; the owner's units are listed in `vinclo_property`.

Rule from the spec: never invent a value. A field we cannot source is left empty.
"""

from __future__ import annotations

import hashlib
import logging
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date, datetime

from common.addresses import norm_city, norm_street, norm_unit
from common.entities import entity_key, looks_like_entity
from common.jsonl import read_records
from common.nashville import OWNER_OCCUPIED, is_active, permit_bedrooms, single_unit_parcels
from common.paths import latest_raw_key
from common.storage import Storage
from tasks.normalize.registry import register

log = logging.getLogger(__name__)

# HubSpot contact properties (internal names). Enumeration values below are HubSpot's internal
# option values: change them only after changing the property in HubSpot.
COLUMNS = [
    "vinclo_lead_key",
    "firstname",
    "lastname",
    "company",
    "phone",
    "address",
    "city",
    "state",
    "zip",
    "vinclo_market",
    "vinclo_property",
    "vinclo_units_owned",
    "vinclo_lives_far",
    "vinclo_licence_signal",
    "vinclo_ownership_check",
    "vinclo_tier",
    "vinclo_language",
    "vinclo_lead_source_detail",
    "vinclo_source_urls",
    "vinclo_owner_of_record",
    "vinclo_last_seen",
    "contact_source",
    "vinclo_contact_type",
]

SELF_LICENSED = "self_licensed"
LICENSED_TO_ANOTHER = "licensed_to_another_party"
VERIFIED, MISMATCH, UNVERIFIABLE = "verified", "mismatch", "unverifiable"
TIER_A, TIER_B = "a", "b"
COLD_LIST = "cold_list"
CONTACT_TYPE_OWNER = "Owner"
KEY_PREFIX = {"miami": "mia", "nashville": "nsh"}

MAX_TEXT = 60_000  # HubSpot rejects text values over 65,536 characters
DBPR_VACATION_RENTAL_TYPES = {"2006", "2007"}
DBPR_MIAMI_COUNTY = "Dade"
DBPR_FILE_URL = "https://www2.myfloridalicense.com/sto/file_download/extracts/hrlodge1.csv"
# Assessor building types where the card is one home, so its baths are the unit's.
ASSESSOR_HOME_TYPES = {"RESD CONDO", "SINGLE FAM"}
# County land-use categories we keep: residential homes and condos (drop hotels, commercial).
RESIDENTIAL_HINTS = ("RESIDENTIAL", "CONDOMINIUM", "SINGLE FAMILY", "TOWNHOUSE", "DUPLEX")


def clean(*parts: str | None) -> str:
    return " ".join(" ".join(p.split()) for p in parts if p and str(p).strip())


def first_phone(*numbers: str | None) -> str:
    """First non-empty phone number; avoids emitting the same number twice."""
    for number in numbers:
        value = clean(number)
        if value:
            return value
    return ""


def join_capped(separator: str, parts: list[str], limit: int = MAX_TEXT) -> str:
    """Join whole parts up to `limit` characters (owners of hundreds of units)."""
    kept, size = [], 0
    for part in parts:
        size += len(part) + len(separator)
        if size > limit:
            break
        kept.append(part)
    return separator.join(kept)


def is_residential(dor_desc: str | None) -> bool:
    text = (dor_desc or "").upper()
    return any(hint in text for hint in RESIDENTIAL_HINTS)


def owner_key(name: str) -> str:
    """Grouping key for an owner: entity key for companies, normalized name for people."""
    return entity_key(name) if looks_like_entity(name) else " ".join(name.upper().split())


# County/permit-roll tokens that are not part of a person's name (life estate, joint tenancy,
# trustee and estate markers).
_NAME_NOISE = {"LE", "JTRS", "JTWROS", "TRS", "TR", "EST", "ETAL"}


def _is_initial(token: str) -> bool:
    return len(token.rstrip(".")) == 1


def split_person(name: str) -> tuple[str, str]:
    """Conservative first/last split; blanks when the format is ambiguous (never guess).

    Only the first owner is used: anything after "&" (a spouse or co-owner) is dropped.
    Accepted formats:
      "LAST, FIRST [MIDDLE]"            (Nashville permit roll)
      "FIRST LAST" / "FIRST M LAST"     (Miami-Dade, optional middle initial)
      "FIRST M LAST1 LAST2"             (two surnames after a middle initial)
    """
    if any(c.isdigit() for c in name):
        return "", ""
    first_owner = name.upper().split("&")[0]
    if "," in first_owner:
        last_part, _, first_part = first_owner.partition(",")
        last = [t for t in last_part.split() if t not in _NAME_NOISE]
        given = [t for t in first_part.split() if t not in _NAME_NOISE]
        if last and given and not _is_initial(given[0]):
            return given[0].title(), " ".join(last).title()
        return "", ""
    tokens = [t for t in first_owner.split() if t not in _NAME_NOISE]
    if len(tokens) == 2:
        return tokens[0].title(), tokens[1].title()
    if len(tokens) in (3, 4) and _is_initial(tokens[1]):
        return tokens[0].title(), " ".join(tokens[2:]).title()
    return "", ""


def lead_key(market: str, owner: str, mailing_street: str, mailing_zip: str) -> str:
    """Stable HubSpot id for an owner (`vinclo_lead_key`).

    Entities are identified by their normalized name (unique in the state registry). People
    also need their mailing address, so two owners who share a name stay two contacts. The
    property address is left out on purpose: an owner with several units is one contact.
    """
    if looks_like_entity(owner):
        identity = f"E|{entity_key(owner)}"
    else:
        identity = f"P|{owner_key(owner)}|{norm_street(mailing_street)}|{mailing_zip[:5]}"
    digest = hashlib.sha1(f"{market}|{identity}".encode()).hexdigest()[:16]
    return f"{KEY_PREFIX[market]}-{digest}"


STALE_AFTER_DAYS = 7


def _load(upstream: Storage, job: str, run_date: date) -> list[dict]:
    key = latest_raw_key(upstream, job, run_date)
    if not key:
        log.warning("%s: no extraction on or before %s", job, run_date)
        return []
    extracted = date.fromisoformat(key.split("/date=")[1][:10])
    age = (run_date - extracted).days
    if age > STALE_AFTER_DAYS:
        # Happens when a source fails and the pipeline lets it (allow_failure).
        log.warning("%s: using the extraction of %s (%d days old)", job, extracted, age)
    return list(read_records(upstream, key))


def _parse_mmddyyyy(value: str) -> date | None:
    try:
        return datetime.strptime(value.strip(), "%m/%d/%Y").date()
    except ValueError:
        return None


@dataclass
class Unit:
    """One short-term-rental property of an owner."""

    address: str  # street with unit, city, state, zip
    bedrooms: str = ""
    bathrooms: str = ""
    phone: str = ""
    licensed_to_another: bool = False
    lives_far: bool = False
    source_urls: tuple[str, ...] = ()
    ref: str = ""  # public record id: "Folio 0232..." or "Permit 2021..."
    # Structured location, for the unit-level callers' list (`lead_units`).
    building: str = ""  # street address without the unit: the building
    unit: str = ""
    city: str = ""
    zip: str = ""

    def line(self) -> str:
        rooms = ""
        if self.bedrooms or self.bathrooms:
            rooms = f" ({self.bedrooms or '?'} bd / {self.bathrooms or '?'} ba)"
        return self.address + rooms + (f" · {self.ref}" if self.ref else "")


@dataclass
class Owner:
    market: str
    name: str
    mailing_street: str
    mailing_city: str
    mailing_state: str
    mailing_zip: str
    source_detail: str
    units_owned: int = 0  # all their STR units, including ones not listed
    units: list[Unit] = field(default_factory=list)
    first: str = ""
    last: str = ""


def owner_row(owner: Owner, run_date: date) -> dict[str, str]:
    """The HubSpot contact row for one owner."""
    is_entity = looks_like_entity(owner.name)
    phone = first_phone(*(u.phone for u in owner.units))
    if owner.market == "nashville":
        ownership = UNVERIFIABLE  # the permit roll is the only source: nothing to compare
    else:
        ownership = MISMATCH if any(u.licensed_to_another for u in owner.units) else VERIFIED
    urls = list(dict.fromkeys(url for u in owner.units for url in u.source_urls if url))
    row = dict.fromkeys(COLUMNS, "")
    row.update(
        {
            "vinclo_lead_key": lead_key(
                owner.market, owner.name, owner.mailing_street, owner.mailing_zip
            ),
            "firstname": owner.first,
            "lastname": owner.last,
            "company": owner.name if is_entity else "",
            "phone": phone,
            "address": owner.mailing_street,
            "city": owner.mailing_city,
            "state": owner.mailing_state,
            "zip": owner.mailing_zip,
            "vinclo_market": owner.market,
            "vinclo_property": join_capped("; ", [u.line() for u in owner.units]),
            "vinclo_units_owned": str(owner.units_owned),
            "vinclo_lives_far": "true" if any(u.lives_far for u in owner.units) else "false",
            "vinclo_licence_signal": (
                LICENSED_TO_ANOTHER
                if any(u.licensed_to_another for u in owner.units)
                else SELF_LICENSED
            ),
            "vinclo_ownership_check": ownership,
            "vinclo_tier": TIER_A if phone else TIER_B,
            "vinclo_lead_source_detail": owner.source_detail,
            "vinclo_source_urls": join_capped("\n", urls),
            "vinclo_owner_of_record": owner.name,
            "vinclo_last_seen": run_date.isoformat(),
            "contact_source": COLD_LIST,
            "vinclo_contact_type": CONTACT_TYPE_OWNER,
        }
    )
    return row


# --------------------------------------------------------------------------- Miami


@dataclass
class Parcel:
    folio: str
    owner: str
    site_address: str
    site_unit: str
    site_city: str
    site_state: str
    site_zip: str
    mailing_street: str
    mailing_city: str
    mailing_state: str
    mailing_zip: str
    bedrooms: str
    bathrooms: str
    dor_desc: str
    source_url: str


def index_parcels(records: Iterable[dict]) -> dict[tuple[str, str], Parcel]:
    """Index residential parcels by (street, unit); drop keys that are ambiguous."""
    by_key: dict[tuple[str, str], list[Parcel]] = defaultdict(list)
    for record in records:
        a = record["data"]
        if not is_residential(a.get("DOR_DESC")):
            continue
        key = (norm_street(a.get("TRUE_SITE_ADDR_NO_UNIT")), norm_unit(a.get("TRUE_SITE_UNIT")))
        if not key[0]:
            continue
        half = a.get("HALF_BATHROOM_COUNT") or 0
        full = a.get("BATHROOM_COUNT") or 0
        by_key[key].append(
            Parcel(
                folio=a.get("FOLIO") or "",
                owner=clean(a.get("TRUE_OWNER1")),
                site_address=clean(a.get("TRUE_SITE_ADDR_NO_UNIT")),
                site_unit=clean(a.get("TRUE_SITE_UNIT")),
                site_city=clean(a.get("TRUE_SITE_CITY")),
                site_state="FL",
                site_zip=clean(a.get("TRUE_SITE_ZIP_CODE"))[:5],
                mailing_street=clean(a.get("TRUE_MAILING_ADDR1"), a.get("TRUE_MAILING_ADDR2")),
                mailing_city=clean(a.get("TRUE_MAILING_CITY")),
                mailing_state=clean(a.get("TRUE_MAILING_STATE")),
                mailing_zip=clean(a.get("TRUE_MAILING_ZIP_CODE"))[:5],
                bedrooms=str(a["BEDROOM_COUNT"]) if a.get("BEDROOM_COUNT") else "",
                bathrooms=str(int(full) + int(half)) if (full or half) else "",
                dor_desc=clean(a.get("DOR_DESC")),
                source_url=record["source_url"],
            )
        )
    # Keep only unambiguous keys so a lead's owner and bed/bath counts are certain.
    return {key: parcels[0] for key, parcels in by_key.items() if len(parcels) == 1}


def index_officers(records: Iterable[dict]) -> dict[str, dict]:
    """Map entity key -> first officer (the person behind the LLC)."""
    officers: dict[str, dict] = {}
    for record in records:
        data = record["data"]
        people = data.get("officers") or []
        if people:
            officers.setdefault(entity_key(data.get("name")), people[0])
    return officers


def miami_owners(upstream: Storage, run_date: date) -> list[Owner]:
    parcels = index_parcels(_load(upstream, "miami-dade-parcels", run_date))
    officers = index_officers(_load(upstream, "sunbiz-fl", run_date))
    dbpr = _load(upstream, "dbpr-fl-lodging", run_date)
    log.info("miami: %d parcels indexed, %d officer records", len(parcels), len(officers))

    # Match each DBPR license to a county parcel; one Owner per lead key, one Unit per folio.
    owners: dict[str, Owner] = {}
    folios: dict[str, dict[str, Unit]] = defaultdict(dict)
    matched = 0
    for record in dbpr:
        row = record["data"]
        if row.get("License Type Code") not in DBPR_VACATION_RENTAL_TYPES:
            continue
        if row.get("Location County") != DBPR_MIAMI_COUNTY:
            continue
        expiry = _parse_mmddyyyy(row.get("License Expiry Date", ""))
        if expiry is None or expiry < run_date:
            continue  # expired or undated license
        street = norm_street(row.get("Location Street Address"))
        unit = norm_unit(row.get("Location Address Line 2"))
        parcel = parcels.get((street, unit))
        if parcel is None and not unit:
            parcel = parcels.get((street, ""))
        if parcel is None or not parcel.owner:
            continue  # no confident county match -> excluded from the curated list
        matched += 1
        p = parcel
        key = lead_key("miami", p.owner, p.mailing_street, p.mailing_zip)
        if key not in owners:
            owners[key] = Owner(
                market="miami",
                name=p.owner,
                mailing_street=p.mailing_street,
                mailing_city=p.mailing_city,
                mailing_state=p.mailing_state,
                mailing_zip=p.mailing_zip,
                source_detail="DBPR Miami-Dade + county parcel",
            )
        if p.folio in folios[key]:
            continue  # the same unit licensed twice
        licensee = clean(row.get("Licensee Name"))
        site = clean(p.site_address, f"UNIT {p.site_unit}" if p.site_unit else "")
        folios[key][p.folio] = Unit(
            address=f"{site}, {clean(p.site_city, p.site_state, p.site_zip)}",
            bedrooms=p.bedrooms,
            bathrooms=p.bathrooms,
            phone=first_phone(row.get("Primary Phone Number"), row.get("Secondary Phone Number")),
            licensed_to_another=owner_key(licensee) != owner_key(p.owner),
            lives_far=bool(p.mailing_city) and norm_city(p.mailing_city) != norm_city(p.site_city),
            source_urls=(DBPR_FILE_URL, p.source_url),
            ref=f"Folio {p.folio}" if p.folio else "",
            building=p.site_address,
            unit=p.site_unit,
            city=p.site_city,
            zip=p.site_zip,
        )
    log.info("miami: %d of %d DBPR records matched a county parcel", matched, len(dbpr))

    result: list[Owner] = []
    for key, owner in owners.items():
        units = list(folios[key].values())
        owner.units, owner.units_owned = units, len(units)
        if looks_like_entity(owner.name):
            officer = officers.get(entity_key(owner.name))
            if officer:
                owner.first, owner.last = split_person(officer.get("name", ""))
        else:
            owner.first, owner.last = split_person(owner.name)
        result.append(owner)
    return result


# --------------------------------------------------------------------------- Nashville


@dataclass(frozen=True)
class AssessorCard:
    bathrooms: str
    source_url: str


def index_assessor(records: Iterable[dict]) -> dict[str, AssessorCard]:
    """Map parcel -> baths, only for cards that describe exactly one home.

    Full and half baths are added up, as for Miami."""
    cards: dict[str, AssessorCard] = {}
    for record in records:
        a = record["data"]
        if a.get("building_type") not in ASSESSOR_HOME_TYPES or a.get("cards") != "1":
            continue
        full, half = (
            int(a[k]) if (a.get(k) or "").isdigit() else 0 for k in ("bathrooms", "half_bathrooms")
        )
        if full:
            cards[a["parcel"]] = AssessorCard(str(full + half), record["source_url"])
    return cards


def nashville_owners(upstream: Storage, run_date: date) -> list[Owner]:
    """Owners with at least one active "not owner occupied" permit, wherever they live."""
    records = _load(upstream, "nashville-str-permits", run_date)
    single_unit = single_unit_parcels((r["data"] for r in records), run_date)
    cards = index_assessor(_load(upstream, "nashville-assessor", run_date))
    owners: dict[str, Owner] = {}
    seen: set[str] = set()  # permit numbers: the roll repeats a few
    for record in records:
        row = record["data"]
        if not is_active(row, run_date):
            continue
        name = clean(row.get("Permit_Owner_Name"))
        permit = clean(row.get("Permit__"))
        if not name or permit in seen:
            continue
        if permit:
            seen.add(permit)
        mailing_street = clean(
            row.get("Permit_Owner_Addr1"),
            row.get("Permit_Owner_Addr2"),
            row.get("Permit_Owner_Addr3"),
        )
        mailing_city = clean(row.get("Permit_Owner_City"))
        mailing_zip = clean(row.get("Permit_Owner_Zip"))[:5]
        key = lead_key("nashville", name, mailing_street, mailing_zip)
        if key not in owners:
            owners[key] = Owner(
                market="nashville",
                name=name,
                mailing_street=mailing_street,
                mailing_city=mailing_city,
                mailing_state=clean(row.get("Permit_Owner_State")),
                mailing_zip=mailing_zip,
                source_detail="Nashville STR permit roll",
            )
        owner = owners[key]
        owner.units_owned += 1
        if row.get("Permit_SubType") == OWNER_OCCUPIED:
            continue  # they host in their own home: counted, but not a unit to offer
        parcel = clean(row.get("Parcel"))
        card = cards.get(parcel) if parcel in single_unit else None
        owner.units.append(
            Unit(
                address=f"{clean(row.get('Address'))}, "
                f"{clean(row.get('City'), row.get('State'), clean(row.get('ZIP'))[:5])}",
                bedrooms=permit_bedrooms(row.get("Purpose")),
                bathrooms=card.bathrooms if card else "",
                lives_far=bool(mailing_city)
                and norm_city(mailing_city) != norm_city(row.get("City")),
                source_urls=(record["source_url"], card.source_url if card else ""),
                ref=f"Permit {permit}" if permit else "",
                building=clean(row.get("Address")),
                city=clean(row.get("City")),
                zip=clean(row.get("ZIP"))[:5],
            )
        )

    result = [o for o in owners.values() if o.units]
    for owner in result:
        if not looks_like_entity(owner.name):
            owner.first, owner.last = split_person(owner.name)
    units = [u for o in result for u in o.units]
    log.info(
        "nashville: %d owners, %d units (%d with bedrooms, %d with baths)",
        len(result),
        len(units),
        sum(bool(u.bedrooms) for u in units),
        sum(bool(u.bathrooms) for u in units),
    )
    return result


# --------------------------------------------------------------------------- entry point

UNIT_COLUMNS = [
    "market",
    "city",
    "building",
    "unit",
    "zip",
    "bedrooms",
    "bathrooms",
    "owner_of_record",
    "contact_first_name",
    "contact_last_name",
    "units_owned",
    "lives_far",
    "licence_signal",
    "ref",
    "vinclo_lead_key",
]


def build_owners(upstream: Storage, run_date: date) -> list[Owner]:
    return miami_owners(upstream, run_date) + nashville_owners(upstream, run_date)


def unit_row(owner: Owner, unit: Unit) -> dict[str, str]:
    return {
        "market": owner.market,
        "city": unit.city,
        "building": unit.building,
        "unit": unit.unit,
        "zip": unit.zip,
        "bedrooms": unit.bedrooms,
        "bathrooms": unit.bathrooms,
        "owner_of_record": owner.name,
        "contact_first_name": owner.first,
        "contact_last_name": owner.last,
        "units_owned": str(owner.units_owned),
        "lives_far": "true" if unit.lives_far else "false",
        "licence_signal": LICENSED_TO_ANOTHER if unit.licensed_to_another else SELF_LICENSED,
        "ref": unit.ref,
        "vinclo_lead_key": lead_key(
            owner.market, owner.name, owner.mailing_street, owner.mailing_zip
        ),
    }


@register("lead_units")
def build_units(upstream: Storage, run_date: date) -> tuple[list[str], list[dict[str, str]]]:
    """One row per unit (not per owner), for grouping by city, building, bedrooms and baths.

    Phones are not here: they belong to the owner and are joined later by `vinclo_lead_key`.
    """
    rows = [unit_row(o, u) for o in build_owners(upstream, run_date) for u in o.units]
    rows.sort(
        key=lambda r: (
            r["market"],
            r["city"],
            r["building"],
            r["bedrooms"].zfill(2),
            r["bathrooms"].zfill(2),
            r["unit"],
        )
    )
    log.info("lead_units: %d units", len(rows))
    return UNIT_COLUMNS, rows


@register("leads")
def build(upstream: Storage, run_date: date) -> tuple[list[str], list[dict[str, str]]]:
    rows = [owner_row(o, run_date) for o in build_owners(upstream, run_date)]
    rows.sort(key=lambda r: (r["vinclo_market"], r["vinclo_tier"], r["vinclo_owner_of_record"]))
    log.info("leads: %d owners", len(rows))
    return COLUMNS, rows
