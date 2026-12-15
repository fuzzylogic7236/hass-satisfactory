"""Send notifications to the in-game chat."""

from homeassistant.components.notify import NotifyEntity
from homeassistant.exceptions import HomeAssistantError

from .api import APIError
from .const import DOMAIN
from .entity import device_info


async def async_setup_entry(hass, entry, async_add_entities):
    _, frm = hass.data[DOMAIN][entry.entry_id]
    async_add_entities([ChatNotifier(frm, entry)])


class ChatNotifier(NotifyEntity):
    _attr_has_entity_name = True
    _attr_name = "Game chat"

    def __init__(self, coordinator, entry):
        self.coordinator = coordinator
        self._attr_unique_id = f"{entry.entry_id}_chat"
        self._attr_device_info = device_info(entry)

    async def async_send_message(self, message, title=None):
        data = {"message": message}
        if title:
            data["sender"] = title[:32]
        try:
            result = await self.coordinator.client.request("sendChatMessage", data)
            if isinstance(result, dict):
                result = [result]
            if not isinstance(result, list) or not any(
                isinstance(item, dict) and item.get("IsSent") is True for item in result
            ):
                raise APIError("FRM did not send the chat message")
        except APIError as err:
            raise HomeAssistantError(str(err)) from err
