"""Configure native access first. A missing mod never blocks server setup."""

import ipaddress
import re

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
    CARD_TYPES,
    CONF_CARD_PICKER,
    CONF_FRM_ENABLED,
    CONF_FRM_PORT,
    CONF_FRM_TOKEN,
    CONF_PICKER_CARDS,
    CONF_RECORDING_PROFILE,
    CONF_VERIFY_SSL,
    DEFAULT_FRM_PORT,
    DEFAULT_PORT,
    DOMAIN,
    INTERVALS,
    PICKER_LEVELS,
    PRODUCTION_LIMITS,
    RECORDING_PROFILES,
)
from .recording import recording_profile
from .validation import vol

SECRET = TextSelector(TextSelectorConfig(type=TextSelectorType.PASSWORD))


def valid_host(host):
    """Accept bare IP addresses and DNS names, keeping the port separate."""
    try:
        ipaddress.ip_address(host)
    except ValueError:
        try:
            dns = host.removesuffix(".").encode("idna").decode()
        except UnicodeError:
            return False
        return bool(
            0 < len(dns) <= 253
            and not re.fullmatch(r"[0-9.]+", dns)
            and all(
                re.fullmatch(r"[a-zA-Z0-9_](?:[a-zA-Z0-9_-]{0,61}[a-zA-Z0-9_])?", label)
                for label in dns.split(".")
            )
        )
    return "%" not in host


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
            peer = data.get("sync_host", "").strip()
            data["sync_host"] = peer
            data["sync_pair"] = data.get("sync_pair", "").strip()
            unchanged = (
                peer == old.get("sync_host")
                and data["sync_pair"] == old.get("sync_pair")
                and host == old.get(CONF_HOST)
            )
            data["sync_token"] = (
                (
                    data.get("sync_token")
                    or (old.get("sync_token", "") if unchanged else "")
                )
                if data.get("sync_enabled")
                else ""
            )
            if data.get("sync_enabled") and (
                not data.get(CONF_FRM_ENABLED)
                or not valid_host(peer)
                or not data["sync_pair"]
                or len(data["sync_token"]) < 32
            ):
                errors["base"] = "invalid_sync"
            elif not valid_host(host):
                errors[CONF_HOST] = "invalid_host"
            elif (
                data.get(CONF_FRM_ENABLED)
                and data.get(CONF_FRM_PORT) == data[CONF_PORT]
            ):
                errors[CONF_FRM_PORT] = "same_port"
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
            vol.Optional("sync_enabled", default=False): bool,
            vol.Optional("sync_host"): str,
            vol.Optional("sync_pair"): str,
            vol.Optional("sync_token"): SECRET,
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
            if k not in (CONF_PASSWORD, CONF_FRM_TOKEN, "sync_token")
        }
        return self.async_show_form(
            step_id=step,
            errors=errors,
            data_schema=self.add_suggested_values_to_schema(vol.Schema(fields), values),
        )


class PollingOptions(config_entries.OptionsFlowWithReload):
    """Tune polling, tracking, recording and machine entity volume."""

    async def async_step_init(self, user_input=None):
        opts = self.config_entry.options
        if user_input is not None:
            # Preserve thresholds when editing native options with FRM switched off.
            limits = {key: opts[key] for key in PRODUCTION_LIMITS if key in opts}
            return self.async_create_entry(title="", data={**limits, **user_input})
        fields = {
            vol.Required(
                CONF_CARD_PICKER, default=opts.get(CONF_CARD_PICKER, "full")
            ): SelectSelector(
                SelectSelectorConfig(
                    options=list(PICKER_LEVELS),
                    mode=SelectSelectorMode.DROPDOWN,
                    translation_key=CONF_CARD_PICKER,
                )
            ),
            vol.Optional(
                CONF_PICKER_CARDS, default=list(opts.get(CONF_PICKER_CARDS, ()))
            ): SelectSelector(
                SelectSelectorConfig(
                    options=[
                        {
                            "label": kind.replace("-", " ").title()
                            if kind != "pipe"
                            else "Pipe network",
                            "value": kind,
                        }
                        for kind in CARD_TYPES
                    ],
                    multiple=True,
                    mode=SelectSelectorMode.DROPDOWN,
                )
            ),
        }
        fields.update(
            {
                vol.Required(key, default=opts.get(key, default)): vol.All(
                    vol.Coerce(int), vol.Range(min=minimum, max=3600)
                )
                for key, (default, minimum) in INTERVALS.items()
            }
        )
        if self.config_entry.data.get(CONF_FRM_ENABLED):
            for key, (default, maximum) in PRODUCTION_LIMITS.items():
                fields[vol.Required(key, default=opts.get(key, default))] = vol.All(
                    vol.Coerce(int), vol.Range(min=1, max=maximum)
                )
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
