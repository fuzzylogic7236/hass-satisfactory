"""Map markers use HA storage and permissions independently of FRM writes."""

import asyncio
from inspect import unwrap
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.core import HomeAssistant

from custom_components.satisfactory import async_remove_entry
from custom_components.satisfactory.api import APIError, FRMClient
from custom_components.satisfactory.map_markers import MarkerBook
from custom_components.satisfactory.web import dashboard_request, markers


def test_game_appearance_and_whitelist():
    item = {
        "ID": "abc",
        "Name": "North base",
        "location": [101, 102, -32],
        "ColorSlot": "ff9A6bFF",
        "IconID": 350,
        "Category": "Bases",
        "MapMarkerType": "RT_MapMarker",
        "url": "https://invalid.example",
        "inventory": [1],
    }
    assert markers([item], "Markers") == [
        {
            "id": "abc",
            "name": "North base",
            "p": [101, 102, -32],
            "color": "#ff9a6b",
            "icon": 350,
            "category": "Bases",
            "kind": "RT_MapMarker",
        }
    ]
    assert "color" not in markers([item], "Machines")[0]
    bad = markers([dict(item, IconID="../", ColorSlot="black; url(a)")], "Markers")[0]
    assert "color" not in bad and "icon" not in bad


def setup(hass, entry="entry", save="desert"):
    hub = SimpleNamespace(
        hass=hass,
        save=save,
        closed=False,
        generation=0,
        writable=False,
        frm=AsyncMock(),
        markers=MarkerBook(hass, entry),
        records={"world": SimpleNamespace(metric="world")},
        entities={"world": SimpleNamespace(entity_id="sensor.loaded_save")},
    )
    hass.data.setdefault("satisfactory", {})[entry] = hub
    return hub


def connection(admin=True):
    user = MagicMock(is_admin=admin)
    user.permissions.check_entity.side_effect = lambda entity, policy: (
        policy == POLICY_READ
    )
    return MagicMock(user=user, subscriptions={})


async def call(
    hass,
    client,
    action="markers",
    settings=None,
    entry="entry",
    save="desert",
    error=None,
):
    client.send_result.reset_mock()
    client.send_error.reset_mock()
    request = dashboard_request._ws_schema(
        {
            "type": "satisfactory/dashboard",
            "id": 1,
            "entry": entry,
            "save": save,
            "action": action,
            "settings": settings or {},
        }
    )
    await unwrap(dashboard_request)(hass, client, request)
    if error:
        client.send_result.assert_not_called()
        assert client.send_error.call_args.args[1] == error
        return
    client.send_error.assert_not_called()
    return client.send_result.call_args.args[-1]


@pytest.mark.asyncio
async def test_history_is_admin_only_and_save_scoped(tmp_path, monkeypatch):
    from custom_components.satisfactory.archive import load_archive

    hass = HomeAssistant(str(tmp_path))
    hub = setup(hass)
    hub.archive = load_archive(tmp_path, "test", 7777)
    assert hub.archive is None
    await call(hass, connection(), "archive", error="invalid_request")
    read = AsyncMock(return_value={"rows": [1]})
    monkeypatch.setattr("custom_components.satisfactory.web.read_archive", read)
    await call(hass, connection(False), "archive", error="unauthorized")
    await call(hass, connection(), "archive", save="other", error="unavailable")
    read.assert_not_awaited()
    assert await call(hass, connection(), "archive", {"op": "keys"}) == {"rows": [1]}
    read.assert_awaited_once_with(hub, {"op": "keys"})


SAMPLE = {
    "name": " Oil coast ",
    "description": "Refinery 2",
    "color": "#FFA300",
    "icon": 352,
    "category": "Oil",
    "p": [-402, 145, 301.5],
}


@pytest.mark.asyncio
async def test_marker_storage_edits_and_clients(tmp_path):
    hass = HomeAssistant(str(tmp_path))
    icons = tmp_path / "www" / "satisfactory-marker-icons"
    icons.mkdir(parents=True)
    for file in ("350.png", "TXUI_MIcon_Home.png", "ignore.png", "abc.txt"):
        (icons / file).touch()
    hub = setup(hass)
    admin = connection()
    reader = connection(False)
    await call(hass, reader, "watch_markers")
    assert reader.send_event.call_count == 1
    result = await call(hass, admin, "save_marker", SAMPLE)
    assert result["icons"] == ["350.png", "TXUI_MIcon_Home.png"]
    assert reader.send_event.call_count == 2
    reader.subscriptions[1]()
    marker = result["markers"][0]
    assert marker == dict(
        SAMPLE, id=result["id"], version=1, name="Oil coast", color="#ffa300"
    )
    assert not hub.frm.method_calls
    hub = setup(hass)
    after_restart = await call(hass, reader)
    assert not after_restart["editable"] and after_restart["markers"] == [marker]
    await call(hass, reader, "save_marker", SAMPLE, error="unauthorized")
    await call(hass, reader, "delete_marker", marker, error="unauthorized")
    await call(hass, admin, "save_marker", SAMPLE, save="stale", error="unavailable")
    hub.save = "forest"
    assert not (await call(hass, admin, save="forest"))["markers"]
    await call(
        hass, admin, "delete_marker", marker, save="forest", error="invalid_request"
    )
    hub.save = "desert"
    setup(hass, "other")
    assert not (await call(hass, admin, entry="other"))["markers"]
    update = await call(hass, admin, "save_marker", dict(marker, name="Dock"))
    assert update["markers"][0]["name"] == "Dock"
    await call(hass, admin, "save_marker", marker, error="invalid_request")
    await call(hass, admin, "delete_marker", marker, error="invalid_request")
    deleted = await call(hass, admin, "delete_marker", update["markers"][0])
    assert not deleted["markers"] and reader.send_event.call_count == 2
    await async_remove_entry(hass, SimpleNamespace(entry_id="entry"))
    assert not (tmp_path / ".storage" / "satisfactory.markers.entry").exists()


@pytest.mark.asyncio
async def test_marker_validation_and_save_fence(tmp_path):
    hass = HomeAssistant(str(tmp_path))
    hub = setup(hass)
    admin = connection()
    for invalid in (
        {"name": " "},
        {"icon": -1},
        {"color": "#gggggg"},
        {"description": "a" * 1001},
        {"p": [5, 6]},
        {"p": [1, 2, float("nan")]},
        {"p": [True, 2, 3]},
        {"p": [0, 0, 2000001]},
    ):
        await call(
            hass, admin, "save_marker", {**SAMPLE, **invalid}, error="invalid_request"
        )
    async with hub.markers.lock:
        pending = asyncio.create_task(
            call(hass, admin, "save_marker", SAMPLE, error="invalid_request")
        )
        await asyncio.sleep(0)
        hub.generation += 1
    await pending
    assert not (await call(hass, admin))["markers"]
    await asyncio.gather(
        *(
            call(hass, connection(), "save_marker", dict(SAMPLE, name=str(n)))
            for n in range(6)
        )
    )
    assert len((await call(hass, admin))["markers"]) == 6
    reader = connection(False)
    reader.user.permissions.check_entity.side_effect = None
    reader.user.permissions.check_entity.return_value = False
    await call(hass, reader, error="unavailable")


@pytest.mark.asyncio
async def test_marker_ping_limits_and_frm_rejection(tmp_path):
    hass = HomeAssistant(str(tmp_path))
    hub = setup(hass)
    admin = connection()
    point = {"x": -12, "y": 540, "z": -700}
    await call(hass, admin, "ping", point, error="unauthorized")
    hub.writable = True
    await call(hass, connection(False), "ping", point, error="unauthorized")
    await call(hass, admin, "ping", dict(point, z=3000000), error="invalid_request")
    hub.frm.ping.assert_not_called()
    await call(hass, admin, "ping", point)
    hub.frm.ping.assert_awaited_once_with(-12, 540, -700)
    client = FRMClient(None, "example", 8080, "token")
    client.write = AsyncMock(return_value=[{"error": "No player connected."}])
    with pytest.raises(APIError, match="player"):
        await client.ping(**point)
    client.write.assert_awaited_once_with("createPing", point)


@pytest.mark.asyncio
async def test_optional_mcp_sync_isolated_from_game_control(tmp_path):
    from custom_components.satisfactory.records import edit, merge

    hass = HomeAssistant(str(tmp_path))
    hub = setup(hass)
    admin = connection()
    reader = connection(False)
    baseline = await call(hass, admin, "save_marker", SAMPLE)
    key = baseline["id"]
    state, _ = await hub.markers.shared(hub, "desert", 0)
    remote, _ = edit(state, "mcp", "marker", None, key, [state[key][0]["clock"]])
    await call(hass, admin, "save_marker", dict(baseline["markers"][0], name="Moved"))
    combined, changed = await hub.markers.shared(hub, "desert", 0, remote=remote)
    assert changed and len(combined[key]) == 2
    assert (await call(hass, reader, "places"))["conflicts"] == 1
    fixed, _ = edit(
        combined, "mcp", "marker", None, key, [v["clock"] for v in combined[key]], True
    )
    resolved, _ = await hub.markers.shared(hub, "desert", 0, remote=fixed)
    assert resolved == merge(resolved, remote)
    assert not (await call(hass, reader))["markers"]
    group = {"kind": "group", "value": {"name": "North", "ids": ["a", "b"]}}
    await call(hass, reader, "edit_place", group, error="unauthorized")
    assert (await call(hass, admin, "edit_place", group))["records"][0]["ids"] == [
        "a",
        "b",
    ]
    assert not hub.frm.method_calls
    hub = setup(hass)
    assert (await call(hass, reader, "places"))["records"][0]["name"] == "North"
    hub.save = "other"
    assert not (await call(hass, reader, "places", save="other"))["records"]
