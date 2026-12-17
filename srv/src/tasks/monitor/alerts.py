"""Turn AWS alert messages (delivered through the SNS alerts topic) into admin alerts.

Pure functions only: no AWS calls, so they are easy to test.
"""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime
from typing import Any
from urllib.parse import quote

CRITICAL = "critical"
WARNING = "warning"
INFO = "info"


def _enc(value: str) -> str:
    """Encode a value the way CloudWatch console URLs do ('%' becomes '$25')."""
    return quote(value, safe="").replace("%", "$25")


def logs_url(region: str, log_group: str, stream: str | None = None) -> str:
    """Console link to a log group, or to one exact log stream when `stream` is given."""
    url = (
        f"https://{region}.console.aws.amazon.com/cloudwatch/home?region={region}"
        f"#logsV2:log-groups/log-group/{_enc(log_group)}"
    )
    if stream:
        url += f"/log-events/{_enc(stream)}"
    return url


def execution_url(region: str, execution_arn: str) -> str:
    return (
        f"https://{region}.console.aws.amazon.com/states/home?region={region}"
        f"#/v2/executions/details/{execution_arn}"
    )


def alarm_url(region: str, alarm_name: str) -> str:
    return (
        f"https://{region}.console.aws.amazon.com/cloudwatch/home?region={region}"
        f"#alarmsV2:alarm/{quote(alarm_name, safe='')}"
    )


def _iso(value: str | None) -> str:
    """Normalize an AWS timestamp to UTC ISO 8601; fall back to now."""
    if value:
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=UTC)
            return parsed.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
        except ValueError:
            pass
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _alert(
    *,
    alert_id: str,
    ts: str,
    kind: str,
    severity: str,
    title: str,
    detail: str,
    links: list[dict[str, str]],
) -> dict[str, Any]:
    return {
        "id": alert_id,
        "ts": ts,
        "kind": kind,
        "severity": severity,
        "title": title[:200],
        "detail": detail[:500],
        "links": links,
    }


def _ecs_task_failed(event: dict, region: str, log_group: str) -> dict:
    d = event.get("detail", {})
    task_id = d.get("taskArn", "").rsplit("/", 1)[-1]
    family = d.get("taskDefinitionArn", "task").rsplit("/", 1)[-1].split(":")[0]
    containers = d.get("containers") or []
    # awslogs names the stream "<stream prefix>/<container name>/<task id>", and the prefix is the family.
    container = next((c.get("name") for c in containers if c.get("name")), "main")
    stream = f"{family}/{container}/{task_id}"
    failing = next((c for c in containers if c.get("exitCode") not in (0, None)), None)
    parts = []
    if failing:
        parts.append(f"exit code {failing['exitCode']}")
    if d.get("stopCode") == "TaskFailedToStart":
        parts.append("task failed to start")
    if d.get("stoppedReason"):
        parts.append(d["stoppedReason"])
    overrides = (d.get("overrides") or {}).get("containerOverrides") or []
    command = next((o.get("command") for o in overrides if o.get("command")), None)
    if command:
        parts.append("command: " + " ".join(command))
    return _alert(
        alert_id=event.get("id") or task_id,
        ts=_iso(d.get("stoppedAt") or event.get("time")),
        kind="ecs_task",
        severity=CRITICAL,
        title=f"{family} task failed",
        detail=" · ".join(parts),
        links=[{"label": "CloudWatch logs", "url": logs_url(region, log_group, stream)}],
    )


def _pipeline_failed(event: dict, region: str) -> dict:
    d = event.get("detail", {})
    machine = d.get("stateMachineArn", "").rsplit(":", 1)[-1] or "pipeline"
    status = d.get("status", "FAILED")
    parts = [p for p in (d.get("error"), d.get("cause")) if p]
    return _alert(
        alert_id=event.get("id") or d.get("executionArn", ""),
        ts=_iso(event.get("time")),
        kind="pipeline",
        severity=CRITICAL,
        title=f"{machine} ended as {status}",
        detail=" · ".join(parts),
        links=[{"label": "Step Functions", "url": execution_url(region, d["executionArn"])}]
        if d.get("executionArn")
        else [],
    )


def _alarm(msg: dict, region: str) -> dict | None:
    if msg.get("NewStateValue") != "ALARM":
        return None  # OK and INSUFFICIENT_DATA are not alerts
    name = msg.get("AlarmName", "")
    kind = "earnings_gap" if name.startswith("vinclo-earnings-gap") else "other"
    ts = _iso(msg.get("StateChangeTime"))
    return _alert(
        alert_id=hashlib.sha256(f"{name}|{ts}".encode()).hexdigest()[:16],
        ts=ts,
        kind=kind,
        severity=CRITICAL,
        title=msg.get("AlarmDescription") or f"Alarm {name}",
        detail=msg.get("NewStateReason", ""),
        links=[{"label": "CloudWatch alarm", "url": alarm_url(region, name)}],
    )


def lead_alert(event: dict) -> dict:
    """Alert for a lead that submitted their listing on /earnings-gap (direct invoke)."""
    listing = event.get("listing") or {}
    name = (event.get("name") or "").strip()
    who = name or "A lead"
    if listing.get("kind") == "name":
        title = f"{who} shared a listing name"
    else:
        title = f"{who} shared their Airbnb listing"
    detail = [event.get("address") or "", "" if listing.get("url") else listing.get("input", "")]
    links = []
    if listing.get("url"):
        links.append({"label": "Airbnb", "url": listing["url"]})
    contact_url = (event.get("hubspot") or {}).get("result", {}).get("contactUrl")
    if contact_url:
        links.append({"label": "HubSpot", "url": contact_url})
    return _alert(
        alert_id=event["requestId"],
        ts=_iso(event.get("submittedAt")),
        kind="lead",
        severity=INFO,
        title=title,
        detail=" · ".join(d for d in detail if d),
        links=links,
    )


def parse_message(raw: str, region: str, log_group: str) -> dict | None:
    """Build an alert from one SNS message body, or None when it is not an alert."""
    try:
        msg = json.loads(raw)
    except (TypeError, ValueError):
        msg = None
    if not isinstance(msg, dict):
        return _unknown(str(raw))
    source, detail_type = msg.get("source"), msg.get("detail-type")
    if source == "aws.ecs" and detail_type == "ECS Task State Change":
        return _ecs_task_failed(msg, region, log_group)
    if source == "aws.states" and detail_type == "Step Functions Execution Status Change":
        return _pipeline_failed(msg, region)
    if "AlarmName" in msg:
        return _alarm(msg, region)
    return _unknown(raw)


def _unknown(raw: str) -> dict:
    return _alert(
        alert_id=hashlib.sha256(raw.encode()).hexdigest()[:16],
        ts=_iso(None),
        kind="other",
        severity=WARNING,
        title="Unrecognized alert",
        detail=raw,
        links=[],
    )
