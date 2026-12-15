"""FRM power switches."""

from homeassistant.components.switch import SwitchEntity
from homeassistant.exceptions import HomeAssistantError

from .api import APIError
from .const import DOMAIN
from .entity import FRMEntity, discover


async def async_setup_entry(hass, entry, async_add_entities):
    _, frm = hass.data[DOMAIN][entry.entry_id]
    entry.async_on_unload(discover(
        frm, "getSwitches", "ID", async_add_entities,
        lambda object_id, item: [PowerSwitch(frm, entry, object_id, item)],
    ))


class PowerSwitch(FRMEntity, SwitchEntity):
    def __init__(self, coordinator, entry, object_id, item):
        super().__init__(coordinator, entry, "getSwitches", object_id, "ID")
        self._attr_name = item.get("Name") or f"Power switch {object_id}"
        self._attr_unique_id = f"{entry.entry_id}_switch_{object_id}"

    @property
    def is_on(self):
        return (self.item or {}).get("IsOn")

    async def _set(self, state):
        try:
            result = await self.coordinator.client.request(
                "setSwitches", {"ID": self.object_id, "status": state}
            )
            if isinstance(result, dict):
                result = [result]
            if not isinstance(result, list) or not any(
                isinstance(item, dict) and item.get("ID") == self.object_id
                and item.get("Status") is state for item in result
            ):
                raise APIError("FRM did not confirm the switch update")
        except APIError as err:
            raise HomeAssistantError(str(err)) from err
        await self.coordinator.async_request_refresh()

    async def async_turn_on(self, **kwargs):
        await self._set(True)

    async def async_turn_off(self, **kwargs):
        await self._set(False)
