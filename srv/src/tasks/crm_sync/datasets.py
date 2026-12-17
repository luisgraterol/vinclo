"""What each dataset loads into the CRM, and which fields the sync may overwrite.

The CRM's configuration takes precedence: a dataset's CSV columns are already the CRM's internal
property names and option values (see `tasks/normalize/datasets/`). This file only says how to
merge a row into a record that may already hold work done by people.
"""

from __future__ import annotations

from dataclasses import dataclass, field


@dataclass(frozen=True)
class DatasetSpec:
    object_type: str
    # Unique-value property that identifies a row's record across runs.
    id_property: str
    # Facts from the public sources: overwritten on every run.
    always: frozenset[str]
    # Set only when the sync creates the record (never on an existing one).
    create_defaults: dict[str, str] = field(default_factory=dict)
    # Properties the sync may create when missing (only with --create-missing-properties).
    # Existing properties are never changed.
    new_properties: tuple[dict, ...] = ()
    # Attach a row to an existing record without the id property when the phone matches.
    match_by_phone: bool = False
    # Every other CSV column is written on create, or filled only when empty on an existing
    # record, so names, phones or tiers corrected by hand are never overwritten.


LEADS = DatasetSpec(
    object_type="contacts",
    id_property="vinclo_lead_key",
    always=frozenset(
        {
            "vinclo_market",
            "vinclo_property",
            "vinclo_units_owned",
            "vinclo_lives_far",
            "vinclo_licence_signal",
            "vinclo_ownership_check",
            "vinclo_source_urls",
            "vinclo_owner_of_record",
            "vinclo_last_seen",
        }
    ),
    # "On list"; the owner (Rafael) comes from HUBSPOT_DEFAULT_OWNER_ID at run time.
    create_defaults={"hs_lead_status": "NEW"},
    match_by_phone=True,
    new_properties=(
        {
            "name": "vinclo_lead_key",
            "label": "Lead key",
            "description": "Stable id of an owner on the lead list. Set by crm-sync.",
            "type": "string",
            "fieldType": "text",
            "hasUniqueValue": True,
        },
        {
            "name": "vinclo_lives_far",
            "label": "Lives far",
            "description": "Mailing address in another city than the property.",
            "type": "bool",
            "fieldType": "booleancheckbox",
            "options": [
                {"label": "Yes", "value": "true", "displayOrder": 0},
                {"label": "No", "value": "false", "displayOrder": 1},
            ],
        },
        {
            "name": "vinclo_source_urls",
            "label": "Source URLs",
            "description": "Public records this lead comes from.",
            "type": "string",
            "fieldType": "textarea",
        },
        {
            "name": "vinclo_owner_of_record",
            "label": "Owner of record",
            "description": "Owner name as written in the public record.",
            "type": "string",
            "fieldType": "text",
        },
        {
            "name": "vinclo_last_seen",
            "label": "Last seen on lead list",
            "description": "Date of the newest lead list that included this owner.",
            "type": "date",
            "fieldType": "date",
        },
    ),
)

DATASETS: dict[str, DatasetSpec] = {"leads": LEADS}
