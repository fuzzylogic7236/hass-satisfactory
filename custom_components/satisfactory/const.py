"""Defaults and endpoint groups. All refresh intervals are in seconds."""

DOMAIN = "satisfactory"
CONF_FRM_ENABLED = "frm_enabled"
CONF_FRM_PORT = "frm_port"
CONF_FRM_TOKEN = "frm_token"
CONF_VERIFY_SSL = "verify_ssl"
CONF_RECORDING_PROFILE = "recording_profile"
RECORDING_PROFILES = ("minimal", "balanced", "detailed")
DEFAULT_RECORDING_PROFILE = "balanced"
PRODUCTION_LIMITS = {
    "shortfall_minutes": (5, 120),
    "output_drop_percent": (30, 100),
}
CONF_CARD_PICKER = "card_picker"
CONF_PICKER_CARDS = "picker_cards"
CARD_TYPES = (
    "server",
    "alerts",
    "metric",
    "trend",
    "alert-counter",
    "power",
    "production",
    "factory",
    "map",
    "storage",
    "circuit",
    "item",
    "resources",
    "fluids",
    "planner",
    "machine",
    "pipe",
    "stock",
    "production-target",
    "bottleneck",
    "mini-map",
    "player",
    "production-line",
    "storage-depletion",
)
PICKER_LEVELS = {
    "minimal": CARD_TYPES[:5],
    "balanced": CARD_TYPES[:12],
    "full": CARD_TYPES,
    "custom": (),
}


def picker_cards(options):
    """Restrict the public module URL to known card types, never entry data."""
    level = options.get(CONF_CARD_PICKER, "full")
    if level == "custom":
        return set(CARD_TYPES).intersection(options.get(CONF_PICKER_CARDS, ()))
    return set(PICKER_LEVELS.get(level, CARD_TYPES))


DEFAULT_PORT = 7777
DEFAULT_FRM_PORT = 8080
INTERVALS = {
    "server_interval": (15, 10),
    "power_interval": (15, 10),
    "factory_interval": (60, 30),
    "pipe_interval": (300, 60),
    "map_interval": (5, 5),
}
FAST = ("getSessionInfo", "getPower", "getSwitches")
FACTORY = ("getFactory", "getExtractor", "getGenerators")
SLOW = (*FACTORY, "getProdStats", "getMapMarkers", "getPlayer")
MOVING = {"getPlayer", "getTrains", "getDrone", "getVehicles"}
LAYERS = {
    "Players": "getPlayer",
    "Trains": "getTrains",
    "Drones": "getDrone",
    "Vehicles": "getVehicles",
    "Machines": "getFactory",
    "Miners": "getExtractor",
    "Generators": "getGenerators",
    "Switches": "getSwitches",
    "Markers": "getMapMarkers",
    "Pipes": "getPipes",
    "Belts": "getBelts",
    "Rails": "getTrainRails",
    "Nodes": "getResourceNode",
    "Slugs": "getPowerSlug",
    "Artifacts": "getArtifacts",
    "Drop pods": "getDropPod",
    "Stations": "getTrainStation",
}
