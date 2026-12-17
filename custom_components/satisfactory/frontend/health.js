// One lightweight, read-only health request per visible server and HA connection.
import { box, el, fmt } from "./ui.js";
import { metricSource } from "./units.js";

const subscriptions = new WeakMap();
const names = {
  server: "Native API",
  getSessionInfo: "Session",
  getPower: "Power",
  getSwitches: "Switches",
  getFactory: "Machines",
  getGenerators: "Generators",
  getExtractor: "Extractors",
  getProdStats: "Production",
  getMapMarkers: "Map markers",
  getPlayer: "Players",
  getPipes: "Pipes",
  getStorageInv: "Containers",
  getCloudInv: "Dimensional Depot",
  getFluidBuffer: "Fluid buffers",
};
const states = {
  ok: "Current",
  pending: "Starting",
  waiting: "Waiting for a save",
  loading: "Loading world",
  auth: "Login rejected",
  stale: "Delayed",
  failed: "Unavailable",
};
const problems = new Set(["auth", "failed", "stale"]);
const source = (id) => id.replace(/^live:/, "");
const name = (id) =>
  (names[source(id)] ||
    source(id)
      .replace(/^get/, "")
      .replace(/([a-z])([A-Z])/g, "$1 $2")) + (id.startsWith("live:") ? " · on demand" : "");
const ago = (n) =>
  n == null
    ? "Never"
    : n < 60
      ? n + " s ago"
      : n < 3600
        ? Math.floor(n / 60) + " min ago"
        : fmt(n / 3600) + " h ago";

function subscribe(card, save, update) {
  const connection = card.hass.connection || card.hass;
  const key = JSON.stringify([card.hass.user?.id, card.entry, save]);
  if (!subscriptions.has(connection)) subscriptions.set(connection, new Map());
  const servers = subscriptions.get(connection);
  if (!servers.has(key)) {
    const watchers = new Set();
    const entry = card.entry;
    const group = { watchers, pending: false, value: undefined, due: 0 };
    group.refresh = async () => {
      const current = [...watchers].find((w) => w.visible);
      if (!current || group.pending || document.hidden || Date.now() < group.due) return;
      group.pending = true;
      try {
        const result = await current.card.hass.callWS({
          type: "satisfactory/dashboard",
          action: "health",
          entry,
          save,
        });
        group.value = result?.server ? result : null;
      } catch {
        group.value = null;
      } finally {
        group.pending = false;
        group.due = Date.now() + 14500;
      }
      for (const w of watchers) if (w.visible) w.update(group.value);
    };
    group.timer = setInterval(group.refresh, 15000);
    document.addEventListener("visibilitychange", group.refresh);
    servers.set(key, group);
  }
  const group = servers.get(key);
  const watcher = { card, update, visible: false };
  group.watchers.add(watcher);
  const observer = new IntersectionObserver(([entry]) => {
    watcher.visible = entry.isIntersecting;
    if (!watcher.visible) return;
    if (group.value !== undefined) update(group.value);
    group.refresh();
  });
  observer.observe(card);
  return () => {
    observer.disconnect();
    group.watchers.delete(watcher);
    if (!group.watchers.size) {
      clearInterval(group.timer);
      document.removeEventListener("visibilitychange", group.refresh);
      servers.delete(key);
    }
  };
}

function relevant(card, ctx) {
  const page = card.kind || card.page.toLowerCase();
  const cfg = card.config;
  switch (page) {
    case "trend":
    case "metric":
      return [
        cfg.metric === "entity"
          ? card.hass.states[cfg.entity]?.attributes.sf_source
          : metricSource(cfg.metric),
      ];
    case "power":
    case "circuit":
      return ["getPower"];
    case "production":
    case "item":
    case "production-target":
    case "bottleneck":
    case "resources":
      return ["getProdStats"];
    case "machine":
      return [ctx.groups.find((g) => g.status)?.source];
    case "factory":
    case "machines":
      return ["getFactory", "getExtractor", "getGenerators"];
    case "production-line":
      return ["getFactory"];
    case "fluids":
    case "pipe":
      return ["getPipes"];
    case "player":
      return ["live:getPlayer"];
    case "storage-depletion":
    case "stock":
      return [
        cfg.source === "buffers"
          ? "live:getFluidBuffer"
          : cfg.source === "depot"
            ? "live:getCloudInv"
            : "live:getStorageInv",
      ];
    case "alert-counter":
    case "alerts":
      return [
        "server",
        "getSessionInfo",
        "getFactory",
        "getGenerators",
        "getPower",
        "getProdStats",
        "getPipes",
      ];
    default:
      return [];
  }
}

function detail(id, row) {
  const bad = problems.has(row.status);
  const status = row.status === "ok" && !row.scheduled ? "Last read OK" : states[row.status];
  const time = el(
    "span",
    { class: "sub", title: row.last_success ? new Date(row.last_success).toLocaleString() : "" },
    "Last success · " + ago(row.age),
  );
  const stat = [
    row.latency_ms == null ? "" : fmt(row.latency_ms, 0) + " ms",
    row.scheduled ? "every " + row.interval + " s" : "",
    row.failures ? row.failures + " failed in a row" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return box(
    "health-row",
    box("", el("strong", {}, name(id)), time),
    box("", el("span", { class: bad ? "warn" : "" }, status), box("sub", stat)),
  );
}

export function attachHealth(card, ctx, holder, supported) {
  const page = card.kind || card.page.toLowerCase();
  const full = page === "overview" || (page === "server" && card.config.show_health);
  const sources = relevant(card, ctx).filter(Boolean);
  const enabled = supported && (full || sources.length);
  const key = JSON.stringify([ctx.entry, ctx.save, card.hass.user?.id, page, full, sources]);
  if (!enabled || key !== card.healthKey) {
    card.stopHealth?.();
    card.stopHealth = null;
    card.healthKey = null;
  }
  if (!enabled) return;
  if (!card.stopHealth) {
    card.healthKey = key;
    const view = (card.healthView = box("health"));
    view.hidden = true;
    const title = el("summary", {}, "API health");
    const entries = box("health-list");
    const panel = el("details", {}, title, entries);
    if (full) view.append(panel);
    else view.setAttribute("role", "status");
    card.stopHealth = subscribe(card, ctx.save, (data) => {
      const all = Object.entries(data || {});
      const failed = all.filter(
        ([id, row]) => problems.has(row.status) && (full || sources.includes(id)),
      );
      if (!full) {
        view.hidden = !failed.length && !!data;
        view.textContent = !data
          ? "Freshness unknown"
          : failed.map(([id, row]) => name(id) + " · " + states[row.status]).join(" / ");
        view.className = "health health-alert";
        return;
      }
      view.hidden = false;
      const summary = !data
        ? "Status unavailable"
        : failed.length
          ? failed.length + " " + (failed.length === 1 ? "issue" : "issues")
          : all.some(([, r]) => ["waiting", "loading", "pending"].includes(r.status))
            ? "Waiting for readings"
            : "Last native update · " + ago(data.server.age);
      title.replaceChildren(
        el("span", {}, "API health"),
        el("span", { class: !data || failed.length ? "warn" : "sub" }, summary),
      );
      entries.replaceChildren();
      if (!data)
        entries.append(
          box(
            "note",
            "Could not read health. Check the Home Assistant connection and server permissions.",
          ),
        );
      if (failed.length) {
        const tips = new Set();
        for (const [id, row] of failed)
          tips.add(
            row.status === "auth"
              ? "Review credentials in Reconfigure."
              : row.status === "stale"
                ? "An update is overdue. Check server load and the Home Assistant logs."
                : id === "server"
                  ? "Check the game server, HTTPS port and certificate."
                  : "Check the FRM web server, HTTP port and loaded save. On-demand data retries when its view opens.",
          );
        entries.append(box("note", [...tips].join(" ")));
      }
      const rank = ([, row]) => Number(!problems.has(row.status));
      for (const [id, row] of all.sort((a, b) => rank(a) - rank(b))) entries.append(detail(id, row));
    });
  }
  holder.before(card.healthView);
}
