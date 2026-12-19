"""Nashville permit rules shared by the `nashville-assessor` job and the `leads` dataset.

Both must agree on which permits count and which parcels hold a single unit, so the logic
lives here and is not duplicated.
"""

from __future__ import annotations

import re
from collections import defaultdict
from collections.abc import Iterable
from datetime import UTC, date, datetime

OWNER_OCCUPIED = "CAZ10A001"

_NUMBER_WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6}
# "3 sleeping rooms, 10 person maximum occupancy", "1 bdr  6 max occ", "2 bedrooms".
_BEDROOMS = re.compile(
    r"\b(\d{1,2}|" + "|".join(_NUMBER_WORDS) + r")[\s-]*(?:sleeping|bedrooms?\b|bdrs?\b|brs?\b)",
    re.IGNORECASE,
)
# Metro caps a permit at 4 sleeping rooms; a little slack for old ones, none for typos ("18").
MAX_BEDROOMS = 10


def is_active(permit: dict, on: date) -> bool:
    if permit.get("Permit_Status") != "ISSUED":
        return False
    expiration_ms = permit.get("Expiration_Date")
    return not expiration_ms or datetime.fromtimestamp(expiration_ms / 1000, UTC).date() >= on


def permit_bedrooms(purpose: str | None) -> str:
    """Bedrooms the permit authorizes, from its free text; empty when absent or contradictory."""
    found = {_NUMBER_WORDS.get(n.lower()) or int(n) for n in _BEDROOMS.findall(purpose or "")}
    if len(found) != 1:
        return ""
    [rooms] = found
    return str(rooms) if 0 < rooms <= MAX_BEDROOMS else ""


def single_unit_parcels(permits: Iterable[dict], on: date) -> set[str]:
    """Parcels whose only active permit is a non-owner-occupied one.

    An apartment building is one parcel with many permits: its assessor card describes the whole
    building, so it says nothing about the baths of one unit.
    """
    by_parcel: dict[str, dict[str, dict]] = defaultdict(dict)
    for permit in permits:
        parcel = (permit.get("Parcel") or "").strip()
        if parcel and is_active(permit, on):
            by_parcel[parcel][permit.get("Permit__") or ""] = permit
    return {
        parcel
        for parcel, found in by_parcel.items()
        if len(found) == 1 and next(iter(found.values())).get("Permit_SubType") != OWNER_OCCUPIED
    }
