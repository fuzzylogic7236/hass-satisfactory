"""Native Satisfactory integration with opt-in factory telemetry."""

from __future__ import annotations

from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import FRMClient, ServerClient
from .archive import load_archive
from .const import (
    CONF_FRM_ENABLED,
    CONF_FRM_PORT,
    CONF_FRM_TOKEN,
    CONF_VERIFY_SSL,
    DEFAULT_FRM_PORT,
    DOMAIN,
)
from .coordinator import Hub
from .map_markers import marker_store
from .peer import sync_loop
from .recording import register_recording_action
from .web import register, sync_picker


async def async_setup(hass, config):
    hass.data[DOMAIN] = {}
    await register(hass)
    register_recording_action(hass)
    return True


def _platforms(hub):
    platforms = ["sensor", "binary_sensor"]
    if hub.writable:
        platforms.extend(["switch", "number", "notify"])
    return platforms


async def async_setup_entry(hass, entry):
    sync_picker(hass)
    data = entry.data
    session = async_get_clientsession(hass)
    native = ServerClient(
        session,
        data["host"],
        data["port"],
        data.get("password", ""),
        data.get(CONF_VERIFY_SSL, False),
    )
    frm = None
    if data.get(CONF_FRM_ENABLED):
        frm = FRMClient(
            session,
            data["host"],
            data.get(CONF_FRM_PORT, DEFAULT_FRM_PORT),
            data.get(CONF_FRM_TOKEN, ""),
        )
    hub = Hub(hass, entry, native, frm)
    if frm:
        hub.archive = await hass.async_add_executor_job(
            load_archive, hass.config.config_dir, data["host"], data["port"]
        )
    await hub.start()
    entry.runtime_data = hub
    hass.data[DOMAIN][entry.entry_id] = hub

    def unregister():
        hub.closed = True
        hass.data[DOMAIN].pop(entry.entry_id, None)
        if entry.disabled_by:
            sync_picker(hass, removing=entry.entry_id)

    entry.async_on_unload(unregister)
    await hass.config_entries.async_forward_entry_setups(entry, _platforms(hub))
    if frm and data.get("sync_enabled"):
        entry.async_create_background_task(
            hass, sync_loop(hub), "Satisfactory shared data"
        )
    if frm:
        entry.async_create_background_task(
            hass, hub.feeds["getSessionInfo"].async_refresh(), "First FRM session"
        )
    return True


async def async_unload_entry(hass, entry):
    hub = entry.runtime_data
    hub.closed = True
    ok = await hass.config_entries.async_unload_platforms(entry, _platforms(hub))
    hub.closed = ok
    return ok


async def async_remove_entry(hass, entry):
    """Keep annotations across reloads, remove them with the server entry."""
    sync_picker(hass, removing=entry.entry_id)
    await marker_store(hass, entry.entry_id).async_remove()
