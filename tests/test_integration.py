"""Exercise HA coordinators, lifecycle, config and control paths using local fixtures."""

import asyncio
import json
from pathlib import Path
from types import MappingProxyType
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from homeassistant.config_entries import ConfigEntry, ConfigEntryState
from homeassistant.core import HomeAssistant

from custom_components.satisfactory import (
    _platforms,
    async_setup_entry,
    async_unload_entry,
)
from custom_components.satisfactory.api import (
    APIError,
    AuthenticationError,
    FRMClient,
    ServerClient,
)
from custom_components.satisfactory.binary_sensor import MetricBinary
from custom_components.satisfactory.config_flow import SatisfactoryConfigFlow
from custom_components.satisfactory.coordinator import Hub
from custom_components.satisfactory.sensor import MetricSensor
from custom_components.satisfactory.switch import Control
from custom_components.satisfactory.web import allowed, markers


def entry(mod=True):
    return ConfigEntry(
        version=1,
        minor_version=1,
        domain="satisfactory",
        title="Test",
        source="user",
        unique_id="test:7777",
        discovery_keys=MappingProxyType({}),
        subentries_data=[],
        options={"machines": True},
        state=ConfigEntryState.SETUP_IN_PROGRESS,
        data={"host": "test", "port": 7777, "frm_enabled": mod},
    )


@pytest.mark.asyncio
async def test_native_only(tmp_path):
    hass = HomeAssistant(str(tmp_path))
    hass.data["satisfactory"] = {}
    hass.config_entries = MagicMock()
    hass.config_entries.async_forward_entry_setups = AsyncMock()
    hass.config_entries.async_unload_platforms = AsyncMock(return_value=True)
    item = entry(False)
    with (
        patch("custom_components.satisfactory.async_get_clientsession"),
        patch.object(
            ServerClient,
            "state",
            return_value={
                "numConnectedPlayers": 4,
                "gamePhase": "/Script/FactoryGame.FGGamePhase'/Game/GP_Project_Assembly_Phase_2.GP_Project_Assembly_Phase_2'",
                "activeSchematic": "BlueprintGeneratedClass'/Game/Schematic_6-7.Schematic_6-7_C'",
                "isGameRunning": True,
                "isGamePaused": False,
                "totalGameDuration": 5678,
            },
        ),
        patch.object(FRMClient, "rows") as api,
    ):
        assert await async_setup_entry(hass, item)
        hub = item.runtime_data
        assert set(hub.feeds) == {"server"}
        assert _platforms(hub) == ["sensor", "binary_sensor"]
        prefix = item.entry_id + "_server_"
        assert MetricBinary(hub, prefix + "isGameRunning").is_on
        assert MetricBinary(hub, prefix + "isGamePaused").is_on is False
        assert (
            MetricSensor(hub, prefix + "gamePhase").native_value
            == "Project Assembly Phase 2"
        )
        assert (
            MetricSensor(hub, prefix + "activeSchematic").native_value
            == "Schematic 6-7"
        )
        assert MetricSensor(hub, prefix + "totalGameDuration").native_value == 5678
        assert (
            MetricSensor(
                hub, item.entry_id + "_server_numConnectedPlayers"
            ).native_value
            == 4
        )
        assert await async_unload_entry(hass, item)
        api.assert_not_called()
        await hub.feeds["server"].async_shutdown()


@pytest.mark.asyncio
async def test_isolation_saves_and_control(tmp_path):
    hass = HomeAssistant(str(tmp_path))
    item = entry()
    native = AsyncMock()
    native.state.return_value = {"activeSessionName": "A", "techTier": 3}
    frm = AsyncMock()
    frm.token = "example"
    data = {
        "getSessionInfo": [{"SessionName": "A"}],
        "getPower": [{"CircuitGroupID": 0, "PowerCapacity": 70, "PowerConsumed": 50}],
        "getSwitches": [{"ID": "abc", "IsOn": True}],
    }

    async def rows(endpoint):
        if endpoint == "getMapMarkers":
            raise APIError("Map unavailable")
        return data.get(endpoint, [])

    frm.rows.side_effect = rows
    hub = Hub(hass, item, native, frm)
    await hub.start()
    await hub.feeds["getSessionInfo"].async_refresh()
    await hass.async_block_till_done(wait_background_tasks=True)

    def uid(metric):
        return next(
            k for k, r in hub.records.items() if r.metric == metric and r.available
        )

    assert not hub.feeds["getMapMarkers"].last_update_success
    grid = MetricSensor(hub, uid("headroom"))
    assert grid.available and grid.native_value == 20
    assert MetricBinary(hub, uid("online")).is_on
    assert MetricSensor(hub, uid("techTier")).native_value == 3
    switch = Control(hub, uid("state"))
    assert switch.is_on
    await switch.async_turn_off()
    frm.change.assert_awaited_once_with("setSwitches", ["abc"], "status", False)
    data["getSessionInfo"] = [{"SessionName": "B"}]
    await hub.feeds["getSessionInfo"].async_refresh()
    await hass.async_block_till_done(wait_background_tasks=True)
    assert not grid.available
    assert uid("headroom") != grid.unique_id
    assert not switch.available
    for feed in hub.feeds.values():
        await feed.async_shutdown()


@pytest.mark.asyncio
async def test_bearer_reuse_and_recovery():
    client = ServerClient(None, "test", 7777, "", False)
    state = {"serverGameState": {"techTier": 4}}
    with patch.object(
        client,
        "_request",
        side_effect=[
            {"authenticationToken": "first"},
            state,
            state,
            AuthenticationError(),
            {"authenticationToken": "renewed"},
            state,
        ],
    ) as request:
        for _ in range(3):
            assert (await client.state())["techTier"] == 4
        assert [c.args[0] for c in request.await_args_list].count(
            "PasswordlessLogin"
        ) == 2
        assert client.token == "renewed"


@pytest.mark.asyncio
async def test_configuration():
    flow = SatisfactoryConfigFlow()
    flow.hass = MagicMock()
    flow.context = {"source": "user"}
    form = await flow.async_step_user()
    values = form["data_schema"]({"host": "test"})
    assert values["port"] == 7777 and not values["frm_enabled"]
    with (
        patch.object(flow, "async_set_unique_id", AsyncMock()),
        patch.object(flow, "_abort_if_unique_id_configured"),
        patch("custom_components.satisfactory.config_flow.async_get_clientsession"),
        patch.object(ServerClient, "state", return_value={}),
    ):
        result = await flow.async_step_user(values)
        assert result["data"]["frm_token"] == result["data"]["password"] == ""


@pytest.mark.asyncio
async def test_read_only_and_confirmations():
    client = FRMClient(None, "test", 8080, "")
    with pytest.raises(AuthenticationError):
        await client.change("setEnabled", ["1"], "status", True)
    with patch.object(client, "write", return_value=[{"ID": "1", "Status": True}]):
        with pytest.raises(APIError):
            await client.change("setEnabled", ["1", "2"], "status", True)
        await client.change("setEnabled", ["1"], "status", True)


def test_map_privacy():
    converted = markers(
        [{"ID": "a", "location": {"x": 1, "y": 2}, "Inventory": [{"Amount": 20}]}]
    )
    assert converted == [{"id": "a", "name": "", "p": [1, 2, 0]}]
    hass = MagicMock()
    hass.data = {"satisfactory": {"test": MagicMock(closed=False, records={})}}
    assert allowed(hass, MagicMock(is_admin=False), "test") is None


@pytest.mark.asyncio
async def test_migration_and_scoped_cleanup(tmp_path):
    from homeassistant.helpers import entity_registry as er

    from custom_components.satisfactory.entity import install
    from custom_components.satisfactory.metrics import circuits

    hass = HomeAssistant(str(tmp_path))
    item = entry()
    hass.config_entries = MagicMock()
    hass.config_entries.async_get_entry.return_value = item
    hass.config_entries.async_wait_initialized = AsyncMock()
    from homeassistant.helpers import device_registry as dr

    dr.async_setup(hass)
    await dr.async_load(hass, load_empty=True)
    await er.async_load(hass, load_empty=True)
    reg = er.async_get(hass)
    legacy = item.entry_id + "_grid_0_PowerCapacity"
    previous = reg.async_get_or_create(
        "sensor",
        "satisfactory",
        legacy,
        config_entry=item,
        suggested_object_id="original_power",
    )
    hub = item.runtime_data = Hub(hass, item, None, None)
    install(item, "sensor", MetricSensor, lambda entities: None)
    power = circuits([{"CircuitGroupID": 0, "PowerCapacity": 100}])
    with patch(
        "custom_components.satisfactory.coordinator.monotonic", return_value=1
    ) as now:
        hub._apply("getPower", "first", power, True)
        new = next(k for k, r in hub.records.items() if r.metric == "PowerCapacity")
        assert (
            reg.async_get_entity_id("sensor", "satisfactory", new) == previous.entity_id
        )
        hub._apply("getPower", "second", power, True)
        assert len([k for k in hub.records if ":second:" in k]) == len(power["0"][1])
        hub._apply("getPower", "first", {}, True)
        now.return_value = 305
        hub._apply("getPower", "first", {}, False)
        assert new in hub.records
        hub._apply("getPower", "first", {}, True)
        assert new in hub.records
        now.return_value = 606
        hub._apply("getPower", "first", {}, True)
        assert new not in hub.records
        assert reg.async_get(previous.entity_id) is None
        assert all(":second:" in uid for uid in hub.records)


@pytest.mark.asyncio
async def test_reconfigure_retains_password_on_same_host():
    flow = SatisfactoryConfigFlow()
    flow.hass = MagicMock()
    flow.context = {"source": "reconfigure"}
    item = entry()
    old = MagicMock(
        data={**item.data, "password": "private", "frm_token": "existing"},
        unique_id=item.unique_id,
    )
    with (
        patch.object(flow, "_get_reconfigure_entry", return_value=old),
        patch.object(flow, "_abort_if_unique_id_configured") as duplicate,
        patch.object(flow, "async_set_unique_id", AsyncMock()),
        patch.object(flow, "async_update_reload_and_abort") as reload,
        patch("custom_components.satisfactory.config_flow.async_get_clientsession"),
        patch.object(ServerClient, "state", return_value={}),
    ):
        flow.context["unique_id"] = item.unique_id
        form = await flow.async_step_reconfigure()
        await flow.async_step_reconfigure(
            form["data_schema"]({"host": "test", "clear_frm_token": True})
        )
        duplicate.assert_not_called()
        data = reload.call_args.kwargs["data_updates"]
        assert data["frm_token"] == ""
        assert data["password"] == "private"
        await flow.async_step_reconfigure(form["data_schema"]({"host": "new"}))
        data = reload.call_args.kwargs["data_updates"]
        assert not data["password"] and not data["frm_token"]


@pytest.mark.asyncio
async def test_probe_world_and_http_independence(tmp_path):
    from custom_components.satisfactory.config_flow import PollingOptions
    from custom_components.satisfactory.web import dashboard_request

    hass = HomeAssistant(str(tmp_path))
    flow = PollingOptions()
    with patch.object(PollingOptions, "config_entry", entry()):
        form = await flow.async_step_init()
        assert form["data_schema"]({})["power_interval"] == 15
    assert (
        dashboard_request._ws_schema(
            {
                "type": "satisfactory/dashboard",
                "entry": "a",
                "id": 1,
                "action": "layer",
                "layer": "Generators",
                "save": "one",
            }
        )["layer"]
        == "Generators"
    )
    hass.data["satisfactory"] = {}
    with patch(
        "custom_components.satisfactory.web.websocket_api.async_register_command"
    ) as subscribe:
        from custom_components.satisfactory.web import register

        hass.http = MagicMock()
        hass.http.async_register_static_paths = AsyncMock()
        hass.config.components.add("frontend")
        frontend = MagicMock()
        with patch.dict("sys.modules", {"homeassistant.components.frontend": frontend}):
            await register(hass)
        (static_path,) = hass.http.async_register_static_paths.await_args.args[0]
        folder = Path(static_path.path)
        version = json.loads(
            (folder.parent / "manifest.json").read_text(encoding="utf-8")
        )["version"]
        frontend.add_extra_js_url.assert_called_once_with(
            hass, f"{static_path.url_path}/dashboard.js?v={version}"
        )
        assert (folder / "cards.js").is_file()
        subscribe.assert_called_once_with(hass, dashboard_request)
        hass.http.async_register_static_paths.assert_awaited_once()


@pytest.mark.asyncio
async def test_read_only_snapshot_http_contract():
    import aiohttp
    from aiohttp import web
    from aiohttp.test_utils import TestServer

    from custom_components.satisfactory.api import NotReady

    requests = []

    async def handle(request):
        requests.append((request.path, request.headers.get("X-FRM-Authorization")))
        if request.path == "/getSessionInfo":
            return web.json_response({"SessionName": "Dune Factory"})
        if request.path == "/getPower":
            return web.json_response([{"CircuitGroupID": 0}])
        if request.path == "/getPlayer":
            return web.Response(status=503, text="World not ready")
        if request.path == "/getFactory":
            return web.json_response([{"error": "loading"}])
        assert request.path == "/setEnabled"
        assert await request.json() == [
            {"ID": "a", "status": False},
            {"ID": "b", "status": False},
        ]
        return web.json_response([{"ID": k, "Status": False} for k in ("a", "b")])

    app = web.Application()
    app.router.add_route("*", "/{endpoint}", handle)
    connector = aiohttp.TCPConnector(resolver=aiohttp.ThreadedResolver())
    async with (
        TestServer(app) as server,
        aiohttp.ClientSession(connector=connector) as session,
    ):
        client = FRMClient(session, "127.0.0.1", server.port, "local-test")
        assert (await client.rows("getSessionInfo"))[0]["SessionName"] == "Dune Factory"
        assert (await client.rows("getPower"))[0]["CircuitGroupID"] == 0
        with pytest.raises(NotReady):
            await client.rows("getPlayer")
        with pytest.raises(APIError):
            await client.rows("getFactory")
        await client.change("setEnabled", ["a", "b"], "status", False)
        assert requests[-1] == ("/setEnabled", "local-test")
        assert all(token is None for _, token in requests[:-1])


@pytest.mark.asyncio
async def test_read_only_frm_and_generation_fence(tmp_path):
    hass = HomeAssistant(str(tmp_path))
    frm = AsyncMock()
    frm.token = ""
    hub = Hub(hass, entry(), AsyncMock(), frm)
    assert _platforms(hub) == ["sensor", "binary_sensor"]
    hub.save = "first"
    pending = asyncio.Event()

    async def old_world(endpoint):
        await pending.wait()
        return [{"CircuitGroupID": 13}]

    frm.rows.side_effect = old_world
    poll = asyncio.create_task(hub.feeds["getPower"]._async_update_data())
    await asyncio.sleep(0)
    hub.generation += 1
    hub.save = "second"
    pending.set()
    assert await poll is None
    hub.feeds["getSessionInfo"].data = []
    hub.publish("getSessionInfo")
    assert hub.save == ""
