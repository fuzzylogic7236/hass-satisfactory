"""Fluid telemetry. Flow through consecutive segments must never be summed."""

from collections import defaultdict

from .metrics import Reading, ident, key, number, objects


def pipe_groups(rows):
    """Prefer the game's network IDs. Trace shared junctions on older builds."""
    parent = {}

    def root(x):
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def link(a, b):
        a, b = sorted((root(a), root(b)))
        parent[b] = a

    for row in rows:
        uid = ident(row)
        if uid is None or number(row.get("PipeNetworkID"), -1) >= 0:
            continue
        for end in ("ConnectedTo0", "ConnectedTo1"):
            other = str(row.get(end) or "")
            if other and (
                "Pipe" in other
                or "Pump" in other
                or "Valve" in other
                or "FluidBuffer" in other
            ):
                link(uid, other)
    groups = defaultdict(list)
    for row in rows:
        if not (uid := ident(row)):
            continue
        network = row.get("PipeNetworkID")
        groups[str(network) if number(network, -1) >= 0 else root(uid)].append(row)
    return groups


def networks(rows, machines):
    result = {}
    for uid, segments in pipe_groups(rows).items():
        fluid = next((p.get("Fluid") for p in segments if p.get("Fluid")), "")
        aliases = {fluid} | {p.get("FluidClassName") for p in segments}
        aliases -= {None, ""}
        capacity = sum(number(p.get("Capacity"), 0) for p in segments)
        content = sum(number(p.get("Content"), 0) for p in segments)
        flow = [
            abs(float(p["Flow"])) for p in segments if number(p.get("Flow")) is not None
        ]
        loads = [
            100 * abs(float(p["Flow"])) / float(p["MaxFlow"])
            for p in segments
            if number(p.get("MaxFlow")) and number(p.get("Flow")) is not None
        ]
        props = {
            "volume": Reading(
                "Volume",
                content,
                "m³",
                attrs={"segments": len(segments), "capacity": capacity},
            ),
            "fill": Reading(
                "Fill", 100 * content / capacity if capacity else None, "%"
            ),
            "flow": Reading("Peak segment flow", max(flow, default=None), "m³/min"),
            "load": Reading("Peak segment load", max(loads, default=None), "%"),
        }
        attached = {
            p.get(k) for p in segments for k in ("ConnectedTo0", "ConnectedTo1")
        }
        supply = demand = 0
        tanks = []
        if machines is not None and aliases:
            for mid in attached:
                m = machines.get(mid)
                if not m or m.get("IsPaused"):
                    continue
                for field in (
                    "production",
                    "ingredients",
                    "Supplement",
                    "InputInventory",
                ):
                    parts = (
                        [m[field]]
                        if isinstance(m.get(field), dict)
                        else objects(m.get(field))
                    )
                    for item in parts:
                        if key(item) not in aliases and item.get("Name") not in aliases:
                            continue
                        if field == "production":
                            supply += number(item.get("MaxProd"), 0)
                        elif field in ("ingredients", "Supplement"):
                            demand += number(item.get("MaxConsumed"), 0)
                        if field in ("Supplement", "InputInventory"):
                            limit = number(item.get("Capacity", item.get("MaxAmount")))
                            if limit and number(item.get("Amount")) is not None:
                                tanks.append(100 * float(item["Amount"]) / limit)
            props.update(
                supply=Reading("Connected supply", supply, "m³/min"),
                demand=Reading("Connected demand", demand, "m³/min"),
                deficit=Reading("Rated shortfall", max(0, demand - supply), "m³/min"),
                tank=Reading("Lowest tank", min(tanks, default=None), "%"),
            )
        status = "No fluid" if not fluid else "Monitoring"
        if tanks and min(tanks) < 5:
            status = "Low tank"
        elif demand > supply > 0:
            status = "Short supply"
        elif loads and max(loads) >= 99:
            status = "At capacity"
        elif capacity and content / capacity < 0.02:
            status = "Nearly empty"
        props.update(
            status=Reading("Status", status),
            problem=Reading(
                "Flow problem",
                status not in ("Monitoring", "No fluid"),
                platform="binary_sensor",
            ),
        )
        result[uid] = (f"{fluid or 'Pipe'} network {uid}", props)
    return result
