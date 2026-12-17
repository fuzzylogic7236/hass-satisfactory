"""Combine the full FRM production snapshot with machine recipe dependencies."""

from .metrics import demand_stats, key, number, objects
from .planner import catalog

# These sources can also appear as products of recycling or converter recipes.
# Water and wells in particular may not be included by getResourceNode.
EXTRACTED = frozenset(
    {
        "Desc_Water_C",
        "Desc_LiquidOil_C",
        "Desc_NitrogenGas_C",
        "Desc_OreIron_C",
        "Desc_OreCopper_C",
        "Desc_OreGold_C",
        "Desc_Stone_C",
        "Desc_Coal_C",
        "Desc_Sulfur_C",
        "Desc_RawQuartz_C",
        "Desc_OreBauxite_C",
        "Desc_OreUranium_C",
        "Desc_SAM_C",
    }
)


def make_levels(recipes, raw):
    """Use the shallowest complete production route. Unrooted loops stay unknown."""
    levels = dict.fromkeys(raw, 0)
    routes = {}
    # Stable tie-breaker for equivalent paths. A shorter path can become
    # available after a longer one, so propagate improvements to a fixed point.
    ordered = sorted(recipes, key=lambda r: (not r["unlocked"], r["id"]))
    changed = True
    while changed:
        changed = False
        for recipe in ordered:
            inputs = recipe["inputs"]
            if not inputs or not all(k in levels for k in inputs):
                continue
            depth = 1 + max(levels[k] for k in inputs)
            for output in recipe["outputs"]:
                if output not in levels or depth < levels[output]:
                    levels[output] = depth
                    changed = True
    for recipe in ordered:
        inputs = recipe["inputs"]
        if inputs and all(k in levels for k in inputs):
            depth = 1 + max(levels[k] for k in inputs)
            for output in recipe["outputs"]:
                if levels.get(output) == depth:
                    routes.setdefault(output, recipe)
    return levels, routes


def resource_grid(recipes, nodes, production):
    """Include dormant, consumption-only and untracked items without creating entities."""
    try:
        book = catalog(objects(recipes), [])
    except ValueError:
        # Missing recipe data must not hide the production snapshot.
        book = {"names": {}, "recipes": []}
    names = book["names"]
    outputs = {k for r in book["recipes"] for k in r["outputs"]}
    raw = set(names) - outputs
    for node in objects(nodes):
        if item := key(node):
            names.setdefault(item, node.get("Name") or item)
            raw.add(item)
    stats = {}
    for row in objects(production):
        if item := key(row):
            stats[item] = row
            names[item] = row.get("Name") or names.get(item) or item
    levels, routes = make_levels(book["recipes"], raw | (EXTRACTED & names.keys()))
    result = []
    for item, name in names.items():
        row = stats.get(item, {})
        made = number(row.get("CurrentProd"))
        used = number(row.get("CurrentConsumed"))
        capacity = number(row.get("MaxProd"))
        recipe = routes.get(item)
        result.append(
            {
                "id": item,
                "name": str(name),
                "level": levels.get(item),
                "made": made,
                "used": used,
                "capacity": capacity,
                **demand_stats(row),
                "net": made - used if made is not None and used is not None else None,
                "efficiency": 100 * made / capacity
                if capacity and capacity > 0 and made is not None
                else None,
                "transport": row.get("Type"),
                "recipe": {
                    "name": recipe["name"],
                    "machine": recipe["machine"],
                    "inputs": [names.get(k, k) for k in recipe["inputs"]],
                    "output": recipe["outputs"][item],
                }
                if recipe
                else None,
            }
        )
    return {
        "items": result,
        "has_recipes": bool(book["recipes"]),
        "has_production": production is not None,
    }
