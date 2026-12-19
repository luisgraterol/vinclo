"""Google APIs from AWS without a stored key (Workload Identity Federation).

The ECS task role signs an AWS `GetCallerIdentity` request, Google's Security Token Service trades
it for a federated token, and that token impersonates a service account, which is the identity the
Sheet is shared with. The pool only accepts the task role named in its provider condition, so a
leaked token is short-lived and a stolen file does not exist.
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request

STS_URL = "https://sts.googleapis.com/v1/token"
IAM_URL = "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/{email}:generateAccessToken"
SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets"
USER_AGENT = "vinclo-tasks/1.0"


class GoogleError(RuntimeError):
    pass


def _post_json(url: str, body: dict, token: str | None = None) -> dict:
    headers = {"Content-Type": "application/json", "User-Agent": USER_AGENT}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, json.dumps(body).encode(), headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            return json.loads(resp.read())
    except urllib.error.HTTPError as exc:
        raise GoogleError(f"POST {url} -> {exc.code}: {exc.read().decode()[:300]}") from exc


def aws_subject_token(audience: str, region: str, credentials) -> str:
    """The signed GetCallerIdentity request Google verifies, URL-encoded as it expects."""
    from botocore.auth import SigV4Auth
    from botocore.awsrequest import AWSRequest

    host = f"sts.{region}.amazonaws.com"
    url = f"https://{host}?Action=GetCallerIdentity&Version=2011-06-15"
    request = AWSRequest(method="POST", url=url, headers={"x-goog-cloud-target-resource": audience})
    SigV4Auth(credentials, "sts", region).add_auth(request)
    headers = {k.lower(): v for k, v in request.headers.items()}
    headers["host"] = host
    ordered = [{"key": "Authorization", "value": request.headers["Authorization"]}]
    ordered += [{"key": k, "value": v} for k, v in headers.items() if k != "authorization"]
    return urllib.parse.quote(json.dumps({"url": url, "method": "POST", "headers": ordered}))


def sheets_token(audience: str, service_account: str) -> str:
    """Access token (Sheets scope) for `service_account`, from the task role's AWS identity."""
    import boto3

    session = boto3.Session()
    region = session.region_name or os.environ.get("AWS_REGION", "us-east-1")
    credentials = session.get_credentials().get_frozen_credentials()
    federated = _post_json(
        STS_URL,
        {
            "grantType": "urn:ietf:params:oauth:grant-type:token-exchange",
            "audience": audience,
            "scope": "https://www.googleapis.com/auth/cloud-platform",
            "requestedTokenType": "urn:ietf:params:oauth:token-type:access_token",
            "subjectTokenType": "urn:ietf:params:aws:token-type:aws4_request",
            "subjectToken": aws_subject_token(audience, region, credentials),
        },
    )["access_token"]
    return _post_json(IAM_URL.format(email=service_account), {"scope": [SHEETS_SCOPE]}, federated)[
        "accessToken"
    ]


class SheetsClient:
    BASE = "https://sheets.googleapis.com/v4/spreadsheets"

    def __init__(self, token: str, spreadsheet_id: str) -> None:
        self.token, self.id = token, spreadsheet_id

    def _call(self, method: str, path: str, body: dict | None = None) -> dict:
        headers = {"Authorization": f"Bearer {self.token}", "User-Agent": USER_AGENT}
        data = None
        if body is not None:
            data, headers["Content-Type"] = json.dumps(body).encode(), "application/json"
        req = urllib.request.Request(f"{self.BASE}/{self.id}{path}", data, headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                return json.loads(resp.read())
        except urllib.error.HTTPError as exc:
            raise GoogleError(
                f"{method} {path} -> {exc.code}: {exc.read().decode()[:300]}"
            ) from exc

    def read(self, tab: str) -> list[list]:
        """The tab's cells as typed: raw numbers and formulas, not their formatted text."""
        path = f"/values/{urllib.parse.quote(_quoted(tab))}?valueRenderOption=FORMULA"
        return self._call("GET", path).get("values", [])

    def write(self, tab: str, blocks: dict[str, list[list]], raw: bool = False) -> None:
        """Write each block of rows from its start cell ("B2"); a None cell is left as it is."""
        data = [{"range": f"{_quoted(tab)}!{at}", "values": rows} for at, rows in blocks.items()]
        option = "RAW" if raw else "USER_ENTERED"
        self._call("POST", "/values:batchUpdate", {"valueInputOption": option, "data": data})

    def tab_id(self, tab: str) -> int:
        sheets = self._call("GET", "?fields=sheets.properties(sheetId,title)")["sheets"]
        for sheet in sheets:
            if sheet["properties"]["title"] == tab:
                return sheet["properties"].get("sheetId", 0)
        raise GoogleError(f"the Sheet has no tab named {tab!r}")

    def batch_update(self, requests: list[dict]) -> None:
        """Apply structural changes; Google applies all of them or none."""
        self._call("POST", ":batchUpdate", {"requests": requests})


def _quoted(tab: str) -> str:
    return "'" + tab.replace("'", "''") + "'"
