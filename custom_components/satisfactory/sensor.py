"""Satisfactory state and numeric telemetry."""

from homeassistant.components.sensor import SensorEntity, SensorStateClass

from .const import FACTORY
from .entity import MetricEntity, install
from .recording import recording_profile, should_record


async def async_setup_entry(hass, entry, async_add_entities):
    install(entry, "sensor", MetricSensor, async_add_entities)


class MetricSensor(MetricEntity, SensorEntity):
    def __init__(self, hub, uid):
        super().__init__(hub, uid)
        record = self.record
        if unit := record.reading.unit:
            self._attr_native_unit_of_measurement = unit
            self._attr_suggested_display_precision = 2
        # Numeric counts and tick rate are useful even without a unit. State
        # class enables statistics independently of Recorder's history filter.
        measurement = (
            unit
            or (
                record.source == "server"
                and record.metric in ("numConnectedPlayers", "averageTickRate")
            )
            or (record.source in FACTORY and record.group == "summary")
        )
        if measurement and should_record(
            recording_profile(hub.options), record.source, record.group, record.metric
        ):
            self._attr_state_class = SensorStateClass.MEASUREMENT

    @property
    def native_value(self):
        return self.record.reading.value if self.available else None
