"""Sensors for Satisfactory and FRM."""

from collections import defaultdict

from homeassistant.components.sensor import SensorEntity
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .entity import FRMEntity, device_info, discover

SERVER_FIELDS = {
    "numConnectedPlayers": ("Connected players", None),
    "playerLimit": ("Player limit", None),
    "activeSessionName": ("Session", None),
    "techTier": ("Tech tier", None),
    "averageTickRate": ("Tick rate", None),
}
POWER_FIELDS = {
    "PowerProduction": ("Power production", "MW"),
    "PowerConsumed": ("Power consumed", "MW"),
    "PowerCapacity": ("Power capacity", "MW"),
    "PowerMaxConsumed": ("Maximum power consumption", "MW"),
    "BatteryPercent": ("Battery charge", "%"),
    "BatteryCapacity": ("Battery capacity", "MWh"),
    "BatteryInput": ("Battery input", "MW"),
    "BatteryOutput": ("Battery output", "MW"),
    "BatteryDifferential": ("Battery differential", "MW"),
    "BatteryTimeEmpty": ("Battery time to empty", None),
    "BatteryTimeFull": ("Battery time to full", None),
}


async def async_setup_entry(hass, entry, async_add_entities):
    server, frm = hass.data[DOMAIN][entry.entry_id]
    async_add_entities([ServerSensor(server, entry, key, *desc) for key, desc in SERVER_FIELDS.items()])
    if frm:
        async_add_entities([FactorySensor(frm, entry), MapSensor(frm, entry)])
        entry.async_on_unload(discover(
            frm, "getPower", "CircuitGroupID", async_add_entities,
            lambda object_id, item: [
                PowerSensor(frm, entry, object_id, key, *desc)
                for key, desc in POWER_FIELDS.items()
            ],
        ))


class ServerSensor(CoordinatorEntity, SensorEntity):
    _attr_has_entity_name = True

    def __init__(self, coordinator, entry, key, name, unit):
        super().__init__(coordinator)
        self.key = key
        self._attr_name = name
        self._attr_unique_id = f"{entry.entry_id}_server_{key}"
        self._attr_device_info = device_info(entry)
        self._attr_native_unit_of_measurement = unit

    @property
    def native_value(self):
        return (self.coordinator.data or {}).get(self.key)


class PowerSensor(FRMEntity, SensorEntity):
    def __init__(self, coordinator, entry, object_id, key, name, unit):
        super().__init__(coordinator, entry, "getPower", object_id, "CircuitGroupID")
        self.key = key
        self._attr_name = f"Grid {object_id} {name}"
        self._attr_unique_id = f"{entry.entry_id}_grid_{object_id}_{key}"
        self._attr_native_unit_of_measurement = unit

    @property
    def native_value(self):
        return (self.item or {}).get(self.key)


class FactorySensor(CoordinatorEntity, SensorEntity):
    _attr_has_entity_name = True
    _attr_name = "Factory buildings"

    def __init__(self, coordinator, entry):
        super().__init__(coordinator)
        self._attr_unique_id = f"{entry.entry_id}_factory"
        self._attr_device_info = device_info(entry)

    @property
    def native_value(self):
        return len((self.coordinator.data or {}).get("getFactory", []))

    @property
    def extra_state_attributes(self):
        production = defaultdict(float)
        producing = 0
        for machine in (self.coordinator.data or {}).get("getFactory", []):
            if not isinstance(machine, dict):
                continue
            producing += bool(machine.get("IsProducing"))
            for product in machine.get("production", []):
                if isinstance(product, dict) and product.get("Name"):
                    value = product.get("CurrentProd")
                    if isinstance(value, (int, float)):
                        production[product["Name"]] += value
        return {"producing": producing, "production_per_minute": dict(production)}


class MapSensor(CoordinatorEntity, SensorEntity):
    _attr_has_entity_name = True
    _attr_name = "Factory map"

    def __init__(self, coordinator, entry):
        super().__init__(coordinator)
        self._attr_unique_id = f"{entry.entry_id}_map"
        self._attr_device_info = device_info(entry)

    @property
    def native_value(self):
        data = self.coordinator.data or {}
        return sum(len(data.get(key, [])) for key in ("getMapMarkers", "getPlayer", "getFactory"))

    @property
    def extra_state_attributes(self):
        data = self.coordinator.data or {}
        return {
            name: [
                {"name": item.get("Name", item.get("name", kind)),
                 "location": item.get("location")}
                for item in data.get(key, [])
                if isinstance(item, dict) and isinstance(item.get("location"), dict)
            ]
            for name, key, kind in (
                ("markers", "getMapMarkers", "Marker"),
                ("players", "getPlayer", "Player"),
                ("buildings", "getFactory", "Building"),
            )
        }
