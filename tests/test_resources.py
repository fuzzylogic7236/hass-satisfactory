"""Resource depth, complete production snapshots and the authenticated icon route."""

from base64 import b64decode
from types import SimpleNamespace
from unittest.mock import AsyncMock

import aiohttp
import pytest
from aiohttp import web
from aiohttp.test_utils import TestServer
from homeassistant.core import HomeAssistant

from custom_components.satisfactory.api import APIError, FRMClient
from custom_components.satisfactory.resources import resource_grid
from custom_components.satisfactory.web import ResourceIcon, get_resources


def recipe(name, inputs, outputs, unlocked=True):
    def parts(items):
        return [{"Name": item, "ClassName": item, "FactoryRate": 30} for item in items]

    return {
        "ClassName": name,
        "ProducedIn": ["Build_ConstructorMk1_C"],
        "Unlocked": unlocked,
        "Ingredients": parts(inputs),
        "Products": parts(outputs),
    }


def test_grid_shortest_complete_path_and_cycles():
    recipes = [
        recipe("mix", ["Plate", "Wire"], ["Rotor", "Residue"]),
        recipe("plate", ["Ingot"], ["Plate"]),
        recipe("smelt", ["Ore"], ["Ingot"]),
        recipe("long", ["Plate"], ["Wire"]),
        recipe("short", ["Ore"], ["Wire"], False),
        recipe("reclaim", ["Residue"], ["Ore"]),
        recipe("loop a", ["B"], ["A"]),
        recipe("loop b", ["A"], ["B"]),
        recipe("water loop", ["Desc_Water_C"], ["Steam", "Desc_Water_C"]),
    ]
    nodes = [{"ClassName": "Ore", "Exploited": True}, {"ClassName": "Unused"}]
    for order in (recipes, list(reversed(recipes))):
        grid = resource_grid(order, nodes, None)
        assert grid["has_recipes"] and not grid["has_production"]
        items = {r["id"]: r for r in grid["items"]}
        assert {k: r["level"] for k, r in items.items()} == {
            "Unused": 0,
            "Ore": 0,
            "Ingot": 1,
            "Wire": 1,
            "Plate": 2,
            "Rotor": 3,
            "Residue": 3,
            "A": None,
            "B": None,
            "Desc_Water_C": 0,
            "Steam": 1,
        }
        assert items["Wire"]["recipe"]["name"] == "short"
        assert items["Rotor"]["recipe"]["inputs"] == ["Plate", "Wire"]
        assert all(r["made"] is None for r in items.values())


@pytest.mark.asyncio
async def test_grid_includes_idle_and_untracked_items_without_recipes(tmp_path):
    hub = SimpleNamespace(
        hass=HomeAssistant(str(tmp_path)),
        cached=AsyncMock(side_effect=APIError("missing")),
        snapshots={
            "getProdStats": [
                {
                    "ClassName": "A",
                    "Name": "Plate",
                    "CurrentProd": 10,
                    "CurrentConsumed": 15,
                    "MaxProd": 20,
                    "MaxConsumed": 40,
                },
                {
                    "ClassName": "B",
                    "Name": "Consumer",
                    "CurrentProd": 0,
                    "CurrentConsumed": 9,
                    "MaxProd": 0,
                },
                {
                    "ClassName": "C",
                    "Name": "Idle",
                    "CurrentProd": 0,
                    "CurrentConsumed": 0,
                },
                {"ClassName": "D", "Name": "Incomplete", "CurrentProd": 1},
            ]
        },
    )
    grid = await get_resources(hub)
    assert not grid["has_recipes"] and grid["has_production"]
    a, b, c, d = grid["items"]
    assert a["level"] is None and a["efficiency"] == 50 and a["net"] == -5
    assert (a["demand"], a["gap"], a["coverage"]) == (40, 20, 50)
    assert d["coverage"] is None
    assert b["net"] == -9 and b["efficiency"] is None
    assert c["net"] == 0 and d["net"] is None
    assert {c.args[0] for c in hub.cached.await_args_list} == {
        "getRecipes",
        "getResourceNode",
    }


@pytest.mark.asyncio
async def test_icons_are_scoped_to_frm_and_fail_closed(tmp_path):
    png = b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
    )
    paths = []

    async def handle(request):
        assert "X-FRM-Authorization" not in request.headers
        paths.append(request.path)
        if request.path.endswith("redirect.png"):
            raise web.HTTPFound("/Icons/other.png")
        if request.path.endswith("bad.png"):
            return web.Response(text="<html>Missing icon</html>")
        return web.Response(body=png, content_type="image/png")

    app = web.Application()
    app.router.add_route("GET", "/Icons/{name}", handle)
    connector = aiohttp.TCPConnector(resolver=aiohttp.ThreadedResolver())
    async with (
        TestServer(app) as server,
        aiohttp.ClientSession(connector=connector) as session,
    ):
        hass = HomeAssistant(str(tmp_path))
        frm = FRMClient(session, "127.0.0.1", server.port, "never-forward")
        hass.data["satisfactory"] = {
            "entry": SimpleNamespace(frm=frm, closed=False, records={})
        }
        view = ResourceIcon(hass)
        request = {"hass_user": SimpleNamespace(is_admin=True)}
        with pytest.raises(web.HTTPForbidden):
            await view.get({"hass_user": SimpleNamespace(is_admin=False)}, "entry", "A")
        for item in ("../other", "https://elsewhere", "a?b", "A" * 193):
            with pytest.raises(web.HTTPNotFound):
                await view.get(request, "entry", item)
        response = await view.get(request, "entry", "Desc_IronPlate_C")
        assert response.body == png and response.content_type == "image/png"
        for item in ("redirect", "bad"):
            assert (await view.get(request, "entry", item)).status == 204
        assert paths == [
            "/Icons/Desc_IronPlate_C.png",
            "/Icons/redirect.png",
            "/Icons/bad.png",
        ]
