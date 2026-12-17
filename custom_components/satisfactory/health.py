"""Per-entry timing counters. No response bodies, identities or exception text."""

from dataclasses import dataclass
from datetime import UTC, datetime
from time import monotonic

from .api import APIError, AuthenticationError, NotReady


@dataclass
class Endpoint:
    interval: int
    scheduled: bool = True
    status: str = "pending"
    failures: int = 0
    last_success: str | None = None
    last_tick: float | None = None
    latency_ms: int | None = None

    async def read(self, fetch):
        started = monotonic()
        try:
            result = await fetch()
        except NotReady:
            self.status = "loading"
            self.failures = 0
            raise
        except Exception as exc:
            self.status = "auth" if isinstance(exc, AuthenticationError) else "failed"
            self.failures += 1
            raise
        else:
            self.status = "ok"
            self.last_success = datetime.now(UTC).isoformat(timespec="seconds")
            self.last_tick = monotonic()
            self.failures = 0
            return result
        finally:
            self.latency_ms = round(1000 * (monotonic() - started))

    def summary(self, now):
        age = None if self.last_tick is None else max(0, int(now - self.last_tick))
        status = self.status
        if (
            self.scheduled
            and status == "ok"
            and age is not None
            and age > 2 * self.interval + 20
        ):
            status = "stale"
        return {
            "status": status,
            "scheduled": self.scheduled,
            "interval": self.interval,
            "last_success": self.last_success,
            "age": age,
            "latency_ms": self.latency_ms,
            "failures": self.failures,
        }


async def on_demand(hub, endpoint, interval):
    """Track visible-only requests separately from the scheduled player feed."""
    if hub.closed or not hub.save:
        raise APIError("World unavailable")
    health = hub.health.setdefault("live:" + endpoint, Endpoint(interval, False))
    health.interval = interval
    return await health.read(lambda: hub.frm.rows(endpoint))


def snapshot(hub, include_world=True):
    now = monotonic()
    result = {}
    for name, state in hub.health.items():
        if name != "server" and not include_world:
            continue
        row = state.summary(now)
        if name not in ("server", "getSessionInfo") and not hub.save:
            row["status"] = "waiting"
        result[name] = row
    return result
