"""Small game snapshots with independently computed expected results."""

import pytest

from custom_components.satisfactory.metrics import (
    circuits,
    items,
    machines,
    power_switches,
    production_lines,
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


def test_peak_demand_is_independent_of_actual_net():
    row = {
        "Name": "Iron",
        "CurrentProd": 120,
        "CurrentConsumed": 120,
        "MaxProd": 150,
        "MaxConsumed": 300,
    }
    values = items([row], {})["Iron"][1]
    assert values["shortage"].value is False and values["net"].value == 0
    assert values["coverage"].value == 50
    assert values["coverage"].attrs["potential_shortfall"] == 150
    for demand in (0, None, "nan"):
        assert (
            items([dict(row, MaxConsumed=demand)], {})["Iron"][1]["coverage"].value
            is None
        )
    assert (
        items([dict(row, MaxConsumed=150.0000001)], {})["Iron"][1]["coverage"].attrs[
            "potential_shortfall"
        ]
        == 0
    )
    grid = {
        "CircuitGroupID": 0,
        "PowerConsumed": 100,
        "PowerMaxConsumed": 180,
        "PowerCapacity": 150,
    }
    power = circuits([grid])["0"][1]
    assert power["peak_headroom"].value == -30 and power["peak_risk"].value
    assert power["headroom"].value == 50 and power["overload"].value is False
    assert (
        circuits([dict(grid, PowerMaxConsumed=None)])["0"][1]["peak_risk"].value is None
    )


def test_idle_diagnosis_is_conservative_and_independent_of_machine_entities():
    base = {
        "ID": "constructor_1",
        "Name": "Constructor",
        "IsConfigured": True,
        "IsProducing": False,
        "ingredients": [{"Name": "Rods", "Amount": "3"}],
        "PowerShards": 2,
        "Somersloops": 1,
        "InputInventory": [{"Name": "Rods", "Amount": 2}],
        "OutputInventory": [{"Name": "Screws", "Amount": 500, "MaxAmount": 500}],
    }
    rows = [base] + [
        dict(base, ID=i, **change)
        for i, change in enumerate(
            [
                {"IsConfigured": False},
                {"IsPaused": True},
                {"PowerInfo": {"CircuitID": -1}},
                {"IsProducing": True},
                {"InputInventory": None, "OutputInventory": None},
            ]
        )
    ]
    data = machines(rows, "getFactory", {}, False)
    assert list(data) == ["summary"]
    values = data["summary"][1]
    assert values["starved"].value == values["blocked"].value == 1
    assert values["shards"].value == 12 and values["somersloops"].value == 6
    status = machines([base], "getFactory", {"machines": True}, False)[base["ID"]][1][
        "status"
    ]
    assert status.value == "Idle"
    assert status.attrs["diagnostics"] == ["Low input · Rods", "Full output · Screws"]


def test_generator_warning_sources_and_unknown_reserves():
    row = {
        "ID": "Nuclear_0",
        "FuelResource": "Solid",
        "FuelAmount": 100,
        "CurrentPotential": 150,
        "FuelInventory": [
            {"Name": "Rod", "Amount": 1, "MaxAmount": 50},
            {"Name": "Water", "Amount": 30, "MaxAmount": 50},
        ],
        "Supplement": {"Name": "Water", "Capacity": 50, "Amount": 3},
        "NuclearWarning": "Waste Full",
        "WasteInventory": [{"Name": "Waste", "Amount": 500}],
    }
    data = machines([row], "getGenerators", {"machines": True}, False)
    values = data["summary"][1]
    assert values["generator_warning"].value
    assert values["generator_warning"].attrs == {"affected": 1, "total": 1}
    assert (
        values["nuclear"].value
        == values["low_fuel"].value
        == values["low_supplement"].value
        == 1
    )
    assert data["Nuclear_0"][1]["status"].attrs["waste"] == {"Waste": 500}
    assert data["Nuclear_0"][1]["speed"].value == 150
    normal = [
        {
            "ID": 0,
            "FuelResource": "Geothermal",
            "FuelInventory": [],
            "FuelAmount": 0,
            "CanStart": False,
        },
        {"ID": 1, "FuelResource": "Solid", "NuclearWarning": "None", "FuelAmount": 0},
        {"ID": 2, "IsPaused": True, "FuelResource": "Liquid", "FuelInventory": []},
        {
            "ID": 3,
            "FuelResource": "Solid",
            "FuelInventory": [{"Name": "Coal", "Amount": 2}],
        },
    ]
    assert not machines(normal, "getGenerators", {}, False)["summary"][1][
        "generator_warning"
    ].value


def test_line_products_are_separate_and_incomplete_totals_are_unknown():
    products = [
        {"Name": "Fuel", "CurrentProd": 20, "MaxProd": 40},
        {"Name": "Resin", "CurrentProd": 10, "MaxProd": 20},
    ]
    machine = {"ID": 0, "Recipe": "Fuel", "IsProducing": True, "production": products}
    rows = [
        machine,
        dict(machine, ID=1, IsProducing=False),
        dict(machine, ID=2, IsConfigured=False),
    ]
    (line,) = production_lines(rows)
    assert (line["name"], line["running"], line["total"]) == ("Fuel", 1, 2)
    assert [(p["rate"], p["capacity"]) for p in line["products"]] == [
        (40, 80),
        (20, 40),
    ]
    rows.append(
        dict(
            machine, ID=3, IsPaused=True, production=[dict(products[0], CurrentProd=0)]
        )
    )
    (line,) = production_lines(rows)
    assert line["standby"] == 1 and line["running"] == 1
    assert line["products"][1]["rate"] is None
    assert line["products"][0]["rate"] == 40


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
