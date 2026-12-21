"""One coordinator per failure boundary, with a save-scoped entity catalogue."""

import asyncio
import logging
from dataclasses import dataclass, replace
from datetime import timedelta
from hashlib import sha256
from time import monotonic

from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .api import APIError, NotReady
from .const import DOMAIN, FACTORY, FAST, INTERVALS, SLOW
from .entity import remove_stale
from .health import Endpoint, on_demand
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
from .production import ProductionHistory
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


@dataclass
class Processed:
    """A single snapshot and its derived entity groups, prepared off the HA loop."""

    rows: list
    groups: dict
    sample_epoch: int | None = None


def pipe_readings(pipes, sources):
    devices = None
    if all(rows is not None for rows in sources):
        devices = {uid: row for rows in sources for row in rows if (uid := ident(row))}
    return networks(pipes, devices)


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

    async def _frm_data(self):
        epoch = self.hub.sample_epoch
        rows = await self.hub.frm.rows(self.source)
        if self.source in FACTORY:
            return Processed(
                rows,
                await self.hub.hass.async_add_executor_job(
                    machines, rows, self.source, self.hub.options, self.hub.writable
                ),
            )
        if self.source == "getProdStats":
            return Processed(
                rows,
                await self.hub.hass.async_add_executor_job(
                    items, rows, self.hub.options
                ),
                sample_epoch=epoch,
            )
        return rows

    async def _async_update_data(self):
        generation = self.hub.generation
        health = self.hub.health[self.source]
        try:
            if self.source == "server":
                return await health.read(self.hub.native.state)
            if self.source != "getSessionInfo" and not self.hub.save:
                return None
            rows = await health.read(self._frm_data)
            if generation != self.hub.generation or self.hub.closed:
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
        self.archive = None
        self.world = ""
        self.cache = {}
        self.locks = {}
        self.records = {}
        self.record_ids = {}
        self.health = {}
        self.entities = {}
        self.adders = {}
        self.snapshots = {}
        self.pipe_task = None
        self.feeds = {}
        self.closed = False
        self.production = (
            ProductionHistory(self.options, self.interval("factory_interval"))
            if frm
            else None
        )
        self.sampling = False
        self.sample_epoch = 0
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
        self.health[source] = Endpoint(self.interval(interval))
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
        self.production.clear()
        # Replace counters so in-flight replies cannot update the new save.
        self.health = {
            key: state
            if key in ("server", "getSessionInfo")
            else Endpoint(state.interval)
            for key, state in self.health.items()
            if state.scheduled
        }
        for uid, rec in self.records.items():
            if rec.save:
                rec.available = False
                rec.missing_since = None
                self._signal(uid)
        if save and not self.closed:
            self.entry.async_create_background_task(
                self.hass, self._refresh_world(), "Satisfactory world"
            )

    def _check_sampling(self):
        """Interrupt comparisons immediately even when a pause fits between polls."""
        session = self.feeds["getSessionInfo"]
        native = self.feeds["server"].data or {}
        running = bool(
            self.save
            and session.last_update_success
            and session.data
            and not session.data[0].get("IsPaused")
            and not native.get("isGamePaused")
            and native.get("isGameRunning") is not False
        )
        if self.sampling == running:
            return
        self.sampling = running
        self.sample_epoch += 1
        self.cache.pop("storage", None)
        if not running:
            self.production.clear()
            for uid in self.record_ids.get(("getProdStats", self.save), ()):
                rec = self.records[uid]
                if not rec.available:
                    continue
                if rec.metric in ("sustained_shortage", "production_anomaly"):
                    rec.reading = replace(rec.reading, value=None, attrs={})
                elif rec.metric == "made" and rec.reading.attrs:
                    rec.reading = replace(rec.reading, attrs={})
                else:
                    continue
                self._signal(uid)

    def publish(self, source):
        if self.closed:
            return
        feed = self.feeds[source]
        rows = feed.data if feed.last_update_success else None
        if source == "server":
            if self.frm:
                self._check_sampling()
            props = server_readings(rows or {})
            props["online"] = Reading(
                "Server reachable",
                rows is not None,
                platform="binary_sensor",
                attrs={
                    "recording_profile": recording_profile(self.options),
                    "health_supported": True,
                },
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
            self._check_sampling()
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
                        "shared_records": True,
                        "archive": bool(self.archive),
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
        self.cache.pop("layer:" + source, None)
        if source == "getFactory":
            self.cache.pop("lines", None)
        if rows is None:
            if source == "getProdStats":
                self.production.clear()
            self.snapshots.pop(source, None)
            self._apply(source, self.save, {}, False)
        else:
            if isinstance(rows, Processed):
                values = rows.groups
                if source == "getProdStats":
                    # Keep raw rates visible but do not seed a new baseline with
                    # a poll that was already in flight when play resumed.
                    comparable = (
                        self.sampling and rows.sample_epoch == self.sample_epoch
                    )
                    self.production.update(values, monotonic() if comparable else None)
                rows = rows.rows
            elif source == "getPower":
                values = circuits(rows)
            elif source == "getSwitches":
                values = power_switches(rows, self.writable)
            else:
                values = {}
            self.snapshots[source] = rows
            if source not in ("getPipes", "getMapMarkers", "getPlayer"):
                self._apply(source, self.save, values, True)
        if (
            source in (*FACTORY, "getPipes")
            and "getPipes" in self.snapshots
            and (self.pipe_task is None or self.pipe_task.done())
        ):
            self.pipe_task = self.entry.async_create_background_task(
                self.hass, self._update_pipes(), "Satisfactory pipe networks"
            )
        if source in ("getFactory", "getMapMarkers", "getPlayer"):
            self._legacy_map()

    async def _update_pipes(self):
        """Collapse adjacent poll completions and discard superseded computations."""
        while not self.closed and "getPipes" in self.snapshots:
            generation = self.generation
            pipes = self.snapshots["getPipes"]
            sources = tuple(self.snapshots.get(k) for k in FACTORY)
            try:
                values = await self.hass.async_add_executor_job(
                    pipe_readings, pipes, sources
                )
            except (TypeError, ValueError, KeyError, OverflowError):
                values = None
            if self.closed:
                return
            if (
                generation != self.generation
                or self.snapshots.get("getPipes") is not pipes
                or any(
                    self.snapshots.get(k) is not rows
                    for k, rows in zip(FACTORY, sources, strict=True)
                )
            ):
                continue
            if values is None:
                self.health["getPipes"].status = "failed"
            self._apply("getPipes", self.save, values or {}, values is not None)
            return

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
        # Polls only need to reconcile entities belonging to this source and save.
        known = self.record_ids.setdefault((source, save), set())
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
        for uid in known - seen:
            rec = self.records.get(uid)
            if rec is None:
                known.discard(uid)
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
                known.discard(uid)
        known.update(seen)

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
            rows = await on_demand(self, endpoint, seconds)
            if self.closed or generation != self.generation:
                raise APIError("Save changed")
            self.cache.pop("layer:" + endpoint, None)
            self.cache[endpoint] = (monotonic(), rows)
            return rows
