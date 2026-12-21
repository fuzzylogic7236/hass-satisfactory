"""Authenticated data for the dashboard. Never accept an arbitrary FRM URL."""

import asyncio
import re
from math import dist
from pathlib import Path

from aiohttp import ClientError, web
from homeassistant.auth.permissions.const import POLICY_CONTROL, POLICY_READ
from homeassistant.components import websocket_api
from homeassistant.components.http import HomeAssistantView, StaticPathConfig
from homeassistant.core import callback
from homeassistant.helpers.dispatcher import (
    async_dispatcher_connect,
    async_dispatcher_send,
)

from .api import APIError
from .archive import read_archive
from .const import CARD_TYPES, DOMAIN, LAYERS, MOVING, picker_cards
from .health import snapshot
from .inventory import get_storage
from .map_markers import coordinates, game_marker
from .metrics import number, objects, production_lines
from .planner import catalog, solve
from .records import active
from .resources import resource_grid
from .routes import transport_routes
from .validation import vol


def sync_picker(hass, *, removing=None):
    """HA has a single browser-wide picker. Merge enabled servers' choices."""
    if "frontend" not in hass.config.components:
        return
    from homeassistant.components.frontend import add_extra_js_url, remove_extra_js_url

    entries = getattr(hass, "config_entries", None)
    selections = [
        picker_cards(entry.options)
        for entry in (entries.async_entries(DOMAIN) if entries else ())
        if not entry.disabled_by and entry.entry_id != removing
    ]
    selected = set().union(*selections) if selections else set(CARD_TYPES)
    url = "/satisfactory-ui/dashboard.js?v=2.7.0"
    if selected != set(CARD_TYPES):
        url += "&cards=" + ",".join(sorted(selected))
    key = f"{DOMAIN}.frontend_url"
    previous = hass.data.get(key)
    if url != previous:
        if previous:
            remove_extra_js_url(hass, previous)
        add_extra_js_url(hass, url)
        hass.data[key] = url


async def register(hass):
    await hass.http.async_register_static_paths(
        [
            StaticPathConfig(
                "/satisfactory-ui", str(Path(__file__).parent / "frontend"), False
            )
        ]
    )
    sync_picker(hass)
    hass.http.register_view(Terrain(hass))
    hass.http.register_view(ResourceIcon(hass))
    websocket_api.async_register_command(hass, dashboard_request)


def allowed(hass, user, entry_id, policy=POLICY_READ, *, native=False):
    hub = hass.data[DOMAIN].get(entry_id)
    if not user or not hub or hub.closed or (not native and not hub.frm):
        return None
    if user.is_admin:
        return hub
    metric = "online" if native else "world"
    entity = next(
        (hub.entities.get(k) for k, r in hub.records.items() if r.metric == metric),
        None,
    )
    if (
        entity
        and entity.entity_id
        and user.permissions.check_entity(entity.entity_id, policy)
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


class ResourceIcon(HomeAssistantView):
    """Serve only item PNGs from the configured FRM host to authorized HA users."""

    url = "/api/satisfactory/{entry_id}/icons/{item}"
    name = "api:satisfactory:icon"
    requires_auth = True

    def __init__(self, hass):
        self.hass = hass
        self.slots = asyncio.Semaphore(4)

    async def get(self, request, entry_id, item):
        hub = allowed(self.hass, request["hass_user"], entry_id)
        if not hub:
            raise web.HTTPForbidden()
        if not re.fullmatch(r"[A-Za-z0-9_]{1,192}", item):
            raise web.HTTPNotFound()
        missing = web.Response(
            status=204, headers={"Cache-Control": "private, max-age=600"}
        )
        try:
            async with (
                self.slots,
                asyncio.timeout(8),
                hub.frm.session.get(
                    hub.frm.base / "Icons" / f"{item}.png", allow_redirects=False
                ) as response,
            ):
                if response.status != 200:
                    return missing
                data = bytearray()
                async for chunk in response.content.iter_chunked(65536):
                    data.extend(chunk)
                    if len(data) > 2_000_000:
                        return missing
        except (ClientError, TimeoutError):
            return missing
        if (
            not data.startswith(b"\x89PNG\r\n\x1a\n")
            or data[12:16] != b"IHDR"
            or not all(
                0 < int.from_bytes(data[i : i + 4], "big") <= 2048 for i in (16, 20)
            )
        ):
            return missing
        return web.Response(
            body=bytes(data),
            content_type="image/png",
            headers={
                "Cache-Control": "private, max-age=86400",
                "X-Content-Type-Options": "nosniff",
            },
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


def markers(rows, layer=None):
    """Drop inventories, bounding boxes and any other unnecessary FRM fields."""
    out = []
    tracks = []
    for r in rows:
        feature = r.get("features") or {}
        geom = feature.get("geometry", {}) if isinstance(feature, dict) else {}
        p = position(r.get("location")) or position(geom.get("coordinates"))
        line = [q for node in objects(r.get("SplineData")) if (q := position(node))]
        if layer in ("Belts", "Pipes") or len(line) < 2:
            a, b = position(r.get("location0")), position(r.get("location1"))
            if len(line) < 2 and a and b:
                line = [a, b]
            # Spline samples aren't always ordered from connection 0 to 1.
            elif (
                a
                and b
                and len(line) >= 2
                and dist(line[0], a) + dist(line[-1], b)
                > dist(line[0], b) + dist(line[-1], a)
            ):
                line.reverse()
        if not p and not line:
            continue
        item = {
            "p": p or line[0],
            "id": str(r.get("ID", "")),
            "name": r.get("Name") or r.get("name") or r.get("ClassName", ""),
        }
        if line:
            item["path"] = line
        if layer == "Markers":
            item.update(game_marker(r))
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
        if layer in ("Belts", "Pipes") and len(line) >= 2:
            tracks.append((item, r))
        else:
            out.append(item)
    if tracks:
        out.extend(transport_routes(tracks, layer == "Belts"))
    return out


async def prepared(hub, key, source, rows, prepare, *args):
    """Share a single transformation per immutable poll, even across browsers."""
    generation = hub.generation

    def check():
        current = (
            hub.cache.get(source, (None, None))[1]
            if source in MOVING or source not in hub.feeds
            else hub.snapshots.get(source)
        )
        if hub.closed or generation != hub.generation or current is not rows:
            raise APIError("Readings changed. Retrying on the next refresh.")

    async with hub.locks.setdefault(key, asyncio.Lock()):
        check()
        previous, result = hub.cache.get(key, (None, None))
        if previous is not rows:
            result = await hub.hass.async_add_executor_job(prepare, rows, *args)
            check()
            hub.cache[key] = (rows, result)
        return result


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
    return await prepared(hub, "layer:" + endpoint, endpoint, rows, markers, layer)


async def optional_catalog_rows(hub, endpoint):
    try:
        return await hub.cached(endpoint, 600)
    except APIError:
        return []


async def get_resources(hub):
    recipes, nodes = await asyncio.gather(
        optional_catalog_rows(hub, "getRecipes"),
        optional_catalog_rows(hub, "getResourceNode"),
    )
    return await hub.hass.async_add_executor_job(
        resource_grid, recipes, nodes, hub.snapshots.get("getProdStats")
    )


async def get_book(hub):
    recipes, nodes, schematics = await asyncio.gather(
        hub.cached("getRecipes", 600),
        optional_catalog_rows(hub, "getResourceNode"),
        optional_catalog_rows(hub, "getSchematics"),
    )
    return await hub.hass.async_add_executor_job(catalog, recipes, nodes, schematics)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "satisfactory/dashboard",
        vol.Required("entry"): str,
        vol.Required("save"): str,
        vol.Required("action"): vol.In(
            [
                "layer",
                "health",
                "recipes",
                "solve",
                "ping",
                "resources",
                "storage",
                "lines",
                "markers",
                "save_marker",
                "delete_marker",
                "watch_markers",
                "places",
                "edit_place",
                "archive",
            ]
        ),
        vol.Optional("layer"): vol.In(list(LAYERS)),
        vol.Optional("settings"): dict,
    }
)
@websocket_api.async_response
async def dashboard_request(hass, connection, msg):
    if msg["action"] == "health":
        hub = allowed(hass, connection.user, msg["entry"], native=True)
        if not hub:
            connection.send_error(
                msg["id"], "unavailable", "Server health unavailable."
            )
            return
        world = allowed(hass, connection.user, msg["entry"])
        connection.send_result(msg["id"], snapshot(hub, include_world=bool(world)))
        return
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
        if action == "archive":
            if not connection.user.is_admin:
                connection.send_error(
                    msg["id"], "unauthorized", "History requires administrator access."
                )
                return
            result = await read_archive(hub, settings)
        elif action == "layer":
            result = await get_layer(hub, msg["layer"])
        elif action in ("places", "edit_place"):
            if action == "edit_place" and not connection.user.is_admin:
                connection.send_error(
                    msg["id"], "unauthorized", "Administrator access required"
                )
                return
            records, _ = await hub.markers.shared(
                hub,
                hub.save,
                generation,
                change=settings if action == "edit_place" else None,
            )
            result = {
                "records": active(records),
                "conflicts": sum(len(v) > 1 for v in records.values()),
                "sync": getattr(hub, "sync_health", {}),
                "editable": connection.user.is_admin,
            }
        elif action in ("markers", "save_marker", "delete_marker", "watch_markers"):
            entry, save = msg["entry"], msg["save"]
            signal = f"{DOMAIN}.markers.{entry}.{save}"
            if action == "watch_markers":
                # Notify only. Each read rechecks the current user's permissions.
                @callback
                def changed():
                    connection.send_event(msg["id"], {})

                connection.subscriptions[msg["id"]] = async_dispatcher_connect(
                    hass, signal, changed
                )
                connection.send_result(msg["id"])
                changed()
                return
            editable = bool(allowed(hass, connection.user, entry, POLICY_CONTROL))
            if action != "markers" and not editable:
                connection.send_error(
                    msg["id"],
                    "unauthorized",
                    "You need control access to the loaded save.",
                )
                return
            result = await hub.markers.request(hub, save, generation, action, settings)
            result["editable"] = editable
            if action != "markers":
                async_dispatcher_send(hass, signal)
        elif action == "resources":
            result = await get_resources(hub)
        elif action == "storage":
            result = await get_storage(hub)
        elif action == "lines":
            rows = hub.snapshots.get("getFactory")
            if rows is None:
                raise APIError("Factory readings unavailable")
            result = await prepared(hub, "lines", "getFactory", rows, production_lines)
        elif action == "ping":
            if not connection.user.is_admin or not hub.writable:
                connection.send_error(
                    msg["id"],
                    "unauthorized",
                    "Pings require an administrator and FRM token.",
                )
                return
            await hub.frm.ping(*coordinates([settings[k] for k in ("x", "y", "z")]))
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
        if hub.closed or generation != hub.generation:
            raise APIError("Save changed")
        connection.send_result(msg["id"], result)
    except (ValueError, KeyError, APIError, TypeError, OverflowError) as exc:
        connection.send_error(msg["id"], "invalid_request", str(exc)[:220])
