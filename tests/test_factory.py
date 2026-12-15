"""Small game snapshots with independently computed expected results."""

import pytest

from custom_components.satisfactory.metrics import (
    circuits,
    items,
    machines,
    power_switches,
)
from custom_components.satisfactory.pipes import networks, pipe_groups
from custom_components.satisfactory.planner import catalog, minimize, solve


def test_grid_metrics():
    facts = circuits(
        [
            {
                "CircuitGroupID": 0,
                "BatteryTimeFull": "01:10:08",
                "PowerCapacity": 50,
                "PowerConsumed": 75,
                "BatteryDifferential": -2,
                "FuseTriggered": True,
            }
        ]
    )["0"][1]
    assert facts["BatteryTimeFull"].value == 4208
    assert facts["headroom"].value == -25
    assert facts["load"].value == 150 and facts["overload"].value
    assert facts["draining"].value and facts["fuse"].value
    assert (
        circuits([{"CircuitGroupID": 1, "PowerCapacity": 0}])["1"][1]["load"].value
        is None
    )


def test_production_and_tracking():
    row = {
        "ClassName": "Plate_C",
        "Name": "Plate",
        "MaxProd": 40,
        "CurrentProd": 20,
        "CurrentConsumed": 37,
    }
    metrics = items([row], {})["Plate_C"][1]
    assert metrics["net"].value == -17 and metrics["shortage"].value
    assert metrics["efficiency"].value == 50
    assert not items([row], {"auto_track": False})
    assert not items([row], {"exclude": "iron, PLATE"})
    assert items([row], {"track": "plate_c", "exclude": "plate"})


def test_machine_controls_only_with_token():
    rows = [
        {
            "ID": str(i),
            "Recipe": "Wire",
            "IsProducing": True,
            "IsPaused": bool(i),
            "PowerInfo": {"PowerConsumed": 4},
        }
        for i in (0, 1)
    ]
    assert list(machines(rows, "getFactory", {}, True)) == ["summary"]
    data = machines(rows, "getFactory", {"machines": True}, True)
    assert data["group:Wire"][1]["run"].control == ("setEnabled", ["0", "1"])
    assert data["group:Wire"][1]["run"].attrs["mixed"]
    assert data["1"][1]["status"].value == "Standby"
    assert "run" not in machines(rows, "getFactory", {"machines": True}, False)["0"][1]
    switch = {"ID": "PriorityPowerSwitch", "Priority": 0, "IsOn": True}
    assert (
        power_switches([switch], True)[switch["ID"]][1]["priority"].platform == "number"
    )
    assert (
        power_switches([switch], False)[switch["ID"]][1]["state"].platform
        == "binary_sensor"
    )


def test_pipes_no_serial_double_count():
    pipe = {
        "PipeNetworkID": 0,
        "Flow": 120,
        "MaxFlow": 300,
        "Fluid": "Water",
        "Content": 5,
        "Capacity": 10,
    }
    rows = [
        dict(pipe, ID="a", ConnectedTo0="source"),
        dict(pipe, ID="b", ConnectedTo1="gen"),
    ]
    parts = {
        "source": {"production": [{"Name": "Water", "MaxProd": 120}]},
        "gen": {
            "Supplement": {
                "Name": "Water",
                "MaxConsumed": 150,
                "Capacity": 50,
                "Amount": 5,
            }
        },
    }
    metrics = networks(rows, parts)["0"][1]
    assert metrics["volume"].value == 10 and metrics["fill"].value == 50
    assert metrics["flow"].value == 120 and metrics["load"].value == 40
    assert metrics["tank"].value == 10 and metrics["deficit"].value == 30
    assert metrics["problem"].value
    assert (
        len(
            pipe_groups(
                [
                    {"ID": "p1", "ConnectedTo1": "PipeJunction1"},
                    {"ID": "p2", "ConnectedTo0": "PipeJunction1"},
                ]
            )
        )
        == 1
    )


def recipe(name, inputs, outputs, unlocked=True, machine="Constructor"):
    def parts(rows):
        return [{"Name": k, "FactoryRate": v} for k, v in rows.items()]

    return {
        "Name": name,
        "Ingredients": parts(inputs),
        "Products": parts(outputs),
        "ProducedIn": ["Build_" + machine + "_C"],
        "Unlocked": unlocked,
    }


def test_optimizer_chains_alternates_reuse_and_byproducts():
    recipes = [
        recipe("iron", {"Ore": 30}, {"Ingot": 30}, machine="Smelter"),
        recipe("plate", {"Ingot": 30}, {"Plate": 20}),
        recipe("alternate", {"Ore": 10}, {"Plate": 20, "Waste": 1}, False),
        recipe("wall", {"Iron": 1}, {"Wall": 1}, True, "BuildGun"),
    ]
    book = catalog(recipes, [{"Name": "Ore", "Purity": "Normal", "Exploited": False}])
    assert len(book["recipes"]) == 3
    settings = {"item": "Plate", "rate": 30}
    plan = solve(book, settings, [])
    assert plan["inputs"][0]["rate"] == pytest.approx(45)
    assert plan["inputs"][0]["free"] == 1
    assert len(plan["steps"]) == 2 and all(
        s["count"] == 2 and s["clock"] == 75 for s in plan["steps"]
    )
    plan = solve(book, dict(settings, locked=True), [])
    assert plan["inputs"][0]["rate"] == pytest.approx(15)
    assert plan["excess"]["Waste"] == pytest.approx(1.5)
    plan = solve(
        book,
        dict(settings, surplus=True),
        [{"Name": "Ingot", "CurrentProd": 25, "CurrentConsumed": 5}],
    )
    assert plan["inputs"][0]["rate"] == pytest.approx(25)
    assert plan["reuse"]["Ingot"] == pytest.approx(20)
    with pytest.raises(ValueError):
        solve(book, dict(settings, exclude=["plate"]), [])


def test_optimization_infeasible_loop_and_multi_product():
    with pytest.raises(ValueError):
        minimize([{"A": 1, "B": -1}, {"B": 1, "A": -1}], [1, 1], {"A": 1, "B": 0})
    assert minimize(
        [{"A": 1, "B": 1}, {"A": 1}, {"B": 1}], [1.5, 1, 1], {"A": 2, "B": 3}
    ) == pytest.approx([2, 0, 1])
