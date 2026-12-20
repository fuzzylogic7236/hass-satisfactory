"""The optional peer receives only the per-save shared record journal."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from custom_components.satisfactory import peer
from custom_components.satisfactory.records import edit


@pytest.mark.asyncio
async def test_exchange_preview_and_isolation(monkeypatch):
    session = MagicMock()
    response = session.post.return_value.__aenter__.return_value
    response.status = 202
    remote, _ = edit({}, "mcp", "group", {"name": "East", "ids": ["unit"]})
    local, _ = edit({}, "ha", "group", {"name": "West", "ids": ["unit2"]})
    response.json = AsyncMock(return_value={"records": remote})
    monkeypatch.setattr(peer, "async_get_clientsession", lambda hass: session)
    signal = MagicMock()
    monkeypatch.setattr(peer, "async_dispatcher_send", signal)
    data = {
        "host": "factory.lan",
        "port": 7777,
        "sync_host": "bridge.lan",
        "sync_token": "example-sync",
        "sync_pair": "paired",
        "password": "never-send",
        "frm_token": "never-send",
    }
    hub = SimpleNamespace(
        hass=object(),
        world="Desert World",
        save="desert_world",
        generation=2,
        entry=SimpleNamespace(data=data, entry_id="entry"),
        markers=SimpleNamespace(shared=AsyncMock(return_value=(local, False))),
        sync_ssl=True,
    )
    await peer.exchange(hub)
    assert hub.sync_health == {"status": "review"}
    assert hub.markers.shared.await_count == 1
    assert not signal.called
    url = session.post.call_args.args[0]
    args = session.post.call_args.kwargs
    assert str(url) == "https://bridge.lan/sync"
    assert args["ssl"] is True and args["allow_redirects"] is False
    assert args["headers"] == {"Authorization": "Bearer example-sync"}
    assert args["json"] == {
        "action": "exchange",
        "server": "factory.lan",
        "port": 7777,
        "pair": "paired",
        "save": "Desert World",
        "records": local,
    }
    response.status = 200
    hub.markers.shared.side_effect = [(local, False), ({**local, **remote}, True)]
    await peer.exchange(hub)
    hub.markers.shared.assert_awaited_with(hub, "desert_world", 2, remote=remote)
    assert hub.sync_health["status"] == "connected"
    signal.assert_called_once_with(hub.hass, "satisfactory.markers.entry.desert_world")
