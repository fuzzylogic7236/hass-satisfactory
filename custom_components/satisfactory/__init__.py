"""Satisfactory integration."""

import asyncio
import logging
from datetime import timedelta

from homeassistant.const import CONF_HOST, CONF_PASSWORD, CONF_PORT, Platform
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import APIError, FRMClient, ServerClient
from .const import (
    CONF_FRM_ENABLED,
    CONF_FRM_PORT,
    CONF_FRM_TOKEN,
    CONF_VERIFY_SSL,
    DOMAIN,
)

_LOGGER = logging.getLogger(__name__)


class ServerCoordinator(DataUpdateCoordinator):
    """Poll the dedicated server."""

    def __init__(self, hass, entry, client):
        super().__init__(
            hass, logger=_LOGGER, name=DOMAIN, config_entry=entry,
            update_interval=timedelta(seconds=30),
        )
        self.client = client

    async def _async_update_data(self):
        try:
            return await self.client.state()
        except APIError as err:
            raise UpdateFailed(str(err)) from err


class FRMCoordinator(DataUpdateCoordinator):
    """Poll FRM independently from the dedicated server."""

    def __init__(self, hass, entry, client):
        super().__init__(
            hass, logger=_LOGGER, name=f"{DOMAIN}_frm", config_entry=entry,
            update_interval=timedelta(seconds=30),
        )
        self.client = client

    async def _async_update_data(self):
        endpoints = ("getPower", "getSwitches", "getFactory", "getMapMarkers", "getPlayer")
        try:
            results = await asyncio.gather(*(self.client.request(endpoint) for endpoint in endpoints))
            if not all(isinstance(result, list) for result in results):
                raise APIError("Unexpected FRM response")
            return dict(zip(endpoints, results))
        except APIError as err:
            raise UpdateFailed(str(err)) from err


async def async_setup_entry(hass, entry):
    """Set up a configured server."""
    data = entry.data
    session = async_get_clientsession(hass)
    server = ServerCoordinator(hass, entry, ServerClient(
        session, data[CONF_HOST], data[CONF_PORT], data[CONF_PASSWORD], data[CONF_VERIFY_SSL]
    ))
    await server.async_config_entry_first_refresh()
    frm = None
    platforms = [Platform.SENSOR]
    if data[CONF_FRM_ENABLED]:
        frm = FRMCoordinator(hass, entry, FRMClient(
            session, data[CONF_HOST], data[CONF_FRM_PORT], data[CONF_FRM_TOKEN]
        ))
        await frm.async_refresh()
        platforms += [Platform.BINARY_SENSOR, Platform.SWITCH, Platform.NOTIFY]
    hass.data.setdefault(DOMAIN, {})[entry.entry_id] = (server, frm)
    await hass.config_entries.async_forward_entry_setups(entry, platforms)
    return True


async def async_unload_entry(hass, entry):
    """Unload a configured server."""
    platforms = [Platform.SENSOR]
    if entry.data[CONF_FRM_ENABLED]:
        platforms += [Platform.BINARY_SENSOR, Platform.SWITCH, Platform.NOTIFY]
    if await hass.config_entries.async_unload_platforms(entry, platforms):
        hass.data[DOMAIN].pop(entry.entry_id)
        return True
    return False
