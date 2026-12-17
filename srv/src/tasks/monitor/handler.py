"""Lambda entry points of the admin Monitor.

ingest:   SNS alerts topic -> one DynamoDB item per alert.
escalate: every 15 minutes, email a reminder for critical alerts open for over an hour.
"""

from __future__ import annotations

import logging
import os
import time
from datetime import UTC, datetime, timedelta

import boto3
from botocore.exceptions import ClientError

from .alerts import CRITICAL, lead_alert, parse_message

log = logging.getLogger()
log.setLevel(logging.INFO)

PARTITION = "ALERT"
TTL_DAYS = 90
ESCALATE_AFTER = timedelta(hours=1)
LOOKBACK = timedelta(days=7)


def _table():
    return boto3.resource("dynamodb").Table(os.environ["TABLE_NAME"])


def item_from_alert(alert: dict) -> dict:
    return {
        "pk": PARTITION,
        "sk": f"{alert['ts']}#{alert['id']}",
        **alert,
        "status": "open",
        "expires_at": int(time.time()) + TTL_DAYS * 86400,
    }


def _alerts_from_event(event: dict) -> list[dict]:
    if event.get("type") == "new_listing":  # invoked directly by the Earnings Gap intake
        return [lead_alert(event)]
    found = (
        parse_message(r["Sns"]["Message"], os.environ["REGION"], os.environ["ECS_LOG_GROUP"])
        for r in event.get("Records", [])
    )
    return [a for a in found if a is not None]


def ingest(event, context):
    table = _table()
    stored = 0
    for alert in _alerts_from_event(event):
        try:
            # The key is derived from the event, so a retry does not create a duplicate.
            table.put_item(
                Item=item_from_alert(alert), ConditionExpression="attribute_not_exists(pk)"
            )
            stored += 1
        except ClientError as e:
            if e.response["Error"]["Code"] != "ConditionalCheckFailedException":
                raise
    log.info("stored %d alert(s)", stored)
    return {"stored": stored}


def due_for_escalation(items: list[dict], now: datetime) -> list[dict]:
    cutoff = (now - ESCALATE_AFTER).strftime("%Y-%m-%dT%H:%M:%SZ")
    return [
        i
        for i in items
        if i.get("status") == "open"
        and i.get("severity") == CRITICAL
        and not i.get("escalated_at")
        and i["ts"] <= cutoff
    ]


def build_email(items: list[dict], admin_url: str) -> tuple[str, str]:
    subject = f"[Vinclo Ops] {len(items)} critical alert(s) open for over 1 hour"
    lines = []
    for i in items:
        lines.append(f"- {i['title']} ({i['ts']})")
        if i.get("detail"):
            lines.append(f"  {i['detail']}")
        for link in i.get("links", []):
            lines.append(f"  {link['label']}: {link['url']}")
    if admin_url:
        lines += ["", f"Open the admin: {admin_url}"]
    return subject, "\n".join(lines)


def escalate(event, context):
    now = datetime.now(UTC)
    start = (now - LOOKBACK).strftime("%Y-%m-%dT%H:%M:%SZ")
    end = (now - ESCALATE_AFTER).strftime("%Y-%m-%dT%H:%M:%SZ")
    table = _table()
    resp = table.query(
        KeyConditionExpression="pk = :pk AND sk BETWEEN :a AND :b",
        ExpressionAttributeValues={":pk": PARTITION, ":a": start, ":b": end + "~"},
    )
    due = due_for_escalation(resp["Items"], now)
    if not due:
        return {"escalated": 0}
    subject, body = build_email(due, os.environ.get("ADMIN_URL", ""))
    boto3.client("sesv2").send_email(
        FromEmailAddress=os.environ["FROM_ADDRESS"],
        Destination={"ToAddresses": [os.environ["ESCALATION_EMAIL"]]},
        Content={"Simple": {"Subject": {"Data": subject}, "Body": {"Text": {"Data": body}}}},
    )
    for i in due:
        table.update_item(
            Key={"pk": i["pk"], "sk": i["sk"]},
            UpdateExpression="SET escalated_at = :t",
            ExpressionAttributeValues={":t": now.strftime("%Y-%m-%dT%H:%M:%SZ")},
        )
    log.info("escalated %d alert(s)", len(due))
    return {"escalated": len(due)}
