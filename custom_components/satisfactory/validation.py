"""Match the schema implementation of the running HA core."""

from homeassistant.helpers import config_validation as cv

if hasattr(cv, "probatio"):
    import probatio as vol
else:
    import voluptuous as vol

__all__ = ["vol"]
