import base64

import pytest

from tasks.web_extractor.jobs import sunbiz_fl
from tasks.web_extractor.jobs.sunbiz_fl import RECORD_LENGTH, parse_record


def place(record: list[str], start: int, value: str) -> None:
    """Write `value` at 1-based position `start`."""
    for i, ch in enumerate(value):
        record[start - 1 + i] = ch


def make_record(name="SUN LLC", status="A", etype="FLAL", officer="DOE JOHN") -> str:
    record = [" "] * RECORD_LENGTH
    place(record, 13, name)  # corporation name
    place(record, 205, status)  # status
    place(record, 206, etype)  # filing type
    place(record, 669, "MGRM")  # officer 1 title
    place(record, 674, officer)  # officer 1 name
    place(record, 716, "1 MAIN ST")  # officer 1 address
    return "".join(record)


def test_parse_record_extracts_llc_and_officer():
    parsed = parse_record(make_record())
    assert parsed is not None
    assert parsed["name"] == "SUN LLC"
    assert parsed["entity_type"] == "FLAL"
    assert parsed["officers"][0]["name"] == "DOE JOHN"
    assert parsed["officers"][0]["address"] == "1 MAIN ST"


def test_parse_record_skips_inactive():
    assert parse_record(make_record(status="I")) is None


def test_parse_record_skips_non_llc():
    assert parse_record(make_record(etype="DOMP")) is None


def failing_fetch(monkeypatch, failures):
    """`fetch` that breaks `failures` times and then writes the file; returns the paths it got."""
    calls = []

    def fetch(path, dest):
        calls.append(dest)
        if len(calls) <= failures:
            raise OSError("There are insufficient resources to complete the request.")
        with open(dest, "wb") as fh:
            fh.write(b"zip")

    monkeypatch.setattr(sunbiz_fl, "fetch", fetch)
    monkeypatch.setattr(sunbiz_fl.time, "sleep", lambda _: None)
    return calls


def test_download_retries_and_cleans_up(monkeypatch):
    calls = failing_fetch(monkeypatch, 2)
    with sunbiz_fl.download("x") as path:
        assert path.read_bytes() == b"zip"
    assert len(calls) == 3 and not path.exists()


def test_download_gives_up_after_the_last_attempt(monkeypatch):
    calls = failing_fetch(monkeypatch, 99)
    with pytest.raises(OSError), sunbiz_fl.download("x"):
        pass
    assert len(calls) == sunbiz_fl.DOWNLOAD_ATTEMPTS


# One member with the records "SUN 0 LLC" to "SUN 2 LLC", compressed with Deflate64 like the
# state's file. Python cannot write that method, so the zip is stored here.
DEFLATE64_ZIP = base64.b64decode(
    "UEsDBBQAAAAJAAGTkl1521VvfwAAAOQQAAAMAAAAY29yZGF0YTAudHh07cHLDYQwDEDBOxI9vBI224EF5INsRyKk/1"
    "b2uNxyRsoM/LXufFDdeCeJKso8DmDpMvZ6cNbsDAVMitNuJrKAdeGhdSeguvFOElWUeRzA0mXs9eCs2RkKmBSn3Uxk"
    "AevCQ+vOF9WNd5KooszjAJYuY68HZ83OUMCkOO1mIgv4AVBLAQIUAxQAAAAJAAGTkl1521VvfwAAAOQQAAAMAAAAAA"
    "AAAAAAAACAAQAAAABjb3JkYXRhMC50eHRQSwUGAAAAAAEAAQA6AAAAqQAAAAAA"
)


def test_iter_records_reads_deflate64(tmp_path):
    path = tmp_path / "cor.zip"
    path.write_bytes(DEFLATE64_ZIP)
    expected = [make_record(name=f"SUN {i} LLC") for i in range(3)]
    assert list(sunbiz_fl.iter_records(path)) == expected


def test_iter_records_rejects_corrupt_data(tmp_path):
    path = tmp_path / "cor.zip"
    at = DEFLATE64_ZIP.index(b"cordata0.txt") + 20  # inside the compressed data
    path.write_bytes(DEFLATE64_ZIP[:at] + b"\xff\xff" + DEFLATE64_ZIP[at + 2 :])
    with pytest.raises(RuntimeError, match="unzip"):
        list(sunbiz_fl.iter_records(path))
