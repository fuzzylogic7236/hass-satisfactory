"""On-demand FRM inventories. Keep one normalized snapshot per loaded save."""

import asyncio
from time import monotonic

from .api import APIError
from .health import on_demand
from .metrics import ident, key, number

SOURCES = {
    "containers": "getStorageInv",
    "depot": "getCloudInv",
    "buffers": "getFluidBuffer",
}


def _location(row):
    loc = row.get("location")
    if isinstance(loc, list) and len(loc) >= 3:
        loc = dict(zip("xyz", loc[:3], strict=True))
    if isinstance(loc, dict):
        xyz = [number(loc.get(k, loc.get(k.upper()))) for k in "xyz"]
        if None not in xyz:
            return xyz
    return None


def _item(row):
    return {
        "id": key(row),
        "name": str(row.get("Name") or key(row)),
        "amount": number(row.get("Amount")),
        "stack": number(row.get("MaxAmount")),
    }


def _accumulate(items, entry):
    """Merge repeated stacks and preserve unknown amounts in partial readings."""
    total = items.setdefault(entry["id"], {**entry, "amount": 0})
    if entry["amount"] is None or total["amount"] is None:
        total["amount"] = None
    else:
        total["amount"] += entry["amount"]
    return total


def _containers(rows):
    containers, stock = [], {}
    for row in rows:
        if not ident(row) or not isinstance(row.get("Inventory"), list):
            raise ValueError("Missing container inventory")
        items = {}
        for item in row["Inventory"]:
            if not isinstance(item, dict) or not key(item):
                raise ValueError("Missing item")
            _accumulate(items, _item(item))
        for entry in items.values():
            total = _accumulate(stock, entry)
            total["locations"] = total.get("locations", 0) + 1
        containers.append(
            {
                "id": ident(row),
                "name": str(row.get("Name") or "Storage container"),
                "location": _location(row),
                "items": list(items.values()),
                "amount": number(row.get("SlotsUsed")),
                "capacity": number(row.get("Slots")),
            }
        )
    return containers, list(stock.values())


def _buffers(rows):
    return [
        {
            "id": ident(row),
            "name": str(row.get("Fluid") or "Unassigned"),
            "fluid": str(row.get("FluidClassName") or row.get("Fluid") or ""),
            "building": str(row.get("Name") or "Fluid buffer"),
            "location": _location(row),
            "amount": number(row.get("Content")),
            "capacity": number(row.get("Capacity")),
            "inflow": number(row.get("FlowFill")),
            "outflow": number(row.get("FlowDrain")),
            "flow_limit": number(row.get("FlowLimit")),
        }
        for row in rows
    ]


def _rates(current, previous, elapsed):
    """Minutes remaining at the recent observed rate. Never assume a missing item is empty."""
    same_containers = {r["id"] for r in current["containers"]} == {
        r["id"] for r in previous["containers"]
    }
    for source in ("stock", "depot", "buffers"):
        if source == "stock" and not same_containers:
            continue
        old = {r["id"]: r for r in previous[source]}
        for row in current[source]:
            before = old.get(row["id"])
            if not before or before.get("fluid") != row.get("fluid"):
                continue
            if before["amount"] is None or row["amount"] is None:
                continue
            rate = (row["amount"] - before["amount"]) * 60 / elapsed
            row["rate"] = rate
            if rate < -1e-6 and row["amount"] > 0:
                # Exponential average over this run of falling readings. A refill
                # or flat interval ends the run, so it cannot skew a future ETA.
                prior = before.get("smoothed_rate", rate)
                smooth = (rate + prior) / 2
                row["smoothed_rate"] = smooth
                row["rate_samples"] = before.get("rate_samples", 0) + 1
                row["minutes"] = row["amount"] / -smooth


def inventory_snapshot(data, previous=None, elapsed=None, paused=False):
    """Normalize only fields used in the card. A failed source is distinct from an empty one."""
    result = {"unavailable": [], "paused": paused, "stock": []}
    for source in SOURCES:
        rows = data.get(source)
        result[source] = []
        try:
            if rows is None:
                raise ValueError("Source unavailable")
            if source == "containers":
                entries, stock = _containers(rows)
            elif source == "depot":
                entries = [
                    {**_item(r), "capacity": number(r.get("Limit"))} for r in rows
                ]
            else:
                entries = _buffers(rows)
            if any(not r["id"] for r in entries) or len(
                {r["id"] for r in entries}
            ) != len(entries):
                raise ValueError("Invalid identities")
            result[source] = entries
            if source == "containers":
                result["stock"] = stock
        except ValueError:
            result["unavailable"].append(source)
    if previous and elapsed and elapsed > 0 and not paused and not previous["paused"]:
        _rates(result, previous, elapsed)
    return result


async def get_storage(hub):
    """Coalesce simultaneous viewers, including failed reads, without background polling."""
    generation = hub.generation
    epoch = hub.sample_epoch
    paused = not hub.sampling
    interval = hub.interval("factory_interval")

    async def read(endpoint):
        try:
            return await on_demand(hub, endpoint, interval)
        except APIError:
            return None

    def check_save():
        if hub.closed or generation != hub.generation or not hub.save:
            raise APIError("Save changed")
        if epoch != hub.sample_epoch:
            raise APIError("Session state changed")

    async with hub.locks.setdefault("storage", asyncio.Lock()):
        check_save()
        stamp, previous = hub.cache.get("storage", (0, None))
        if (
            previous is not None
            and paused == previous["paused"]
            and monotonic() - stamp < interval
        ):
            return previous
        rows = await asyncio.gather(*(read(endpoint) for endpoint in SOURCES.values()))
        check_save()
        now = monotonic()
        result = await hub.hass.async_add_executor_job(
            inventory_snapshot,
            dict(zip(SOURCES, rows, strict=True)),
            previous if now - stamp <= 3 * interval else None,
            now - stamp,
            paused,
        )
        check_save()
        hub.cache["storage"] = (now, result)
        return result
