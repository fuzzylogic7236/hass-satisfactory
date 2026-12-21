import { el, box, button, note, fmt, css, option, table, svg, moreInfo } from "./ui.js";
import { archive } from "./archive.js";
import { factoryMap } from "./map.js";
import { planner } from "./planner.js";
import { resources } from "./resources.js";
import { storage } from "./storage.js";
import { cards, cardConfig, cardEditor, chooseServer, registerCards, serverLabel } from "./cards.js";
import { renderUnit, remoteUnit, outputChange } from "./units.js";
import { dialog, unitTile, tap, openMap, historyPath } from "./tile.js";
import { attachHealth } from "./health.js";

const alive = (s) => s && !["unavailable", "unknown"].includes(s.state);
const show = (s) => (alive(s) ? (Number.isFinite(Number(s.state)) ? fmt(s.state) : s.state) : "—");
const stat = (name, value, cls = "") => box("", box("sub", name), box("value " + cls, value));
const txt = (value, cls) => el("span", { class: cls }, value);
const link = (s, label = show(s)) => (s ? button(label, (e) => moreInfo(e, s), "link") : "—");
const active = (s) => s?.state === "on";

// HA hands each mounted card the same snapshot. Index it once, then keep
// unrelated telemetry from rebuilding tables or interrupting an in-progress plan.
const snapshots = new WeakMap();
function snapshot(states) {
  if (!snapshots.has(states)) {
    const all = [],
      servers = [],
      entries = new Map();
    for (const state of Object.values(states)) {
      const { sf_entry: id, sf_source: source, sf_metric: metric, sf_id: group } = state.attributes;
      if (!id) continue;
      all.push(state);
      if (metric === "online") servers.push(state);
      if (!entries.has(id)) entries.set(id, { states: [], sources: new Map(), summary: [] });
      const entry = entries.get(id);
      entry.states.push(state);
      if (!entry.sources.has(source)) entry.sources.set(source, []);
      entry.sources.get(source).push(state);
      if (source === "server" || source === "getSessionInfo" || group === "summary")
        entry.summary.push(state);
      if (metric === "world") entry.world = state;
    }
    snapshots.set(states, { all, servers, entries });
  }
  return snapshots.get(states);
}
const sources = {
  server: [],
  production: ["getProdStats"],
  resources: [],
  storage: [],
  power: ["getPower", "getSwitches"],
  factory: ["getFactory", "getExtractor", "getGenerators"],
  fluids: ["getPipes"],
  alerts: ["getPower", "getProdStats", "getPipes", "getFactory", "getGenerators"],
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

async function toggleSwitch(card, s, button) {
  const current = card.hass.states[s.entity_id];
  if (
    card.preview ||
    !alive(current) ||
    current.state !== s.state ||
    current.attributes.sf_entry !== card.entry ||
    current.attributes.sf_save !== s.attributes.sf_save ||
    current.attributes.sf_id !== s.attributes.sf_id ||
    current.attributes.sf_source !== s.attributes.sf_source
  )
    return card.error("State changed. Select the control again.");
  const run = active(current);
  const members = current.attributes.members;
  const description = current.attributes.friendly_name + (members ? " (" + members + " machines)" : "");
  if (!confirm((run ? "Turn off " : "Turn on ") + description + "?")) return;
  button.disabled = true;
  try {
    await card.hass.callService("switch", run ? "turn_off" : "turn_on", {
      entity_id: current.entity_id,
    });
  } catch (err) {
    card.error(err);
  } finally {
    button.disabled = false;
  }
}
function control(card, s) {
  if (card.kind && (!card.config.show_controls || !alive(s))) return null;
  if (!s?.entity_id.startsWith("switch.")) return s ? show(s) : null;
  return button(
    active(s) ? "Turn off" : "Turn on",
    (event) => toggleSwitch(card, s, event.currentTarget),
    active(s) ? "good" : "",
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
        [
          "Circuit",
          "Draw / capacity · MW",
          "Load",
          "Spare · MW",
          "Peak draw · MW",
          "Peak spare · MW",
          "Charge",
          "Fuse",
        ],
        grids.map((g) => [
          link(g.PowerConsumed, g.label),
          show(g.PowerConsumed) + " / " + show(g.PowerCapacity),
          meter(g.load),
          link(g.headroom),
          link(g.PowerMaxConsumed),
          txt(show(g.peak_headroom), active(g.peak_risk) ? "warn" : ""),
          Number(g.BatteryCapacity?.state) > 0 ? show(g.BatteryPercent) + "%" : "—",
          active(g.fuse) ? txt("Tripped", "bad") : alive(g.fuse) ? txt("OK", "good") : "—",
        ]),
      ),
    );
    const batteries = grids.filter((g) => Number(g.BatteryCapacity?.state) > 0);
    if (batteries.length)
      pane.append(
        el("h2", {}, "Battery reserves"),
        table(
          ["Circuit", "Charge", "Net MW", "Empty in", "Full in"],
          batteries.map((g) => [
            g.label,
            link(g.BatteryPercent, show(g.BatteryPercent) + "%"),
            link(g.BatteryDifferential),
            active(g.draining) && alive(g.BatteryTimeEmpty)
              ? Math.ceil(Number(g.BatteryTimeEmpty.state) / 60) + " min"
              : "—",
            Number(g.BatteryDifferential?.state) > 0 && Number(g.BatteryTimeFull?.state) > 0
              ? Math.ceil(Number(g.BatteryTimeFull.state) / 60) + " min"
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
    const path = historyPath(start, now, states);
    const key = hours + ":" + states.map((s) => s.entity_id).join(",");
    const old = ctx.card.history;
    const series =
      old?.key === key && now - old.time < 60000
        ? old.series
        : await ctx.card.hass.callApi("GET", path);
    if (series !== old?.series) ctx.card.history = { key, series, time: now };
    const chart = svg("svg", {
      class: "plot",
      viewBox: "0 0 1080 180",
      preserveAspectRatio: "none",
      role: "img",
      "aria-label": "Power history in MW",
    });
    const colors = ["var(--live)", "var(--accent)", "var(--sub)"];
    const labels = box("row");
    const max = Math.max(1, ...series.flat().map((s) => Number(s.state) || 0));
    for (let y = 12; y < 180; y += 40)
      chart.append(svg("line", { x1: 0, x2: 1080, y1: y, y2: y, stroke: "var(--line)" }));
    let count = 0;
    for (const [i, s] of states.entries()) {
      const points = series.find((a) => a[0]?.entity_id === s.entity_id) || [];
      let last = null;
      const segments = [];
      for (const p of points) {
        if (
          !alive(p) ||
          !Number.isFinite(Number(p.state)) ||
          !Number.isFinite(Date.parse(p.last_changed || p.last_updated))
        ) {
          last = null;
          continue;
        }
        const x = Math.max(
          0,
          (1080 * (Date.parse(p.last_changed || p.last_updated) - start)) / duration,
        );
        const y = 172 - (160 * Number(p.state)) / max;
        segments.push(last == null ? "M" + x + " " + y : "H" + x + "V" + y);
        last = y;
        count++;
      }
      if (last != null) segments.push("H1080");
      chart.append(
        svg("path", {
          d: segments.join(" "),
          fill: "none",
          stroke: colors[i],
          "stroke-width": 2,
          "vector-effect": "non-scaling-stroke",
        }),
      );
      labels.append(el("span", { style: { color: colors[i] } }, ["Generation", "Draw", "Capacity"][i]));
    }
    if (count) graph.replaceChildren(chart, labels);
    else graph.replaceChildren(note("No recorder samples yet."));
  } catch {
    graph.replaceChildren(note("History unavailable. Check the recorder and entity permissions."));
  }
}

function productionSignal(g) {
  const sustained = active(g.sustained_shortage),
    anomaly = active(g.production_anomaly);
  if (!sustained && !anomaly) return link(g.net, g.label);
  return box(
    "production-signal",
    link(g.net, g.label),
    sustained
      ? box(
          "bad",
          link(
            g.sustained_shortage,
            "Short for " + fmt(g.sustained_shortage.attributes.shortfall_minutes) + " min",
          ),
        )
      : null,
    anomaly
      ? box(
          "warn",
          link(
            g.production_anomaly,
            "Down " +
              fmt(g.production_anomaly.attributes.drop_percent) +
              "% from " +
              fmt(g.production_anomaly.attributes.baseline_rate, 2) +
              "/min",
          ),
        )
      : null,
  );
}

function materials(ctx) {
  const result = box("");
  let query = ctx.card.query || "",
    filter = ctx.card.filter || ctx.config.filter || "all";
  const sort = ctx.config.sort || "net";
  const compare = ctx.config.show_comparison !== false;
  const matches = {
    all: () => true,
    gap: (g) => alive(g.coverage) && g.coverage.attributes.potential_shortfall > 0,
    short: (g) => Number(g.net?.state) < 0,
    sustained: (g) => active(g.sustained_shortage),
    anomaly: (g) => active(g.production_anomaly),
    extra: (g) => Number(g.net?.state) > 0,
  };
  const redraw = () => {
    const rows = ctx.groups
      .filter(
        (g) =>
          g.source === "getProdStats" && g.label.toLowerCase().includes(query) && matches[filter](g),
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
            [
              "Material",
              "Made/min",
              ...(compare ? ["Prior 5 avg/min", "Output Δ"] : []),
              "Used/min",
              "Net/min",
              "Efficiency",
              "Demand coverage",
              "Potential gap/min",
            ],
            rows
              .slice(0, ctx.config.limit)
              .map((g) => [
                productionSignal(g),
                link(g.made),
                ...(compare
                  ? [alive(g.made) ? fmt(g.made.attributes.previous_average, 2) : "—", outputChange(g)]
                  : []),
                link(g.used),
                txt(show(g.net), Number(g.net?.state) < 0 ? "bad" : "good"),
                meter(g.efficiency, true),
                alive(g.coverage) ? link(g.coverage, show(g.coverage) + "%") : "—",
                txt(
                  alive(g.coverage) ? fmt(g.coverage.attributes.potential_shortfall, 2) : "—",
                  g.coverage?.attributes.potential_shortfall > 0 ? "warn" : "",
                ),
              ]),
          )
        : note(
            query
              ? "No matching materials. Clear the search or change the filter."
              : filter !== "all"
                ? "No tracked materials match this filter."
                : "No tracked items. Choose materials under Configure → Always track.",
          ),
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
            option("sustained", "Sustained shortfalls", filter === "sustained"),
            option("anomaly", "Production anomalies", filter === "anomaly"),
            option("gap", "Below maximum demand", filter === "gap"),
            option("extra", "Surplus", filter === "extra"),
          ),
        ),
    result,
  );
}

function summaryTable(rows) {
  return table(
    ["Type", "Total", "Producing", "Idle", "Standby", "No power", "Shards", "Somersloops"],
    rows.map((g) => [
      g.label,
      link(g.count),
      link(g.producing),
      link(g.idle),
      link(g.standby),
      link(g.unpowered),
      link(g.shards),
      link(g.somersloops),
    ]),
  );
}

const diagnostics = {
  starved: "Possible input shortage",
  blocked: "Possible output blockage",
  low_fuel: "Low fuel reserves",
  low_supplement: "Low supplement",
  nuclear: "Nuclear alarms",
};
function factory(ctx) {
  const { category = "all", limit, show_machines = true } = ctx.config;
  const all = ctx.groups.filter(
    (g) =>
      ["getFactory", "getExtractor", "getGenerators"].includes(g.source) &&
      (category === "all" || g.source === category),
  );
  const summary = all.filter((g) => g.id === "summary");
  const pane = box("");
  pane.append(summary.length ? summaryTable(summary) : note("Waiting for building counts."));
  for (const g of summary) {
    for (const [metric, label] of Object.entries(diagnostics)) {
      const s = g[metric];
      if (Number(s?.state) > 0)
        pane.append(
          box(
            "issue",
            link(s, label + " · " + show(s)),
            (s.attributes.examples || []).map((x) => box("sub", x)),
          ),
        );
    }
  }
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
  const view = el(
    "select",
    {
      "aria-label": "Machine view",
      onchange: (e) => {
        ctx.card.machineView = e.target.value;
        draw(ctx.card.machineQuery);
      },
    },
    option("all", "All machines"),
    option("issues", "Diagnostics only", ctx.card.machineView === "issues"),
    option("draw", "Highest draw by grid", ctx.card.machineView === "draw"),
  );
  const draw = (query = "") => {
    let rows = all.filter(
      (g) =>
        g.status &&
        [
          g.label,
          g.status.attributes.recipe,
          "Grid " + g.status.attributes.circuit,
          ...(g.status.attributes.diagnostics || []),
        ]
          .join(" ")
          .toLowerCase()
          .includes(query),
    );
    if (view.value === "issues")
      rows = rows.filter((g) => alive(g.status) && g.status.attributes.diagnostics?.length);
    if (view.value === "draw") {
      const byGrid = new Map();
      for (const g of rows) {
        const grid = g.status.attributes.circuit;
        if (!alive(g.status) || grid == null || grid < 0 || !(Number(g.draw?.state) > 0)) continue;
        const prior = byGrid.get(grid);
        if (!prior || Number(g.draw.state) > Number(prior.draw.state)) byGrid.set(grid, g);
      }
      rows = [...byGrid.values()].sort((a, b) => Number(b.draw.state) - Number(a.draw.state));
    }
    result.replaceChildren(
      rows.length
        ? table(
            [
              "Machine",
              "Recipe",
              "Status",
              "Diagnostics",
              "Grid",
              "Shards / loops",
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
                txt(
                  alive(g.status) ? (g.status.attributes.diagnostics || []).join(", ") || "—" : "—",
                  "warn",
                ),
                g.status.attributes.circuit ?? "—",
                (g.status.attributes.shards ?? "—") + " / " + (g.status.attributes.somersloops ?? "—"),
                link(g.speed),
                link(g.productivity),
                link(g.draw),
                link(g.output),
                ...(writable ? [control(ctx.card, g.run)] : []),
              ]),
          )
        : note(
            query
              ? "No matching machines. Clear the search or change the view."
              : view.value === "issues"
                ? "No machine diagnostics reported."
                : "No matching machines in this save.",
          ),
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
      view,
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

function nativeStats(s) {
  const duration = Number(s.totalGameDuration?.state);
  const phase = show(s.gamePhase);
  const assembly = phase.startsWith("Project Assembly ");
  const state =
    s.isGameRunning?.state === "off"
      ? "Stopped"
      : active(s.isGamePaused)
        ? "Paused"
        : active(s.isGameRunning)
          ? "Running"
          : "—";
  return [
    stat("Game", state),
    stat(
      assembly ? "Project Assembly" : "Game phase",
      link(s.gamePhase, phase.replace(/^Project Assembly /, "")),
    ),
    alive(s.activeSchematic)
      ? stat(
          "Active schematic",
          link(s.activeSchematic, show(s.activeSchematic).replace(/^Schematic /, "")),
        )
      : null,
    stat(
      "Save play time",
      Number.isFinite(duration)
        ? link(
            s.totalGameDuration,
            Math.floor(duration / 3600) + " h " + Math.floor((duration % 3600) / 60) + " min",
          )
        : "—",
    ),
  ];
}

function overview(ctx) {
  const s = ctx.groups.find((g) => g.source === "server") || {};
  const session = ctx.groups.find((g) => g.source === "getSessionInfo");
  const summary = ctx.groups.filter((g) => g.id === "summary");
  const alerts = collectIssues(ctx);
  const alertLink = ({ s, label, reason }) => link(s, label + " · " + reason);
  const pane = box(
    "",
    box(
      "stats session-stats",
      stat(
        "Players",
        link(s.numConnectedPlayers, show(s.numConnectedPlayers) + " / " + show(s.playerLimit)),
      ),
      stat("Tick rate", link(s.averageTickRate)),
      stat("Tech tier", show(s.techTier)),
      ...nativeStats(s),
      session ? stat("Day " + show(session.days), show(session.clock)) : null,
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
        alerts.slice(0, 10).map(alertLink),
        alerts.length > 10
          ? el(
              "details",
              {},
              el("summary", {}, "Show " + (alerts.length - 10) + " more"),
              box("layers", alerts.slice(10).map(alertLink)),
            )
          : null,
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
      "stats session-stats",
      stat(
        "Players",
        link(s.numConnectedPlayers, show(s.numConnectedPlayers) + " / " + show(s.playerLimit)),
      ),
      stat("Tick rate", link(s.averageTickRate)),
      stat("Tech tier", link(s.techTier)),
      ...(ctx.config.show_session ? nativeStats(s) : []),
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

function collectIssues(ctx) {
  const issues = [];
  const add = (s, label, reason, critical = false) => {
    if (critical ? ctx.config.severity !== "warning" : ctx.config.severity !== "critical")
      issues.push({ s, label, reason, critical });
  };
  for (const g of ctx.groups) {
    if (g.online?.state === "off") add(g.online, "Server offline", "Native API unreachable", true);
    if (g.ready?.state === "off") add(g.ready, "World unavailable", "Check FRM or load a save");
    if (active(g.fuse)) add(g.fuse, g.label, "Fuse tripped", true);
    if (active(g.overload)) add(g.overload, g.label, "Overloaded", true);
    else if (active(g.peak_risk)) add(g.peak_risk, g.label, "Insufficient capacity at maximum demand");
    if (g.id === "summary")
      for (const [metric, label] of Object.entries(diagnostics)) {
        if (Number(g[metric]?.state) > 0)
          add(g[metric], g.label, label + " · " + show(g[metric]), metric === "nuclear");
      }
    if (alive(g.coverage) && g.coverage.attributes.potential_shortfall > 0 && !active(g.shortage))
      add(g.coverage, g.label, "Demand coverage · " + show(g.coverage) + "%");
    if (active(g.draining)) add(g.draining, g.label, "Battery draining");
    if (active(g.problem)) add(g.problem, g.label, alive(g.status) ? show(g.status) : "Flow problem");
    if (active(g.sustained_shortage))
      add(
        g.sustained_shortage,
        g.label,
        "Shortfall for " +
          fmt(g.sustained_shortage.attributes.shortfall_minutes) +
          " min" +
          (alive(g.net) ? " · " + show(g.net) + "/min" : ""),
      );
    else if (active(g.shortage))
      add(g.shortage, g.label, "Shortfall" + (alive(g.net) ? " · " + show(g.net) + "/min" : ""));
    if (active(g.production_anomaly))
      add(
        g.production_anomaly,
        g.label,
        "Output down " +
          fmt(g.production_anomaly.attributes.drop_percent) +
          "% from " +
          fmt(g.production_anomaly.attributes.baseline_rate, 2) +
          "/min",
      );
  }
  return issues.sort(
    (a, b) => Number(b.critical) - Number(a.critical) || a.label.localeCompare(b.label),
  );
}

function alerts(ctx, issues = collectIssues(ctx)) {
  const limit = ctx.config.limit ?? issues.length;
  return box(
    "",
    issues.length
      ? issues
          .slice(0, limit)
          .map(({ s, label, reason, critical }) =>
            box(
              "between issue",
              box("", link(s, label), box("sub", reason)),
              txt(critical ? "Critical" : "Warning", critical ? "bad" : "warn"),
            ),
          )
      : box(
          "good issue",
          ctx.config.severity === "critical"
            ? "No critical alerts"
            : ctx.config.severity === "warning"
              ? "No warnings"
              : "No active alerts",
        ),
    issues.length > limit ? note("Showing " + limit + " of " + issues.length + " alerts.") : null,
    !ctx.save ? note("Factory alerts require FRM and a loaded save.") : null,
  );
}

const renderers = { server: serverStats, alerts, power, production: materials, factory, fluids };

class Operations extends HTMLElement {
  static getConfigElement() {
    return cardEditor("ops");
  }
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.page = "Overview";
    this.kind = this.constructor.kind;
    this.main = el("main", { class: this.kind ? "standalone" : "" });
    this.surface = el("ha-card", {}, this.main);
    this.shadowRoot.append(el("style", {}, css), this.surface);
  }
  setConfig(config) {
    this.config = cardConfig(this.kind || "ops", config);
    const { theme, layout, accent_color } = this.config;
    this.surface.classList.toggle("custom", theme === "custom");
    this.surface.classList.toggle("single", !!cards[this.kind]?.unit);
    this.toggleAttribute("data-sf-unit", !!cards[this.kind]?.unit);
    this.surface.classList.toggle("colored", this.config.background === "custom");
    this.surface.classList.toggle("transparent", this.config.background === "transparent");
    for (const key of ["--surface", "--ink", "--sub", "--line"]) this.surface.style.removeProperty(key);
    if (this.config.background === "custom") {
      const color = this.config.background_color;
      const [r, g, b] = color
        .slice(1)
        .match(/../g)
        .map((hex) => parseInt(hex, 16));
      const light = r * 299 + g * 587 + b * 114 > 145000;
      this.surface.style.setProperty("--surface", color);
      this.surface.style.setProperty("--ink", light ? "#151920" : "#fff");
      this.surface.style.setProperty("--sub", light ? "#303640" : "#d9e0e7");
      this.surface.style.setProperty("--line", light ? "#1113" : "#fff3");
    }
    this.samples = null;
    this.main.className = this.kind ? "standalone " + (layout || "") : "";
    if (theme === "custom") {
      this.surface.style.setProperty("--sf-accent", accent_color);
      const [r, g, b] = accent_color
        .slice(1)
        .match(/../g)
        .map((hex) => parseInt(hex, 16));
      this.surface.style.setProperty(
        "--sf-contrast",
        r * 299 + g * 587 + b * 114 > 145000 ? "#111820" : "#fff",
      );
    } else {
      this.surface.style.removeProperty("--sf-accent");
      this.surface.style.removeProperty("--sf-contrast");
    }
    this.selectedEntry = null;
    this.filter = this.query = this.machineQuery = this.machineView = this.circuit = "";
    this.render(true);
  }
  set hass(value) {
    const reconnect =
      this._hass?.connection !== value.connection || this._hass?.connected !== value.connected;
    this._hass = value;
    if (reconnect) this.releaseHealth();
    this.render(reconnect);
  }
  get hass() {
    return this._hass;
  }
  connectedCallback() {
    this.render(true);
  }
  disconnectedCallback() {
    this.releaseHealth();
    this.closePopup?.();
    this.stopSpark?.();
    this.dispose?.();
    this.dispose = null;
    clearTimeout(this.timer);
  }
  releaseHealth() {
    this.stopHealth?.();
    this.stopHealth = this.healthKey = this.healthView = null;
  }
  getCardSize() {
    return 12;
  }
  error(err) {
    this.message.textContent = err?.message || String(err);
  }
  render(force) {
    if (!this.config || !this.hass || !this.isConnected) return;
    const { all, servers, entries } = snapshot(this.hass.states);
    const definition = cards[this.kind];
    const selected = this.config.entry || this.selectedEntry;
    const server = selected
      ? servers.find((s) => s.attributes.sf_entry === selected)
      : chooseServer(all, servers, this.kind, this.config);
    if (!server || this.hass.connected === false) {
      this.releaseHealth();
      this.closePopup?.();
      this.stopSpark?.();
      this.dispose?.();
      this.dispose = null;
      this.key = null;
      this.live = null;
      this.main.replaceChildren(
        note(
          this.hass.connected === false
            ? "Home Assistant disconnected. Waiting to reconnect…"
            : selected
              ? "Selected Satisfactory server unavailable. Check the card settings."
              : "Waiting for a Satisfactory integration entry.",
        ),
      );
      return;
    }
    this.entry = server.attributes.sf_entry;
    const index = entries.get(this.entry);
    const world = index.world;
    const save = world?.attributes.active_save || "";
    let own = index.states;
    if (definition?.unit) {
      if (["metric", "trend"].includes(this.kind)) {
        own = index.summary;
        const custom = this.config.metric === "entity" && this.hass.states[this.config.entity];
        if (custom?.attributes?.sf_entry === this.entry && !own.includes(custom))
          own = own.concat(custom);
      } else {
        const keys = ["server", "getSessionInfo", ...definition.unit.sources];
        own = keys.flatMap((source) => index.sources.get(source) || []);
      }
    } else if (this.kind) {
      own = ["server", "getSessionInfo", ...sources[this.kind]].flatMap(
        (source) => index.sources.get(source) || [],
      );
    }
    const states = own.filter(({ attributes: a, entity_id }) => {
      if (a.sf_save && a.sf_save !== save) return false;
      if (this.kind === "alert-counter")
        return ["server", "getSessionInfo", ...definition.unit.sources].includes(a.sf_source);
      if (definition?.unit && !["metric", "trend"].includes(this.kind)) {
        if (a.sf_source === "getSessionInfo") return a.sf_metric === "world";
        if (a.sf_source === "server") return a.sf_metric === "online";
        const unit = definition.unit;
        if (!unit.sources.includes(a.sf_source)) return false;
        if (this.kind === "production-line")
          return a.sf_id.startsWith("group:") && a.sf_metric === "run";
        const target = this.config[unit.target];
        return (
          !target || String(a.sf_id) === target || a.sf_label?.toLowerCase() === target.toLowerCase()
        );
      }
      if (!this.kind || a.sf_source === "getSessionInfo") return true;
      if (
        ["metric", "trend"].includes(this.kind) &&
        this.config.metric === "entity" &&
        this.config.entity === entity_id
      )
        return true;
      if (a.sf_source === "server")
        return (
          this.kind === "server" ||
          this.kind === "metric" ||
          this.kind === "trend" ||
          ["online", "activeSessionName", "isGamePaused"].includes(a.sf_metric)
        );
      if (["metric", "trend"].includes(this.kind)) return a.sf_id === "summary";
      return sources[this.kind].includes(a.sf_source);
    });
    // Trend may also follow a local HA sensor, e.g. the game host's CPU load.
    // Satisfactory entities must always pass the server and active-save filters above.
    if (this.kind === "trend" && this.config.metric === "entity") {
      const sensor = this.hass.states[this.config.entity];
      if (
        sensor?.entity_id?.startsWith("sensor.") &&
        !sensor.attributes.sf_entry &&
        !sensor.attributes.sf_save
      )
        states.push(sensor);
    }
    const session = states.find((s) => s.attributes.sf_metric === "activeSessionName");
    const pages = save
      ? [
          "Overview",
          "Power",
          "Production",
          "Resources",
          "Storage",
          "Machines",
          "Fluids",
          "Map",
          "Planner",
        ]
      : ["Overview"];
    if (save && world?.attributes.archive && this.hass.user?.is_admin) pages.push("History");
    if (!pages.includes(this.page)) this.page = "Overview";
    const status = active(server)
      ? index.summary.some(
          (s) => ["paused", "isGamePaused"].includes(s.attributes.sf_metric) && active(s),
        )
        ? "Paused"
        : "Online"
      : "Server offline";
    const key = [
      this.entry,
      save,
      this.page,
      ["storage", "stock", "storage-depletion"].includes(this.kind) || this.page === "Storage"
        ? status
        : "",
      active(server),
      !!world?.attributes.controls,
      !!world?.attributes.archive,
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
        this.live.update?.();
        return;
      }
      if (this.shadowRoot.activeElement?.matches("input,select")) {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.render(false), 800);
        return;
      }
    }
    if (force || key !== this.key) this.closePopup?.();
    if (key !== this.key) this.samples = null;
    this.stopSpark?.();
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
      toggle: (s, button) => {
        if (
          !controls ||
          this.preview ||
          !s?.entity_id?.startsWith("switch.") ||
          !alive(s) ||
          s.attributes.sf_save !== save ||
          this.entry !== entry
        )
          return this.error("Enable an available machine or line control to use this action.");
        return toggleSwitch(this, s, button);
      },
    };
    const title = alive(world) ? world.state : alive(session) ? session.state : serverLabel(server);
    this.status = txt("● " + status, active(server) ? "good" : "bad");
    const full = !this.kind || this.config.layout === "full";
    const compact = this.config.layout === "compact";
    const header = box(
      "between",
      box(
        "",
        full
          ? box("kicker", this.kind ? title : "Satisfactory  /  " + (this.config.title || "Operations"))
          : null,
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
        full || this.kind === "server" || !active(server) ? this.status : null,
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
                this.main.querySelector("nav .active")?.focus({ preventScroll: true });
              },
              name === this.page ? "active" : "",
            ),
          ),
        );
    this.message = el("div", { class: "bad", role: "alert" });
    if (nav) {
      nav.setAttribute("aria-label", "Factory views");
      nav.querySelector(".active")?.setAttribute("aria-current", "page");
    }
    const content = box(force ? "page enter" : "page");
    const showHeader = !definition?.unit && (!compact || this.config.title);
    this.main.replaceChildren(
      ...(showHeader ? [header] : []),
      ...(nav ? [nav] : []),
      this.message,
      content,
    );
    const page = this.kind || this.page.toLowerCase();
    attachHealth(this, ctx, content, server.attributes.health_supported);
    if (definition && !definition.native && !save) {
      content.append(
        note(
          world
            ? "Waiting for FRM and a loaded save."
            : "Enable Ficsit Remote Monitoring in Reconfigure to use this card.",
        ),
      );
    } else if (page === "alert-counter") {
      const issues = collectIssues(ctx);
      const critical = issues.filter((i) => i.critical).length;
      const label = { all: "Active alerts", critical: "Critical alerts", warning: "Warnings" }[
        ctx.config.severity
      ];
      this.alertDetails?.replaceChildren(alerts(ctx, issues));
      content.append(
        unitTile(ctx, {
          label,
          value: fmt(issues.length),
          numeric: issues.length,
          detail:
            ctx.config.severity === "all"
              ? critical + " critical · " + (issues.length - critical) + " warnings"
              : serverLabel(server),
          tone: critical ? "bad" : issues.length ? "warn" : "good",
          icon: "alert-circle-outline",
          onclick: () =>
            dialog(ctx, label, (body) => {
              this.alertDetails = body;
              body.append(alerts(ctx, issues));
              return () => {
                this.alertDetails = null;
              };
            }),
        }),
      );
    } else if (
      [
        "map",
        "history",
        "planner",
        "resources",
        "storage",
        "stock",
        "storage-depletion",
        "mini-map",
        "player",
        "production-line",
      ].includes(page)
    ) {
      this.live = ctx;
      if (page === "mini-map")
        ctx.onMapTap = (point) =>
          tap(ctx, {
            point,
            layers: ctx.config.layers,
            onclick: () => openMap(ctx, point, ctx.config.layers),
          })?.();
      this.dispose = {
        map: factoryMap,
        history: archive,
        planner,
        resources,
        storage,
        stock: storage,
        "storage-depletion": storage,
        "mini-map": factoryMap,
        player: remoteUnit,
        "production-line": remoteUnit,
      }[page](ctx, content);
    } else if (definition?.unit) {
      this.dispose = renderUnit(ctx, content, definition);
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
          cards: [
            {
              type: "custom:satisfactory-ops",
              entry: config?.entry,
              title: config?.title,
              theme: config?.theme,
              accent_color: config?.accent_color,
            },
          ],
        },
      ],
    };
  }
}
if (!customElements.get("satisfactory-ops")) customElements.define("satisfactory-ops", Operations);
registerCards(Operations, new URL(import.meta.url).searchParams.get("cards"));
if (!customElements.get("ll-strategy-dashboard-satisfactory-ops"))
  customElements.define("ll-strategy-dashboard-satisfactory-ops", Strategy);
