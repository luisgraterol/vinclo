"""Lambda entry point: Step Functions passes the website payload as the event."""

from __future__ import annotations

import json
import logging
import os
import urllib.error
import urllib.parse
import urllib.request

from .hubspot import HubSpotClient, HubSpotRetryable, process

log = logging.getLogger()
log.setLevel(logging.INFO)

_token_cache: str | None = None


def _load_token() -> str:
    """HUBSPOT_TOKEN env override, else the SSM parameter via the Lambda extension."""
    global _token_cache
    if _token_cache:
        return _token_cache
    token = os.environ.get("HUBSPOT_TOKEN")
    if not token:
        name = os.environ["HUBSPOT_TOKEN_PARAMETER"]
        query = urllib.parse.urlencode({"name": name, "withDecryption": "true"})
        req = urllib.request.Request(
            f"http://localhost:2773/systemsmanager/parameters/get?{query}",
            headers={"X-Aws-Parameters-Secrets-Token": os.environ.get("AWS_SESSION_TOKEN", "")},
        )
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:  # noqa: S310
                token = json.loads(resp.read())["Parameter"]["Value"]
        except (urllib.error.URLError, OSError) as e:
            raise HubSpotRetryable(f"token fetch failed: {type(e).__name__}") from e
    _token_cache = token.strip()
    return _token_cache


def handler(event, context):
    config = {
        "owner_id": os.environ.get("HUBSPOT_OWNER_ID") or None,
        "portal_id": os.environ.get("HUBSPOT_PORTAL_ID") or None,
        "lead_status": os.environ.get("HUBSPOT_ENGAGED_LEAD_STATUS") or None,
    }
    return process(HubSpotClient(_load_token()), event, config)
