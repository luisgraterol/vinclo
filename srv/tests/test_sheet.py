import json

import pytest

from common.google import GoogleError
from common.storage import LocalStorage
from tasks.crm_sync.sheet import MANUAL_KEY, column_letter, publish

COLUMNS = ["city", "building", "unit", "phone", "ref", "vinclo_lead_key"]


class FakeSheet:
    """A one-tab spreadsheet that applies the requests the way Google does."""

    def __init__(self, values):
        self.values = [list(r) for r in values]
        self.calls = []

    def read(self, tab):
        rows = [list(r) for r in self.values]
        for r in rows:  # Google trims trailing blanks
            while r and r[-1] in ("", None):
                r.pop()
        while rows and not rows[-1]:
            rows.pop()
        return rows

    def write(self, tab, blocks, raw=False):
        self.calls.append("write")
        for at, rows in blocks.items():
            col, top = ord(at[0]) - 65, int(at[1:]) - 1
            for i, cells in enumerate(rows):
                for j, value in enumerate(cells):
                    if value is None:
                        continue
                    while len(self.values) <= top + i:
                        self.values.append([])
                    row = self.values[top + i]
                    row.extend([""] * (col + j + 1 - len(row)))
                    row[col + j] = value

    def tab_id(self, tab):
        return 7

    def batch_update(self, requests):
        for request in requests:
            [(kind, body)] = request.items()
            self.calls.append(kind)
            if kind == "insertDimension":
                span = body["range"]
                for _ in range(span["endIndex"] - span["startIndex"]):
                    self.values.insert(span["startIndex"], [])
            elif kind == "deleteDimension":
                del self.values[body["range"]["startIndex"]]
            elif kind == "sortRange":
                order = [s["dimensionIndex"] for s in body["sortSpecs"]]

                def sort_key(row, order=order):
                    cells = [row[i] if i < len(row) else "" for i in order]
                    return [(c == "", str(c)) for c in cells]

                self.values[1:] = sorted(self.values[1:], key=sort_key)


def unit(n, phone="111", building="1 OCEAN DR"):
    return {
        "city": "MIAMI",
        "building": building,
        "unit": str(n),
        "phone": phone,
        "ref": f"Folio {n}",
        "vinclo_lead_key": f"mia-{n}",
    }


def line(u, *manual):
    return [u[c] for c in COLUMNS] + list(manual)


def by_ref(sheet):
    return {r[4]: r for r in sheet.read("t")[1:] if len(r) > 4 and r[4]}


def saved(tmp_path):
    return json.loads((tmp_path / MANUAL_KEY).read_text())


def test_column_letter():
    assert [column_letter(i) for i in (0, 25, 26, 51, 52)] == ["A", "Z", "AA", "AZ", "BA"]


def test_first_publication_writes_header_and_rows(tmp_path):
    sheet = FakeSheet([])
    publish(sheet, "t", COLUMNS, [unit(1)], LocalStorage(tmp_path))
    assert sheet.read("t") == [COLUMNS, line(unit(1))]


def test_fills_a_tab_that_only_has_the_header(tmp_path):
    sheet = FakeSheet([COLUMNS])
    publish(sheet, "t", COLUMNS, [unit(1), unit(2)], LocalStorage(tmp_path))
    assert sheet.read("t") == [COLUMNS, line(unit(1)), line(unit(2))]


def test_manual_columns_stay_with_their_unit(tmp_path):
    sheet = FakeSheet(
        [
            COLUMNS + ["adr", "notes"],
            line(unit(2), 200, "call back"),
            line(unit(3), 300),
            line(unit(5), 500, "=A1"),
        ]
    )
    # 3 leaves, 1 and 4 arrive, 2 has a new phone
    rows = [unit(5), unit(4), unit(1), unit(2, phone="999")]
    publish(sheet, "t", COLUMNS, rows, LocalStorage(tmp_path))
    assert sheet.read("t") == [
        COLUMNS + ["adr", "notes"],
        line(unit(1)),
        line(unit(2, phone="999"), 200, "call back"),
        line(unit(4)),
        line(unit(5), 500, "=A1"),
    ]
    assert saved(tmp_path)["Folio 3"] == {"adr": 300}


def test_a_unit_that_returns_gets_its_manual_columns_back(tmp_path):
    storage = LocalStorage(tmp_path)
    sheet = FakeSheet(
        [COLUMNS + ["adr", "sum"], line(unit(1), 100), line(unit(2), "2026-12-18", "=G3")]
    )
    publish(sheet, "t", COLUMNS, [unit(1)], storage)
    assert set(by_ref(sheet)) == {"Folio 1"}
    publish(sheet, "t", COLUMNS, [unit(1), unit(2)], storage)
    assert by_ref(sheet)["Folio 2"] == line(unit(2), "2026-12-18")  # the formula is not restored
    assert by_ref(sheet)["Folio 1"] == line(unit(1), 100)


def test_a_note_someone_erased_does_not_come_back(tmp_path):
    storage = LocalStorage(tmp_path)
    sheet = FakeSheet([COLUMNS + ["notes"], line(unit(1), "old"), line(unit(2), "keep")])
    publish(sheet, "t", COLUMNS, [unit(1), unit(2)], storage)
    sheet.write("t", {"G2": [[""]]})
    publish(sheet, "t", COLUMNS, [unit(1), unit(2)], storage)
    assert saved(tmp_path) == {"Folio 2": {"notes": "keep"}}


def test_columns_can_be_inserted_anywhere_and_go_unnamed(tmp_path):
    header = ["mine"] + COLUMNS
    sheet = FakeSheet([header, ["x", *line(unit(2)), "loose"], ["y", *line(unit(3))]])
    publish(sheet, "t", COLUMNS, [unit(1), unit(2)], LocalStorage(tmp_path))
    assert sheet.read("t") == [header, ["", *line(unit(1))], ["x", *line(unit(2)), "loose"]]
    assert saved(tmp_path)["Folio 2"] == {"mine": "x", "#H": "loose"}


def test_rows_added_by_hand_are_left_alone(tmp_path):
    by_hand = ["MIAMI", "9 MY LEAD", "", "555"]
    sheet = FakeSheet([COLUMNS, by_hand, line(unit(1)), line(unit(2))])
    publish(sheet, "t", COLUMNS, [unit(2, phone="222")], LocalStorage(tmp_path))
    assert sheet.read("t") == [COLUMNS, line(unit(2, phone="222")), by_hand]


@pytest.mark.parametrize(
    ("header", "rows"),
    [
        (["city", "building", "unit", "telefono", "ref", "vinclo_lead_key"], [unit(1)]),
        (COLUMNS + ["phone"], [unit(1)]),
        (COLUMNS, [unit(1), unit(1)]),
    ],
)
def test_refuses_without_touching_the_sheet(tmp_path, header, rows):
    sheet = FakeSheet([header, line(unit(1), "note")])
    with pytest.raises(GoogleError):
        publish(sheet, "t", COLUMNS, rows, LocalStorage(tmp_path))
    assert sheet.calls == []


def test_new_rows_go_between_existing_ones(tmp_path):
    # At an edge of the table they would fall outside its row colors and filter.
    sheet = FakeSheet([COLUMNS, line(unit(1)), line(unit(2))])
    inserted = []
    apply = sheet.batch_update
    sheet.batch_update = lambda requests: (inserted.extend(requests), apply(requests))
    publish(sheet, "t", COLUMNS, [unit(1), unit(2), unit(3)], LocalStorage(tmp_path))
    span = inserted[0]["insertDimension"]["range"]
    assert (span["startIndex"], span["endIndex"]) == (2, 3)
    assert sheet.read("t") == [COLUMNS, line(unit(1)), line(unit(2)), line(unit(3))]


def test_every_unit_can_change_at_once(tmp_path):
    sheet = FakeSheet([COLUMNS + ["notes"], line(unit(1), "a"), line(unit(2), "b")])
    publish(sheet, "t", COLUMNS, [unit(3), unit(4)], LocalStorage(tmp_path))
    assert sheet.read("t")[1:] == [line(unit(3)), line(unit(4))]
    publish(sheet, "t", COLUMNS, [unit(1), unit(2), unit(4)], LocalStorage(tmp_path))
    assert sheet.read("t")[1:] == [line(unit(1), "a"), line(unit(2), "b"), line(unit(4))]


def test_reports_an_edit_that_lands_in_the_middle(tmp_path):
    class Busy(FakeSheet):
        def batch_update(self, requests):
            super().batch_update(requests)
            self.values[1][6] = "someone else"

    sheet = Busy([COLUMNS + ["notes"], line(unit(1), "mine")])
    with pytest.raises(GoogleError, match="edited it meanwhile"):
        publish(sheet, "t", COLUMNS, [unit(1)], LocalStorage(tmp_path))
    assert saved(tmp_path) == {"Folio 1": {"notes": "mine"}}
