"""Connection and alert entities."""

from homeassistant.components.binary_sensor import (
    BinarySensorDeviceClass,
    BinarySensorEntity,
)

from .entity import MetricEntity, install


async def async_setup_entry(hass, entry, async_add_entities):
    install(entry, "binary_sensor", MetricBinary, async_add_entities)


class MetricBinary(MetricEntity, BinarySensorEntity):
    def __init__(self, hub, uid):
        super().__init__(hub, uid)
        if self.record.metric in (
            "shortage",
            "sustained_shortage",
            "production_anomaly",
            "problem",
            "fuse",
            "overload",
            "peak_risk",
            "generator_warning",
            "draining",
        ):
            self._attr_device_class = BinarySensorDeviceClass.PROBLEM
        if self.record.metric == "online":
            self._attr_device_class = BinarySensorDeviceClass.CONNECTIVITY

    @property
    def is_on(self):
        return self.record.reading.value if self.available else None
