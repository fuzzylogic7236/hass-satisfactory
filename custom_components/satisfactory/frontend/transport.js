import { el, fmt } from "./ui.js";

// Keep cyan for pipes. Run numbers come from the complete, unfiltered layer.
const palette = [
  "#ffb451",
  "#7ae5ad",
  "#d29bff",
  "#ffe779",
  "#ff8390",
  "#a3baff",
  "#bada63",
  "#ff9ed1",
];
export const beltColor = (run) => palette[run % palette.length];

export function drawRoute(c, obj, layer, points, width, height, tint, focus, runs) {
  const outside =
    points.every(([x]) => x < -5) ||
    points.every(([x]) => x > width + 5) ||
    points.every(([, y]) => y < -5) ||
    points.every(([, y]) => y > height + 5);
  let path;
  if (!outside) {
    path = new Path2D();
    path.moveTo(...points[0]);
    for (let i = 1; i < points.length; i++) path.lineTo(...points[i]);
    c.lineJoin = "round";
    c.lineCap = "butt";
    c.strokeStyle = focus ? "#fff" : "#0c1319";
    c.lineWidth = focus ? 6 : 4;
    c.stroke(path);
    c.lineCap = "round";
    c.strokeStyle = tint;
    c.lineWidth = focus ? 3.5 : 2.5;
    c.stroke(path);
  }
  if (runs) {
    const key = layer + ":" + (obj.run ?? obj.id);
    if (!runs.has(key)) runs.set(key, []);
    const active = !obj.IsPaused && (layer === "Belts" ? obj.ItemsPerMinute !== 0 : Number(obj.Flow));
    runs.get(key).push({ points, path, sign: active ? obj.direction : null });
  }
  return outside ? null : points;
}

export function routeDetails(layer, obj, rows) {
  const run = rows.filter((row) => row.run === obj.run);
  const details = [run.length + (run.length === 1 ? " segment" : " segments")];
  if (run.every((row) => row.Length != null))
    details.push(fmt(run.reduce((sum, row) => sum + row.Length, 0) / 100) + " m");
  if (layer === "Belts") {
    if (run.every((row) => row.ItemsPerMinute != null))
      details.push(
        "Rated limit " + fmt(Math.min(...run.map((row) => row.ItemsPerMinute))) + " items/min",
      );
  } else {
    if (obj.Fluid) details.push(obj.Fluid);
    if (obj.PipeNetworkID != null) details.push("Network " + obj.PipeNetworkID);
    const limit = obj.MaxFlow == null ? "" : " / " + fmt(obj.MaxFlow);
    details.push(
      "Segment flow " + fmt(obj.Flow == null ? null : Math.abs(obj.Flow)) + limit + " m³/min",
    );
    if (Number(obj.Flow)) details.push(obj.direction ? "Estimated direction" : "Direction unknown");
  }
  return details;
}

export function lineDistance(points, x, y) {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = points[i - 1];
    const dx = points[i][0] - a,
      dy = points[i][1] - b;
    const t = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - a - t * dx, y - b - t * dy));
  }
  return best;
}

// Cache projected legs on map changes. Animation never fetches data, redraws
// terrain, or walks the factory's offscreen geometry.
export function flowOverlay(frame) {
  const canvas = el("canvas", { class: "map-flow", "aria-hidden": "true" });
  const c = canvas.getContext("2d");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let animation = 0,
    last = 0,
    visible = true,
    mask,
    arrows = [],
    pulses = [];
  const active = () => visible && !document.hidden && !reduced.matches;
  function draw(time) {
    animation = 0;
    if (!arrows.length && !pulses.length) return;
    const moving = active();
    if (moving) {
      animation = requestAnimationFrame(draw);
      if (time - last < 32) return;
      last = time;
    }
    c.clearRect(0, 0, canvas.width, canvas.height);
    if (pulses.length && moving) {
      c.globalAlpha = 0.32 + Math.sin(time / 420) * 0.28;
      c.strokeStyle = "white";
      c.lineWidth = 2;
      for (const path of pulses) c.stroke(path);
      c.globalAlpha = 1;
    }
    c.beginPath();
    for (const leg of arrows) {
      const { x, y, dx, dy, start, length, sign, pitch } = leg;
      const phase = moving ? (time * 0.026 * sign) % pitch : pitch / 2;
      for (let d = (((phase - start) % pitch) + pitch) % pitch; d < length; d += pitch) {
        const a = x + d * dx,
          b = y + d * dy;
        const u = dx * sign,
          v = dy * sign;
        c.moveTo(a - 3 * u - 3 * v, b - 3 * v + 3 * u);
        c.lineTo(a + 2 * u, b + 2 * v);
        c.lineTo(a - 3 * u + 3 * v, b - 3 * v - 3 * u);
      }
    }
    c.lineJoin = c.lineCap = "round";
    c.lineWidth = 4;
    c.strokeStyle = "#0c1319";
    c.stroke();
    c.lineWidth = 2;
    c.strokeStyle = "white";
    c.stroke();
    // Keep moving arrows behind labels, markers and the scale.
    c.globalCompositeOperation = "destination-out";
    c.fill(mask);
    c.globalCompositeOperation = "source-over";
  }
  function restart() {
    cancelAnimationFrame(animation);
    last = -Infinity;
    draw(performance.now());
  }
  function update(runs, width, height, ratio, exclusions) {
    mask = exclusions;
    let tooShort = false;
    arrows = [];
    pulses = [];
    for (const run of runs.values()) {
      let start = 0;
      const legs = [],
        unknown = [];
      for (const { points, path, sign, skip } of run) {
        if (skip != null) {
          start += skip;
          continue;
        }
        if (sign === 0 && path) unknown.push(path);
        for (let i = 1; i < points.length; i++) {
          const [x, y] = points[i - 1];
          const dx = points[i][0] - x,
            dy = points[i][1] - y;
          const length = Math.hypot(dx, dy);
          if (length && sign && path)
            legs.push({ x, y, dx: dx / length, dy: dy / length, start, length, sign });
          start += length;
        }
      }
      // Share one phase across segment boundaries, even on short, curved pieces.
      if (start >= 14) {
        for (const path of unknown) pulses.push(path);
        const pitch = start / Math.max(1, Math.round(start / 48));
        for (const leg of legs) {
          leg.pitch = pitch;
          arrows.push(leg);
        }
      } else if (unknown.length || legs.length) tooShort = true;
    }
    if (arrows.length || pulses.length) {
      if (!canvas.parentNode) frame.append(canvas);
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      c.scale(ratio, ratio);
    } else canvas.remove();
    restart();
    if (pulses.length) return "Some pipe directions unknown";
    if (!arrows.length && !pulses.length && tooShort) return "Zoom in for flow direction";
  }
  reduced.addEventListener("change", restart);
  document.addEventListener("visibilitychange", restart);
  return {
    update,
    setVisible(value) {
      if (value === visible) return;
      visible = value;
      restart();
    },
    dispose() {
      cancelAnimationFrame(animation);
      reduced.removeEventListener("change", restart);
      document.removeEventListener("visibilitychange", restart);
      canvas.remove();
    },
  };
}
