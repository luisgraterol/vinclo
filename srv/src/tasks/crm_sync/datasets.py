"""What each dataset loads into the CRM, and which fields the sync may overwrite.

The CRM's configuration takes precedence: a dataset's CSV columns are already the CRM's internal
property names and option values (see `tasks/normalize/datasets/`). This file only says how to
merge a row into a record that may already hold work done by people.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass, field

from tasks.normalize.datasets.leads import owner_key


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
    # Identifiers to attach a row to an existing record that has no id property yet (loaded
    # by hand or by another tool), instead of creating a duplicate. Same function for CSV rows
    # and CRM records; None disables matching.
    match_ids: Callable[[dict], set[str]] | None = None
    # Records this sync created carry this marker (HubSpot sets it from the Service Key name).
    # On every other record (created by people or other tools) the sync writes only the id
    # property and the properties it owns (`new_properties`): it never changes, or even fills,
    # a field someone else manages.
    created_by: tuple[str, str] = ("hs_object_source_detail_1", "crm-sync")
    # On records the sync created, every other CSV column is filled only when empty, so names,
    # phones or tiers corrected by hand are never overwritten.
    # Exception: these properties always follow the file (even to empty) while nobody has started
    # working the record, i.e. its status is still `new_status`. Once a person changes the status,
    # they are theirs. For leads: the verified phone and the tier that depends on it.
    owned_while_new: frozenset[str] = frozenset()
    status_property: str = "hs_lead_status"
    new_status: str = "NEW"


_DIGITS = re.compile(r"\D+")
# Public record ids inside vinclo_property: "Folio 0232..." / "Permit 2021..." (and "Permiso",
# used by the first list loaded by hand).
_RECORD_REF = re.compile(r"\b(?:Folio|Permit|Permiso)\s+(\d{6,})", re.IGNORECASE)


def phone_key(value: str | None) -> str:
    """Last 10 digits, so +1 (305) 555-1234 and 3055551234 compare equal."""
    digits = _DIGITS.sub("", value or "")
    return digits[-10:] if len(digits) >= 10 else ""


def lead_match_ids(props: dict) -> set[str]:
    """Phone, county folio / permit number, and owner name per market."""
    ids = {f"phone:{p}" for p in (phone_key(props.get(k)) for k in ("phone", "mobilephone")) if p}
    ids |= {f"record:{n}" for n in _RECORD_REF.findall(props.get("vinclo_property") or "")}
    market = props.get("vinclo_market") or ""
    if market and props.get("contact_source") == "cold_list":
        names = [props.get("vinclo_owner_of_record") or ""]
        names += (props.get("company") or "").split(" | ")
        names.append(" ".join(filter(None, [props.get("firstname"), props.get("lastname")])))
        ids |= {f"name:{market}:{owner_key(n)}" for n in names if n.strip()}
    return ids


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
    owned_while_new=frozenset({"phone", "vinclo_tier"}),
    # "On list"; the owner (Rafael) comes from HUBSPOT_DEFAULT_OWNER_ID at run time.
    create_defaults={"hs_lead_status": "NEW"},
    match_ids=lead_match_ids,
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


def owned_properties(spec: DatasetSpec) -> frozenset[str]:
    """Properties the sync owns: its id and the properties it created."""
    return frozenset({spec.id_property} | {d["name"] for d in spec.new_properties})
