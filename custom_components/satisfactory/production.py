"""Per-save production comparisons using only accepted FRM production polls."""

from collections import deque
from dataclasses import dataclass, field
from statistics import fmean

from .const import PRODUCTION_LIMITS
from .metrics import Reading

WINDOW = 5


@dataclass
class ItemHistory:
    rates: deque = field(default_factory=lambda: deque(maxlen=WINDOW))
    short_since: float | None = None
    baseline: float | None = None

    def compare(self, made, threshold):
        """Compare against prior polls. Freeze the reference through a single incident."""
        if made is None or made < 0:
            self.rates.clear()
            self.baseline = None
            return {}, None, {}

        average = fmean(self.rates) if len(self.rates) == WINDOW else None
        comparison = {}
        if average is not None:
            comparison["previous_average"] = average
            if average > 0:
                comparison["change_percent"] = 100 * (made - average) / average

        # Avoid treating intermittent starts from zero as a production outage.
        reference = self.baseline
        if reference is None and average and min(self.rates) > 0:
            reference = average
        self.rates.append(made)
        if reference is None:
            return comparison, False if average is not None else None, {}

        drop = 100 * (reference - made) / reference
        if drop < threshold:
            self.baseline = None
            return comparison, False, {}
        confirmed = self.baseline is not None
        self.baseline = reference
        return comparison, confirmed, {"baseline_rate": reference, "drop_percent": drop}

    def update(self, metrics, now, minutes, threshold):
        net = metrics["net"].value
        if net is None or net >= 0:
            self.short_since = None
        elif self.short_since is None:
            self.short_since = now
        elapsed = (now - self.short_since) / 60 if self.short_since is not None else 0
        comparison, anomaly, details = self.compare(metrics["made"].value, threshold)
        metrics["made"].attrs.update(comparison)
        metrics["sustained_shortage"] = Reading(
            "Sustained shortfall",
            elapsed >= minutes if net is not None else None,
            platform="binary_sensor",
            attrs={"shortfall_minutes": int(elapsed), "threshold_minutes": minutes},
        )
        metrics["production_anomaly"] = Reading(
            "Production anomaly",
            anomaly,
            platform="binary_sensor",
            attrs={**details, "threshold_percent": threshold},
        )


class ProductionHistory:
    """One bounded history per currently tracked item, independent of Recorder."""

    def __init__(self, options, interval):
        self.minutes = options.get(
            "shortfall_minutes", PRODUCTION_LIMITS["shortfall_minutes"][0]
        )
        self.threshold = options.get(
            "output_drop_percent", PRODUCTION_LIMITS["output_drop_percent"][0]
        )
        self.max_gap = 3 * interval
        self.items = {}
        self.last = None

    def clear(self):
        self.items.clear()
        self.last = None

    def update(self, groups, now):
        if now is None:
            self.clear()
            for _, metrics in groups.values():
                metrics["sustained_shortage"] = Reading(
                    "Sustained shortfall", None, platform="binary_sensor"
                )
                metrics["production_anomaly"] = Reading(
                    "Production anomaly", None, platform="binary_sensor"
                )
            return
        if self.last is not None and now - self.last > self.max_gap:
            self.clear()
        self.last = now
        self.items = {key: self.items.get(key) or ItemHistory() for key in groups}
        for key, (_, metrics) in groups.items():
            self.items[key].update(metrics, now, self.minutes, self.threshold)
