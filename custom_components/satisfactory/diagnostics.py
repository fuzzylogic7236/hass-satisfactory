"""Home Assistant config entry diagnostics with an explicit allowlist."""

from .const import DOMAIN, INTERVALS, picker_cards
from .health import snapshot
from .recording import recording_profile


async def async_get_config_entry_diagnostics(hass, entry):
    hub = hass.data.get(DOMAIN, {}).get(entry.entry_id)
    report = {
        "loaded": bool(hub and not hub.closed),
        "picker_count": len(picker_cards(entry.options)),
        "recording_profile": recording_profile(entry.options),
        "machine_entities": bool(entry.options.get("machines")),
    }
    if report["loaded"]:
        report.update(
            frm_enabled=hub.frm is not None,
            game_controls=hub.writable,
            world_loaded=bool(hub.save),
            intervals={key: hub.interval(key) for key in INTERVALS},
            endpoints=snapshot(hub),
            entities=len(hub.entities),
            available_readings=sum(rec.available for rec in hub.records.values()),
            row_counts={name: len(rows) for name, rows in hub.snapshots.items()},
        )
    return report
