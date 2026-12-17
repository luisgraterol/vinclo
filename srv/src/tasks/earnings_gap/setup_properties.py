"""Create the custom HubSpot contact properties the earnings-gap task writes.

Not part of the Lambda zip. Usage:
    HUBSPOT_TOKEN=... python -m tasks.earnings_gap.setup_properties          # dry run
    HUBSPOT_TOKEN=... python -m tasks.earnings_gap.setup_properties --apply
"""

from __future__ import annotations

import argparse
import os
import sys

from .hubspot import HubSpotClient

GROUP = "contactinformation"
PROPERTIES = [
    ("vinclo_airbnb_listing_url", "Airbnb listing URL", "string", "text"),
    ("vinclo_airbnb_listing_id", "Airbnb listing ID", "string", "text"),
    ("vinclo_earnings_gap_requested_at", "Earnings Gap requested at", "datetime", "date"),
    ("vinclo_contact_consent_at", "Contact consent at", "datetime", "date"),
    ("vinclo_contact_consent_version", "Contact consent version", "string", "text"),
    ("vinclo_contact_preference", "Contact preference", "enumeration", "select"),
]

PREFERENCE_OPTIONS = [
    {"label": "WhatsApp", "value": "whatsapp", "displayOrder": 0, "hidden": False},
    {"label": "Text", "value": "sms", "displayOrder": 1, "hidden": False},
    {"label": "Call", "value": "call", "displayOrder": 2, "hidden": False},
]


def run(client: HubSpotClient, apply: bool) -> list[str]:
    actions = []
    for name, label, type_, field in PROPERTIES:
        status, _ = client.request("GET", f"/crm/v3/properties/contacts/{name}")
        if status != 404:
            actions.append(f"exists  {name}")
        elif apply:
            body = {
                "name": name,
                "label": label,
                "type": type_,
                "fieldType": field,
                "groupName": GROUP,
            }
            if type_ == "enumeration":
                body["options"] = PREFERENCE_OPTIONS
            client.request("POST", "/crm/v3/properties/contacts", body)
            actions.append(f"created {name}")
        else:
            actions.append(f"would create {name}")
    return actions


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Create HubSpot custom properties (dry run by default)"
    )
    parser.add_argument("--apply", action="store_true", help="create the missing properties")
    args = parser.parse_args(argv)
    token = os.environ.get("HUBSPOT_TOKEN")
    if not token:
        print("HUBSPOT_TOKEN is required", file=sys.stderr)
        return 2
    for line in run(HubSpotClient(token), args.apply):
        print(line)
    return 0


if __name__ == "__main__":
    sys.exit(main())
