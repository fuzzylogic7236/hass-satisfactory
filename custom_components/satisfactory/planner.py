"""Bounded, dependency-free production planning in units/min and nominal MW."""

from collections import Counter, defaultdict
from math import ceil, isfinite
from time import monotonic

from .metrics import key, number, objects

# Approximate base draws. Variable-power buildings use planning estimates.
BUILDINGS = {
    "smelter": ("Smelter", 4),
    "foundry": ("Foundry", 16),
    "constructor": ("Constructor", 4),
    "assembler": ("Assembler", 15),
    "manufacturer": ("Manufacturer", 55),
    "oilrefinery": ("Refinery", 30),
    "refinery": ("Refinery", 30),
    "packager": ("Packager", 10),
    "blender": ("Blender", 75),
    "hadroncollider": ("Particle accelerator", 500),
    "particleaccelerator": ("Particle accelerator", 500),
    "converter": ("Converter", 250),
    "quantumencoder": ("Quantum encoder", 1000),
}
EPS = 1e-8


def minimize(columns, cost, need):
    """Dual simplex with surplus variables. Minimize cost subject to output >= need."""
    # The initial slack basis is dual feasible because all costs are nonnegative.
    names = sorted(need)
    n = len(columns)
    if n > 900 or len(names) > 450:
        raise ValueError("Too many alternatives. Limit recipes to unlocked ones.")
    reduced = list(cost) + [0.0] * len(names)
    basis = [n + i for i in range(len(names))]
    rows = []
    for i, name in enumerate(names):
        row = {j: -col[name] for j, col in enumerate(columns) if col.get(name)}
        row[n + i] = 1.0
        rows.append(row)
    rhs = [-need[k] for k in names]
    stop = monotonic() + 4
    for _ in range(3500):
        leaving = [i for i, v in enumerate(rhs) if v < -EPS]
        if not leaving:
            solution = [0.0] * n
            for i, j in enumerate(basis):
                if j < n:
                    solution[j] = max(0.0, rhs[i])
            return solution
        if monotonic() > stop:
            break
        i = min(leaving, key=lambda i: basis[i])
        opts = [(max(0.0, reduced[j]) / -v, j) for j, v in rows[i].items() if v < -EPS]
        if not opts:
            raise ValueError(
                f"No feasible supply for {names[i]}. Check unlocks and recipe exclusions."
            )
        _, pivot = min(opts)
        factor = rows[i][pivot]
        row = rows[i] = {j: v / factor for j, v in rows[i].items()}
        rhs[i] /= factor
        basis[i] = pivot
        multiplier = reduced[pivot]
        for j, v in row.items():
            reduced[j] -= multiplier * v
        for k, other in enumerate(rows):
            if k == i or not (factor := other.get(pivot)):
                continue
            rhs[k] -= factor * rhs[i]
            for j, v in row.items():
                diff = other.get(j, 0.0) - factor * v
                if abs(diff) < 1e-10:
                    other.pop(j, None)
                else:
                    other[j] = diff
    raise ValueError("Planner limit reached. Exclude some alternative recipes.")


def rates(raw, field):
    parts = Counter()
    duration = number(raw.get("FactoryDuration"), 0)
    for part in objects(raw.get(field)):
        rate = number(part.get("FactoryRate"))
        if not rate and duration > 0:
            rate = number(part.get("Amount"), 0) * 60 / duration
        if rate and rate > 0 and key(part):
            parts[key(part)] += rate
    return dict(parts)


def catalog(recipes, nodes, schematics=()):
    names = {}
    recipes_by_id = {}
    unlocked = {
        key(r)
        for s in schematics
        if s.get("Purchased")
        for r in objects(s.get("Recipes"))
    }
    for row in recipes:
        machines = " ".join(str(m) for m in (row.get("ProducedIn") or [])).lower()
        building = next((v for k, v in BUILDINGS.items() if k in machines), None)
        if not building or not key(row):
            continue
        inputs, outputs = rates(row, "Ingredients"), rates(row, "Products")
        if not outputs or not inputs:
            continue
        for p in objects(row.get("Ingredients")) + objects(row.get("Products")):
            names[key(p)] = p.get("Name") or key(p)
        rid = key(row)
        recipes_by_id[rid] = {
            "id": rid,
            "name": row.get("Name") or rid,
            "machine": building[0],
            "mw": building[1],
            "unlocked": bool(row.get("Unlocked") or rid in unlocked),
            "inputs": inputs,
            "outputs": outputs,
        }
    if not recipes_by_id:
        raise ValueError("FRM has no machine recipes in this save.")
    free = defaultdict(Counter)
    for node in nodes:
        if not node.get("Exploited"):
            free[key(node)][node.get("Purity") or "Normal"] += 1
    return {
        "names": names,
        "recipes": list(recipes_by_id.values()),
        "nodes": dict(free),
    }


def solve(book, settings, production):
    """Find a balanced plan. Only true leaves are purchased externally."""
    target = settings.get("item")
    amount = number(settings.get("rate"), 0)
    if (
        not isinstance(target, str)
        or target not in book["names"]
        or not 0 < amount <= 1_000_000
    ):
        raise ValueError("Choose a material and a positive rate up to 1,000,000.")
    exclude = settings.get("exclude", [])
    if not isinstance(exclude, list) or not all(isinstance(x, str) for x in exclude):
        raise ValueError("Invalid recipe exclusions")
    byproduct = defaultdict(list)
    for r in book["recipes"]:
        for item in r["outputs"]:
            byproduct[item].append(r)
    relevant = {}
    resources = set()
    pending = [target]
    visited = set()
    while pending:
        product = pending.pop()
        if product in visited:
            continue
        visited.add(product)
        if not byproduct[product]:
            resources.add(product)
        for r in byproduct[product]:
            if (not r["unlocked"] and not settings.get("locked")) or r["id"] in exclude:
                continue
            relevant[r["id"]] = r
            pending.extend(r["inputs"])
    need = Counter({k: 0.0 for k in visited})
    need[target] = amount
    surplus = {}
    if settings.get("surplus"):
        for p in production:
            k = key(p)
            if k in visited and k != target:
                surplus[k] = max(
                    0.0,
                    number(p.get("CurrentProd"), 0)
                    - number(p.get("CurrentConsumed"), 0),
                )
                need[k] -= surplus[k]
    recipes = list(relevant.values())
    raw = sorted(resources)
    tier = int(settings.get("miner", 1))
    purity = settings.get("purity", "Normal")
    if tier not in (1, 2, 3) or purity not in ("Impure", "Normal", "Pure"):
        raise ValueError("Invalid extraction settings")
    factor = {"Impure": 0.5, "Normal": 1, "Pure": 2}[purity]
    power_mode = settings.get("objective") == "power"
    costs = []
    columns = []
    for r in recipes:
        col = Counter(r["outputs"])
        col.subtract(r["inputs"])
        columns.append(col)
        costs.append(r["mw"] if power_mode else r["mw"] * 0.00001)
    extraction = {}
    for k in raw:
        lower = k.lower()
        if "water" in lower:
            spec = ("Water extractor", 120, 20)
        elif "liquidoil" in lower:
            spec = ("Oil extractor", 120 * factor, 40)
        elif "nitrogen" in lower:
            spec = ("Well satellite", 60 * factor, 0)
        elif k in book["nodes"] or any(
            s in lower
            for s in ("ore", "stone", "coal", "sulfur", "rawquartz", "bauxite", "sam_c")
        ):
            spec = (
                f"Miner Mk.{tier}",
                60 * 2 ** (tier - 1) * factor,
                (5, 15, 45)[tier - 1],
            )
        else:
            spec = ("External input", 0, 0)
        extraction[k] = spec
        columns.append({k: 1})
        costs.append(0.001 + spec[2] / max(spec[1], 1) if power_mode else 1.0)
    quantities = minimize(columns, costs, need)
    steps = []
    balance = Counter()
    demand = Counter({target: amount})
    mw = 0.0
    for r, q in zip(recipes, quantities):
        if q <= EPS:
            continue
        count = ceil(q - EPS)
        incoming = {k: v * q for k, v in r["inputs"].items()}
        outgoing = {k: v * q for k, v in r["outputs"].items()}
        balance.update(outgoing)
        balance.subtract(incoming)
        demand.update(incoming)
        steps.append(
            {
                **r,
                "inputs": incoming,
                "outputs": outgoing,
                "count": count,
                "clock": 100 * q / count,
                "mw": q * r["mw"],
            }
        )
        mw += q * r["mw"]
    inputs = []
    for k, q in zip(raw, quantities[len(recipes) :]):
        if q <= EPS:
            continue
        machine, per, power = extraction[k]
        count = ceil(q / per - EPS) if per else 0
        draw = q / per * power if per else 0
        inputs.append(
            {
                "item": k,
                "rate": q,
                "machine": machine,
                "count": count,
                "mw": draw,
                "free": book["nodes"].get(k, {}).get(purity, 0)
                if k in book["nodes"]
                else None,
            }
        )
        mw += draw
        balance[k] += q
    balance[target] -= amount
    for k in visited:
        if not isfinite(balance[k]) or balance[k] + surplus.get(k, 0) < -0.001:
            raise ValueError("Plan did not balance")
    return {
        "steps": steps,
        "mw": mw,
        "inputs": inputs,
        "demand": dict(demand),
        "excess": {k: v for k, v in balance.items() if v > EPS},
        "reuse": {k: -v for k, v in balance.items() if v < -EPS},
    }
