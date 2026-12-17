"""Health, privacy, picker and large-map regressions using offline HA instances."""

import asyncio
import json
from inspect import unwrap
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from homeassistant.core import HomeAssistant
from homeassistant.helpers.update_coordinator import UpdateFailed

from custom_components.satisfactory.api import APIError, AuthenticationError, NotReady
from custom_components.satisfactory.config_flow import PollingOptions, valid_host
from custom_components.satisfactory.const import CARD_TYPES, picker_cards
from custom_components.satisfactory.coordinator import Hub
from custom_components.satisfactory.diagnostics import (
    async_get_config_entry_diagnostics,
)
from custom_components.satisfactory.health import Endpoint, snapshot
from custom_components.satisfactory.validation import vol
from custom_components.satisfactory.web import (
    dashboard_request,
    get_layer,
    markers,
    sync_picker,
)


def make_hub(tmp_path, frm=True):
    hass = HomeAssistant(str(tmp_path))
    entry = MagicMock(entry_id="private-id", options={"track": "private-items"})
    entry.data = {
        "host": "private-host",
        "password": "private-password",
        "frm_token": "private-secret",
    }
    mod = AsyncMock(token="private-secret") if frm else None
    hub = Hub(hass, entry, AsyncMock(), mod)
    hass.data["satisfactory"] = {entry.entry_id: hub}
    return hub


@pytest.mark.asyncio
async def test_picker_levels_and_validation(tmp_path):
    assert len(picker_cards({})) == len(CARD_TYPES) == 24
    assert len(picker_cards({"card_picker": "minimal"})) == 5
    assert len(picker_cards({"card_picker": "balanced"})) == 12
    assert picker_cards({"card_picker": "custom"}) == set()
    assert picker_cards(
        {"card_picker": "custom", "picker_cards": ["server", "bad"]}
    ) == {"server"}
    entry = make_hub(tmp_path).entry
    with patch.object(PollingOptions, "config_entry", entry):
        schema = (await PollingOptions().async_step_init())["data_schema"]
        assert schema({})["card_picker"] == "full"
        assert schema({"card_picker": "custom", "picker_cards": ["player", "map"]})[
            "picker_cards"
        ] == ["player", "map"]
        for values in ({"card_picker": "invalid"}, {"picker_cards": ["invalid"]}):
            with pytest.raises(vol.Invalid):
                schema(values)
    for valid in (
        "localhost",
        "games.lan",
        "10.0.0.1",
        "2001:db8::a",
        "host-name.local.",
    ):
        assert valid_host(valid)
    for bad in (
        "",
        "https://host",
        "host:7777",
        "a/b",
        "name@host",
        "host#bad",
        "host?query",
        "1.2.3.500",
        "-bad",
        "a..b",
        "a b",
        "server\nname",
    ):
        assert not valid_host(bad)


@pytest.mark.asyncio
async def test_picker_reload_and_union(tmp_path):
    hass = HomeAssistant(str(tmp_path))
    hass.config.components.add("frontend")
    hass.config_entries = MagicMock()
    entries = [
        SimpleNamespace(
            entry_id=str(i),
            disabled_by=None,
            options={"card_picker": "custom", "picker_cards": [card]},
        )
        for i, card in enumerate(("server", "player", "map"))
    ]
    entries[-1].disabled_by = "user"
    hass.config_entries.async_entries.return_value = entries
    frontend = MagicMock()
    with patch.dict("sys.modules", {"homeassistant.components.frontend": frontend}):
        sync_picker(hass)
        sync_picker(hass)
        frontend.add_extra_js_url.assert_called_once()
        url = frontend.add_extra_js_url.call_args.args[1]
        assert url.endswith("&cards=player,server")
        sync_picker(hass, removing="0")
        frontend.remove_extra_js_url.assert_called_once_with(hass, url)
        assert frontend.add_extra_js_url.call_args.args[1].endswith("&cards=player")


@pytest.mark.asyncio
async def test_health_delays_and_recovery(tmp_path):
    hub = make_hub(tmp_path, False)
    hub.native.state.return_value = {"numConnectedPlayers": 0}
    feed = hub.feeds["server"]
    # Use exact ticks on both sides of the whole-second stale threshold.
    with patch(
        "custom_components.satisfactory.health.monotonic", return_value=100.0
    ) as clock:
        feed.data = await feed._async_update_data()
        hub.publish("server")
        clock.return_value = 150.0
        assert snapshot(hub)["server"]["status"] == "ok"
        clock.return_value = 151.0
        assert snapshot(hub)["server"]["status"] == "stale"
    hub.native.state.side_effect = AuthenticationError("private-token")
    with pytest.raises(UpdateFailed):
        await feed._async_update_data()
    state = snapshot(hub)["server"]
    assert (
        state["failures"] == 1 and state["status"] == "auth" and state["last_success"]
    )
    hub.native.state.side_effect = None
    await feed._async_update_data()
    assert snapshot(hub)["server"]["status"] == "ok"
    assert snapshot(hub)["server"]["failures"] == 0
    assert list(snapshot(hub)) == ["server"]
    assert not (await async_get_config_entry_diagnostics(hub.hass, hub.entry))[
        "frm_enabled"
    ]
    live = Endpoint(5, False)
    await live.read(AsyncMock(return_value=[]))
    assert live.summary(live.last_tick + 600)["status"] == "ok"


@pytest.mark.asyncio
async def test_diagnostics_and_endpoint_permissions(tmp_path):
    hub = make_hub(tmp_path)
    hub.save = "private-save"
    hub.native.state.return_value = {"activeSessionName": "private-player"}
    feed = hub.feeds["server"]
    feed.data = await feed._async_update_data()
    hub.publish("server")
    hub.snapshots["getPlayer"] = [
        {"Name": "private-player", "location": "private-coordinates"}
    ]
    hub.frm.rows.side_effect = APIError("private-network")
    with pytest.raises(UpdateFailed):
        await hub.feeds["getPower"]._async_update_data()
    hub.frm.rows.side_effect = NotReady("private-world")
    assert await hub.feeds["getSessionInfo"]._async_update_data() == []
    report = await async_get_config_entry_diagnostics(hub.hass, hub.entry)
    assert report["row_counts"] == {"getPlayer": 1}
    assert report["endpoints"]["getPower"]["status"] == "failed"
    assert report["endpoints"]["getSessionInfo"]["status"] == "loading"
    assert "private-" not in json.dumps(report)
    client = MagicMock()
    client.user.is_admin = False
    command = dashboard_request._ws_schema(
        {
            "type": "satisfactory/dashboard",
            "entry": hub.entry.entry_id,
            "id": 1,
            "save": "",
            "action": "health",
        }
    )

    async def request():
        await unwrap(dashboard_request)(hub.hass, client, command)

    await request()
    client.send_error.assert_called_once()
    client.send_result.assert_not_called()
    uid = next(key for key, r in hub.records.items() if r.metric == "online")
    hub.entities[uid] = SimpleNamespace(entity_id="binary_sensor.server")
    client.user.permissions.check_entity.return_value = True
    await request()
    assert list(client.send_result.call_args.args[1]) == ["server"]
    client.user.is_admin = True
    await request()
    assert "getPower" in client.send_result.call_args.args[1]
    assert hub.frm.rows.await_count == 2
    hub._world({})
    assert snapshot(hub)["getPower"]["status"] == "waiting"
    assert not snapshot(hub)["getPower"]["failures"]


@pytest.mark.asyncio
async def test_large_map_single_transform_and_invalidation(tmp_path):
    hub = make_hub(tmp_path)
    hub.save = "first"
    rows = [{"ID": str(i), "location": {"x": i, "y": -i}} for i in range(10000)]
    hub.snapshots["getFactory"] = rows
    with patch(
        "custom_components.satisfactory.web.markers", wraps=markers
    ) as transform:
        maps = await asyncio.gather(*(get_layer(hub, "Machines") for _ in range(8)))
        assert all(m is maps[0] for m in maps)
        assert len(maps[0]) == 10000 and transform.call_count == 1
        hub.snapshots["getFactory"] = rows[:20]
        assert len(await get_layer(hub, "Machines")) == 20 and transform.call_count == 2
        hub.snapshots.clear()
        with pytest.raises(APIError):
            await get_layer(hub, "Machines")
    hub.frm.rows.return_value = rows[:1]
    assert len(await get_layer(hub, "Players")) == 1
    assert len(await get_layer(hub, "Players")) == 1
    hub.frm.rows.assert_awaited_once()
    assert snapshot(hub)["live:getPlayer"]["status"] == "ok"
    hub._world({})
    assert not hub.cache and "live:getPlayer" not in snapshot(hub)


@pytest.mark.asyncio
async def test_pipe_worker_discards_superseded_and_unloaded_data(tmp_path):
    hub = make_hub(tmp_path)
    hub.save = "first"
    hub.snapshots["getPipes"] = [{"ID": "old", "PipeNetworkID": 1}]
    real_executor = hub.hass.async_add_executor_job
    started = asyncio.Event()
    resume = asyncio.Event()

    async def blocked(job, *args):
        started.set()
        await resume.wait()
        return await real_executor(job, *args)

    with patch.object(hub.hass, "async_add_executor_job", side_effect=blocked):
        task = asyncio.create_task(hub._update_pipes())
        await started.wait()
        hub.snapshots["getPipes"] = [{"ID": "new", "PipeNetworkID": 2}]
        resume.set()
        await task
        assert {r.group for r in hub.records.values()} == {"2"}
        resume.clear()
        started.clear()
        task = asyncio.create_task(hub._update_pipes())
        await started.wait()
        hub._world({})
        resume.set()
        await task
        assert not any(r.available for r in hub.records.values())


@pytest.mark.asyncio
async def test_on_demand_failure_and_disabled_server_diagnostics(tmp_path):
    hub = make_hub(tmp_path)
    hub.save = "first"
    hub.frm.rows.side_effect = APIError("private-errors")
    with pytest.raises(APIError):
        await hub.cached("getTrains", 5)
    assert snapshot(hub)["live:getTrains"]["status"] == "failed"
    hub.frm.rows.side_effect = None
    hub.frm.rows.return_value = []
    assert await hub.cached("getTrains", 5) == []
    assert snapshot(hub)["live:getTrains"]["status"] == "ok"
    hub.closed = True
    report = await async_get_config_entry_diagnostics(hub.hass, hub.entry)
    assert not report["loaded"] and "endpoints" not in report
    assert "private" not in json.dumps(report)
