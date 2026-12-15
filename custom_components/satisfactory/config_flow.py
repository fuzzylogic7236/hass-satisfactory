"""Configure native access first. A missing mod never blocks server setup."""

from homeassistant import config_entries
from homeassistant.const import CONF_HOST, CONF_PASSWORD, CONF_PORT
from homeassistant.core import callback
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.selector import (
    SelectSelector,
    SelectSelectorConfig,
    SelectSelectorMode,
    TextSelector,
    TextSelectorConfig,
    TextSelectorType,
)

from .api import APIError, AuthenticationError, ServerClient
from .const import (
    CONF_FRM_ENABLED,
    CONF_FRM_PORT,
    CONF_FRM_TOKEN,
    CONF_RECORDING_PROFILE,
    CONF_VERIFY_SSL,
    DEFAULT_FRM_PORT,
    DEFAULT_PORT,
    DOMAIN,
    INTERVALS,
    RECORDING_PROFILES,
)
from .recording import recording_profile
from .validation import vol

SECRET = TextSelector(TextSelectorConfig(type=TextSelectorType.PASSWORD))


class SatisfactoryConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Set up and reconfigure without changing the entry ID."""

    VERSION = 1

    @staticmethod
    @callback
    def async_get_options_flow(config_entry):
        return PollingOptions()

    async def async_step_user(self, user_input=None):
        return await self._connection("user", user_input)

    async def async_step_reconfigure(self, user_input=None):
        return await self._connection(
            "reconfigure", user_input, self._get_reconfigure_entry()
        )

    async def _connection(self, step, submitted, entry=None):
        old = entry.data if entry else {}
        errors = {}
        if submitted is not None:
            data = dict(submitted)
            host = data[CONF_HOST] = data[CONF_HOST].strip()
            for key in (CONF_PASSWORD, CONF_FRM_TOKEN):
                clear = data.pop("clear_" + key, False)
                data[key] = "" if clear else data.get(key) or old.get(key, "")
            if entry and old[CONF_HOST].lower() != host.lower():
                # Never silently send saved credentials to a new host.
                for key in (CONF_PASSWORD, CONF_FRM_TOKEN):
                    if not submitted.get(key):
                        data[key] = ""
            if not host or any(c in host for c in "/@?# "):
                errors[CONF_HOST] = "invalid_host"
            else:
                await self.async_set_unique_id(f"{host.lower()}:{data[CONF_PORT]}")
                if not entry or entry.unique_id != self.unique_id:
                    self._abort_if_unique_id_configured()
                try:
                    await ServerClient(
                        async_get_clientsession(self.hass),
                        host,
                        data[CONF_PORT],
                        data[CONF_PASSWORD],
                        data[CONF_VERIFY_SSL],
                    ).state()
                except AuthenticationError:
                    errors["base"] = "invalid_auth"
                except (APIError, ValueError):
                    errors["base"] = "cannot_connect"
                else:
                    if entry:
                        return self.async_update_reload_and_abort(
                            entry,
                            data_updates=data,
                            unique_id=self.unique_id,
                            title=host,
                        )
                    return self.async_create_entry(title=host, data=data)
        fields = {
            vol.Required(CONF_HOST): str,
            vol.Required(CONF_PORT, default=DEFAULT_PORT): cv.port,
            vol.Optional(CONF_PASSWORD): SECRET,
            vol.Required(CONF_VERIFY_SSL, default=False): bool,
            vol.Required(CONF_FRM_ENABLED, default=False): bool,
            vol.Required(CONF_FRM_PORT, default=DEFAULT_FRM_PORT): cv.port,
            vol.Optional(CONF_FRM_TOKEN): SECRET,
        }
        if entry:
            fields.update(
                {
                    vol.Optional("clear_" + k, default=False): bool
                    for k in (CONF_PASSWORD, CONF_FRM_TOKEN)
                }
            )
        values = {
            k: v
            for k, v in (submitted or old).items()
            if k not in (CONF_PASSWORD, CONF_FRM_TOKEN)
        }
        return self.async_show_form(
            step_id=step,
            errors=errors,
            data_schema=self.add_suggested_values_to_schema(vol.Schema(fields), values),
        )


class PollingOptions(config_entries.OptionsFlowWithReload):
    """Tune polling, tracking, recording and machine entity volume."""

    async def async_step_init(self, user_input=None):
        if user_input is not None:
            return self.async_create_entry(title="", data=user_input)
        opts = self.config_entry.options
        fields = {
            vol.Required(key, default=opts.get(key, default)): vol.All(
                vol.Coerce(int), vol.Range(min=minimum, max=3600)
            )
            for key, (default, minimum) in INTERVALS.items()
        }
        fields[
            vol.Required(CONF_RECORDING_PROFILE, default=recording_profile(opts))
        ] = SelectSelector(
            SelectSelectorConfig(
                options=list(RECORDING_PROFILES),
                mode=SelectSelectorMode.DROPDOWN,
                translation_key=CONF_RECORDING_PROFILE,
            )
        )
        for key, default in (
            ("auto_track", True),
            ("machines", False),
            ("cleanup", True),
        ):
            fields[vol.Required(key, default=opts.get(key, default))] = bool
        for key in ("track", "exclude"):
            fields[vol.Optional(key, default=opts.get(key, ""))] = str
        return self.async_show_form(step_id="init", data_schema=vol.Schema(fields))
