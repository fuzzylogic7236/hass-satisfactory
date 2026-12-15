import { el, box, button, note, fmt, css, option, table } from "./ui.js";
import { factoryMap } from "./map.js";
import { planner } from "./planner.js";
import { resources } from "./resources.js";
import { cards, cardConfig, chooseServer, registerCards, serverLabel } from "./cards.js";

const alive = (s) => s && !["unavailable", "unknown"].includes(s.state);
const show = (s) => (alive(s) ? (Number.isFinite(Number(s.state)) ? fmt(s.state) : s.state) : "—");
const stat = (name, value, cls = "") => box("", box("sub", name), box("value " + cls, value));
const txt = (value, cls) => el("span", { class: cls }, value);
const link = (s, label = show(s)) =>
  s
    ? button(
        label,
        (e) =>
          e.target.dispatchEvent(
            new CustomEvent("hass-more-info", {
              detail: { entityId: s.entity_id },
              bubbles: true,
              composed: true,
            }),
          ),
        "link",
      )
    : "—";
const active = (s) => s?.state === "on";

// HA hands each mounted card the same snapshot. Index it once, then keep
// unrelated telemetry from rebuilding tables or interrupting an in-progress plan.
const snapshots = new WeakMap();
function snapshot(states) {
  if (!snapshots.has(states)) {
    const all = Object.values(states).filter((s) => s.attributes.sf_entry);
    const servers = all.filter((s) => s.attributes.sf_metric === "online");
    snapshots.set(states, { all, servers });
  }
  return snapshots.get(states);
}
const sources = {
  server: [],
  production: ["getProdStats"],
  resources: [],
  power: ["getPower", "getSwitches"],
  factory: ["getFactory", "getExtractor", "getGenerators"],
  fluids: ["getPipes"],
  alerts: ["getPower", "getProdStats", "getPipes"],
  map: ["getFactory", "getExtractor", "getGenerators", "getSwitches"],
  planner: ["getPower"],
};

function group(states) {
  const all = new Map();
  for (const s of states) {
    const a = s.attributes;
    const key = a.sf_source + "|" + a.sf_id;
    if (!all.has(key)) all.set(key, { source: a.sf_source, id: a.sf_id, label: a.sf_label });
    all.get(key)[a.sf_metric] = s;
  }
  return [...all.values()];
}

function control(card, s) {
  if (card.kind && (!card.config.show_controls || !alive(s))) return null;
  if (!s?.entity_id.startsWith("switch.")) return s ? show(s) : null;
  const run = active(s);
  return button(
    run ? "Turn off" : "Turn on",
    async (e) => {
      const b = e.currentTarget;
      const current = card.hass.states[s.entity_id];
      if (!alive(current) || current.state !== s.state || current.attributes.sf_entry !== card.entry)
        return card.error("State changed. Select the control again.");
      if (!confirm((run ? "Turn off " : "Turn on ") + s.attributes.friendly_name + "?")) return;
      b.disabled = true;
      try {
        await card.hass.callService("switch", run ? "turn_off" : "turn_on", { entity_id: s.entity_id });
      } catch (err) {
        card.error(err);
      } finally {
        b.disabled = false;
      }
    },
    run ? "good" : "",
  );
}

function meter(s, highIsGood = false) {
  if (!alive(s)) return "—";
  const n = alive(s) ? Number(s.state) : 0;
  return box(
    "",
    box("row", link(s), "%"),
    box(
      "meter",
      el("div", {
        class: highIsGood
          ? n < 10
            ? "bad"
            : n < 60
              ? "warn"
              : ""
          : n >= 100
            ? "bad"
            : n > 85
              ? "warn"
              : "",
        style: { width: Math.max(0, Math.min(100, n)) + "%" },
      }),
    ),
  );
}

function power(ctx) {
  const { circuit, hours = 2, show_switches = true } = ctx.config;
  const grids = ctx.groups.filter((g) => g.source === "getPower" && (!circuit || g.id === circuit));
  const switches = ctx.groups.filter((g) => g.source === "getSwitches" && show_switches);
  const available = grids.filter((g) => alive(g.PowerCapacity));
  const sum = (k) =>
    available.every((g) => alive(g[k])) ? available.reduce((v, g) => v + Number(g[k].state), 0) : null;
  const spare = sum("headroom");
  const pane = box("", ctx.card.kind ? null : el("h2", {}, "Power circuits"));
  if (available.length) {
    pane.append(
      box(
        "stats",
        stat("Generating · MW", fmt(sum("PowerProduction"))),
        stat("Draw · MW", fmt(sum("PowerConsumed"))),
        stat("Capacity · MW", fmt(sum("PowerCapacity"))),
        stat("Headroom · MW", fmt(spare), spare == null ? "" : spare < 0 ? "bad" : "good"),
      ),
    );
    pane.append(
      table(
        ["Circuit", "Draw / capacity · MW", "Load", "Spare · MW", "Charge", "Fuse"],
        grids.map((g) => [
          link(g.PowerConsumed, g.label),
          show(g.PowerConsumed) + " / " + show(g.PowerCapacity),
          meter(g.load),
          link(g.headroom),
          Number(g.BatteryCapacity?.state) > 0 ? show(g.BatteryPercent) + "%" : "—",
          active(g.fuse) ? txt("Tripped", "bad") : alive(g.fuse) ? txt("OK", "good") : "—",
        ]),
      ),
    );
    const batteries = grids.filter((g) => Number(g.BatteryCapacity?.state) > 0);
    if (ctx.card.kind && batteries.length)
      pane.append(
        el("h2", {}, "Battery reserves"),
        table(
          ["Circuit", "Charge", "Net MW", "Empty in"],
          batteries.map((g) => [
            g.label,
            link(g.BatteryPercent, show(g.BatteryPercent) + "%"),
            link(g.BatteryDifferential),
            active(g.draining) && alive(g.BatteryTimeEmpty)
              ? Math.ceil(Number(g.BatteryTimeEmpty.state) / 60) + " min"
              : "—",
          ]),
        ),
      );
  } else
    pane.append(
      note(
        circuit
          ? "The selected circuit is unavailable in this save."
          : "Waiting for circuit telemetry.",
      ),
    );
  if (switches.length)
    pane.append(
      el("h2", {}, "Switches"),
      table(
        ["Switch", "Priority", "State", ...(ctx.options.controls ? ["Control"] : [])],
        switches.map((g) => [
          ctx.options.controls ? link(g.state, g.label) : g.label,
          ctx.options.controls ? link(g.priority) : show(g.priority),
          show(g.state),
          ...(ctx.options.controls ? [control(ctx.card, g.state)] : []),
        ]),
      ),
    );
  if ((ctx.card.page === "Power" || ctx.card.kind === "power") && available.length && hours) {
    const graph = box("");
    const load = (i) => {
      const g = available[i];
      const plotArea = box("", note("Loading history…"));
      graph.replaceChildren(plotArea);
      plot(ctx, plotArea, [g.PowerProduction, g.PowerConsumed, g.PowerCapacity].filter(Boolean), hours);
    };
    const current = Math.max(
      0,
      available.findIndex((g) => g.id === ctx.card.circuit),
    );
    pane.append(
      el("h2", {}, "Last " + hours + (hours === 1 ? " hour" : " hours")),
      available.length === 1
        ? txt(available[0].label, "sub")
        : el(
            "select",
            {
              "aria-label": "History circuit",
              onchange: (e) => {
                ctx.card.circuit = available[e.target.value].id;
                load(e.target.value);
              },
            },
            available.map((g, i) => option(i, g.label, i === current)),
          ),
      graph,
    );
    load(current);
  }
  return pane;
}

async function plot(ctx, graph, states, hours) {
  const now = Date.now(),
    duration = hours * 3600000,
    start = now - duration;
  try {
    const path =
      "history/period/" +
      new Date(start).toISOString() +
      "?no_attributes&filter_entity_id=" +
      states.map((s) => s.entity_id).join(",");
    const key = hours + ":" + states.map((s) => s.entity_id).join(",");
    const old = ctx.card.history;
    const series =
      old?.key === key && now - old.time < 60000
        ? old.series
        : await ctx.card.hass.callApi("GET", path);
    if (series !== old?.series) ctx.card.history = { key, series, time: now };
    const canvas = el("canvas", { class: "plot", width: 1080, height: 180 });
    const c = canvas.getContext("2d"),
      colors = ["#76debf", "#ffae55", "#a7bdd0"];
    const labels = box("row");
    const max = Math.max(1, ...series.flat().map((s) => Number(s.state) || 0));
    c.lineWidth = 1;
    c.strokeStyle = "#34414a";
    for (let y = 12; y < 180; y += 40) {
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(1080, y);
      c.stroke();
    }
    let count = 0;
    for (const [i, s] of states.entries()) {
      const points = series.find((a) => a[0]?.entity_id === s.entity_id) || [];
      let last = null;
      c.strokeStyle = colors[i];
      c.lineWidth = 2.5;
      c.beginPath();
      for (const p of points) {
        if (!alive(p)) {
          last = null;
          continue;
        }
        const x = Math.max(
          0,
          (1080 * (Date.parse(p.last_changed || p.last_updated) - start)) / duration,
        );
        const y = 172 - (160 * Number(p.state)) / max;
        if (last == null) c.moveTo(x, y);
        else {
          c.lineTo(x, last);
          c.lineTo(x, y);
        }
        last = y;
        count++;
      }
      if (last != null) c.lineTo(1080, last);
      c.stroke();
      labels.append(el("span", { style: { color: colors[i] } }, ["Generation", "Draw", "Capacity"][i]));
    }
    if (count) graph.replaceChildren(canvas, labels);
    else graph.replaceChildren(note("No recorder samples yet."));
  } catch {
    graph.replaceChildren(note("History unavailable. Check the recorder and entity permissions."));
  }
}

function materials(ctx) {
  const result = box("");
  let query = ctx.card.query || "",
    filter = ctx.card.filter || ctx.config.filter || "all";
  const sort = ctx.config.sort || "net";
  const redraw = () => {
    const rows = ctx.groups
      .filter(
        (g) =>
          g.source === "getProdStats" &&
          g.label.toLowerCase().includes(query) &&
          (filter === "all" ||
            (filter === "short" ? Number(g.net?.state) < 0 : Number(g.net?.state) > 0)),
      )
      .sort((a, b) => {
        if (sort === "name") return a.label.localeCompare(b.label);
        if (!alive(a[sort]) || !alive(b[sort]))
          return Number(!!alive(b[sort])) - Number(!!alive(a[sort]));
        return (sort === "made" ? -1 : 1) * (Number(a[sort].state) - Number(b[sort].state));
      });
    result.replaceChildren(
      rows.length
        ? table(
            ["Material", "Made/min", "Used/min", "Net/min", "Efficiency"],
            rows
              .slice(0, ctx.config.limit)
              .map((g) => [
                link(g.net, g.label),
                link(g.made),
                link(g.used),
                txt(show(g.net), Number(g.net?.state) < 0 ? "bad" : "good"),
                meter(g.efficiency, true),
              ]),
          )
        : note("No matching items. Select materials in the integration options."),
    );
  };
  redraw();
  return box(
    "",
    ctx.card.kind ? null : el("h2", {}, "Material balance"),
    ctx.config.show_search === false
      ? null
      : box(
          "tools",
          el("input", {
            type: "search",
            placeholder: "Search production",
            "aria-label": "Search production",
            value: query,
            oninput: (e) => {
              ctx.card.query = query = e.target.value.toLowerCase();
              redraw();
            },
          }),
          el(
            "select",
            {
              "aria-label": "Production filter",
              onchange: (e) => {
                ctx.card.filter = filter = e.target.value;
                redraw();
              },
            },
            option("all", "All tracked", filter === "all"),
            option("short", "Shortfalls", filter === "short"),
            option("extra", "Surplus", filter === "extra"),
          ),
        ),
    result,
  );
}

function summaryTable(rows) {
  return table(
    ["Type", "Total", "Producing", "Idle", "Standby", "No power"],
    rows.map((g) => [
      g.label,
      link(g.count),
      link(g.producing),
      link(g.idle),
      link(g.standby),
      link(g.unpowered),
    ]),
  );
}

function factory(ctx) {
  const { category = "all", limit, show_machines = true } = ctx.config;
  const all = ctx.groups.filter(
    (g) =>
      ["getFactory", "getExtractor", "getGenerators"].includes(g.source) &&
      (category === "all" || g.source === category),
  );
  const summary = all.filter((g) => g.id === "summary");
  const pane = box("");
  if (ctx.card.kind)
    pane.append(summary.length ? summaryTable(summary) : note("Waiting for building counts."));
  if (!show_machines) return pane;
  const writable = ctx.options.controls;
  const lines = all.filter((g) => g.id.startsWith("group:") && g.run);
  if (writable && lines.length)
    pane.append(
      el("h2", {}, "Production lines"),
      table(
        ["Recipe", "Machines", "State", "All machines"],
        lines
          .slice(0, limit)
          .map((g) => [
            g.label,
            g.run.attributes.members,
            g.run.attributes.mixed ? "Mixed" : show(g.run),
            control(ctx.card, g.run),
          ]),
      ),
    );
  if (!ctx.options.machines && !all.some((g) => g.status)) {
    pane.append(note("Enable per-machine entities in Configure for individual machines."));
    return pane;
  }
  const result = box("");
  const draw = (query = "") => {
    const rows = all.filter(
      (g) =>
        g.status && (g.label + " " + (g.status.attributes.recipe || "")).toLowerCase().includes(query),
    );
    result.replaceChildren(
      rows.length
        ? table(
            [
              "Machine",
              "Recipe",
              "Status",
              "Clock %",
              "Productivity %",
              "Draw · MW",
              "Output · MW",
              ...(writable ? ["Run"] : []),
            ],
            rows
              .slice(0, limit)
              .map((g) => [
                link(g.status, g.label),
                g.status.attributes.recipe || "—",
                show(g.status),
                link(g.speed),
                link(g.productivity),
                link(g.draw),
                link(g.output),
                ...(writable ? [control(ctx.card, g.run)] : []),
              ]),
          )
        : note("No matching machines in this save."),
    );
    if (rows.length > limit)
      result.append(
        note("Showing " + limit + " of " + rows.length + " machines. Refine the search to see more."),
      );
  };
  draw(ctx.card.machineQuery);
  pane.append(
    el("h2", {}, "Machines"),
    box(
      "tools",
      el("input", {
        type: "search",
        placeholder: "Machine or recipe",
        "aria-label": "Machine or recipe",
        value: ctx.card.machineQuery || "",
        oninput: (e) => draw((ctx.card.machineQuery = e.target.value.toLowerCase())),
      }),
    ),
    result,
  );
  return pane;
}

function fluids(ctx) {
  const all = ctx.groups.filter((g) => g.source === "getPipes");
  const networks = all
    .filter((g) => !ctx.config.problems_only || active(g.problem))
    .sort(
      (a, b) =>
        Number(active(b.problem)) - Number(active(a.problem)) ||
        (Number(b.load?.state) || 0) - (Number(a.load?.state) || 0),
    )
    .slice(0, ctx.config.limit);
  return box(
    "",
    ctx.card.kind ? null : el("h2", {}, "Fluid networks"),
    networks.length
      ? table(
          ["Network", "Status", "Fill", "Load", "Peak m³/min", "Supply", "Demand", "Lowest tank %"],
          networks.map((g) => [
            link(g.status, g.label),
            txt(show(g.status), active(g.problem) ? "warn" : "good"),
            meter(g.fill, true),
            meter(g.load),
            link(g.flow),
            link(g.supply),
            link(g.demand),
            link(g.tank),
          ]),
        )
      : note(all.length ? "No active pipe warnings." : "No loaded pipe networks."),
    networks.length
      ? note(
          "Peak flow is a segment snapshot. Supply and demand are rated values for directly connected buildings.",
        )
      : null,
  );
}

function recorderTools(card, profile) {
  const status = el(
    "div",
    { class: "sub", role: "status" },
    "Export includes all Satisfactory servers.",
  );
  const download = button("Download Recorder YAML", async () => {
    download.disabled = true;
    try {
      const { response } = await card.hass.callWS({
        type: "call_service",
        domain: "satisfactory",
        service: "get_recorder_yaml",
        return_response: true,
      });
      const url = URL.createObjectURL(new Blob([response.yaml], { type: "application/yaml" }));
      try {
        el("a", { href: url, download: "satisfactory-recorder.yaml" }).click();
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      const count = response.excluded_count;
      status.textContent = count
        ? `Merge ${count} ${count === 1 ? "exclusion" : "exclusions"} into Recorder and restart Home Assistant.`
        : "No exclusions needed for the current entities.";
    } catch (err) {
      status.textContent = err?.message || "Recorder export failed. Try again from Developer Tools.";
    } finally {
      download.disabled = false;
    }
  });
  const name = profile ? profile[0].toUpperCase() + profile.slice(1) : "";
  return box(
    "between",
    box("", el("h3", {}, name ? name + " recording profile" : "Recording profile"), status),
    download,
  );
}

function overview(ctx) {
  const s = ctx.groups.find((g) => g.source === "server") || {};
  const session = ctx.groups.find((g) => g.source === "getSessionInfo");
  const summary = ctx.groups.filter((g) => g.id === "summary");
  const alerts = ctx.states.filter(
    (s) =>
      active(s) &&
      ["overload", "draining", "fuse", "problem", "shortage"].includes(s.attributes.sf_metric),
  );
  const pane = box(
    "",
    box(
      "stats",
      stat(
        "Players",
        link(s.numConnectedPlayers, show(s.numConnectedPlayers) + " / " + show(s.playerLimit)),
      ),
      stat("Tick rate", link(s.averageTickRate)),
      stat("Tech tier", show(s.techTier)),
      ...(session ? [stat("Game time", show(session.clock)), stat("Day", show(session.days))] : []),
    ),
  );
  if (!session)
    return box(
      "",
      pane,
      note("Native server monitoring · Enable FRM in Reconfigure for factory telemetry."),
    );
  if (!ctx.save)
    return box(
      "",
      pane,
      note("Waiting for FRM and a loaded save. Native server monitoring remains active."),
    );
  if (session.ready && !active(session.ready))
    pane.append(box("warn", "World status unavailable. Check the FRM connection."));
  pane.append(
    box(
      "between",
      el("h2", {}, "Factory status"),
      txt(
        alerts.length
          ? alerts.length + (alerts.length === 1 ? " alert" : " alerts")
          : "No active alerts",
        alerts.length ? "warn" : "good",
      ),
    ),
  );
  if (alerts.length)
    pane.append(
      box(
        "layers",
        alerts.map((s) => link(s, s.attributes.friendly_name)),
      ),
    );
  if (summary.length) pane.append(summaryTable(summary));
  pane.append(power(ctx));
  return pane;
}

function serverStats(ctx) {
  const s = ctx.groups.find((g) => g.source === "server");
  const session = ctx.groups.find((g) => g.source === "getSessionInfo");
  return box(
    "",
    box(
      "stats",
      stat(
        "Players",
        link(s.numConnectedPlayers, show(s.numConnectedPlayers) + " / " + show(s.playerLimit)),
      ),
      stat("Tick rate", link(s.averageTickRate)),
      stat("Tech tier", link(s.techTier)),
      ctx.config.show_session && session && ctx.save
        ? stat("Day " + show(session.days), link(session.clock))
        : null,
    ),
    ctx.config.show_session && session && !ctx.save ? note("Waiting for the FRM world.") : null,
    ctx.config.show_recorder && ctx.card.hass.user?.is_admin
      ? recorderTools(ctx.card, s.online.attributes.recording_profile)
      : null,
  );
}

function alerts(ctx) {
  const issues = [];
  const add = (s, label, reason, critical = false) => {
    if (critical || ctx.config.severity === "all") issues.push({ s, label, reason, critical });
  };
  for (const g of ctx.groups) {
    if (g.online?.state === "off") add(g.online, "Server offline", "Native API unreachable", true);
    if (g.ready?.state === "off") add(g.ready, "World unavailable", "Check FRM or load a save");
    if (active(g.fuse)) add(g.fuse, g.label, "Fuse tripped", true);
    if (active(g.overload)) add(g.overload, g.label, "Overloaded", true);
    if (active(g.draining)) add(g.draining, g.label, "Battery draining");
    if (active(g.problem)) add(g.problem, g.label, alive(g.status) ? show(g.status) : "Flow problem");
    if (active(g.shortage))
      add(g.shortage, g.label, "Shortfall" + (alive(g.net) ? " · " + show(g.net) + "/min" : ""));
  }
  issues.sort((a, b) => Number(b.critical) - Number(a.critical) || a.label.localeCompare(b.label));
  return box(
    "",
    issues.length
      ? issues
          .slice(0, ctx.config.limit)
          .map(({ s, label, reason, critical }) =>
            box(
              "between issue",
              box("", link(s, label), box("sub", reason)),
              txt(critical ? "Critical" : "Warning", critical ? "bad" : "warn"),
            ),
          )
      : box(
          "good issue",
          ctx.config.severity === "critical" ? "No critical alerts" : "No active alerts",
        ),
    issues.length > ctx.config.limit
      ? note("Showing " + ctx.config.limit + " of " + issues.length + " alerts.")
      : null,
    !ctx.save ? note("Factory alerts require FRM and a loaded save.") : null,
  );
}

const renderers = { server: serverStats, alerts, power, production: materials, factory, fluids };

class Operations extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.page = "Overview";
    this.kind = this.constructor.kind;
    this.main = el("main", { class: this.kind ? "standalone" : "" });
    this.shadowRoot.append(el("style", {}, css), el("ha-card", {}, this.main));
  }
  setConfig(config) {
    this.config = this.kind ? cardConfig(this.kind, config) : config;
    this.selectedEntry = null;
    this.filter = this.query = this.machineQuery = this.circuit = "";
    this.render(true);
  }
  set hass(value) {
    this._hass = value;
    this.render(false);
  }
  get hass() {
    return this._hass;
  }
  connectedCallback() {
    this.render(true);
  }
  disconnectedCallback() {
    this.dispose?.();
    this.dispose = null;
    clearTimeout(this.timer);
  }
  getCardSize() {
    return 12;
  }
  error(err) {
    this.message.textContent = err?.message || String(err);
  }
  render(force) {
    if (!this.config || !this.hass || !this.isConnected) return;
    const { all, servers } = snapshot(this.hass.states);
    const definition = cards[this.kind];
    const selected = this.config.entry || this.selectedEntry;
    const server = selected
      ? servers.find((s) => s.attributes.sf_entry === selected)
      : chooseServer(all, servers, definition && !definition.native);
    if (!server) {
      this.dispose?.();
      this.dispose = null;
      this.key = null;
      this.live = null;
      this.main.replaceChildren(
        note(
          selected
            ? "Selected Satisfactory server unavailable. Check the card settings."
            : "Waiting for a Satisfactory integration entry.",
        ),
      );
      return;
    }
    this.entry = server.attributes.sf_entry;
    const own = all.filter((s) => s.attributes.sf_entry === this.entry);
    const world = own.find((s) => s.attributes.sf_metric === "world");
    const save = world?.attributes.active_save || "";
    const states = own.filter(({ attributes: a }) => {
      if (a.sf_save && a.sf_save !== save) return false;
      if (!this.kind || a.sf_source === "getSessionInfo") return true;
      if (a.sf_source === "server")
        return this.kind === "server" || ["online", "activeSessionName"].includes(a.sf_metric);
      return sources[this.kind].includes(a.sf_source);
    });
    const session = states.find((s) => s.attributes.sf_metric === "activeSessionName");
    const pages = save
      ? ["Overview", "Power", "Production", "Resources", "Machines", "Fluids", "Map", "Planner"]
      : ["Overview"];
    if (!pages.includes(this.page)) this.page = "Overview";
    const status = active(server)
      ? active(own.find((s) => s.attributes.sf_metric === "paused"))
        ? "Paused"
        : "Online"
      : "Server offline";
    const key = [
      this.entry,
      save,
      this.page,
      active(server),
      !!world?.attributes.controls,
      !!world?.attributes.machines,
      !!this.preview,
      world?.attributes.map_interval,
      world?.attributes.factory_interval,
      this.hass.user?.id,
      this.hass.user?.is_admin,
      servers.map(serverLabel).join("|"),
    ].join(":");
    if (!force && this.key === key) {
      if (this.previous?.length === states.length && states.every((s, i) => s === this.previous[i]))
        return;
      if (this.live) {
        this.status.textContent = "● " + status;
        this.previous = states;
        this.live.states = states;
        this.live.groups = group(states);
        return;
      }
      if (this.shadowRoot.activeElement?.matches("input,select")) {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.render(false), 800);
        return;
      }
    }
    this.previous = states;
    this.key = key;
    this.dispose?.();
    this.dispose = null;
    this.live = null;
    const entry = this.entry;
    const controls =
      !!world?.attributes.controls &&
      (!this.kind || this.config.show_controls === true) &&
      !this.preview;
    const ctx = {
      card: this,
      config: this.kind ? this.config : {},
      states,
      groups: group(states),
      save,
      entry,
      options: { ...world?.attributes, controls },
      ws: (action, fields = {}) =>
        this.hass.callWS({ type: "satisfactory/dashboard", entry, save, action, ...fields }),
      control: (s) => (controls ? control(this, s) : null),
    };
    const title = alive(world) ? world.state : alive(session) ? session.state : serverLabel(server);
    this.status = txt("● " + status, active(server) ? "good" : "bad");
    const header = box(
      "between",
      box(
        "",
        box("kicker", this.kind ? title : "Satisfactory  /  " + (this.config.title || "Operations")),
        el("h1", {}, this.kind ? this.config.title || definition.title : title),
      ),
      box(
        "row",
        servers.length > 1 && !this.config.entry
          ? el(
              "select",
              {
                "aria-label": "Satisfactory server",
                onchange: (e) => {
                  this.selectedEntry = e.target.value;
                  this.render(true);
                },
              },
              servers.map((s) => option(s.attributes.sf_entry, serverLabel(s), s === server)),
            )
          : null,
        this.status,
      ),
    );
    const nav = this.kind
      ? null
      : el(
          "nav",
          {},
          pages.map((name) =>
            button(
              name,
              () => {
                this.page = name;
                this.render(true);
              },
              name === this.page ? "active" : "",
            ),
          ),
        );
    this.message = el("div", { class: "bad", role: "alert" });
    const content = box(force ? "page enter" : "page");
    this.main.replaceChildren(header, ...(nav ? [nav] : []), this.message, content);
    const page = this.kind || this.page.toLowerCase();
    if (definition && !definition.native && !save) {
      content.append(
        note(
          world
            ? "Waiting for FRM and a loaded save."
            : "Enable Ficsit Remote Monitoring in Reconfigure to use this card.",
        ),
      );
    } else if (["map", "planner", "resources"].includes(page)) {
      this.live = ctx;
      this.dispose = { map: factoryMap, planner, resources }[page](ctx, content);
    } else if (this.kind) {
      content.append(renderers[this.kind](ctx));
    } else {
      content.append(
        { Overview: overview, Power: power, Production: materials, Machines: factory, Fluids: fluids }[
          this.page
        ](ctx),
      );
      if (this.page === "Overview" && this.hass.user?.is_admin)
        content.append(
          el(
            "footer",
            { style: { marginTop: "24px" } },
            recorderTools(this, server.attributes.recording_profile),
          ),
        );
    }
  }
}
class Strategy extends HTMLElement {
  static async generate(config) {
    return {
      views: [
        {
          title: "Satisfactory",
          path: "operations",
          type: "panel",
          cards: [{ type: "custom:satisfactory-ops", entry: config?.entry, title: config?.title }],
        },
      ],
    };
  }
}
if (!customElements.get("satisfactory-ops")) customElements.define("satisfactory-ops", Operations);
registerCards(Operations);
if (!customElements.get("ll-strategy-dashboard-satisfactory-ops"))
  customElements.define("ll-strategy-dashboard-satisfactory-ops", Strategy);
