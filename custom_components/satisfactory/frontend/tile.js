// Shared presentation and interactions for the small cards.
import { box, button, el, fmt, moreInfo, svg } from "./ui.js";
import { factoryMap } from "./map.js";

export function dialog(ctx, title, render) {
  const { card } = ctx;
  card.closePopup?.();
  const body = box("popup-body");
  const popup = el(
    "dialog",
    { class: "unit-popup", "aria-label": title },
    box(
      "between",
      el("h2", {}, title),
      button("Close", () => popup.close()),
    ),
    body,
  );
  card.surface.append(popup);
  let dispose;
  const cleanup = () => {
    if (card.closePopup !== cleanup) return;
    card.closePopup = null;
    dispose?.();
    popup.remove();
  };
  popup.addEventListener("close", cleanup, { once: true });
  card.closePopup = cleanup;
  popup.showModal();
  dispose = render(body);
}

export function openMap(ctx, point, layers) {
  if (!ctx.save) return ctx.card.error("A loaded FRM world is required for the map.");
  const initial = layers && ctx.config.player ? [...new Set([...layers, "players"])] : layers;
  const config = {
    layers: initial || ["players", "markers", "machines", "generators"],
    continuous_belt_pipe: ctx.config.continuous_belt_pipe,
    animate_flow_direction: ctx.config.animate_flow_direction,
    height: 350,
    default_zoom: point ? ctx.config.default_zoom || 32 : 1,
    center_x: point?.[0],
    center_y: point?.[1],
    show_controls: false,
  };
  dialog(ctx, "World map", (body) =>
    factoryMap(
      {
        ...ctx,
        onMapTap: null,
        config,
        options: { ...ctx.options, controls: false },
        control: () => null,
      },
      body,
    ),
  );
}

export function tap(ctx, { state, onclick, point, control, layers }) {
  const { config, card } = ctx;
  const info = state ? (e) => moreInfo(e, state) : null;
  switch (config.tap_action) {
    case "none":
      return null;
    case "navigate":
      return () => {
        if (card.preview) return;
        const path = config.navigation_path;
        if (!path || new URL(path, location.href).origin !== location.origin)
          return card.error("Set a local dashboard path.");
        history.pushState(null, "", path);
        window.dispatchEvent(new Event("location-changed"));
      };
    case "map":
      return () => openMap(ctx, point, layers);
    case "more-info":
      return info || onclick;
    case "toggle":
      return (e) => ctx.toggle(control, e.currentTarget);
    default:
      return onclick || info;
  }
}

function plot(holder, points, start, now, empty) {
  const valid = points.filter(([t, n]) => Number.isFinite(t) && Number.isFinite(n));
  if (valid.length < 2) {
    holder.replaceChildren(box("sub", empty));
    return;
  }
  let high = -Infinity,
    low = Infinity;
  for (const [, n] of valid) {
    low = Math.min(low, n);
    high = Math.max(high, n);
  }
  const graph = svg("svg", {
    viewBox: "0 0 200 42",
    preserveAspectRatio: "none",
    role: "img",
    "aria-label": "Minimum " + fmt(low, 2) + " · Maximum " + fmt(high, 2),
  });
  let gap = true;
  const parts = [];
  for (const [t, n] of points) {
    if (!Number.isFinite(t) || !Number.isFinite(n)) {
      gap = true;
      continue;
    }
    const x = Math.max(0, Math.min(200, (200 * (t - start)) / Math.max(1, now - start)));
    const y = high === low ? 21 : 38 - ((n - low) * 34) / (high - low);
    parts.push((gap ? "M" : "L") + x.toFixed(2) + " " + y.toFixed(2));
    gap = false;
  }
  graph.append(
    svg("path", {
      d: parts.join(" "),
      stroke: "currentColor",
      fill: "none",
      "stroke-linejoin": "round",
      "stroke-width": 2,
      "vector-effect": "non-scaling-stroke",
    }),
  );
  holder.replaceChildren(graph);
}

function sparkline(ctx, holder, opts) {
  const { card, config } = ctx;
  const duration = config.hours * 3600000;
  const state = opts.historyState === undefined ? opts.state : opts.historyState;
  const key = JSON.stringify([
    card.hass.user?.id,
    ctx.entry,
    ctx.save,
    state?.entity_id,
    config.hours,
    opts.series || opts.label,
  ]);
  if (!state) {
    // Derived and inventory readings have no Recorder entity. Keep a bounded local series.
    const now = Date.now();
    const points = card.samples?.key === key ? card.samples.points : [];
    points.push([now, opts.numeric]);
    card.samples = { key, points: points.filter(([t]) => t >= now - duration).slice(-360) };
    plot(holder, card.samples.points, card.samples.points[0][0], now, "Waiting for a second reading");
    return;
  }
  let stopped = false,
    visible = false;
  const refresh = async () => {
    if (stopped || !visible || document.hidden) return;
    const now = Date.now(),
      start = now - duration;
    try {
      if (card.trend?.key !== key || now - card.trend.stamp >= 60000) {
        const path =
          "history/period/" +
          new Date(start).toISOString() +
          "?no_attributes&filter_entity_id=" +
          encodeURIComponent(state.entity_id);
        card.trend = { key, stamp: now, request: card.hass.callApi("GET", path) };
      }
      const data = await card.trend.request;
      if (stopped) return;
      const series = data.find((rows) => rows[0]?.entity_id === state.entity_id) || [];
      const scale = opts.historyScale ?? 1;
      const points = series.map((row) => [
        Date.parse(row.last_changed || row.last_updated),
        Number(row.state) * scale,
      ]);
      if (points.length && Number.isFinite(Number(state.state)))
        points.push([now, Number(state.state) * scale]);
      plot(holder, points, start, now, "No recorded history");
    } catch {
      if (!stopped) holder.textContent = "History unavailable";
    }
  };
  const observer = new IntersectionObserver(([s]) => {
    visible = s.isIntersecting;
    refresh();
  });
  observer.observe(holder);
  const timer = setInterval(refresh, 60000);
  document.addEventListener("visibilitychange", refresh);
  card.stopSpark = () => {
    stopped = true;
    observer.disconnect();
    clearInterval(timer);
    document.removeEventListener("visibilitychange", refresh);
    card.stopSpark = null;
  };
}

function scale(config, { numeric, level, maximum }) {
  if (!Number.isFinite(numeric)) return null;
  if (config.min == null && config.max == null && Number.isFinite(level)) return level;
  const min = config.min ?? 0,
    max = config.max ?? maximum ?? 100;
  return max > min ? (100 * (numeric - min)) / (max - min) : null;
}
function gauge(pct) {
  const g = svg("svg", {
    viewBox: "0 0 100 55",
    class: "dial",
    role: "img",
    "aria-label": fmt(pct) + "% of scale",
  });
  const arc = {
    d: "M 7 49 A 43 43 0 0 1 93 49",
    fill: "none",
    "stroke-width": 9,
    "stroke-linecap": "round",
    pathLength: 100,
  };
  g.append(svg("path", { ...arc, stroke: "var(--track)" }));
  if (pct > 0)
    g.append(svg("path", { ...arc, stroke: "currentColor", "stroke-dasharray": pct + " 100" }));
  return g;
}

export function unitTile(ctx, opts) {
  const { config, card } = ctx;
  card.stopSpark?.();
  const { numeric, value, unit, detail, icon } = opts;
  let tone = opts.tone || "";
  const hit = (n) =>
    Number.isFinite(numeric) &&
    n != null &&
    (config.threshold_direction === "below" ? numeric <= n : numeric >= n);
  const custom = hit(config.critical) ? "critical" : hit(config.warning) ? "warning" : null;
  if (custom) tone = custom === "critical" ? "bad" : "warn";
  const action = tap(ctx, opts);
  const name = config.title || opts.label;
  const tile = action ? button("", action, "unit") : box("unit");
  tile.classList.add(config.orientation, "icon-" + config.icon_position, "style-" + config.display);
  if (custom) tile.style.setProperty(tone === "bad" ? "--red" : "--orange", config[custom + "_color"]);
  const badge = typeof icon === "string" ? el("ha-icon", { icon: "mdi:" + icon }) : icon;
  if (config.show_icon && config.icon_position !== "hidden" && badge)
    tile.append(box("badge " + tone, badge));
  const title = [name, value, unit, detail].filter((v) => v != null && v !== "").join(" · ");
  tile.title = title;
  tile.setAttribute("aria-label", title);
  const content = box("unit-body", config.show_name ? box("unit-name", name) : null);
  const raw = scale(config, opts),
    pct = raw == null ? null : Math.min(100, Math.max(0, raw));
  if (config.display === "gauge" && pct != null) content.append(box("unit-chart " + tone, gauge(pct)));
  content.append(box("unit-value " + tone, value, unit ? el("small", {}, unit) : null));
  if (config.show_details && detail) content.append(box("unit-detail sub", detail));
  if (config.display === "sparkline" && Number.isFinite(numeric)) {
    const chart = box("spark unit-chart " + tone);
    content.append(chart);
    sparkline(ctx, chart, opts);
  } else if (
    pct != null &&
    (config.display === "progress" ||
      (config.display === "tile" && config.show_details && opts.level != null))
  ) {
    content.append(box("meter", el("div", { class: tone, style: { width: pct + "%" } })));
  } else if (
    ["sparkline", "progress", "gauge"].includes(config.display) &&
    raw == null &&
    config.show_details &&
    numeric == null
  ) {
    content.append(box("sub", "Numeric reading required"));
  }
  tile.append(content);
  return tile;
}
