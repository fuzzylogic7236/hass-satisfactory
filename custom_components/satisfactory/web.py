"""Authenticated data for the dashboard. Never accept an arbitrary FRM URL."""

import asyncio
from pathlib import Path

from aiohttp import ClientError, web
from homeassistant.auth.permissions.const import POLICY_READ
from homeassistant.components import websocket_api
from homeassistant.components.http import HomeAssistantView, StaticPathConfig

from .api import APIError
from .const import DOMAIN, LAYERS, MOVING
from .metrics import number, objects
from .planner import catalog, solve
from .validation import vol


async def register(hass):
    await hass.http.async_register_static_paths(
        [
            StaticPathConfig(
                "/satisfactory-ui", str(Path(__file__).parent / "frontend"), False
            )
        ]
    )
    if "frontend" in hass.config.components:
        from homeassistant.components.frontend import add_extra_js_url

        add_extra_js_url(hass, "/satisfactory-ui/dashboard.js?v=2.1.0")
    hass.http.register_view(Terrain(hass))
    websocket_api.async_register_command(hass, dashboard_request)


def allowed(hass, user, entry_id):
    hub = hass.data[DOMAIN].get(entry_id)
    if not user or not hub or hub.closed or not hub.frm:
        return None
    world = next(
        (hub.entities.get(k) for k, r in hub.records.items() if r.metric == "world"),
        None,
    )
    if user.is_admin or (
        world
        and world.entity_id
        and user.permissions.check_entity(world.entity_id, POLICY_READ)
    ):
        return hub
    return None


class Terrain(HomeAssistantView):
    """Serve only the fixed map asset via the existing authenticated HA session."""

    url = "/api/satisfactory/{entry_id}/terrain"
    name = "api:satisfactory:terrain"
    requires_auth = True

    def __init__(self, hass):
        self.hass = hass

    async def get(self, request, entry_id):
        hub = allowed(self.hass, request["hass_user"], entry_id)
        if not hub:
            raise web.HTTPForbidden()
        try:
            async with asyncio.timeout(20):
                async with hub.frm.session.get(
                    hub.frm.base / "map" / "map.avif", allow_redirects=False
                ) as resp:
                    if resp.status != 200:
                        raise web.HTTPNotFound()
                    data = bytearray()
                    async for chunk in resp.content.iter_chunked(65536):
                        data.extend(chunk)
                        if len(data) > 12_000_000:
                            raise web.HTTPBadGateway()
        except (ClientError, TimeoutError) as exc:
            raise web.HTTPBadGateway() from exc
        if data[4:8] != b"ftyp":
            raise web.HTTPNotFound()
        return web.Response(
            body=bytes(data),
            content_type="image/avif",
            headers={"Cache-Control": "private, max-age=86400"},
        )


def position(value):
    if isinstance(value, list) and len(value) >= 2:
        value = dict(zip(("x", "y", "z"), value))
    if not isinstance(value, dict):
        return None
    x, y = number(value.get("x")), number(value.get("y"))
    if x is None or y is None:
        return None
    return [round(x), round(y), round(number(value.get("z"), 0))]


def markers(rows):
    """Drop inventories, bounding boxes and any other unnecessary FRM fields."""
    out = []
    for r in rows:
        feature = r.get("features") or {}
        geom = feature.get("geometry", {}) if isinstance(feature, dict) else {}
        p = position(r.get("location")) or position(geom.get("coordinates"))
        line = [q for node in objects(r.get("SplineData")) if (q := position(node))]
        if (
            not line
            and (a := position(r.get("location0")))
            and (b := position(r.get("location1")))
        ):
            line = [a, b]
        if not p and not line:
            continue
        item = {
            "p": p or line[0],
            "id": str(r.get("ID", "")),
            "name": r.get("Name") or r.get("name") or r.get("ClassName", ""),
        }
        if line:
            item["path"] = line
        for k in (
            "Purity",
            "Exploited",
            "Recipe",
            "IsPaused",
            "IsProducing",
            "Online",
            "Fluid",
            "Flow",
            "MaxFlow",
            "IsOn",
            "Speed",
            "PipeNetworkID",
        ):
            if k in r:
                item[k] = r[k]
        out.append(item)
    return out


async def get_layer(hub, layer):
    endpoint = LAYERS[layer]
    if endpoint in MOVING:
        rows = await hub.cached(endpoint, hub.map_interval)
    elif endpoint in hub.feeds:
        if endpoint not in hub.snapshots:
            raise APIError("Layer unavailable")
        rows = hub.snapshots[endpoint]
    else:
        rows = await hub.cached(endpoint, hub.interval("factory_interval"))
    return await hub.hass.async_add_executor_job(markers, rows)


async def get_book(hub):
    async def optional(endpoint):
        try:
            return await hub.cached(endpoint, 600)
        except APIError:
            return []

    recipes, nodes, schematics = await asyncio.gather(
        hub.cached("getRecipes", 600),
        optional("getResourceNode"),
        optional("getSchematics"),
    )
    return await hub.hass.async_add_executor_job(catalog, recipes, nodes, schematics)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "satisfactory/dashboard",
        vol.Required("entry"): str,
        vol.Required("save"): str,
        vol.Required("action"): vol.In(["layer", "recipes", "solve", "ping"]),
        vol.Optional("layer"): vol.In(list(LAYERS)),
        vol.Optional("settings"): dict,
    }
)
@websocket_api.async_response
async def dashboard_request(hass, connection, msg):
    hub = allowed(hass, connection.user, msg["entry"])
    if not hub or not hub.save or hub.save != msg["save"]:
        connection.send_error(
            msg["id"], "unavailable", "Check the active save and your permissions."
        )
        return
    action = msg["action"]
    settings = msg.get("settings", {})
    generation = hub.generation
    try:
        if action == "layer":
            result = await get_layer(hub, msg["layer"])
        elif action == "ping":
            if not connection.user.is_admin or not hub.writable:
                connection.send_error(
                    msg["id"],
                    "unauthorized",
                    "Pings require an administrator and FRM token.",
                )
                return
            await hub.frm.ping(*(float(settings[k]) for k in ("x", "y", "z")))
            result = True
        else:
            async with hub.locks.setdefault("planner", asyncio.Lock()):
                book = await get_book(hub)
                if action == "recipes":
                    result = book
                else:
                    result = await hass.async_add_executor_job(
                        solve, book, settings, hub.snapshots.get("getProdStats", [])
                    )
        if generation != hub.generation:
            raise APIError("Save changed")
        connection.send_result(msg["id"], result)
    except (ValueError, KeyError, APIError, TypeError, OverflowError) as exc:
        connection.send_error(msg["id"], "invalid_request", str(exc)[:220])
