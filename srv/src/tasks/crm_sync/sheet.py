"""Publish the call sheet to a Google Sheet that people also write in.

The sync owns the columns it publishes; every other column, and every row without one of our keys,
belongs to whoever typed it. So nothing is ever cleared: rows are added, updated in place, deleted
and sorted as whole rows, and what people wrote next to a unit moves with it.

What people wrote is also saved per unit before touching the Sheet. A unit that leaves the call
sheet (phone now on the DNC list, owner under review) gets its columns back if it returns.
"""

from __future__ import annotations

import json
import tempfile
from collections import Counter
from pathlib import Path

from common.google import GoogleError, SheetsClient
from common.storage import Storage

KEY = "ref"  # one public record per unit
OWNER_KEY = "vinclo_lead_key"
SORT_BY = ["city", "building", "bedrooms", "bathrooms", "unit"]
MANUAL_KEY = "exports/callsheet/manual-columns.json"

Cells = dict[str, object]


def column_letter(index: int) -> str:
    letters = ""
    index += 1
    while index:
        index, rest = divmod(index - 1, 26)
        letters = chr(65 + rest) + letters
    return letters


def is_formula(value: object) -> bool:
    return isinstance(value, str) and value.startswith("=")


class Grid:
    """The tab as read: whose each row and column is."""

    def __init__(self, values: list[list], columns: list[str], wanted: set[str]) -> None:
        header = [str(h).strip() for h in values[0]]
        bad = [c for c in columns if header.count(c) != 1]
        if bad:
            raise GoogleError(f"the Sheet needs each of these columns exactly once: {bad}")
        width = max(len(r) for r in values)
        header += [""] * (width - len(header))
        self.position = {c: header.index(c) for c in columns}
        # Manual columns by name; unnamed or repeated ones by their letter.
        self.manual = {
            h if h and header.count(h) == 1 else f"#{column_letter(i)}": i
            for i, h in enumerate(header)
            if h not in self.position
        }
        self.rows = [r + [""] * (width - len(r)) for r in values[1:]]
        self.keys = [self._key(r, wanted) for r in self.rows]

    def _key(self, row: list, wanted: set[str]) -> str | None:
        """The unit of a row we published; None for a row someone added by hand."""
        key = str(row[self.position[KEY]]).strip()
        return key if key and (key in wanted or row[self.position[OWNER_KEY]]) else None

    def manual_cells(self, row: list) -> Cells:
        return {name: row[i] for name, i in self.manual.items() if row[i] != ""}

    def manual_by_key(self) -> dict[str, Cells]:
        found: dict[str, Cells] = {}
        for key, row in zip(self.keys, self.rows, strict=True):
            if key is not None:
                found[key] = {**self.manual_cells(row), **found.get(key, {})}
        return found

    def fingerprint(self, only: set[str]) -> Counter:
        """What people wrote, per row. Formulas are left out: moving a row rewrites them."""
        seen: Counter = Counter()
        for key, row in zip(self.keys, self.rows, strict=True):
            if key is None:
                cells = {str(i): v for i, v in enumerate(row) if v != ""}
            elif key in only:
                cells = self.manual_cells(row)
            else:
                continue
            cells = {k: v for k, v in cells.items() if not is_formula(v)}
            if cells:
                seen[(key, json.dumps(cells, sort_keys=True))] += 1
        return seen


def load_manual(storage: Storage) -> dict[str, Cells]:
    if MANUAL_KEY not in storage.list_keys(MANUAL_KEY):
        return {}
    return json.loads(storage.read_bytes(MANUAL_KEY))


def save_manual(storage: Storage, saved: dict[str, Cells]) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "manual.json"
        path.write_text(json.dumps(saved, ensure_ascii=False, sort_keys=True), encoding="utf-8")
        storage.put_file(path, MANUAL_KEY, "application/json")


def row_changes(sheet_id: int, grid: Grid, wanted: set[str], added: int) -> list[dict]:
    """Requests that add `added` blank rows under the first one and delete the units that left."""
    changes: list[dict] = []
    if added and grid.rows:
        # Under the first row, so the row colors and the filter grow to include them.
        span = {"sheetId": sheet_id, "dimension": "ROWS", "startIndex": 2, "endIndex": 2 + added}
        changes.append({"insertDimension": {"range": span, "inheritFromBefore": True}})
    elif added:
        changes.append(
            {"appendDimension": {"sheetId": sheet_id, "dimension": "ROWS", "length": added}}
        )
    for i in reversed(range(len(grid.rows))):  # bottom up, so the indexes above stay valid
        if grid.keys[i] is not None and grid.keys[i] not in wanted:
            start = 1 + i + (added if i else 0)
            span = {
                "sheetId": sheet_id,
                "dimension": "ROWS",
                "startIndex": start,
                "endIndex": start + 1,
            }
            changes.append({"deleteDimension": {"range": span}})
    return changes


def publish(
    client: SheetsClient,
    tab: str,
    columns: list[str],
    rows: list[dict[str, str]],
    storage: Storage,
) -> None:
    """Make the tab hold exactly `rows` in our columns, leaving everything else as it was."""
    units = {r[KEY]: r for r in rows}
    if len(units) != len(rows) or "" in units:
        raise GoogleError(f"the call sheet has blank or repeated values in '{KEY}'")
    values = client.read(tab)
    if not values:
        client.write(tab, {"A1": [columns] + [[r.get(c, "") for c in columns] for r in rows]})
        return

    wanted = set(units)
    grid = Grid(values, columns, wanted)
    saved = load_manual(storage)
    current = grid.manual_by_key()
    new = [k for k in units if k not in current]
    restored = {
        k: {n: v for n, v in saved.get(k, {}).items() if n in grid.manual and not is_formula(v)}
        for k in new
    }
    for key, cells in current.items():
        saved.pop(key, None)
        if cells:
            saved[key] = cells
    save_manual(storage, saved)
    before = grid.fingerprint(wanted)
    before.update((k, json.dumps(c, sort_keys=True)) for k, c in restored.items() if c)

    sheet_id = client.tab_id(tab)
    changes = row_changes(sheet_id, grid, wanted, len(new))
    if changes:
        client.batch_update(changes)

    # Every row in its place now; None leaves a cell as it is (rows added by hand).
    stays = [k is None or k in wanted for k in grid.keys]
    top = 1 if stays and stays[0] else 0  # rows left above the new ones
    kept = [k for k, stay in zip(grid.keys, stays, strict=True) if stay]
    layout = kept[:top] + new + kept[top:]
    if layout:
        client.write(
            tab,
            {
                f"{column_letter(i)}2": [[units[k].get(c, "") if k else None] for k in layout]
                for c, i in grid.position.items()
            },
        )
    if any(restored.values()):
        # As they were typed: "2026-12-18" stored as text must not become a date.
        client.write(
            tab,
            {
                f"{column_letter(i)}{2 + top}": [[restored[k].get(n)] for k in new]
                for n, i in grid.manual.items()
            },
            raw=True,
        )
    specs = [
        {"dimensionIndex": grid.position[c], "sortOrder": "ASCENDING"}
        for c in SORT_BY
        if c in grid.position
    ]
    if layout and specs:
        span = {"sheetId": sheet_id, "startRowIndex": 1}
        client.batch_update([{"sortRange": {"range": span, "sortSpecs": specs}}])

    after = Grid(client.read(tab), columns, wanted)
    if {k for k in after.keys if k} != wanted or after.fingerprint(wanted) != before:
        raise GoogleError(
            "the Sheet does not hold what was expected; someone may have edited it meanwhile. "
            f"The manual columns from before are in {storage.uri}/{MANUAL_KEY}"
        )
