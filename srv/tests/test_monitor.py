import json
from datetime import UTC, datetime

from tasks.monitor import handler
from tasks.monitor.alerts import lead_alert, parse_message

REGION, LOG_GROUP = "us-east-1", "/ecs/vinclo-cluster"

ECS_EVENT = {
    "id": "evt-1",
    "source": "aws.ecs",
    "detail-type": "ECS Task State Change",
    "time": "2026-12-15T11:41:00Z",
    "detail": {
        "taskArn": "arn:aws:ecs:us-east-1:1:task/vinclo-cluster/abc123",
        "taskDefinitionArn": "arn:aws:ecs:us-east-1:1:task-definition/phone-enrich:7",
        "stoppedAt": "2026-12-15T11:41:05.000Z",
        "containers": [{"name": "main", "exitCode": 1}],
        "overrides": {"containerOverrides": [{"command": ["phone-enrich", "--dataset", "leads"]}]},
    },
}


def parse(msg):
    return parse_message(json.dumps(msg), REGION, LOG_GROUP)


def test_ecs_task_failed():
    a = parse(ECS_EVENT)
    assert a["kind"] == "ecs_task" and a["severity"] == "critical"
    assert a["title"] == "phone-enrich task failed"
    assert "exit code 1" in a["detail"] and "phone-enrich --dataset leads" in a["detail"]
    assert a["ts"] == "2026-12-15T11:41:05Z"
    url = a["links"][0]["url"]
    # Exact stream "<family>/<container>/<task id>": never another task's logs.
    group = "log-group/$252Fecs$252Fvinclo-cluster"
    assert url.endswith(f"{group}/log-events/phone-enrich$252Fmain$252Fabc123")


def test_task_failed_to_start_has_no_exit_code():
    ev = json.loads(json.dumps(ECS_EVENT))
    ev["detail"].update(containers=[{"name": "x"}], stopCode="TaskFailedToStart")
    assert "task failed to start" in parse(ev)["detail"]


def test_pipeline_failed():
    arn = "arn:aws:states:us-east-1:1:execution:vinclo-weekly:run-1"
    a = parse(
        {
            "id": "evt-2",
            "source": "aws.states",
            "detail-type": "Step Functions Execution Status Change",
            "time": "2026-12-15T12:42:00Z",
            "detail": {
                "executionArn": arn,
                "stateMachineArn": "arn:aws:states:us-east-1:1:stateMachine:vinclo-weekly",
                "status": "FAILED",
                "error": "States.TaskFailed",
            },
        }
    )
    assert a["kind"] == "pipeline" and a["title"] == "vinclo-weekly ended as FAILED"
    assert a["links"][0]["url"].endswith(f"#/v2/executions/details/{arn}")


def test_alarm_only_on_alarm_state():
    base = {
        "AlarmName": "vinclo-earnings-gap-intake-failed",
        "AlarmDescription": "Failed executions",
        "StateChangeTime": "2026-12-12T23:03:00.000+0000",
    }
    a = parse({**base, "NewStateValue": "ALARM"})
    assert a["kind"] == "earnings_gap" and a["ts"] == "2026-12-12T23:03:00Z"
    assert a["links"][0]["url"].endswith("alarm/vinclo-earnings-gap-intake-failed")
    assert parse({**base, "NewStateValue": "OK"}) is None


def test_unknown_message_is_kept():
    a = parse_message("hello", REGION, LOG_GROUP)
    assert a["kind"] == "other" and a["detail"] == "hello"


def test_item_key_is_stable_for_dedup():
    a = parse(ECS_EVENT)
    assert (
        handler.item_from_alert(a)["sk"]
        == handler.item_from_alert(a)["sk"]
        == ("2026-12-15T11:41:05Z#evt-1")
    )


def test_due_for_escalation():
    now = datetime(2026, 12, 15, 13, 0, tzinfo=UTC)

    def item(ts, **kw):
        return {"ts": ts, "status": "open", "severity": "critical", **kw}

    items = [
        item("2026-12-15T11:30:00Z"),
        item("2026-12-15T12:30:00Z"),  # too recent
        item("2026-12-15T11:00:00Z", escalated_at="x"),
        item("2026-12-15T11:00:00Z", status="acknowledged"),
        item("2026-12-15T11:00:00Z", severity="info"),
    ]
    assert handler.due_for_escalation(items, now) == [items[0]]


def test_email_lists_links():
    subject, body = handler.build_email(
        [{"title": "T", "ts": "t", "detail": "d", "links": [{"label": "L", "url": "u"}]}],
        "https://x",
    )
    assert "1 critical" in subject and "L: u" in body and "https://x" in body


LEAD = {
    "type": "new_listing",
    "requestId": "req-1",
    "submittedAt": "2026-12-17T14:14:00.000Z",
    "name": "Maria Gomez",
    "phone": "+13055550100",
    "address": "123 Ocean Dr, Miami FL",
    "listing": {"kind": "rooms", "url": "https://www.airbnb.com/rooms/4821", "input": "x"},
    "hubspot": {"result": {"contactUrl": "https://app.hubspot.com/contacts/1/record/0-1/9"}},
}


def test_lead_alert_has_name_address_and_both_links():
    a = lead_alert(LEAD)
    assert a["kind"] == "lead" and a["severity"] == "info"
    assert a["title"] == "Maria Gomez shared their Airbnb listing"
    assert a["detail"] == "123 Ocean Dr, Miami FL"
    assert [link["label"] for link in a["links"]] == ["Airbnb", "HubSpot"]
    assert a["id"] == "req-1" and a["ts"] == "2026-12-17T14:14:00Z"
    assert "phone" not in json.dumps(a) and "3055550100" not in json.dumps(a)


def test_lead_alert_without_name_url_or_hubspot():
    a = lead_alert(
        {
            **LEAD,
            "name": None,
            "address": None,
            "hubspot": None,
            "listing": {"kind": "name", "url": None, "input": "Sunny Loft"},
        }
    )
    assert a["title"] == "A lead shared a listing name"
    assert a["detail"] == "Sunny Loft" and a["links"] == []
