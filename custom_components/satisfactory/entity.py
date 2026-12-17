"""HA discovery and guarded controls shared by the entity platforms."""

from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import device_registry as dr
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.helpers.entity import Entity

from .api import APIError
from .const import DOMAIN


def device_info(entry):
    return DeviceInfo(
        identifiers={(DOMAIN, entry.entry_id)},
        name=f"Satisfactory {entry.title}",
        manufacturer="Coffee Stain Studios",
    )


def remove_stale(hub, uid):
    """Remove only this entry's obsolete entity and its otherwise empty device."""
    rec = hub.records.pop(uid)
    hub.entities.pop(uid, None)
    registry = er.async_get(hub.hass)
    entity_id = registry.async_get_entity_id(rec.reading.platform, DOMAIN, uid)
    if not entity_id or not (entity := registry.async_get(entity_id)):
        return
    if entity.config_entry_id != hub.entry.entry_id:
        return
    device_id = entity.device_id
    registry.async_remove(entity_id)
    if device_id and not er.async_entries_for_device(
        registry, device_id, include_disabled_entities=True
    ):
        devices = dr.async_get(hub.hass)
        device = devices.async_get(device_id)
        if (
            device
            and device.config_entries == {hub.entry.entry_id}
            and (DOMAIN, hub.entry.entry_id) not in device.identifiers
        ):
            devices.async_remove_device(device_id)


def migrate_legacy(hub, uid, record):
    """Carry over the original entity ID/history for the first observed save."""
    source = record.source
    prefix = hub.entry.entry_id
    if source == "getPower":
        old = f"{prefix}_grid_{record.group}_{record.metric}"
    elif source == "getSwitches" and record.reading.platform == "switch":
        old = f"{prefix}_switch_{record.group}"
    elif (
        source == "getFactory"
        and record.group == "summary"
        and record.metric == "count"
    ):
        old = f"{prefix}_factory"
    elif source == "map":
        old = f"{prefix}_map"
    else:
        return
    registry = er.async_get(hub.hass)
    platform = record.reading.platform
    if (
        eid := registry.async_get_entity_id(platform, DOMAIN, old)
    ) and not registry.async_get_entity_id(platform, DOMAIN, uid):
        registry.async_update_entity(eid, new_unique_id=uid)


def install(entry, platform, cls, add):
    hub = entry.runtime_data

    def create(ids):
        entities = []
        for uid in ids:
            record = hub.records[uid]
            migrate_legacy(hub, uid, record)
            entity = cls(hub, uid)
            hub.entities[uid] = entity
            entities.append(entity)
        if entities:
            add(entities)

    hub.adders[platform] = create
    create(
        [
            uid
            for uid, record in hub.records.items()
            if record.reading.platform == platform
        ]
    )


class MetricEntity(Entity):
    _attr_should_poll = False
    _attr_has_entity_name = True
    # HA still exposes these attributes to the dashboard and live automations.
    _unrecorded_attributes = frozenset(
        {
            "markers",
            "players",
            "buildings",
            "location",
            "production_per_minute",
            "examples",
            "waste",
            "sf_entry",
            "sf_save",
            "sf_source",
            "sf_id",
            "sf_metric",
            "sf_label",
            "active_save",
            "controls",
            "machines",
            "map_interval",
            "factory_interval",
            "recording_profile",
            "health_supported",
            "previous_average",
            "change_percent",
            "baseline_rate",
            "drop_percent",
            "shortfall_minutes",
        }
    )

    def __init__(self, hub, uid):
        self.hub = hub
        self._attr_unique_id = uid
        r = self.record
        self._attr_name = r.reading.name
        entry = hub.entry
        if not r.save:
            self._attr_device_info = device_info(entry)
        else:
            device = f"{entry.entry_id}:{r.save}:{r.source}:{r.group}"
            self._attr_device_info = DeviceInfo(
                identifiers={(DOMAIN, device)},
                via_device=(DOMAIN, entry.entry_id),
                name=f"{hub.world} · {r.label}",
                model=r.source.removeprefix("get"),
                manufacturer="Ficsit Remote Monitoring",
            )

    @property
    def record(self):
        return self.hub.records[self._attr_unique_id]

    @property
    def available(self):
        return self._attr_unique_id in self.hub.records and self.record.available

    @property
    def extra_state_attributes(self):
        if not self.available:
            return {}
        r = self.record
        return {
            **r.reading.attrs,
            "sf_entry": self.hub.entry.entry_id,
            "sf_save": r.save,
            "sf_source": r.source,
            "sf_id": r.group,
            "sf_metric": r.metric,
            "sf_label": r.label,
        }

    async def send(self, value):
        if (
            not self.available
            or not self.record.reading.control
            or not self.hub.snapshots.get(self.record.source)
        ):
            raise HomeAssistantError("No active control target")
        if (
            not self.hub.feeds["getSessionInfo"].last_update_success
            or self.hub.save != self.record.save
        ):
            raise HomeAssistantError("Cannot verify the loaded world")
        endpoint, ids = self.record.reading.control
        feed = self.hub.feeds[self.record.source]
        if len(ids) > 1 and not self.record.group.startswith("group:"):
            raise HomeAssistantError("Invalid group")
        try:
            await self.hub.frm.change(
                endpoint,
                ids,
                "priority" if self.record.metric == "priority" else "status",
                value,
            )
        except APIError as exc:
            raise HomeAssistantError(str(exc)) from exc
        finally:
            await feed.async_request_refresh()
