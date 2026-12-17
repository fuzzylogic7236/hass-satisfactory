"""Run the automation blueprints in HA with simulated telemetry, lights and speakers."""

import asyncio
import logging
import shutil
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
import pytest_asyncio
import yaml
from homeassistant import loader
from homeassistant.components.automation.config import async_validate_config_item
from homeassistant.components.light import LIGHT_TURN_ON_SCHEMA
from homeassistant.components.persistent_notification.services import (
    async_setup_services,
)
from homeassistant.core import Context, HomeAssistant
from homeassistant.helpers import condition, script, trigger
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util

BLUEPRINTS = Path(__file__).resolve().parents[1] / "blueprints"
STRIP = "light.monitor"
EFFECTS = ["Solid", "Breathe", "Rainbow", "Scan"]
LOGGER = logging.getLogger(__name__)


@pytest_asyncio.fixture
async def home(tmp_path):
    shutil.copytree(BLUEPRINTS, tmp_path / "blueprints")
    hass = HomeAssistant(str(tmp_path))
    hass.config.safe_mode = True
    hass.config_entries = MagicMock()
    hass.config_entries.async_entries.return_value = []
    hass.config_entries.async_get_entry.return_value.disabled_by = None
    hass.config_entries.async_wait_initialized = AsyncMock()
    loader.async_setup(hass)
    dr.async_setup(hass)
    await dr.async_load(hass, load_empty=True)
    await er.async_load(hass, load_empty=True)
    await trigger.async_setup(hass)
    await condition.async_setup(hass)
    async_setup_services(hass)
    calls = []

    async def turn_on(call):
        assert call.data["entity_id"] == [STRIP]
        calls.append(call.data)
        attrs = {**hass.states.get(STRIP).attributes, **call.data}
        if "brightness_pct" in call.data:
            attrs["brightness"] = round(call.data["brightness_pct"] * 255 / 100)
        hass.states.async_set(STRIP, "on", attrs)

    hass.services.async_register(
        "light", "turn_on", turn_on, cv.make_entity_service_schema(LIGHT_TURN_ON_SCHEMA)
    )
    hass.states.async_set(STRIP, "on", {"effect_list": EFFECTS, "effect": "Solid"})
    removers = []

    async def install(name, **inputs):
        config = await async_validate_config_item(
            hass,
            "automation",
            {"use_blueprint": {"path": f"satisfactory/{name}.yaml", "input": inputs}},
        )
        actions = script.Script(
            hass, config["actions"], name, "automation", script_mode=config["mode"]
        )
        checks = await condition.async_conditions_from_config(
            hass, config.get("conditions", []), LOGGER, name
        )

        async def run(variables, context=None):
            if checks(variables):
                return await actions.async_run(variables, context or Context())
            return None

        remove = await trigger.async_initialize_triggers(
            hass, config["triggers"], run, "automation", name, LOGGER.log
        )
        assert remove
        removers.append(remove)
        return actions

    async def change(entity, state, **attrs):
        hass.states.async_set(entity, state, attrs)
        await hass.async_block_till_done()

    yield hass, install, change, calls
    for remove in removers:
        remove()


@pytest.mark.asyncio
async def test_guide_examples_resolve_to_valid_blueprints(home):
    _, install, _, _ = home
    guide = (BLUEPRINTS / "README.md").read_text(encoding="utf-8")
    examples = guide.split("```yaml\n")[1:]
    assert len(examples) == 2
    for block in examples:
        config = yaml.safe_load(block.split("```", 1)[0])["use_blueprint"]
        assert config["path"].startswith("satisfactory/")
        await install(Path(config["path"]).stem, **config["input"])


@pytest.mark.asyncio
async def test_office_sky(home):
    _hass, install, change, calls = home
    await install("office-sky", clock="sensor.sky", strip=STRIP)
    for invalid in ("unknown", "unavailable", "24:00", "12:60", "0"):
        await change("sensor.sky", invalid, sf_metric="clock")
    assert not calls
    await change("sensor.sky", "12:00", sf_metric="clock")
    assert calls[-1]["rgb_color"] == (255, 245, 228)
    assert calls[-1]["brightness_pct"] == 55
    await change("sensor.sky", "17:15", sf_metric="clock")
    assert calls[-1]["rgb_color"] == (255, 186, 126)
    await change("sensor.sky", "23:59", sf_metric="clock")
    assert calls[-1]["brightness_pct"] == 12
    await change("sensor.sky", "00:00", sf_metric="clock")
    await change(STRIP, "off")
    await change("sensor.sky", "12:00", sf_metric="clock")
    assert len(calls) == 3
    await change(STRIP, "on", effect_list=EFFECTS)
    assert len(calls) == 4


@pytest.mark.asyncio
async def test_sky_occupancy_and_custom_levels(home):
    _hass, install, change, calls = home
    await install(
        "office-sky",
        clock="sensor.sky",
        strip=STRIP,
        day=75,
        night=5,
        palette="vivid",
        only_when=[
            {"condition": "state", "entity_id": "input_boolean.play", "state": "on"}
        ],
    )
    await change("input_boolean.play", "off")
    await change("sensor.sky", "06:00", sf_metric="clock")
    assert not calls
    await change("input_boolean.play", "on")
    await change("sensor.sky", "12:00", sf_metric="clock")
    assert calls[-1]["rgb_color"] == (60, 193, 255)
    assert calls[-1]["brightness_pct"] == 75
    await change("sensor.sky", "00:00", sf_metric="clock")
    assert calls[-1]["brightness_pct"] == 5


@pytest.mark.asyncio
async def test_grid_priority_and_recovery(home):
    hass, install, change, calls = home
    registry = er.async_get(hass)
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id="test", identifiers={("satisfactory", "grid")}
    )
    grid = {}
    for name, metric, domain in (
        ("load", "load", "sensor"),
        ("fuse", "fuse", "binary_sensor"),
        ("battery", "draining", "binary_sensor"),
    ):
        grid[name] = registry.async_get_or_create(
            domain, "satisfactory", name, device_id=device.id, suggested_object_id=name
        ).entity_id
        hass.states.async_set(grid[name], "off", {"sf_metric": metric})

    await install("grid-backlight", strip=STRIP, **grid)
    await change(grid["load"], "50", sf_metric="load")
    await change(grid["load"], "74", sf_metric="load")
    assert len(calls) == 1 and calls[0]["rgb_color"] == (0, 255, 185)
    await change(grid["load"], "75", sf_metric="load")
    assert calls[-1]["rgb_color"] == (255, 165, 20)
    await change(grid["load"], "90", sf_metric="load")
    assert calls[-1]["rgb_color"] == (255, 70, 0)
    await change(grid["battery"], "on", sf_metric="draining")
    assert calls[-1]["effect"] == "Breathe"
    await change(grid["load"], "105", sf_metric="load")
    assert calls[-1]["rgb_color"] == (255, 22, 0)
    await change(grid["fuse"], "on", sf_metric="fuse")
    await change(grid["load"], "unknown", sf_metric="load")
    assert calls[-1]["rgb_color"] == (255, 0, 0)
    assert calls[-1]["effect"] == "Breathe"
    await change(grid["load"], "unavailable")
    await change(grid["fuse"], "off", sf_metric="fuse")
    await change(grid["battery"], "off", sf_metric="draining")
    assert len(calls) == 6
    await change(grid["load"], "20", sf_metric="load")
    assert calls[-1]["effect"] == "Solid"
    assert calls[-1]["rgb_color"] == (0, 255, 185)
    assert all("brightness_pct" not in call for call in calls)


@pytest.mark.asyncio
async def test_beacon_ignores_reconnect_and_respects_power_off(home):
    hass, install, change, calls = home
    players = "sensor.friends"
    attrs = {"sf_metric": "numConnectedPlayers"}
    await install("pioneer-beacon", strip=STRIP, players=players, seconds=1)
    for count in ("1", "unavailable", "2"):
        await change(players, count, **attrs)
    assert not calls
    await change(players, "3", **attrs)
    assert [call["effect"] for call in calls] == ["Rainbow", "Solid"]
    hass.states.async_set(players, "2", attrs)
    async with asyncio.timeout(2):
        while len(calls) < 3:
            await asyncio.sleep(0.01)
    await change(STRIP, "off")
    assert [call["effect"] for call in calls] == ["Rainbow", "Solid", "Scan"]
    assert hass.states.is_state(STRIP, "off")


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("metric", "fault", "healthy", "detail"),
    [
        ("shortage", "on", "off", "Consumption"),
        ("online", "off", "on", "unreachable"),
        ("sustained_shortage", "on", "off", "Bottleneck"),
        ("production_anomaly", "on", "off", "Output"),
    ],
)
async def test_factory_watch(home, metric, fault, healthy, detail):
    hass, install, change, _calls = home
    reading = "binary_sensor.renamed"
    await install("factory-watch", reading=reading, seconds=0)
    await change(reading, fault, sf_metric=metric, friendly_name="Factory")
    notices = hass.data["persistent_notification"]
    notice = notices["satisfactory_watch_renamed"]
    assert detail in notice["message"] and "Factory" in notice["title"]
    await change(reading, "unavailable")
    assert notices
    await change(reading, healthy, sf_metric=metric)
    assert not notices


@pytest.mark.asyncio
async def test_transient_fault_cancels_pending_notification(home):
    hass, install, change, _calls = home
    reading = "binary_sensor.fuse"
    watch = await install("factory-watch", reading=reading)
    hass.states.async_set(reading, "on", {"sf_metric": "fuse"})
    async with asyncio.timeout(2):
        while not watch.is_running:
            await asyncio.sleep(0.01)
        await change(reading, "off", sf_metric="fuse")
    assert not hass.data.get("persistent_notification")


def register_reading(hass, device, metric, value, domain="sensor", **attrs):
    """Link related metrics by HA device, with no assumptions about their entity IDs."""
    entity = er.async_get(hass).async_get_or_create(
        domain, "satisfactory", metric, device_id=device.id, suggested_object_id=metric
    )
    assert not entity.disabled_by
    hass.states.async_set(entity.entity_id, value, {"sf_metric": metric, **attrs})
    return entity.entity_id


@pytest.mark.asyncio
async def test_piper_battery_and_recovery(home):
    hass, install, change, _calls = home
    spoken = []

    async def speak(call):
        spoken.append(call.data)

    hass.services.async_register("tts", "speak", speak)
    # A fresh TTS provider reports unknown until it has spoken once.
    hass.states.async_set("tts.piper", "unknown")
    hass.states.async_set("media_player.desk", "idle")
    grid = dr.async_get(hass).async_get_or_create(
        config_entry_id="test", identifiers={("satisfactory", "grid")}
    )
    battery = register_reading(hass, grid, "draining", "off", "binary_sensor")
    register_reading(hass, grid, "BatteryTimeEmpty", "245")
    await install(
        "piper-announcer",
        reading=battery,
        speaker="media_player.desk",
        piper="tts.piper",
        all_clear=True,
        start="00:00:00",
        end="00:00:00",
    )
    attrs = {"sf_metric": "draining", "sf_label": "Grid 3"}
    for state in ("unavailable", "on", "unknown", "off"):
        await change(battery, state, **attrs)
    assert not spoken
    await change(battery, "on", **attrs)
    assert (
        spoken[0]["message"]
        == "Grid 3 is running on battery reserves. About 5 minutes remaining."
    )
    assert spoken[0]["entity_id"] == ["tts.piper"]
    assert spoken[0]["media_player_entity_id"] == "media_player.desk"
    await change(battery, "off", **attrs)
    assert spoken[1]["message"] == "Grid 3. Battery drain has stopped."
    await change("media_player.desk", "unavailable")
    await change(battery, "on", **attrs)
    assert len(spoken) == 2


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("metric", "text"),
    [
        ("online", "unreachable"),
        ("fuse", "has tripped"),
        ("overload", "more power"),
        ("shortage", "Production shortfall"),
        ("production_anomaly", "down 35 percent"),
        ("sustained_shortage", "short for 5 minutes"),
        ("peak_risk", "Peak demand"),
        ("generator_warning", "Generator warning"),
        ("problem", "Flow warning"),
    ],
)
async def test_piper_faults_respect_quiet_hours(home, metric, text):
    hass, install, change, _calls = home
    spoken = []

    async def speak(call):
        spoken.append(call.data["message"])

    hass.services.async_register("tts", "speak", speak)
    hass.states.async_set("tts.piper", "unknown")
    hass.states.async_set("media_player.desk", "idle")
    reading = "binary_sensor.watched"
    await install(
        "piper-announcer",
        reading=reading,
        speaker="media_player.desk",
        piper="tts.piper",
    )
    attrs = {
        "sf_metric": metric,
        "sf_label": "Main grid",
        "shortfall_minutes": 5,
        "drop_percent": 35.2,
    }
    healthy, fault = ("on", "off") if metric == "online" else ("off", "on")
    hass.states.async_set(reading, healthy, attrs)
    now = dt_util.now()
    with patch.object(dt_util, "now", return_value=now.replace(hour=23)):
        await change(reading, fault, **attrs)
    assert not spoken
    with patch.object(dt_util, "now", return_value=now.replace(hour=12)):
        await change(reading, healthy, **attrs)
        await change(reading, fault, **attrs)
        await change(reading, healthy, **attrs)
    assert len(spoken) == 1 and text in spoken[0]


@pytest.mark.asyncio
async def test_satellite_announces_only_real_joins_when_idle(home):
    hass, install, change, _calls = home
    spoken = []

    async def announce(call):
        spoken.append(call.data)

    hass.services.async_register("assist_satellite", "announce", announce)
    satellite = "assist_satellite.office"
    await change(satellite, "idle")
    await install(
        "piper-announcer",
        reading="sensor.players",
        speaker=satellite,
        start="00:00:00",
        end="00:00:00",
    )
    for count in ("0", "1", "3", "2", "unavailable", "4"):
        await change("sensor.players", count, sf_metric="numConnectedPlayers")
    await change(satellite, "listening")
    await change("sensor.players", "5", sf_metric="numConnectedPlayers")
    assert [call["message"] for call in spoken] == [
        "Welcome back, pioneer. Your shift has begun.",
        "2 pioneers joined the server. 3 now online.",
    ]
    assert spoken[0]["entity_id"] == [satellite] and not spoken[0]["preannounce"]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("metric", "fault", "message"),
    [("online", "off", "Server unreachable"), ("production_anomaly", "on", "down 46")],
)
async def test_actionable_alerts(home, metric, fault, message):
    hass, install, change, _calls = home
    reading = "binary_sensor.watched"
    healthy = "off" if fault == "on" else "on"
    sent = []
    attrs = {"sf_metric": metric, "drop_percent": 46, "friendly_name": "Test reading"}

    async def notify(call):
        sent.append(call.data)

    async def wait_for(count):
        async with asyncio.timeout(2):
            while len(sent) < count:
                await asyncio.sleep(0.01)

    def tap(action):
        hass.bus.async_fire("mobile_app_notification_action", {"action": action})

    hass.services.async_register("notify", "mobile_app_test", notify)
    hass.states.async_set(reading, healthy, attrs)
    actions = await install(
        "mobile-alert",
        reading=reading,
        reminder=1,
        phone="notify.mobile_app_test",
        dashboard="/dashboard-factory/grid",
    )
    try:
        hass.states.async_set(reading, fault, attrs)
        await wait_for(1)
        assert message in sent[0]["message"]
        link, ack, later = sent[0]["data"]["actions"]
        assert link["uri"] == "/dashboard-factory/grid" and link["action"] == "URI"
        assert ack["action"].startswith("SF_ACK_") and later["action"].startswith(
            "SF_LATER_"
        )
        tag = sent[0]["data"]["tag"]
        tap(ack["action"])
        await wait_for(2)
        assert sent[1]["message"] == "clear_notification"
        await change(reading, healthy, **attrs)
        assert len(sent) == 3
        hass.states.async_set(reading, fault, attrs)
        await wait_for(4)
        new_later = sent[3]["data"]["actions"][2]["action"]
        assert new_later != later["action"]
        tap(later["action"])
        hass.states.async_set(reading, fault, {**attrs, "drop_percent": 55})
        await asyncio.sleep(0.03)
        assert len(sent) == 4
        tap(new_later)
        await wait_for(6)
        assert sent[5]["message"].startswith("Still active")
        assert len(sent[5]["data"]["actions"]) == 1
        await change(reading, healthy, **attrs)
        assert sent[-1]["message"] == "clear_notification"
        assert all(x["data"]["tag"] == tag for x in sent)
        hass.states.async_set(reading, fault, attrs)
        await wait_for(8)
        tap(sent[7]["data"]["actions"][2]["action"])
        await wait_for(9)
        await change(reading, "unavailable")
        assert len(sent) == 9 and not actions.is_running
    finally:
        await actions.async_stop()


@pytest.mark.asyncio
async def test_mobile_alert_limits_target_and_path(home):
    hass, install, change, _calls = home
    sent = []

    async def notify(call):
        sent.append(call.data)

    for idx, (action, path) in enumerate(
        [
            ("other_service", "/lovelace"),
            ("mobile_app_test", "//external.invalid"),
            ("mobile_app_test", "https://external.invalid"),
        ]
    ):
        reading = f"binary_sensor.alert_{idx}"
        hass.services.async_register("notify", action, notify)
        hass.states.async_set(reading, "on", {"sf_metric": "online"})
        await install(
            "mobile-alert", reading=reading, phone="notify." + action, dashboard=path
        )
        await change(reading, "off", sf_metric="online")
    assert not sent


@pytest.mark.asyncio
async def test_voice_briefing(home):
    hassil = pytest.importorskip("hassil")
    pytest.importorskip("home_assistant_intents")
    pytest.importorskip("gazetteer_matcher")
    from homeassistant.components.conversation import (
        ConversationInput,
        get_agent_manager,
    )

    hass, install, change, _calls = home
    server, grid = (
        dr.async_get(hass).async_get_or_create(
            config_entry_id="test", identifiers={("satisfactory", key)}
        )
        for key in ("server", "grid")
    )
    online = register_reading(
        hass, server, "online", "on", "binary_sensor", sf_entry="east"
    )
    register_reading(hass, server, "numConnectedPlayers", "2")
    register_reading(hass, server, "techTier", "5")
    clock = register_reading(hass, server, "clock", "17:05")
    load = register_reading(hass, grid, "load", "93.4", sf_entry="east")
    fuse = register_reading(hass, grid, "fuse", "off", "binary_sensor")
    await install("factory-briefing", server=online, load=load)
    manager = get_agent_manager(hass)
    sources = {}
    manager.subscribe_intents(sources.update)()
    intents = hassil.Intents.from_dict({"language": "en", **sources["trigger"]})

    async def ask(text):
        match = hassil.recognize(text, intents)
        assert match
        request = ConversationInput(
            text=text,
            context=Context(),
            conversation_id=None,
            device_id=None,
            satellite_id=None,
            language="en",
            agent_id="homeassistant",
        )
        return await manager.get_trigger_callback(match.intent.name)(request, match)

    status = "how is the factory"
    time = "what time is it in satisfactory"
    assert await ask(status) == (
        "The factory is online. 2 pioneers are connected. Tech tier 5. Grid load is 93 percent."
    )
    assert await ask(time) == "It's 5:05 P.M. in Satisfactory."
    await change(clock, "00:00", sf_metric="clock")
    assert await ask(time) == "It's 12:00 A.M. in Satisfactory."
    await change(fuse, "on", sf_metric="fuse")
    await change(load, "unknown", sf_metric="load", sf_entry="east")
    assert "fuse has tripped" in await ask(status)
    await change(load, "35", sf_metric="load", sf_entry="west")
    assert "can't read the selected grid" in await ask(status)
    await change(online, "off", sf_metric="online")
    assert await ask(status) == "The Satisfactory server is unreachable."
