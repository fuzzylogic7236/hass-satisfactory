"""Token-enabled power, individual machine and recipe controls."""

from homeassistant.components.switch import SwitchEntity

from .entity import MetricEntity, install


async def async_setup_entry(hass, entry, async_add_entities):
    install(entry, "switch", Control, async_add_entities)


class Control(MetricEntity, SwitchEntity):
    @property
    def is_on(self):
        return self.record.reading.value if self.available else None

    @property
    def assumed_state(self):
        return self.is_on is None or bool(self.record.reading.attrs.get("mixed"))

    async def async_turn_on(self, **kwargs):
        await self.send(True)

    async def async_turn_off(self, **kwargs):
        await self.send(False)
