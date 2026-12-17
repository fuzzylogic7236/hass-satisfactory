"""Recording profiles, HA statistics and registry-backed Recorder export."""

from types import MappingProxyType
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
import yaml
from homeassistant.components.sensor import SensorStateClass
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import Context, HomeAssistant
from homeassistant.exceptions import Unauthorized
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.entityfilter import INCLUDE_EXCLUDE_FILTER_SCHEMA

from custom_components.satisfactory import async_setup
from custom_components.satisfactory.config_flow import PollingOptions
from custom_components.satisfactory.const import DOMAIN
from custom_components.satisfactory.coordinator import Hub
from custom_components.satisfactory.metrics import Reading, metric_unique_id
from custom_components.satisfactory.recording import (
    GET_RECORDER_YAML,
    recorder_export,
    should_record,
)
from custom_components.satisfactory.sensor import MetricSensor
from custom_components.satisfactory.validation import vol


def make_entry(profile=None):
    return ConfigEntry(
        domain=DOMAIN,
        title="Server",
        version=1,
        minor_version=1,
        source="user",
        unique_id=profile or "default",
        discovery_keys=MappingProxyType({}),
        subentries_data=[],
        data={"host": "test", "password": "never-export"},
        options={"recording_profile": profile} if profile else {},
    )


@pytest.mark.asyncio
async def test_profile_selector_and_upgrade_default(tmp_path):
    hass = HomeAssistant(str(tmp_path))
    hass.config_entries = MagicMock()
    for old, default in [
        (None, "balanced"),
        ("minimal", "minimal"),
        ("detailed", "detailed"),
    ]:
        item = make_entry(old)
        hass.config_entries.async_get_known_entry.return_value = item
        flow = PollingOptions()
        flow.hass, flow.handler = hass, item.entry_id
        schema = (await flow.async_step_init())["data_schema"]
        assert schema({})["recording_profile"] == default
        assert schema({"recording_profile": "detailed"})["machines"] is False
        with pytest.raises(vol.Invalid):
            schema({"recording_profile": "unknown"})


@pytest.mark.parametrize("profile", ["minimal", "balanced", "detailed"])
def test_recording_policy(profile):
    for source, metric in [
        ("server", "online"),
        ("getSessionInfo", "ready"),
        ("getPower", "PowerConsumed"),
        ("getPower", "fuse"),
        ("getPower", "peak_risk"),
        ("getSwitches", "state"),
        ("getPipes", "problem"),
        ("getProdStats", "shortage"),
        ("getProdStats", "sustained_shortage"),
        ("getProdStats", "production_anomaly"),
    ]:
        assert should_record(profile, source, "1", metric)
    assert should_record(profile, "getGenerators", "summary", "generator_warning")
    for source, group, metric in [
        ("server", "native", "totalGameDuration"),
        ("getSessionInfo", "session", "clock"),
        ("getSessionInfo", "session", "playtime"),
        ("getFactory", "group:Steel:Plate", "run"),
        ("getExtractor", "miner", "status"),
        ("getGenerators", "one", "tank_Water"),
        ("getPipes", "1", "flow"),
    ]:
        assert should_record(profile, source, group, metric) == (profile == "detailed")
    for source, group, metric in [
        ("getSessionInfo", "session", "days"),
        ("getProdStats", "iron", "made"),
        ("getProdStats", "iron", "coverage"),
        ("getFactory", "summary", "blocked"),
        ("getFactory", "summary", "count"),
        ("getGenerators", "summary", "productivity"),
    ]:
        assert should_record(profile, source, group, metric) == (profile != "minimal")
    assert not should_record(profile, "map", "map", "map")


@pytest.mark.asyncio
@pytest.mark.parametrize("profile", ["minimal", None, "detailed"])
async def test_statistics_leave_live_entities_intact(tmp_path, profile):
    hass = HomeAssistant(str(tmp_path))
    hub = Hub(hass, make_entry(profile), None, None)

    def sensor(source, group, metric, unit=None):
        value = Reading("Test", 24, unit, attrs={"location": {"x": 17}})
        hub._apply(source, "save", {group: ("Test", {metric: value})}, True)
        uid = metric_unique_id(
            hub.entry.entry_id, "save", source, group, metric, "sensor"
        )
        entity = MetricSensor(hub, uid)
        assert entity.native_value == 24
        assert entity.native_unit_of_measurement == unit
        assert entity.extra_state_attributes["location"] == {"x": 17}
        assert entity.extra_state_attributes["sf_id"] == group
        assert {
            "location",
            "players",
            "production_per_minute",
            "sf_id",
        } <= entity._unrecorded_attributes
        return entity.state_class

    measurement = SensorStateClass.MEASUREMENT
    summary = None if profile == "minimal" else measurement
    detail = measurement if profile == "detailed" else None
    assert sensor("server", "native", "numConnectedPlayers") == measurement
    assert sensor("server", "native", "averageTickRate") == measurement
    assert sensor("server", "native", "activeSessionName") is None
    assert sensor("getPower", "0", "PowerProduction", "MW") == measurement
    assert sensor("getProdStats", "iron", "made", "/min") == summary
    assert sensor("getExtractor", "summary", "count") == summary
    assert sensor("getGenerators", "one", "output", "MW") == detail
    assert sensor("getPipes", "0", "flow", "m³/min") == detail


@pytest.mark.asyncio
async def test_admin_export_uses_current_registry_across_saves_and_entries(tmp_path):
    hass = HomeAssistant(str(tmp_path))
    balanced, minimal, detailed = (
        make_entry(),
        make_entry("minimal"),
        make_entry("detailed"),
    )
    entries = {e.entry_id: e for e in (balanced, minimal, detailed)}
    hass.config_entries = MagicMock()
    hass.config_entries.async_get_entry.side_effect = entries.get
    hass.config_entries.async_entries.return_value = list(entries.values())
    hass.config_entries.async_wait_initialized = AsyncMock()
    dr.async_setup(hass)
    await dr.async_load(hass, load_empty=True)
    await er.async_load(hass, load_empty=True)
    registry = er.async_get(hass)
    with patch("custom_components.satisfactory.register", new_callable=AsyncMock):
        assert await async_setup(hass, {})

    def add(entry, uid, name, domain="sensor", platform=DOMAIN):
        return registry.async_get_or_create(
            domain,
            platform,
            entry.entry_id + uid,
            config_entry=entry,
            suggested_object_id=name,
        ).entity_id

    tick = add(balanced, "_server_averageTickRate", "tick")
    empty = yaml.safe_load(recorder_export(hass)["yaml"])
    assert empty == {"recorder": {"exclude": {"entities": []}}}
    assert INCLUDE_EXCLUDE_FILTER_SCHEMA(empty["recorder"])(tick)
    old = add(balanced, ":old:getFactory:actor:1:draw:sensor", "old_machine")
    renamed = registry.async_update_entity(
        old, new_entity_id="sensor.renamed_motor"
    ).entity_id
    clock = add(balanced, "::getSessionInfo:session:clock:sensor", "game_time")
    line = add(balanced, ":new:getFactory:group:a:b:run:switch", "line", "switch")
    add(balanced, ":new:getFactory:summary:count:sensor", "buildings")
    add(
        balanced, ":new:getPipes:1:problem:binary_sensor", "pipe_alert", "binary_sensor"
    )
    add(balanced, ":old:getProdStats:item:net:sensor", "iron")
    add(balanced, ":bad", "unknown")
    add(balanced, ":new:getPipes:1:fill:sensor", "other_integration", platform="other")
    production = add(minimal, ":old:getProdStats:item:net:sensor", "net")
    legacy = add(minimal, "_factory", "original_factory")
    add(detailed, ":new:getPipes:1:fill:sensor", "water")
    map_id = add(detailed, "_map", "original_map")

    async def export(user_id=None):
        return await hass.services.async_call(
            DOMAIN,
            GET_RECORDER_YAML,
            {},
            blocking=True,
            return_response=True,
            context=Context(user_id=user_id),
        )

    hass.auth = MagicMock()
    hass.auth.async_get_user = AsyncMock(return_value=MagicMock(is_admin=False))
    with pytest.raises(Unauthorized):
        await export("viewer")
    hass.auth.async_get_user.return_value.is_admin = True
    result = await export("admin")
    hass.config_entries.async_entries.assert_called_with(DOMAIN)
    expected = sorted([renamed, clock, line, production, legacy, map_id])
    assert result["excluded_count"] == len(expected)
    assert result["server_count"] == 3
    config = yaml.safe_load(result["yaml"])
    assert config == {"recorder": {"exclude": {"entities": expected}}}
    included = INCLUDE_EXCLUDE_FILTER_SCHEMA(config["recorder"])
    assert included(tick) and included("sensor.unrelated")
    assert not any(included(eid) for eid in expected)
    assert "never-export" not in result["yaml"]
    registry.async_remove(renamed)
    assert renamed not in (await export())["yaml"]
