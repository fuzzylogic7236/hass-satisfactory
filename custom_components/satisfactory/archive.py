"""Optional read-only connection to the private Satisfactory history service."""

import json
import ssl
from pathlib import Path

from aiohttp import ClientError
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from yarl import URL

from .api import APIError


def load_archive(config_dir, host, port):
    root = Path(config_dir)
    path = root / "satisfactory_history.json"
    if not path.is_file():
        return None
    try:
        info = json.loads(path.read_text(encoding="utf8"))[
            f"{host.casefold().rstrip('.')}:{port}"
        ]
        url = URL.build(scheme="https", host=info["host"], path="/history")
        if not isinstance(info["token"], str) or len(info["token"]) < 32:
            return None
        ca = root / "ssl" / "satisfactory-mcp-ca.crt"
        return (
            url,
            info["token"],
            ssl.create_default_context(cafile=str(ca) if ca.is_file() else None),
        )
    except (ValueError, TypeError, KeyError, OSError):
        return None


async def read_archive(hub, settings):
    if not hub.archive:
        raise APIError("History is unavailable")
    url, token, context = hub.archive
    config = hub.entry.data
    try:
        async with async_get_clientsession(hub.hass).post(
            url,
            headers={"Authorization": "Bearer " + token},
            json={
                "save": hub.world,
                "server": config["host"],
                "port": config["port"],
                "settings": settings,
            },
            ssl=context,
            timeout=18,
            allow_redirects=False,
        ) as response:
            if response.status != 200:
                raise APIError("Check the history connection and loaded save.")
            return await response.json()
    except (TimeoutError, ClientError, ValueError) as exc:
        raise APIError("History service unavailable.") from exc
