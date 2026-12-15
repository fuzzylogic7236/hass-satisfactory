"""FRM fuse sensors."""

from homeassistant.components.binary_sensor import BinarySensorDeviceClass, BinarySensorEntity

from .const import DOMAIN
from .entity import FRMEntity, discover


async def async_setup_entry(hass, entry, async_add_entities):
    _, frm = hass.data[DOMAIN][entry.entry_id]
    entry.async_on_unload(discover(
        frm, "getPower", "CircuitGroupID", async_add_entities,
        lambda object_id, item: [FuseSensor(frm, entry, object_id)],
    ))


class FuseSensor(FRMEntity, BinarySensorEntity):
    _attr_device_class = BinarySensorDeviceClass.PROBLEM

    def __init__(self, coordinator, entry, object_id):
        super().__init__(coordinator, entry, "getPower", object_id, "CircuitGroupID")
        self._attr_name = f"Grid {object_id} fuse tripped"
        self._attr_unique_id = f"{entry.entry_id}_grid_{object_id}_fuse"

    @property
    def is_on(self):
        return (self.item or {}).get("FuseTriggered")
