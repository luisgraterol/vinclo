"""Minimal Tracerfy client (batch skip trace + DNC scrub), standard library only.

Docs: https://tracerfy.com/skip-tracing-api-documentation/ . Cloudflare rejects urllib's default
User-Agent, so we always send our own.
"""

from __future__ import annotations

import csv
import io
import json
import logging
import time
import urllib.error
import urllib.request
import uuid

log = logging.getLogger(__name__)

BASE_URL = "https://tracerfy.com"
USER_AGENT = "vinclo-tasks/1.0"


class TracerfyError(RuntimeError):
    pass


def multipart(fields: dict[str, str]) -> tuple[bytes, str]:
    boundary = uuid.uuid4().hex
    parts = []
    for name, value in fields.items():
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'
        )
    body = "".join(parts) + f"--{boundary}--\r\n"
    return body.encode(), f"multipart/form-data; boundary={boundary}"


class TracerfyClient:
    def __init__(self, token: str, base_url: str = BASE_URL, poll_seconds: float = 21) -> None:
        self.token = token
        self.base_url = base_url.rstrip("/")
        self.poll_seconds = poll_seconds

    def _request(self, method: str, path: str, data: bytes | None = None, ctype: str | None = None):
        headers = {"Authorization": f"Bearer {self.token}", "User-Agent": USER_AGENT}
        if ctype:
            headers["Content-Type"] = ctype
        req = urllib.request.Request(
            self.base_url + path, data=data, method=method, headers=headers
        )
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                return resp.read()
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", "replace")[:300]
            raise TracerfyError(f"{method} {path} -> {exc.code}: {detail}") from exc

    def _json(
        self, method: str, path: str, fields: dict | None = None, as_json: bool = False
    ) -> dict:
        """`fields` go as multipart (trace) or, with `as_json`, as a JSON body (DNC endpoints)."""
        if fields is None:
            data, ctype = None, None
        elif as_json:
            data, ctype = json.dumps(fields).encode(), "application/json"
        else:
            data, ctype = multipart(fields)
        return json.loads(self._request(method, path, data, ctype))

    def download(self, url: str) -> str:
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=120) as resp:
            return resp.read().decode("utf-8-sig")

    def _wait(self, fetch, label: str, timeout: float) -> dict:
        deadline = time.monotonic() + timeout
        while True:
            status = fetch()
            if status and status.get("download_url") and not status.get("pending"):
                return status
            if time.monotonic() > deadline:
                raise TracerfyError(f"timeout waiting for {label}")
            time.sleep(self.poll_seconds)

    def _trace_status(self, queue_id: int) -> dict | None:
        queues = json.loads(self._request("GET", "/v1/api/queues/"))
        return next((q for q in queues if q.get("id") == queue_id), None)

    def trace(self, rows: list[dict[str, str]], timeout: float = 1800) -> tuple[int, list[dict]]:
        """Advanced batch trace (owner found from the address). `rows` need label/address/
        city/state. Returns (queue_id, result rows); misses come back with empty phones."""
        fields = {
            "json_data": json.dumps(rows),
            "address_column": "address",
            "city_column": "city",
            "state_column": "state",
            "zip_column": "zip",
            "label_column": "label",
            "trace_type": "advanced",
        }
        queue = self._json("POST", "/v1/api/trace/", fields)
        queue_id = queue["queue_id"]
        log.info("tracerfy queue %s: %s rows", queue_id, queue.get("rows_uploaded"))
        done = self._wait(lambda: self._trace_status(queue_id), f"queue {queue_id}", timeout)
        return queue_id, self._rows(self.download(done["download_url"]))

    @staticmethod
    def _rows(text: str) -> list[dict]:
        """CSV rows with headers like `mobile_1` (the real file says `Mobile-1`)."""
        reader = csv.DictReader(io.StringIO(text))
        return [{k.strip().lower().replace("-", "_"): v for k, v in row.items()} for row in reader]

    def dnc_scrub_queue(self, queue_id: int, timeout: float = 1800) -> list[dict]:
        """Scrub every phone of a finished trace; rows: phone, national_dnc, state_dnc,
        litigator, is_clean (Y/N)."""
        scrub = self._json(
            "POST", "/v2/api/dnc/scrub-from-queue/", {"queue_id": queue_id}, as_json=True
        )
        dnc_id = scrub["dnc_queue_id"]
        done = self._wait(
            lambda: self._json("GET", f"/v2/api/dnc/queue/{dnc_id}"), f"dnc queue {dnc_id}", timeout
        )
        return list(csv.DictReader(io.StringIO(self.download(done["download_url"]))))
