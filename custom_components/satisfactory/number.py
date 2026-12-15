"""Priority power groups."""

from homeassistant.components.number import NumberEntity, NumberMode

from .entity import MetricEntity, install


async def async_setup_entry(hass, entry, async_add_entities):
    install(entry, "number", Priority, async_add_entities)


class Priority(MetricEntity, NumberEntity):
    _attr_native_min_value = 0
    _attr_native_max_value = 8
    _attr_native_step = 1
    _attr_mode = NumberMode.BOX

    @property
    def native_value(self):
        return self.record.reading.value if self.available else None

    async def async_set_native_value(self, value):
        if int(value) != value or not 0 <= value <= 8:
            raise ValueError("Select a priority between 0 and 8")
        await self.send(int(value))
