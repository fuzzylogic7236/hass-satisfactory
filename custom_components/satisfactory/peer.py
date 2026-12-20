"""Optional outbound sync with a single private Satisfactory MCP service."""

import asyncio
import ssl
from datetime import UTC, datetime
from pathlib import Path

from aiohttp import ClientError
from homeassistant.const import CONF_HOST, CONF_PORT
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.dispatcher import async_dispatcher_send
from yarl import URL

from .api import APIError
from .const import DOMAIN


def private_context(config_dir):
    path = Path(config_dir) / "ssl" / "satisfactory-mcp-ca.crt"
    if path.is_file():
        return ssl.create_default_context(cafile=str(path))
    return True


async def exchange(hub):
    config = hub.entry.data
    save, generation = hub.save, hub.generation
    records, _ = await hub.markers.shared(hub, save, generation)
    payload = {
        "action": "exchange",
        "server": config[CONF_HOST],
        "port": config[CONF_PORT],
        "save": hub.world,
        "records": records,
        "pair": config["sync_pair"],
    }
    url = URL.build(scheme="https", host=config["sync_host"], path="/sync")
    async with async_get_clientsession(hub.hass).post(
        url,
        json=payload,
        headers={"Authorization": "Bearer " + config["sync_token"]},
        timeout=12,
        ssl=hub.sync_ssl,
        allow_redirects=False,
    ) as resp:
        if resp.status == 202:
            hub.sync_health = {"status": "review"}
            return
        if resp.status != 200:
            raise ValueError("Sync rejected")
        remote = (await resp.json())["records"]
    state, changed = await hub.markers.shared(hub, save, generation, remote=remote)
    if changed:
        async_dispatcher_send(hub.hass, f"{DOMAIN}.markers.{hub.entry.entry_id}.{save}")
    hub.sync_health = {
        "status": "conflict"
        if any(len(v) > 1 for v in state.values())
        else "connected",
        "last": datetime.now(UTC).isoformat(),
    }


async def sync_loop(hub):
    while not hub.closed:
        if hub.save and hub.feeds["getSessionInfo"].last_update_success:
            try:
                if not hasattr(hub, "sync_ssl"):
                    hub.sync_ssl = await hub.hass.async_add_executor_job(
                        private_context, hub.hass.config.config_dir
                    )
                await exchange(hub)
            except (
                APIError,
                ClientError,
                TimeoutError,
                OSError,
                ValueError,
                TypeError,
                KeyError,
                AttributeError,
            ):
                hub.sync_health = {
                    **getattr(hub, "sync_health", {}),
                    "status": "offline",
                }
        await asyncio.sleep(30)
