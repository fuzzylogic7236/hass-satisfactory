"""Turn FRM snapshots into deterministic measurements, without Home Assistant I/O."""

import re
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


def server_readings(state):
    """Keep these independent of the optional FRM world and its save ID."""
    props = {k: Reading(n, state.get(k)) for k, n in SERVER.items()}
    for metric, label in (
        ("gamePhase", "Game phase"),
        ("activeSchematic", "Active schematic"),
    ):
        raw = state.get(metric)
        name = (
            str(raw).rstrip("'").rsplit("/", 1)[-1].rsplit(".", 1)[-1] if raw else None
        )
        if name:
            name = re.sub(r"^GP_|_C$", "", name).replace("_", " ")[:255]
        props[metric] = Reading(label, name, attrs={"asset_path": raw})
    props["totalGameDuration"] = Reading(
        "Save play time", duration(state.get("totalGameDuration")), "s"
    )
    for metric, label in (
        ("isGameRunning", "Game running"),
        ("isGamePaused", "Game paused"),
    ):
        value = state.get(metric)
        props[metric] = Reading(
            label, value if isinstance(value, bool) else None, platform="binary_sensor"
        )
    return props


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
        peak = metrics["PowerMaxConsumed"].value
        margin = cap - peak if cap is not None and peak is not None else None
        metrics.update(
            peak_headroom=Reading("Headroom at maximum demand", margin, "MW"),
            peak_risk=Reading(
                "Insufficient capacity at maximum demand",
                margin < -1e-6 if margin is not None else None,
                platform="binary_sensor",
            ),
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


def demand_stats(row):
    """Installed production capacity vs maximum demand, independent of current net."""
    capacity, demand = number(row.get("MaxProd")), number(row.get("MaxConsumed"))
    coverage = gap = None
    if demand is not None and demand > 0 and capacity is not None and capacity >= 0:
        gap = demand - capacity if demand - capacity > 1e-6 else 0
        coverage = 100 * capacity / demand
    return {"demand": demand, "coverage": coverage, "gap": gap}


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
        forecast = demand_stats(row)
        found[uid] = (
            name,
            {
                "made": Reading("Produced", made, "/min"),
                "used": Reading("Consumed", used, "/min"),
                "net": Reading("Net", net, "/min"),
                "efficiency": Reading("Efficiency", efficiency, "%"),
                "coverage": Reading(
                    "Demand coverage",
                    forecast["coverage"],
                    "%",
                    attrs={
                        "max_production": capacity,
                        "max_consumption": forecast["demand"],
                        "potential_shortfall": forecast["gap"],
                    },
                ),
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


def idle_issues(row):
    """Look for evidence in configured, idle machines. FRM reports stack limits."""
    if row.get("IsConfigured") is not True or row.get("IsProducing") is not False:
        return {}
    issues = {}
    ingredients = objects(row.get("ingredients"))
    needed = {
        key(item): number(item.get("Amount")) for item in ingredients if key(item)
    }
    if row.get("InputInventory") == [] and any(v and v > 0 for v in needed.values()):
        issues["starved"] = "Input inventory empty"
    for item in objects(row.get("InputInventory")):
        amount, required = number(item.get("Amount")), needed.get(key(item))
        if amount is not None and (amount == 0 or (required and amount < required)):
            issues["starved"] = f"Low input · {item.get('Name') or key(item)}"
            break
    for item in objects(row.get("OutputInventory")):
        limit = number(item.get("MaxAmount"))
        if limit and limit > 0 and number(item.get("Amount"), -1) >= limit:
            issues["blocked"] = f"Full output · {item.get('Name') or key(item)}"
            break
    return issues


def generator_issues(row, status):
    """Separate the active burn from spare fuel and supplemental water."""
    issues = {}
    alarm = str(row.get("NuclearWarning") or "").strip()
    if alarm.casefold() not in ("", "none", "gnw_none"):
        issues["nuclear"] = alarm
    if status in ("Standby", "No power", "Not configured"):
        return issues
    supplement = row.get("Supplement") or {}
    capacity = number(supplement.get("Capacity"))
    fill = number(supplement.get("PercentFull"))
    if capacity and capacity > 0:
        if fill is None and (amount := number(supplement.get("Amount"))) is not None:
            fill = amount * 100 / capacity
        if fill is not None and fill <= 10:
            issues["low_supplement"] = f"Low {supplement.get('Name') or 'supplement'}"
    form = str(row.get("FuelResource") or "").casefold()
    if form not in ("solid", "liquid", "gas") and not objects(row.get("AvailableFuel")):
        return issues
    if isinstance(row.get("FuelInventory"), list):
        reserves = [
            item
            for item in objects(row["FuelInventory"])
            if key(item) and key(item) != key(supplement)
        ]
        if not reserves:
            issues["low_fuel"] = "No spare fuel"
        elif all(
            number(item.get("MaxAmount"), 0) > 0
            and number(item.get("Amount"), float("inf"))
            <= float(item["MaxAmount"]) * 0.1
            for item in reserves
        ):
            issues["low_fuel"] = "Low fuel reserve"
    elif row.get("CanStart") is False and number(row.get("FuelAmount")) == 0:
        issues["low_fuel"] = "Out of fuel"
    return issues


def production_lines(rows):
    """Group the existing factory snapshot by the same recipe keys as line switches."""
    lines = {}
    for row in rows:
        recipe = row.get("Recipe")
        if not recipe or row.get("IsConfigured") is False or not ident(row):
            continue
        line = lines.setdefault(
            recipe,
            {
                "id": recipe,
                "name": recipe,
                "total": 0,
                "running": 0,
                "standby": 0,
                "products": {},
            },
        )
        line["total"] += 1
        if row.get("IsPaused"):
            line["standby"] += 1
        elif row.get("IsProducing"):
            line["running"] += 1
        for product in objects(row.get("production")):
            uid = key(product)
            if not uid:
                continue
            item = line["products"].setdefault(
                uid,
                {
                    "id": uid,
                    "name": product.get("Name") or uid,
                    "rate": 0,
                    "capacity": 0,
                    "members": 0,
                },
            )
            item["members"] += 1
            for metric, field_name in (
                ("rate", "CurrentProd"),
                ("capacity", "MaxProd"),
            ):
                amount = number(product.get(field_name))
                item[metric] = (
                    item[metric] + amount
                    if amount is not None and item[metric] is not None
                    else None
                )
    for line in lines.values():
        line["products"] = sorted(
            line["products"].values(), key=lambda item: item["name"]
        )
        for item in line["products"]:
            if item.pop("members") != line["total"]:
                item["rate"] = item["capacity"] = None
    return sorted(lines.values(), key=lambda line: line["name"])


def machines(rows, endpoint, options, writable):
    result, groups = {}, defaultdict(list)
    totals = defaultdict(float)
    counts = defaultdict(int)
    examples = defaultdict(list)
    generating = endpoint == "getGenerators"
    productivity = []
    for row in rows:
        uid = ident(row)
        if not uid:
            continue
        info = row.get("PowerInfo") or {}
        name = row.get("Name") or uid
        status = "Idle"
        if row.get("IsPaused"):
            status = "Standby"
        elif info.get("FuseTriggered") or -1 in (
            info.get("CircuitGroupID"),
            info.get("CircuitID"),
            row.get("CircuitID"),
        ):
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
        issues = {}
        if generating:
            issues = generator_issues(row, status)
            if issues:
                counts["affected"] += 1
        elif status == "Idle" and endpoint == "getFactory":
            issues = idle_issues(row)
        for diagnostic, reason in issues.items():
            counts[diagnostic] += 1
            if len(examples[diagnostic]) < 3:
                examples[diagnostic].append(f"{name} · {uid.split('_')[-1]} · {reason}")
        for part in ("PowerShards", "Somersloops"):
            counts[part] += number(row.get(part), 0)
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
                    "circuit": info.get(
                        "CircuitGroupID", info.get("CircuitID", row.get("CircuitID"))
                    ),
                    "shards": row.get("PowerShards"),
                    "somersloops": row.get("Somersloops"),
                    "location": row.get("location"),
                    "fuel": row.get("FuelAmount"),
                    "diagnostics": list(issues.values()),
                },
            )
        }
        if generating:
            waste = row.get("WasteInventory")
            props["status"].attrs.update(
                fuel_type=row.get("FuelResource"),
                nuclear_warning=row.get("NuclearWarning"),
                waste={
                    key(item): number(item.get("Amount"))
                    for item in objects([waste] if isinstance(waste, dict) else waste)
                    if key(item)
                },
            )
        values = {
            "speed": (
                "Clock speed",
                number(row.get("ManuSpeed"))
                if not generating
                else number(row.get("CurrentPotential")),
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
            "shards": Reading("Power shards", counts["PowerShards"]),
            "somersloops": Reading("Somersloops", counts["Somersloops"]),
            "productivity": Reading(
                "Average productivity",
                sum(productivity) / len(productivity) if productivity else None,
                "%",
            ),
        },
    )
    summary = result["summary"][1]
    if generating:
        diagnostics = {
            "low_fuel": "Low fuel reserves",
            "low_supplement": "Low supplement",
            "nuclear": "Nuclear alarms",
        }
        summary["generator_warning"] = Reading(
            "Generator warning",
            any(counts[k] for k in diagnostics),
            platform="binary_sensor",
            attrs={"affected": counts["affected"], "total": len(rows)},
        )
    elif endpoint == "getFactory":
        diagnostics = {
            "starved": "Possible input shortage",
            "blocked": "Possible output blockage",
        }
    else:
        diagnostics = {}
    for metric, label in diagnostics.items():
        summary[metric] = Reading(
            label, counts[metric], attrs={"examples": examples[metric]}
        )
    return result
