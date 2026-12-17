"""One coordinator per failure boundary, with a save-scoped entity catalogue."""

import asyncio
import logging
from dataclasses import dataclass
from datetime import timedelta
from hashlib import sha256
from time import monotonic

from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import APIError, NotReady
from .const import DOMAIN, FACTORY, FAST, INTERVALS, SLOW
from .entity import remove_stale
from .map_markers import MarkerBook
from .metrics import (
    Reading,
    circuits,
    ident,
    items,
    machines,
    metric_unique_id,
    power_switches,
    server_readings,
)
from .pipes import networks
from .recording import recording_profile

_LOGGER = logging.getLogger(__name__)


@dataclass
class Record:
    source: str
    save: str
    group: str
    label: str
    metric: str
    reading: Reading
    available: bool = True
    missing_since: float | None = None


def slug(name):
    """Short hashes distinguish saves even when their display names slugify alike."""
    return sha256(name.encode()).hexdigest()[:16]


class Feed(DataUpdateCoordinator):
    def __init__(self, hub, source, interval):
        super().__init__(
            hub.hass,
            _LOGGER,
            name=f"{DOMAIN} {source}",
            config_entry=hub.entry,
            update_interval=timedelta(seconds=interval),
        )
        self.hub = hub
        self.source = source

    async def _async_update_data(self):
        generation = self.hub.generation
        try:
            if self.source == "server":
                return await self.hub.native.state()
            if self.source != "getSessionInfo" and not self.hub.save:
                return None
            rows = await self.hub.frm.rows(self.source)
            if generation != self.hub.generation:
                return None
            return rows
        except NotReady as exc:
            if self.source == "getSessionInfo":
                return []
            raise UpdateFailed("World is loading") from exc
        except APIError as exc:
            raise UpdateFailed(f"{self.source} failed: {exc}") from exc


class Hub:
    def __init__(self, hass, entry, native, frm):
        self.entry, self.hass = entry, hass
        self.native, self.frm = native, frm
        self.options = entry.options
        self.save = ""
        self.generation = 0
        self.world = ""
        self.cache = {}
        self.locks = {}
        self.records = {}
        self.entities = {}
        self.adders = {}
        self.snapshots = {}
        self.feeds = {}
        self.closed = False
        self.writable = bool(frm and frm.token)
        self.markers = MarkerBook(hass, entry.entry_id) if frm else None
        self.map_interval = self.interval("map_interval")
        self._add_feed("server", "server_interval")
        if frm:
            for endpoint in FAST:
                self._add_feed(endpoint, "power_interval")
            for endpoint in SLOW:
                self._add_feed(endpoint, "factory_interval")
            self._add_feed("getPipes", "pipe_interval")

    def interval(self, name):
        return int(self.options.get(name, INTERVALS[name][0]))

    def _add_feed(self, source, interval):
        self.feeds[source] = Feed(self, source, self.interval(interval))

    async def start(self):
        await self.feeds["server"].async_config_entry_first_refresh()
        self.publish("server")
        if self.frm:
            self.publish("getSessionInfo")
        for name, feed in self.feeds.items():
            self.entry.async_on_unload(
                feed.async_add_listener(lambda name=name: self.publish(name))
            )

    async def _refresh_world(self):
        await asyncio.gather(
            *(
                feed.async_refresh()
                for name, feed in self.feeds.items()
                if name not in ("server", "getSessionInfo") and not self.closed
            )
        )

    def _world(self, session):
        name = session.get("SessionName", "")
        save = slug(str(name)) if name else ""
        if save == self.save:
            return
        self.generation += 1
        self.save = save
        self.world = name
        self.snapshots.clear()
        self.cache.clear()
        for uid, rec in self.records.items():
            if rec.save:
                rec.available = False
                rec.missing_since = None
                self._signal(uid)
        if save and not self.closed:
            self.entry.async_create_background_task(
                self.hass, self._refresh_world(), "Satisfactory world"
            )

    def publish(self, source):
        if self.closed:
            return
        feed = self.feeds[source]
        rows = feed.data if feed.last_update_success else None
        if source == "server":
            props = server_readings(rows or {})
            props["online"] = Reading(
                "Server reachable",
                rows is not None,
                platform="binary_sensor",
                attrs={"recording_profile": recording_profile(self.options)},
            )
            self._apply(source, "", {"native": ("Server", props)}, rows is not None)
            return
        if source == "getSessionInfo":
            session = rows[0] if rows else {}
            # A temporary session API failure must not take working power grids offline.
            if session:
                self._world(session)
            elif rows == []:
                self._world({})
            props = {
                "ready": Reading(
                    "World ready", bool(session), platform="binary_sensor"
                ),
                "paused": Reading(
                    "Paused", session.get("IsPaused"), platform="binary_sensor"
                ),
                "world": Reading(
                    "Loaded save",
                    self.world or None,
                    attrs={
                        "active_save": self.save,
                        "controls": self.writable,
                        "map_interval": self.map_interval,
                        "factory_interval": self.interval("factory_interval"),
                        "machines": self.options.get("machines", False),
                    },
                ),
                "days": Reading("Day", session.get("PassedDays")),
                "playtime": Reading("Play time", session.get("TotalPlayDuration"), "s"),
                "since_death": Reading(
                    "Days since last death", session.get("NumberOfDaysSinceLastDeath")
                ),
                "clock": Reading(
                    "Game time",
                    f"{int(session.get('Hours') or 0):02}:{int(session.get('Minutes') or 0):02}"
                    if session
                    else None,
                ),
            }
            self._apply(source, "", {"session": ("Session", props)}, bool(session))
            return
        if not self.save:
            return
        if rows is None:
            self.snapshots.pop(source, None)
            self._apply(source, self.save, {}, False)
        else:
            self.snapshots[source] = rows
            if source == "getPower":
                values = circuits(rows)
            elif source == "getSwitches":
                values = power_switches(rows, self.writable)
            elif source == "getProdStats":
                values = items(rows, self.options)
            elif source in FACTORY:
                values = machines(rows, source, self.options, self.writable)
            else:
                values = {}
            if source not in ("getPipes", "getMapMarkers", "getPlayer"):
                self._apply(source, self.save, values, True)
        if source in (*FACTORY, "getPipes") and "getPipes" in self.snapshots:
            devices = None
            if all(k in self.snapshots for k in FACTORY):
                devices = {
                    ident(m): m for k in FACTORY for m in self.snapshots[k] if ident(m)
                }
            self._apply(
                "getPipes",
                self.save,
                networks(self.snapshots["getPipes"], devices),
                True,
            )
        if source in ("getFactory", "getMapMarkers", "getPlayer"):
            self._legacy_map()

    def _legacy_map(self):
        # Keep the v1 map card usable. The new map fetches layers on demand.
        sources = {
            "markers": "getMapMarkers",
            "players": "getPlayer",
            "buildings": "getFactory",
        }
        attrs = {
            key: [
                {"name": r.get("Name") or r.get("name"), "location": r["location"]}
                for r in self.snapshots.get(source, [])
                if isinstance(r.get("location"), dict)
            ]
            for key, source in sources.items()
        }
        count = sum(map(len, attrs.values()))
        self._apply(
            "map",
            self.save,
            {"map": ("Factory", {"map": Reading("Map", count, attrs=attrs)})},
            any(k in self.snapshots for k in sources.values()),
        )

    def _apply(self, source, save, groups, success):
        now = monotonic()
        seen = set()
        additions = {}
        for group, (label, metrics) in groups.items():
            for metric, reading in metrics.items():
                uid = metric_unique_id(
                    self.entry.entry_id, save, source, group, metric, reading.platform
                )
                seen.add(uid)
                rec = Record(
                    source,
                    save,
                    group,
                    label,
                    metric,
                    reading,
                    success or metric in ("online", "ready", "world"),
                )
                previous = self.records.get(uid)
                self.records[uid] = rec
                if previous is None:
                    additions.setdefault(reading.platform, []).append(uid)
                elif previous != rec:
                    self._signal(uid)
        for platform, ids in additions.items():
            if platform in self.adders:
                self.adders[platform](ids)
        for uid, rec in list(self.records.items()):
            if rec.source != source or rec.save != save or uid in seen:
                continue
            if rec.available:
                rec.available = False
                self._signal(uid)
            if not success:
                rec.missing_since = None
                continue
            if rec.missing_since is None:
                rec.missing_since = now
            elif self.options.get("cleanup", True) and now - rec.missing_since >= 300:
                remove_stale(self, uid)

    def _signal(self, uid):
        if uid in self.entities:
            entity = self.entities[uid]
            if entity.hass and entity.entity_id:
                entity.async_write_ha_state()
        else:
            platform = self.records[uid].reading.platform
            if platform in self.adders:
                self.adders[platform]([uid])

    async def cached(self, endpoint, seconds):
        """Coalesce requests from multiple cards. Do not cache across saves."""
        generation = self.generation
        async with self.locks.setdefault(endpoint, asyncio.Lock()):
            if self.closed or generation != self.generation or not self.save:
                raise APIError("World unavailable")
            timestamp, rows = self.cache.get(endpoint, (0, None))
            if rows is not None and monotonic() - timestamp < seconds:
                return rows
            rows = await self.frm.rows(endpoint)
            if generation != self.generation:
                raise APIError("Save changed")
            self.cache[endpoint] = (monotonic(), rows)
            return rows
