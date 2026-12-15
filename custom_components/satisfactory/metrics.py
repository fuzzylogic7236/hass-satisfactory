"""Turn FRM snapshots into deterministic measurements, without Home Assistant I/O."""

from collections import defaultdict
from dataclasses import dataclass, field
from math import isfinite

from .const import FACTORY


def metric_unique_id(entry_id, save, source, group, metric, platform):
    """Keep native IDs stable and scope FRM entities to their save."""
    if source == "server":
        return f"{entry_id}_server_{metric}"
    return f"{entry_id}:{save}:{source}:{group}:{metric}:{platform}"


def metric_identity(entry_id, uid):
    """Recover the policy key even for unloaded saves and pre-migration IDs."""
    if uid == f"{entry_id}_map":
        return "map", "map", "map"
    if uid == f"{entry_id}_factory":
        return "getFactory", "summary", "count"
    if uid.startswith(f"{entry_id}_server_"):
        return "server", "native", uid.removeprefix(f"{entry_id}_server_")
    if not uid.startswith(f"{entry_id}:"):
        return None
    try:
        # FRM actor IDs and recipe groups can themselves contain colons.
        _, _, source, tail = uid.split(":", 3)
        group, metric, platform = tail.rsplit(":", 2)
    except ValueError:
        return None
    if not (group and metric and platform):
        return None
    return source, group, metric


def number(value, fallback=None):
    try:
        value = float(value)
    except (TypeError, ValueError):
        return fallback
    return value if isfinite(value) else fallback


def duration(value):
    if isinstance(value, str) and value.count(":") == 2:
        try:
            hours, minutes, seconds = map(float, value.split(":"))
            return number(hours * 3600 + minutes * 60 + seconds)
        except ValueError:
            return None
    return number(value)


def objects(rows):
    return (
        [r for r in rows or [] if isinstance(r, dict)] if isinstance(rows, list) else []
    )


def key(row):
    return str(row.get("ClassName") or row.get("Name") or "")


def ident(row):
    value = row.get("ID")
    return str(value) if value is not None and value != "" else None


@dataclass(slots=True)
class Reading:
    name: str
    value: object
    unit: str | None = None
    platform: str = "sensor"
    attrs: dict = field(default_factory=dict)
    # Optional control endpoint and the exact target IDs for a confirmed write.
    control: tuple | None = None


SERVER = {
    "numConnectedPlayers": "Connected players",
    "playerLimit": "Player limit",
    "activeSessionName": "Session",
    "techTier": "Tech tier",
    "averageTickRate": "Tick rate",
}
POWER = {
    "PowerProduction": ("Power production", "MW"),
    "PowerConsumed": ("Power consumed", "MW"),
    "PowerCapacity": ("Power capacity", "MW"),
    "PowerMaxConsumed": ("Maximum power consumption", "MW"),
    "BatteryPercent": ("Battery charge", "%"),
    "BatteryCapacity": ("Battery capacity", "MWh"),
    "BatteryInput": ("Battery input", "MW"),
    "BatteryOutput": ("Battery output", "MW"),
    "BatteryDifferential": ("Battery differential", "MW"),
    "BatteryTimeEmpty": ("Battery time to empty", "s"),
    "BatteryTimeFull": ("Battery time to full", "s"),
}


def circuits(rows):
    result = {}
    for row in rows:
        group = row.get("CircuitGroupID", row.get("CircuitID"))
        if number(group, -1) < 0:
            continue
        metrics = {}
        for k, (name, unit) in POWER.items():
            metrics[k] = Reading(
                name, duration(row.get(k)) if unit == "s" else number(row.get(k)), unit
            )
        cap, draw = number(row.get("PowerCapacity")), number(row.get("PowerConsumed"))
        load = draw / cap * 100 if cap and draw is not None else None
        spare = cap - draw if cap is not None and draw is not None else None
        metrics.update(
            load=Reading("Load", load, "%"),
            headroom=Reading("Headroom", spare, "MW"),
            overload=Reading(
                "Overload",
                spare < 0 if spare is not None else None,
                platform="binary_sensor",
            ),
            fuse=Reading(
                "Fuse tripped", row.get("FuseTriggered"), platform="binary_sensor"
            ),
            draining=Reading(
                "Battery draining",
                number(row.get("BatteryDifferential"), 0) < 0,
                platform="binary_sensor",
            ),
        )
        result[str(group)] = (f"Grid {group}", metrics)
    return result


def items(rows, options):
    def names(option):
        return {
            v.strip().casefold()
            for v in options.get(option, "").split(",")
            if v.strip()
        }

    include, exclude = names("track"), names("exclude")
    found = {}
    for row in rows:
        uid = key(row)
        if not uid:
            continue
        name = row.get("Name") or uid
        match = {uid.casefold(), name.casefold()}
        made, used, capacity = (
            number(row.get(k)) for k in ("CurrentProd", "CurrentConsumed", "MaxProd")
        )
        if not match & include and (
            not options.get("auto_track", True)
            or match & exclude
            or not (capacity or made)
        ):
            continue
        net = made - used if made is not None and used is not None else None
        efficiency = 100 * made / capacity if capacity and made is not None else None
        found[uid] = (
            name,
            {
                "made": Reading("Produced", made, "/min"),
                "used": Reading("Consumed", used, "/min"),
                "net": Reading("Net", net, "/min"),
                "efficiency": Reading("Efficiency", efficiency, "%"),
                "shortage": Reading(
                    "Shortfall",
                    net < 0 if net is not None else None,
                    platform="binary_sensor",
                ),
            },
        )
    return found


def power_switches(rows, writable):
    result = {}
    for row in rows:
        uid = ident(row)
        if not uid:
            continue
        name = row.get("SwitchTag") or row.get("Name") or uid
        priority = number(row.get("Priority"), -1)
        on = row.get("IsOn", row.get("SwitchOn"))
        props = {
            "state": Reading(
                "Power",
                on,
                platform="switch" if writable else "binary_sensor",
                control=("setSwitches", [uid]) if writable else None,
            )
        }
        if priority >= 0 and (
            "Priority" in str(row.get("ClassName") or uid) or priority > 0
        ):
            props["priority"] = Reading(
                "Priority",
                priority,
                platform="number" if writable else "sensor",
                control=("setSwitches", [uid]) if writable else None,
            )
        result[uid] = (name, props)
    return result


def machines(rows, endpoint, options, writable):
    result, groups = {}, defaultdict(list)
    totals = defaultdict(float)
    counts = defaultdict(int)
    productivity = []
    for row in rows:
        uid = ident(row)
        if not uid:
            continue
        info = row.get("PowerInfo") or {}
        generating = endpoint == "getGenerators"
        name = row.get("Name") or uid
        status = "Idle"
        if row.get("IsPaused"):
            status = "Standby"
        elif info.get("FuseTriggered") or info.get("CircuitGroupID") == -1:
            status = "No power"
        elif row.get("IsConfigured") is False:
            status = "Not configured"
        elif row.get("IsProducing") or (
            generating and number(row.get("RegulatedDemandProd"), 0) > 0
        ):
            status = "Producing"
        elif generating and row.get("CanStart"):
            status = "Ready"
        counts[status] += 1
        for product in objects(row.get("production")):
            if product.get("Name"):
                totals[product["Name"]] += number(product.get("CurrentProd"), 0)
        speed = number(row.get("Productivity"))
        if speed is None:
            ratios = [
                number(p.get("ProdPercent")) for p in objects(row.get("production"))
            ]
            speed = next((x for x in ratios if x is not None), None)
        if speed is not None:
            productivity.append(speed)
        if not options.get("machines", False):
            continue
        recipe = row.get("Recipe") or ""
        props = {
            "status": Reading(
                "Status",
                status,
                attrs={
                    "recipe": recipe,
                    "circuit": info.get("CircuitGroupID", row.get("CircuitID")),
                    "shards": row.get("PowerShards"),
                    "somersloops": row.get("Somersloops"),
                    "location": row.get("location"),
                    "fuel": row.get("FuelAmount"),
                },
            )
        }
        values = {
            "speed": (
                "Clock speed",
                number(row.get("ManuSpeed"))
                if not generating
                else 100 * number(row.get("CurrentPotential"), 1),
                "%",
            ),
            "productivity": ("Productivity", speed, "%"),
            "draw": ("Power draw", number(info.get("PowerConsumed")), "MW"),
            "output": (
                "Generator output",
                number(row.get("RegulatedDemandProd")),
                "MW",
            ),
            "capacity": (
                "Generator capacity",
                number(row.get("DynamicProdCapacity", row.get("BaseProd"))),
                "MW",
            ),
        }
        for k, (label, value, unit) in values.items():
            if value is not None:
                props[k] = Reading(label, value, unit)
        tanks = [row.get("Supplement") or {}, *objects(row.get("InputInventory"))]
        for tank in tanks:
            capacity = number(tank.get("Capacity") or tank.get("MaxAmount"))
            fill = number(tank.get("PercentFull"))
            if capacity and fill is None and number(tank.get("Amount")) is not None:
                fill = 100 * float(tank["Amount"]) / capacity
            if fill is not None and key(tank):
                props["tank_" + key(tank)] = Reading(
                    f"{tank.get('Name') or key(tank)} fill", fill, "%"
                )
        if writable:
            running = (
                not row["IsPaused"] if isinstance(row.get("IsPaused"), bool) else None
            )
            props["run"] = Reading(
                "Run", running, platform="switch", control=("setEnabled", [uid])
            )
            if recipe and endpoint == "getFactory":
                groups[recipe].append((uid, running))
        result[uid] = (f"{name} · {uid.split('_')[-1]}", props)
    for recipe, members in groups.items():
        result["group:" + recipe] = (
            recipe,
            {
                "run": Reading(
                    "Run line",
                    all(s is True for _, s in members),
                    platform="switch",
                    attrs={
                        "members": len(members),
                        "mixed": len({s for _, s in members}) > 1,
                    },
                    control=("setEnabled", [k for k, _ in members]),
                )
            },
        )
    name = ("Factory", "Extractors", "Generators")[FACTORY.index(endpoint)]
    result["summary"] = (
        name,
        {
            "count": Reading(
                "Buildings",
                len(rows),
                attrs={
                    "producing": counts["Producing"],
                    "production_per_minute": dict(totals),
                },
            ),
            "producing": Reading("Producing", counts["Producing"]),
            "standby": Reading("Standby", counts["Standby"]),
            "idle": Reading("Idle", counts["Idle"]),
            "unpowered": Reading("No power", counts["No power"]),
            "productivity": Reading(
                "Average productivity",
                sum(productivity) / len(productivity) if productivity else None,
                "%",
            ),
        },
    )
    return result
