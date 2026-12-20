"""Persistent Home Assistant map annotations, separate from FRM's game markers."""

import asyncio
import re
from math import isfinite
from pathlib import Path
from uuid import uuid4

from homeassistant.helpers.storage import Store

from .api import APIError
from .const import DOMAIN
from .records import active, edit, merge

COLOR = re.compile(r"#[0-9a-fA-F]{6}")


def coordinates(values):
    """World coordinates in centimetres, including negative elevations."""
    if (
        not isinstance(values, list)
        or len(values) != 3
        or any(
            type(v) not in (int, float) or not isfinite(v) or abs(v) > 2_000_000
            for v in values
        )
    ):
        raise ValueError("Enter valid X, Y and altitude in centimetres.")
    return values


def game_marker(row):
    """Retain the game identity, never a URL or arbitrary style from the save."""
    fields = {}
    color = str(row.get("ColorSlot") or "").removeprefix("#")
    if re.fullmatch(r"[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?", color):
        fields["color"] = "#" + color[:6].lower()
    if re.fullmatch(r"[0-9]{1,9}", str(row.get("IconID"))):
        fields["icon"] = int(row["IconID"])
    if isinstance(row.get("Category"), str):
        fields["category"] = row["Category"].strip()[:100]
    if isinstance(row.get("MapMarkerType"), str):
        fields["kind"] = row["MapMarkerType"][:64]
    return fields


def _marker(settings):
    def text(key, limit):
        value = settings.get(key, "")
        if not isinstance(value, str) or len(value) > limit:
            raise ValueError(f"Invalid {key} (maximum {limit} characters).")
        return value.strip()

    name = text("name", 100)
    color = text("color", 7)
    if not name or not COLOR.fullmatch(color):
        raise ValueError("Enter a name and a six-digit hex color.")
    icon = settings.get("icon", 350)
    if type(icon) is not int or not 0 <= icon <= 999_999_999:
        raise ValueError("Invalid marker icon.")
    return {
        "name": name,
        "description": text("description", 1000),
        "category": text("category", 100),
        "p": coordinates(settings.get("p")),
        "color": color.lower(),
        "icon": icon,
    }


def marker_store(hass, entry_id):
    return Store(
        hass, 1, f"{DOMAIN}.markers.{entry_id}", private=True, atomic_writes=True
    )


def _icon_files(folder):
    """Only advertise local marker textures, never arbitrary paths from a save."""
    try:
        return sorted(
            path.name
            for path in Path(folder).iterdir()
            if re.fullmatch(
                r"(?:[0-9]{1,9}|TXUI_[a-zA-Z0-9_]{1,96}|ficsit_checkmark_64)\.png",
                path.name,
            )
            and path.is_file()
        )
    except OSError:
        return []


class MarkerBook:
    """Serialize writes across saves and reject edits based on a stale revision."""

    def __init__(self, hass, entry_id):
        self.store = marker_store(hass, entry_id)
        self.lock = asyncio.Lock()
        self.data = None
        self.icons = None

    async def request(self, hub, save, generation, action, settings):
        async with self.lock:
            if self.data is None:
                self.data = await self.store.async_load() or {}
            if self.icons is None:
                self.icons = await hub.hass.async_add_executor_job(
                    _icon_files,
                    hub.hass.config.path("www", "satisfactory-marker-icons"),
                )
            if hub.closed or save != hub.save or generation != hub.generation:
                raise APIError("Save changed")
            world = self.data.get(save, {})
            rows = world.get("rows", {})
            revision = world.get("revision", 0)
            uid = settings.get("id")
            if action != "markers":
                rows = rows.copy()
                if uid is not None or action == "delete_marker":
                    current = rows.get(uid)
                    if not current or current["version"] != settings.get("version"):
                        raise APIError(
                            "Marker changed or was removed. Reopen it and try again."
                        )
                else:
                    uid = uuid4().hex
                revision += 1
                if action == "delete_marker":
                    del rows[uid]
                else:
                    rows[uid] = {**_marker(settings), "id": uid, "version": revision}
                shared = journal(world)
                exists = shared.get(uid, [])
                if len(exists) > 1:
                    raise APIError("Resolve sync conflict before editing")
                val = None if action == "delete_marker" else _marker(settings)
                if exists:
                    shared, _ = edit(
                        shared, "ha", "marker", val, uid, [exists[0]["clock"]]
                    )
                else:
                    shared[uid] = [
                        {
                            "kind": "marker",
                            "value": val,
                            "origin": "ha",
                            "clock": [1, 0],
                        }
                    ]
                data = {
                    **self.data,
                    save: {"rows": rows, "revision": revision, "shared": shared},
                }
                await self.store.async_save(data)
                self.data = data
            return {
                "markers": list(rows.values()),
                "revision": revision,
                "id": uid,
                "icons": self.icons,
            }

    async def shared(self, hub, save, generation, *, remote=None, change=None):
        async with self.lock:
            if self.data is None:
                self.data = await self.store.async_load() or {}
            if (
                hub.closed
                or not save
                or hub.save != save
                or generation != hub.generation
            ):
                raise APIError("Save changed")
            world = self.data.get(save, {})
            old = journal(world)
            new = old
            if remote is not None:
                new = merge(old, remote)
            if change is not None:
                if change["kind"] == "marker":
                    raise ValueError("Edit markers on the map")
                new, _ = edit(
                    old,
                    "ha",
                    change["kind"],
                    change.get("value"),
                    change.get("id"),
                    change.get("version"),
                )
            if new != old:
                revision = world.get("revision", 0) + 1
                rows = {}
                for item in active(new, "marker"):
                    uid = item["id"]
                    rows[uid] = dict(_marker(item), id=uid, version=revision)
                data = {
                    **self.data,
                    save: {"rows": rows, "revision": revision, "shared": new},
                }
                await self.store.async_save(data)
                self.data = data
            return new, new != old


def journal(world):
    if "shared" in world:
        return world["shared"].copy()
    return {
        uid: [
            {
                "clock": [max(1, row["version"]), 0],
                "origin": "ha",
                "kind": "marker",
                "value": _marker(row),
            }
        ]
        for uid, row in world.get("rows", {}).items()
    }
