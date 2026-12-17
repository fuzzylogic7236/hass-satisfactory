"""Recording policy shared by sensors and the read-only Recorder export."""

from homeassistant.core import HomeAssistant, ServiceCall, SupportsResponse, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers import service

from .const import (
    CONF_RECORDING_PROFILE,
    DEFAULT_RECORDING_PROFILE,
    DOMAIN,
    FACTORY,
    RECORDING_PROFILES,
)
from .metrics import metric_identity

GET_RECORDER_YAML = "get_recorder_yaml"


def recording_profile(options) -> str:
    """Existing entries have no profile until the first options update."""
    selected = options.get(CONF_RECORDING_PROFILE)
    return selected if selected in RECORDING_PROFILES else DEFAULT_RECORDING_PROFILE


def should_record(profile: str, source: str, group: str, metric: str) -> bool:
    """Keep critical alerts and the power chart available in every profile."""
    if source == "map":
        return False
    if profile == "detailed":
        return True
    if source == "server" and metric == "totalGameDuration":
        return False
    if source == "getPipes":
        return metric == "problem"
    if source == "getSessionInfo":
        if metric in ("clock", "playtime"):
            return False
        if metric in ("days", "since_death"):
            return profile == "balanced"
    if source in FACTORY:
        return group == "summary" and (
            profile == "balanced" or metric == "generator_warning"
        )
    if source == "getProdStats":
        return (
            metric in ("shortage", "sustained_shortage", "production_anomaly")
            or profile == "balanced"
        )
    # Server, power, switches and unrecognized telemetry stay untouched.
    return True


@callback
def recorder_export(hass: HomeAssistant) -> dict:
    """Collect current registry IDs across entries without querying any server."""
    registry = er.async_get(hass)
    entries = hass.config_entries.async_entries(DOMAIN)
    excluded = set()
    for entry in entries:
        profile = recording_profile(entry.options)
        for entity in er.async_entries_for_config_entry(registry, entry.entry_id):
            if entity.platform != DOMAIN:
                continue
            key = metric_identity(entry.entry_id, entity.unique_id)
            if key and not should_record(profile, *key):
                excluded.add(entity.entity_id)

    # Only HA-validated entity IDs are interpolated. Never include save names,
    # device labels, credentials or a wildcard matching another integration.
    lines = [
        "# Satisfactory - merge these IDs into recorder.exclude.entities.",
        "# Replace the previous Satisfactory list after profile or entity changes.",
        "recorder:",
        "  exclude:",
    ]
    if excluded:
        lines.extend(["    entities:", "      # Begin Satisfactory exclusions"])
        lines.extend(f"      - {entity_id}" for entity_id in sorted(excluded))
        lines.append("      # End Satisfactory exclusions")
    else:
        lines.append("    entities: []")
    return {
        "yaml": "\n".join(lines) + "\n",
        "excluded_count": len(excluded),
        "server_count": len(entries),
    }


@callback
def register_recording_action(hass: HomeAssistant) -> None:
    """Expose the same safe export in Developer Tools and on the dashboard."""

    async def get_recorder_yaml(call: ServiceCall) -> dict:
        return recorder_export(hass)

    service.async_register_admin_service(
        hass,
        DOMAIN,
        GET_RECORDER_YAML,
        get_recorder_yaml,
        supports_response=SupportsResponse.ONLY,
    )
