"""Render Lovelace card templates using Home Assistant's own Jinja environment."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
import yaml
from homeassistant.core import HomeAssistant
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.template import Template

from custom_components.satisfactory.const import CARD_TYPES, PICKER_LEVELS
from tools.build_examples import EXAMPLES, dashboard


def card(name):
    return yaml.safe_load(
        (EXAMPLES / "cards" / f"{name}.yaml").read_text(encoding="utf-8")
    )


def test_example_dashboard_contains_every_card_once():
    raw = (EXAMPLES / "dashboard.yaml").read_text(encoding="utf-8")
    assert raw == dashboard()
    (view,) = yaml.safe_load(raw)["views"]
    cards = [item for column in view["sections"] for item in column["cards"]]
    assert len(cards) == len(list((EXAMPLES / "cards").glob("*.yaml")))
    for path in (EXAMPLES / "cards").glob("*.yaml"):
        item = card(path.stem)
        assert cards.count(item) == 1
        if item["type"] == "markdown":
            continue
        assert item["type"] == "custom:auto-entities"
        assert item["show_empty"] is False
        for rule in item["filter"].get("include", []):
            assert rule["domain"] in ("sensor", "binary_sensor")
            assert {"sf_source", "sf_metric"} <= rule["attributes"].keys()
            assert isinstance(rule["state"], str)


def test_standalone_dashboard_matches_overview_examples():
    raw = (EXAMPLES / "standalone-dashboard.yaml").read_text(encoding="utf-8")
    assert raw == dashboard(standalone=True)
    (view,) = yaml.safe_load(raw)["views"]
    cards = [item for section in view["sections"] for item in section["cards"]]
    assert len(cards) == 10
    for kind in (
        "server",
        "alerts",
        "power",
        "map",
        "production",
        "resources",
        "storage",
        "factory",
        "fluids",
        "planner",
    ):
        snippet = yaml.safe_load(
            (EXAMPLES / "standalone" / f"{kind}.yaml").read_text(encoding="utf-8")
        )
        assert cards.count(snippet) == 1
        assert snippet["type"] == f"custom:satisfactory-{kind}"
        assert not snippet.get("show_controls")


def test_picker_presets_match_the_gallery():
    def types(card):
        if card["type"] == "grid":
            return set().union(*(types(child) for child in card["cards"]))
        assert not card.get("show_controls")
        return {card["type"].removeprefix("custom:satisfactory-")}

    assert set(CARD_TYPES) == {p.stem for p in (EXAMPLES / "standalone").glob("*.yaml")}
    for level in ("minimal", "balanced"):
        parsed = yaml.safe_load(
            (EXAMPLES / "grids" / f"{level}.yaml").read_text(encoding="utf-8")
        )
        assert types(parsed) <= set(PICKER_LEVELS[level])
        if level == "minimal":
            assert types(parsed) == set(PICKER_LEVELS[level])


def test_history_and_production_examples():
    def grid(name):
        config = yaml.safe_load(
            (EXAMPLES / "grids" / f"{name}.yaml").read_text(encoding="utf-8")
        )
        assert config["type"] == "grid" and not config["square"]
        return config["cards"]

    history = grid("history")
    assert {c["metric"] for c in history} == {"averageTickRate", "numConnectedPlayers"}
    assert all(
        c["type"] == "custom:satisfactory-trend" and c["compare_previous"]
        for c in history
    )
    tiles, anomalies, shortfalls = grid("production-insights")
    assert anomalies["filter"] == "anomaly" and shortfalls["filter"] == "sustained"
    assert tiles["cards"][0]["sustained_only"] and tiles["cards"][2]["show_comparison"]


def test_unit_grid_examples():
    kinds = {"metric", "item", "circuit", "pipe", "machine", "stock"}
    additions = {
        "production-target",
        "bottleneck",
        "trend",
        "mini-map",
        "player",
        "production-line",
        "alert-counter",
        "storage-depletion",
    }
    types = set()
    new_cards = []
    for kind in kinds | additions:
        example = yaml.safe_load(
            (EXAMPLES / "standalone" / f"{kind}.yaml").read_text(encoding="utf-8")
        )
        assert example["type"] == f"custom:satisfactory-{kind}"
        types.add(example["type"])
        if kind in additions:
            new_cards.append(example)
    present = set()
    for name in ("native", "factory", "compact", "operations"):
        example = yaml.safe_load(
            (EXAMPLES / "grids" / f"{name}.yaml").read_text(encoding="utf-8")
        )
        assert example["type"] == "grid" and example["square"] is False
        assert example["columns"] == 2
        if name == "operations":
            assert all(example["cards"].count(card) == 1 for card in new_cards)
            assert {
                (card["type"], card.get("metric"))
                for card in example["cards"]
                if card not in new_cards
            } == {
                ("custom:satisfactory-circuit", "runtime"),
                ("custom:satisfactory-circuit", "reserve"),
                ("custom:satisfactory-metric", "generator_health"),
                ("custom:satisfactory-metric", "factory_efficiency"),
            }
        for card in example["cards"]:
            if name == "native":
                assert card["type"] == "custom:satisfactory-metric"
                assert card["metric"] in (
                    "numConnectedPlayers",
                    "averageTickRate",
                    "gamePhase",
                    "totalGameDuration",
                )
            assert "entry" not in card and "entity" not in card
            assert not card.get("show_controls") and card.get("tap_action") != "toggle"
            present.add(card["type"])
    assert types <= present


@pytest.mark.asyncio
async def test_live_card_templates(tmp_path):
    hass = HomeAssistant(str(tmp_path))
    hass.config_entries = MagicMock()
    hass.config_entries.async_entries.return_value = []
    hass.config_entries.async_get_entry.side_effect = lambda key: SimpleNamespace(
        title=key.title()
    )
    hass.config_entries.async_wait_initialized = AsyncMock()
    dr.async_setup(hass)
    await dr.async_load(hass, load_empty=True)
    await er.async_load(hass, load_empty=True)

    def render(name):
        config = card(name)
        text = (
            config["content"] if "content" in config else config["filter"]["template"]
        )
        with patch(
            "homeassistant.helpers.entity.entity_sources",
            return_value={
                eid: {"domain": "satisfactory"}
                for eid in hass.states.async_entity_ids()
            },
        ):
            return Template(text, hass).async_render()

    def reading(entry, source, group, metric, value):
        domain = "binary_sensor" if value in ("on", "off") else "sensor"
        # Deliberately use IDs unrelated to the server, save or metric name.
        eid = f"{domain}.renamed_{len(hass.states.async_entity_ids())}"
        hass.states.async_set(
            eid,
            value,
            {
                "sf_entry": entry,
                "sf_source": source,
                "sf_id": group,
                "sf_metric": metric,
                "sf_label": "Grid 0" if source == "getPower" else "Factory",
            },
        )
        return eid

    hass.states.async_set("sensor.old_save", "unavailable")
    assert "Waiting" in render("server-status")
    assert render("power-history") == []
    assert not render("factory-summary")
    assert not render("power-reserve")
    reading("east", "server", "native", "online", "on")
    reading("west", "server", "native", "online", "off")
    reading("east", "server", "native", "numConnectedPlayers", "0")
    reading("east", "server", "native", "playerLimit", "6")
    server = render("server-status")
    assert "East · Online" in server and "West · Offline" in server
    assert "0 / 6" in server and "FRM" not in server
    reading("east", "getSessionInfo", "session", "ready", "on")
    reading("east", "getSessionInfo", "session", "paused", "on")
    assert "Paused" in render("server-status")

    for key, num in (
        ("count", 10),
        ("producing", 7),
        ("idle", 1),
        ("standby", 2),
        ("unpowered", 0),
    ):
        reading("east", "getFactory", "summary", key, str(num))
    assert "| Factory | 7/10 | 1 | 2 | 0 |" in render("factory-summary")

    lines = {}
    for entry in ("east", "west"):
        lines[entry] = {
            reading(entry, "getPower", "0", key, "100")
            for key in ("PowerConsumed", "PowerProduction", "PowerCapacity")
        }
    for key, value in (
        ("BatteryCapacity", "500"),
        ("BatteryPercent", "42.5"),
        ("headroom", "-5"),
        ("draining", "on"),
        ("BatteryTimeEmpty", "61"),
    ):
        reading("east", "getPower", "0", key, value)
    reserves = render("power-reserve")
    assert "| Grid 0 | -5.0 | 42.5% | 2 min |" in reserves
    assert "| Grid 0 | — | — | — |" in reserves
    charts = render("power-history")
    assert len(charts) == 2
    for chart in charts:
        assert chart["type"] == "history-graph"
        entry = chart["title"].split()[0].lower()
        assert {line["entity"] for line in chart["entities"]} == lines[entry]
