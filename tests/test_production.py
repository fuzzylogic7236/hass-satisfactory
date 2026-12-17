"""Offline checks for production history, reset boundaries and entity discovery."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from homeassistant.core import HomeAssistant

from custom_components.satisfactory.binary_sensor import MetricBinary
from custom_components.satisfactory.config_flow import PollingOptions
from custom_components.satisfactory.coordinator import Hub, Processed, slug
from custom_components.satisfactory.metrics import items
from custom_components.satisfactory.production import ProductionHistory
from custom_components.satisfactory.validation import vol


def material(made=100, used=110, name="Plate"):
    return {"Name": name, "CurrentProd": made, "CurrentConsumed": used, "MaxProd": 150}


def sample(history, now, made=100, used=110):
    groups = items([material(made, used)], {})
    history.update(groups, now)
    return groups["Plate"][1]


def test_shortfall_uses_elapsed_time_not_poll_count():
    h = ProductionHistory({}, 60)
    for now in (0, 60, 120, 240, 299):
        props = sample(h, now)
        assert props["shortage"].value and not props["sustained_shortage"].value
    sustained = sample(h, 300)["sustained_shortage"]
    assert sustained.value and sustained.attrs["shortfall_minutes"] == 5
    assert not sample(h, 360, used=100)["sustained_shortage"].value
    assert not sample(h, 420)["sustained_shortage"].value
    assert sample(h, 480, used=None)["sustained_shortage"].value is None
    assert sample(h, 540)["sustained_shortage"].attrs["shortfall_minutes"] == 0


def test_drop_needs_two_samples_and_keeps_preincident_baseline():
    h = ProductionHistory({}, 60)
    for i in range(5):
        props = sample(h, i * 60)
        assert props["production_anomaly"].value is None
        assert not props["made"].attrs
    low = sample(h, 300, 70)
    assert low["made"].attrs == {"previous_average": 100, "change_percent": -30}
    assert not low["production_anomaly"].value
    for i in range(6, 16):
        alert = sample(h, i * 60, 0)["production_anomaly"]
        assert alert.value
        assert alert.attrs == {
            "baseline_rate": 100,
            "drop_percent": 100,
            "threshold_percent": 30,
        }
    recovered = sample(h, 960, 95)
    assert not recovered["production_anomaly"].value
    assert recovered["made"].attrs == {"previous_average": 0}
    assert len(h.items["Plate"].rates) == 5


def test_partial_samples_and_short_dips_do_not_confirm_outages():
    h = ProductionHistory({"output_drop_percent": 50, "shortfall_minutes": 1}, 60)
    for i in range(5):
        sample(h, i * 60)
    assert sample(h, 300, 60)["sustained_shortage"].value
    assert not sample(h, 360, 60)["production_anomaly"].value
    for i, amount in enumerate([0, 100, 0, 0], 7):
        assert not sample(h, i * 60, amount)["production_anomaly"].value
    partial = sample(h, 660, None)
    assert partial["production_anomaly"].value is None
    assert partial["sustained_shortage"].value is None
    assert not sample(h, 720)["made"].attrs


@pytest.mark.parametrize("interrupt", ["pause", "missing", "gap"])
def test_independent_items_and_restarts(interrupt):
    h = ProductionHistory({}, 60)
    for i in range(6):
        groups = items([material(), material(10, 5, "Wire")], {})
        h.update(groups, i * 60)
    assert groups["Plate"][1]["sustained_shortage"].value
    assert not groups["Wire"][1]["sustained_shortage"].value
    if interrupt == "pause":
        assert sample(h, None)["sustained_shortage"].value is None
    elif interrupt == "missing":
        h.update(items([material(name="Wire")], {}), 360)
        assert list(h.items) == ["Wire"]
    after = sample(h, 481 if interrupt == "gap" else 420, 0)
    assert after["production_anomaly"].value is None
    assert not after["sustained_shortage"].value


@pytest.mark.asyncio
async def test_production_options_require_frm():
    entry = MagicMock(data={}, options={})
    with patch.object(PollingOptions, "config_entry", entry):
        schema = (await PollingOptions().async_step_init())["data_schema"]
        assert "shortfall_minutes" not in schema({})
        entry.data["frm_enabled"] = True
        schema = (await PollingOptions().async_step_init())["data_schema"]
        assert schema({})["shortfall_minutes"] == 5
        assert schema({})["output_drop_percent"] == 30
        for key, bad in (("shortfall_minutes", 0), ("output_drop_percent", 101)):
            with pytest.raises(vol.Invalid):
                schema({key: bad})


@pytest.mark.asyncio
async def test_hub_interruptions_invalidate_alerts_immediately(tmp_path):
    hass = HomeAssistant(str(tmp_path))
    entry = MagicMock(entry_id="local", options={"shortfall_minutes": 1})
    hub = Hub(hass, entry, AsyncMock(), AsyncMock(token=""))
    hub.save = slug("one")
    session = hub.feeds["getSessionInfo"]
    prod = hub.feeds["getProdStats"]
    session.data = [{"SessionName": "one"}]
    hub.publish("getSessionInfo")

    def poll(t):
        rows = [material()]
        prod.data = Processed(rows, items(rows, {}), hub.sample_epoch)
        with patch(
            "custom_components.satisfactory.coordinator.monotonic", return_value=t
        ):
            hub.publish("getProdStats")

    poll(0)
    uid = next(
        key for key, r in hub.records.items() if r.metric == "sustained_shortage"
    )
    warning = MetricBinary(hub, uid)
    assert not warning.is_on and warning.device_class == "problem"
    poll(60)
    assert warning.is_on
    hub.cache["storage"] = (60, {})
    hub.feeds["server"].data = {"isGamePaused": True}
    hub.publish("server")
    assert warning.is_on is None and "storage" not in hub.cache
    poll(120)
    assert warning.is_on is None
    hub.feeds["server"].data = {"isGamePaused": False}
    hub.publish("server")
    poll(180)
    assert not warning.is_on
    poll(240)
    assert warning.is_on
    prod.last_update_success = False
    hub.publish("getProdStats")
    assert not warning.available
    prod.last_update_success = True
    poll(300)
    assert not warning.is_on
    session.last_update_success = False
    hub.publish("getSessionInfo")
    assert warning.is_on is None
    session.last_update_success = True
    hub.publish("getSessionInfo")
    poll(360)
    session.data = []
    hub.publish("getSessionInfo")
    assert not warning.available and not hub.production.items
    assert not hub.frm.rows.called and not hub.frm.change.called


@pytest.mark.asyncio
async def test_resume_during_poll_keeps_rates_but_discards_sample(tmp_path):
    hass = HomeAssistant(str(tmp_path))
    entry = MagicMock(entry_id="local", options={})
    hub = Hub(hass, entry, AsyncMock(), AsyncMock(token=""))
    hub.save = slug("one")
    session = hub.feeds["getSessionInfo"]
    session.data = [{"SessionName": "one", "IsPaused": True}]
    hub.publish("getSessionInfo")

    async def resume(source):
        assert source == "getProdStats"
        session.data = [{"SessionName": "one", "IsPaused": False}]
        hub.publish("getSessionInfo")
        return [material()]

    hub.frm.rows.side_effect = resume
    prod = hub.feeds["getProdStats"]
    for expected in (0, 1):
        prod.data = await prod._async_update_data()
        hub.publish("getProdStats")
        assert len(hub.production.items) == expected
        made = next(r for r in hub.records.values() if r.metric == "made")
        assert made.available and made.reading.value == 100
    assert hub.frm.rows.await_count == 2
