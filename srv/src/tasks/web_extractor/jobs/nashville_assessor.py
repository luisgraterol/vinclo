"""Davidson County assessor cards (bedrooms, baths) for the Nashville STR permit parcels.

The permit roll has no bath count and Metro's open parcel layers do not either; the assessor
publishes it only on each property's summary page. There is no bulk download, so this job looks
the parcels up one by one and slowly. Every run re-emits the cards of the previous run and only
asks the site for parcels it does not have yet, so the newest raw is always the full set.

Site: https://portal.padctn.org/OFS/WP/PropertySearch
"""

from __future__ import annotations

import html
import logging
import re
import time
from collections.abc import Iterator
from datetime import date, timedelta

from common.nashville import single_unit_parcels
from tasks.web_extractor.base import Item, JobContext
from tasks.web_extractor.registry import register

log = logging.getLogger(__name__)

SITE = "https://portal.padctn.org/OFS/WP"
PERMITS_JOB = "nashville-str-permits"
MAX_LOOKUPS = 2000  # per run: about an hour; the rest waits for the next run
PAUSE_SECONDS = 0.5
REFRESH_DAYS = 365
RETRY_MISS_DAYS = 30  # a parcel with no card (new construction) is asked for again
MAX_CONSECUTIVE_FAILURES = 5

_ACCOUNT = re.compile(r"OnSearchGridSelectAccount\((\d+)")
_CARDS = re.compile(r"Card \d+ of (\d+)")
_BUILDING_TYPE = re.compile(r"Card 1: ([^<]*)<")
_PARCEL = re.compile(r"parcelID=(\w+)")


def field_value(page: str, label: str) -> str:
    found = re.search(rf">{re.escape(label)}:</label>([^<]*)<", page)
    return html.unescape(found[1]).strip() if found else ""


def parse_card(page: str) -> dict[str, str]:
    cards, building, parcel = (p.search(page) for p in (_CARDS, _BUILDING_TYPE, _PARCEL))
    if not (cards and building and parcel) or "Number of Baths" not in page:
        raise RuntimeError("the assessor page does not have the expected fields")
    return {
        "page_parcel": parcel[1],
        "cards": cards[1],
        "building_type": html.unescape(building[1]).strip(),
        "bedrooms": field_value(page, "Number of Beds"),
        "bathrooms": field_value(page, "Number of Baths"),
        "half_bathrooms": field_value(page, "Number of Half Baths"),
    }


def is_fresh(record: dict, today: date) -> bool:
    days = REFRESH_DAYS if record["data"].get("account") else RETRY_MISS_DAYS
    return date.fromisoformat(record["data"]["fetched_on"]) > today - timedelta(days=days)


@register
class NashvilleAssessor:
    name = "nashville-assessor"
    description = "Davidson County assessor bedrooms and baths at STR permit parcels"

    def extract(self, ctx: JobContext) -> Iterator[Item]:
        today = ctx.run_date
        permits = [r["data"] for r in ctx.read_latest_raw(PERMITS_JOB)]
        wanted = single_unit_parcels(permits, today)
        known = {p: r for p, r in self._previous(ctx).items() if p in wanted}
        for record in known.values():  # a stale card is better than none if its refresh fails
            if is_fresh(record, today):
                yield Item(source_url=record["source_url"], data=record["data"])

        # Parcels never seen first, then the ones due for a refresh.
        due = sorted(
            (p for p in wanted if p not in known or not is_fresh(known[p], today)),
            key=lambda p: (p in known, p),
        )
        log.info("%d parcels, %d to look up", len(wanted), len(due))
        if len(due) > MAX_LOOKUPS:
            log.warning("looking up only %d of %d this run", MAX_LOOKUPS, len(due))

        fetched, failures, stopped = 0, 0, False
        for position, parcel in enumerate(due):
            if position < MAX_LOOKUPS and not stopped:
                try:
                    item = self._lookup(ctx, parcel, today)
                except Exception as exc:
                    log.warning("parcel %s failed: %s", parcel, exc)
                    failures += 1
                    stopped = failures >= MAX_CONSECUTIVE_FAILURES
                else:
                    fetched, failures = fetched + 1, 0
                    yield item
                    continue
            if parcel in known:
                old = known[parcel]
                yield Item(source_url=old["source_url"], data=old["data"])

        if stopped:
            message = f"stopped after {failures} failures in a row ({fetched} cards fetched)"
            if not fetched:
                raise RuntimeError(message)  # blocked or changed: fail so the alert goes out
            log.error("%s; the next run continues from here", message)

    @staticmethod
    def _previous(ctx: JobContext) -> dict[str, dict]:
        try:
            return {r["data"]["parcel"]: r for r in ctx.read_latest_raw(NashvilleAssessor.name)}
        except RuntimeError:  # first run: nothing stored yet
            return {}

    @staticmethod
    def _lookup(ctx: JobContext, parcel: str, today: date) -> Item:
        time.sleep(PAUSE_SECONDS)
        results = ctx.post(
            f"{SITE}/PropertySearch/QuickPropertySearchAsync?Length=14",
            form={
                "RealEstate": "true",
                "SelectedSearch": "3",  # Map & Parcel
                "StreetNumber": "",
                "AlterCriteria": "False",
                "SingleSearchCriteria": parcel,
            },
        )
        accounts = set(_ACCOUNT.findall(results.body().decode("utf-8", "replace")))
        data = {"parcel": parcel, "account": "", "fetched_on": today.isoformat()}
        if len(accounts) != 1:
            return Item(source_url=f"{SITE}/PropertySearch", data=data)
        [account] = accounts
        url = f"{SITE}/Summary/{account}"
        card = parse_card(ctx.get(url).body().decode("utf-8", "replace"))
        if card.pop("page_parcel") != parcel:
            raise RuntimeError(f"account {account} is a different parcel")
        return Item(source_url=url, data={**data, "account": account, **card})
