"""Shared entity helpers."""

from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN


def device_info(entry):
    """Return the device representing this server."""
    return DeviceInfo(
        identifiers={(DOMAIN, entry.entry_id)},
        name=f"Satisfactory {entry.title}",
        manufacturer="Coffee Stain Studios",
    )


class FRMEntity(CoordinatorEntity):
    """A dynamically discovered FRM object."""

    _attr_has_entity_name = True

    def __init__(self, coordinator, entry, endpoint, object_id, id_field):
        super().__init__(coordinator)
        self.entry = entry
        self.endpoint = endpoint
        self.object_id = object_id
        self.id_field = id_field
        self._attr_device_info = device_info(entry)

    @property
    def item(self):
        """Find the current object, if it still exists."""
        return next(
            (item for item in (self.coordinator.data or {}).get(self.endpoint, [])
             if isinstance(item, dict) and item.get(self.id_field) == self.object_id),
            None,
        )

    @property
    def available(self):
        return super().available and self.item is not None


def discover(coordinator, endpoint, id_field, add_entities, factory):
    """Add entities for new FRM objects, including after a failed first poll."""
    known = set()

    def update():
        new = []
        for item in (coordinator.data or {}).get(endpoint, []):
            if not isinstance(item, dict) or item.get(id_field) is None:
                continue
            object_id = item[id_field]
            if object_id not in known:
                known.add(object_id)
                new.extend(factory(object_id, item))
        if new:
            add_entities(new)

    update()
    return coordinator.async_add_listener(update)
