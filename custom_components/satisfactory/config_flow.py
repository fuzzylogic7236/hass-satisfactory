"""Configuration flow for Satisfactory."""

import voluptuous as vol

from homeassistant import config_entries
from homeassistant.const import CONF_HOST, CONF_PASSWORD, CONF_PORT
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.selector import TextSelector, TextSelectorConfig, TextSelectorType

from .api import APIError, ServerClient
from .const import (
    CONF_FRM_ENABLED,
    CONF_FRM_PORT,
    CONF_FRM_TOKEN,
    CONF_VERIFY_SSL,
    DEFAULT_FRM_PORT,
    DEFAULT_PORT,
    DOMAIN,
)


class SatisfactoryConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Configure a Satisfactory server."""

    VERSION = 1

    async def async_step_user(self, user_input=None):
        errors = {}
        if user_input is not None:
            host = user_input[CONF_HOST].strip()
            user_input[CONF_HOST] = host
            try:
                client = ServerClient(
                    async_get_clientsession(self.hass),
                    host,
                    user_input[CONF_PORT],
                    user_input[CONF_PASSWORD],
                    user_input[CONF_VERIFY_SSL],
                )
                await client.state()
            except (APIError, ValueError):
                errors["base"] = "cannot_connect"
            else:
                await self.async_set_unique_id(f"{host.lower()}:{user_input[CONF_PORT]}")
                self._abort_if_unique_id_configured()
                return self.async_create_entry(title=host, data=user_input)
        schema = vol.Schema(
            {
                vol.Required(CONF_HOST): str,
                vol.Required(CONF_PORT, default=DEFAULT_PORT): vol.All(
                    vol.Coerce(int), vol.Range(min=1, max=65535)
                ),
                vol.Optional(CONF_PASSWORD, default=""): TextSelector(
                    TextSelectorConfig(type=TextSelectorType.PASSWORD)
                ),
                vol.Required(CONF_VERIFY_SSL, default=False): bool,
                vol.Required(CONF_FRM_ENABLED, default=False): bool,
                vol.Required(CONF_FRM_PORT, default=DEFAULT_FRM_PORT): vol.All(
                    vol.Coerce(int), vol.Range(min=1, max=65535)
                ),
                vol.Optional(CONF_FRM_TOKEN, default=""): TextSelector(
                    TextSelectorConfig(type=TextSelectorType.PASSWORD)
                ),
            }
        )
        return self.async_show_form(step_id="user", data_schema=schema, errors=errors)
