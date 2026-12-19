"""Florida DBPR lodging licenses (Hotels & Restaurants), one file per district.

Page: https://www2.myfloridalicense.com/hotels-restaurants/lodging-public-records/
District 1 covers Miami-Dade and Monroe. Includes vacation rentals: License Type Code
2006 (Resort Condominium, CNDO) and 2007 (Resort Dwelling, DWEL). The full file is stored,
unfiltered: `normalize` does the selection.

The file is checked before anything is stored. A bad response (challenge page, truncated file,
changed columns) fails the job, so later steps keep using the last good extraction.
"""

from __future__ import annotations

import csv
import io
from collections.abc import Iterator

from tasks.web_extractor.base import Item, JobContext
from tasks.web_extractor.registry import register

DISTRICT_FILES = {
    1: "https://www2.myfloridalicense.com/sto/file_download/extracts/hrlodge1.csv",
}

# Columns that normalize, miami-dade-parcels and sunbiz-fl read.
REQUIRED_COLUMNS = {
    "License Type Code",
    "Licensee Name",
    "Location Street Address",
    "Location Address Line 2",
    "Location Zip Code",
    "Location County",
    "License Expiry Date",
    "Primary Phone Number",
    "Secondary Phone Number",
}
# District 1 had 23,935 licenses on 2026-12-19; far fewer means an incomplete file.
MIN_ROWS = 15_000


def decode(raw: bytes) -> str:
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw.decode("cp1252", errors="replace")


def parse(text: str, min_rows: int = MIN_ROWS) -> list[dict[str, str]]:
    """Rows of the CSV; raises if it is not the complete file we expect."""
    reader = csv.DictReader(io.StringIO(text))
    missing = REQUIRED_COLUMNS - set(reader.fieldnames or ())
    if missing:
        raise RuntimeError(
            f"DBPR response is not the expected CSV; missing {sorted(missing)}; "
            f"starts with {text[:80]!r}"
        )
    rows = list(reader)
    # DictReader fills absent fields with None and puts surplus ones under the None key.
    broken = sum(None in row or None in row.values() for row in rows)
    if broken:
        raise RuntimeError(f"DBPR file has {broken} rows with the wrong number of fields")
    if len(rows) < min_rows:
        raise RuntimeError(f"DBPR file has {len(rows)} rows, expected at least {min_rows}")
    return rows


@register
class DbprFlLodging:
    name = "dbpr-fl-lodging"
    description = "DBPR lodging licenses, district 1 (Miami-Dade and Monroe)"

    def extract(self, ctx: JobContext) -> Iterator[Item]:
        for url in DISTRICT_FILES.values():
            for row in parse(decode(ctx.get(url, timeout_ms=300_000).body())):
                yield Item(source_url=url, data=row)
