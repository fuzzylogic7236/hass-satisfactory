"""Inventory data stays entry-scoped, on demand and outside Recorder."""

import asyncio
from inspect import unwrap
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from homeassistant.core import HomeAssistant

from custom_components.satisfactory.api import APIError
from custom_components.satisfactory.inventory import (
    SOURCES,
    get_storage,
    inventory_snapshot,
)
from custom_components.satisfactory.web import dashboard_request


def data(qty=600):
    stack = {
        "ClassName": "Plate",
        "Name": "Iron plate",
        "Amount": qty,
        "MaxAmount": 200,
    }
    box = {
        "ID": "storage_1",
        "Name": "Bin",
        "Slots": 24,
        "SlotsUsed": 3,
        "Inventory": [stack],
        "location": {"X": 1, "Y": -2, "Z": 3},
    }
    return {
        "containers": [
            box,
            dict(box, ID="storage_2", Inventory=[dict(stack, Amount=100)]),
        ],
        "depot": [dict(stack, Limit=1000)],
        "buffers": [
            {
                "ID": 0,
                "Fluid": "Water",
                "FluidClassName": "water",
                "Content": qty,
                "Capacity": 500,
                "FlowFill": 100,
                "FlowDrain": 150,
                "FlowLimit": 300,
                "location": [1, 2, 3],
            }
        ],
    }


def test_quantities_and_limits_are_separate():
    snapshot = inventory_snapshot(data())
    assert not snapshot["unavailable"]
    assert snapshot["stock"][0]["amount"] == 700
    assert snapshot["stock"][0]["locations"] == 2
    assert snapshot["stock"][0]["stack"] == 200
    assert "capacity" not in snapshot["stock"][0]
    assert snapshot["containers"][0]["capacity"] == 24
    assert snapshot["containers"][0]["amount"] == 3
    assert snapshot["containers"][0]["location"] == [1, -2, 3]
    assert snapshot["depot"][0]["capacity"] == 1000
    assert snapshot["depot"][0]["amount"] == 600
    buffer = snapshot["buffers"][0]
    assert (
        buffer["amount"] == 600
        and buffer["capacity"] == 500
        and buffer["inflow"] == 100
    )
    assert buffer["id"] == "0" and buffer["location"] == [1, 2, 3]
    assert "minutes" not in buffer
    repeated = data()
    first = repeated["containers"][0]["Inventory"]
    first.append(dict(first[0], Amount=50))
    grouped = inventory_snapshot(repeated)
    assert grouped["stock"][0]["locations"] == 2
    assert grouped["stock"][0]["amount"] == 750
    assert grouped["containers"][0]["items"][0]["amount"] == 650


def test_estimates_need_comparable_readings():
    first = inventory_snapshot(data())
    second = inventory_snapshot(data(500), first, 120)
    assert second["stock"][0]["rate"] == -50 and second["stock"][0]["minutes"] == 12
    assert second["depot"][0]["minutes"] == second["buffers"][0]["minutes"] == 10
    for qty in (600, 800, None):
        assert "minutes" not in inventory_snapshot(data(qty), first, 60)["stock"][0]
    empty = inventory_snapshot(data(0), first, 60)
    assert empty["stock"][0]["amount"] == 100
    assert "minutes" not in empty["depot"][0] and "minutes" not in empty["buffers"][0]
    changed = data(400)
    changed["containers"].pop()
    changed["buffers"][0]["FluidClassName"] = "nitrogen"
    changed["depot"] = None
    after = inventory_snapshot(changed, first, 60)
    assert after["unavailable"] == ["depot"]
    assert "rate" not in after["stock"][0] and "rate" not in after["buffers"][0]
    assert "rate" not in inventory_snapshot(data(100), after, 60)["depot"][0]
    paused = inventory_snapshot(data(400), first, 60, True)
    assert "rate" not in paused["stock"][0]
    assert "rate" not in inventory_snapshot(data(300), paused, 60)["stock"][0]
    malformed = inventory_snapshot(
        {
            "depot": [{"error": "unavailable"}],
            "buffers": [],
            "containers": [{"ID": "x"}],
        }
    )
    assert malformed["unavailable"] == ["containers", "depot"]


def test_forecasts_smooth_only_consecutive_declines():
    first = inventory_snapshot(data(600))
    second = inventory_snapshot(data(500), first, 60)
    third = inventory_snapshot(data(460), second, 120)
    for name in ("stock", "depot", "buffers"):
        row = third[name][0]
        assert row["rate"] == -20 and row["smoothed_rate"] == -60
        assert row["rate_samples"] == 2 and row["minutes"] == row["amount"] / 60
    for amount in (460, 600):
        reset = inventory_snapshot(data(amount), third, 60)
        assert "minutes" not in reset["stock"][0]
        new = inventory_snapshot(data(amount - 10), reset, 60)
        assert new["stock"][0]["rate_samples"] == 1
        assert new["stock"][0]["smoothed_rate"] == -10


def setup_hub(tmp_path):
    hass = HomeAssistant(str(tmp_path))
    hub = SimpleNamespace(
        hass=hass,
        generation=0,
        sampling=True,
        sample_epoch=0,
        save="one",
        closed=False,
        cache={},
        health={},
        locks={},
        records={},
        entities={},
        interval=lambda name: 60,
        feeds={
            "server": SimpleNamespace(data={}),
            "getFactory": SimpleNamespace(data=[]),
            "getSessionInfo": SimpleNamespace(data=[{}]),
        },
        frm=SimpleNamespace(rows=AsyncMock()),
    )
    hass.data["satisfactory"] = {"entry": hub}
    return hub


@pytest.mark.asyncio
async def test_pause_interrupts_inflight_comparison(tmp_path):
    hub = setup_hub(tmp_path)

    async def pause(endpoint):
        hub.sampling = False
        hub.sample_epoch += 1
        return []

    hub.frm.rows.side_effect = pause
    with pytest.raises(APIError, match="Session state changed"):
        await get_storage(hub)
    assert "storage" not in hub.cache


@pytest.mark.asyncio
async def test_inventory_requests_share_cache_and_fail_independently(tmp_path):
    hub = setup_hub(tmp_path)
    readings = data()

    def answer(endpoint):
        if endpoint == "getCloudInv":
            raise APIError("unsupported")
        return readings["containers" if endpoint == "getStorageInv" else "buffers"]

    hub.frm.rows.side_effect = answer
    with patch(
        "custom_components.satisfactory.inventory.monotonic", return_value=100
    ) as now:
        first, second = await asyncio.gather(get_storage(hub), get_storage(hub))
        assert first is second
        assert first["unavailable"] == ["depot"] and first["stock"]
        assert hub.frm.rows.await_count == 3
        assert {c.args[0] for c in hub.frm.rows.await_args_list} == set(
            SOURCES.values()
        )
        now.return_value = 160
        readings = data(550)
        assert (await get_storage(hub))["stock"][0]["minutes"] == 13
        now.return_value = 500
        readings = data(450)
        assert "minutes" not in (await get_storage(hub))["stock"][0]
        hub.sampling = False
        hub.sample_epoch += 1
        assert (await get_storage(hub))["paused"]


@pytest.mark.asyncio
async def test_lines_only_read_the_active_authorized_snapshot(tmp_path):
    hub = setup_hub(tmp_path)
    hub.snapshots = {}
    client = MagicMock()
    client.user.is_admin = True
    command = dashboard_request._ws_schema(
        {
            "type": "satisfactory/dashboard",
            "id": 1,
            "entry": "entry",
            "save": "one",
            "action": "lines",
        }
    )

    async def call():
        client.send_error.reset_mock()
        client.send_result.reset_mock()
        await unwrap(dashboard_request)(hub.hass, client, command)

    await call()
    client.send_error.assert_called_once()
    hub.snapshots["getFactory"] = [
        {"ID": "one", "Recipe": "Motor", "InputInventory": [{"Name": "private"}]}
    ]
    await call()
    assert client.send_result.call_args.args[1][0]["name"] == "Motor"
    assert "private" not in str(client.send_result.call_args)
    hub.frm.rows.assert_not_called()
    client.user.is_admin = False
    await call()
    client.send_result.assert_not_called()
    client.user.is_admin = True
    hub.save = "two"
    await call()
    client.send_result.assert_not_called()


@pytest.mark.asyncio
async def test_storage_websocket_permissions_and_mid_read_save_switch(tmp_path):
    hub = setup_hub(tmp_path)
    client = MagicMock()
    client.user.is_admin = False
    command = dashboard_request._ws_schema(
        {
            "type": "satisfactory/dashboard",
            "id": 1,
            "entry": "entry",
            "save": "one",
            "action": "storage",
        }
    )

    async def request():
        client.send_error.reset_mock()
        await unwrap(dashboard_request)(hub.hass, client, command)

    await request()
    client.send_error.assert_called_once()
    hub.frm.rows.assert_not_called()
    client.user.is_admin = True
    hub.frm.rows.return_value = []
    await request()
    client.send_result.assert_called_once()
    assert client.send_result.call_args.args[1]["unavailable"] == []
    hub.cache.clear()

    def switch(endpoint):
        hub.generation += 1
        return []

    hub.frm.rows.side_effect = switch
    await request()
    client.send_error.assert_called_once()
    assert not hub.cache
    client.send_result.assert_called_once()
