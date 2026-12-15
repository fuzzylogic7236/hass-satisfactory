import { el, box, button, note, fmt, css, option, table } from "./ui.js";
import { factoryMap } from "./map.js";
import { planner } from "./planner.js";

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
  if (!s?.entity_id.startsWith("switch.")) return s ? show(s) : null;
  const run = active(s);
  return button(
    run ? "Turn off" : "Turn on",
    async (e) => {
      const b = e.currentTarget;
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

function meter(s) {
  const n = alive(s) ? Number(s.state) : 0;
  return box(
    "",
    box("row", link(s), "%"),
    box(
      "meter",
      el("div", {
        class: n >= 100 ? "bad" : n > 85 ? "warn" : "",
        style: { width: Math.max(0, Math.min(100, n)) + "%" },
      }),
    ),
  );
}

function power(ctx) {
  const grids = ctx.groups.filter((g) => g.source === "getPower");
  const switches = ctx.groups.filter((g) => g.source === "getSwitches");
  const available = grids.filter((g) => alive(g.PowerCapacity));
  const sum = (k) => available.reduce((v, g) => v + (Number(g[k]?.state) || 0), 0);
  const spare = sum("headroom");
  const pane = box("", el("h2", {}, "Power circuits"));
  if (available.length) {
    pane.append(
      box(
        "stats",
        stat("Generating · MW", fmt(sum("PowerProduction"))),
        stat("Draw · MW", fmt(sum("PowerConsumed"))),
        stat("Capacity · MW", fmt(sum("PowerCapacity"))),
        stat("Headroom · MW", fmt(spare), spare < 0 ? "bad" : "good"),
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
  } else pane.append(note("Waiting for circuit telemetry."));
  if (switches.length)
    pane.append(
      el("h2", {}, "Switches"),
      table(
        ["Switch", "Priority", "State", "Control"],
        switches.map((g) => [
          link(g.state, g.label),
          link(g.priority),
          show(g.state),
          control(ctx.card, g.state),
        ]),
      ),
    );
  if (ctx.card.page === "Power" && available.length) {
    const graph = box("");
    const load = (i) => {
      const g = available[i];
      graph.replaceChildren(note("Loading two hours of history…"));
      plot(ctx, graph, [g.PowerProduction, g.PowerConsumed, g.PowerCapacity].filter(Boolean));
    };
    const current = Math.max(
      0,
      available.findIndex((g) => g.id === ctx.card.circuit),
    );
    pane.append(
      el("h2", {}, "Last two hours"),
      el(
        "select",
        {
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

async function plot(ctx, graph, states) {
  const now = Date.now(),
    start = now - 7200000;
  try {
    const path =
      "history/period/" +
      new Date(start).toISOString() +
      "?no_attributes&filter_entity_id=" +
      states.map((s) => s.entity_id).join(",");
    const key = states.map((s) => s.entity_id).join(",");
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
          (1080 * (Date.parse(p.last_changed || p.last_updated) - start)) / 7200000,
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
    filter = ctx.card.filter || "all";
  const redraw = () => {
    const rows = ctx.groups
      .filter(
        (g) =>
          g.source === "getProdStats" &&
          g.label.toLowerCase().includes(query) &&
          (filter === "all" ||
            (filter === "short" ? Number(g.net?.state) < 0 : Number(g.net?.state) > 0)),
      )
      .sort((a, b) => Number(a.net?.state) - Number(b.net?.state));
    result.replaceChildren(
      rows.length
        ? table(
            ["Material", "Made/min", "Used/min", "Net/min", "Efficiency"],
            rows.map((g) => [
              link(g.net, g.label),
              link(g.made),
              link(g.used),
              txt(show(g.net), Number(g.net?.state) < 0 ? "bad" : "good"),
              link(g.efficiency, show(g.efficiency) + "%"),
            ]),
          )
        : note("No matching items. Select materials in the integration options."),
    );
  };
  redraw();
  return box(
    "",
    el("h2", {}, "Material balance"),
    box(
      "tools",
      el("input", {
        type: "search",
        placeholder: "Search production",
        value: query,
        oninput: (e) => {
          ctx.card.query = query = e.target.value.toLowerCase();
          redraw();
        },
      }),
      el(
        "select",
        {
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

function factory(ctx) {
  const result = box(""),
    groups = ctx.groups.filter((g) => g.id.startsWith("group:"));
  const draw = (query = "") => {
    const rows = ctx.groups.filter(
      (g) =>
        ["getFactory", "getExtractor", "getGenerators"].includes(g.source) &&
        g.status &&
        (g.label + " " + g.status.attributes.recipe).toLowerCase().includes(query),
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
              "Run",
            ],
            rows.map((g) => [
              link(g.status, g.label),
              g.status.attributes.recipe || "—",
              show(g.status),
              link(g.speed),
              link(g.productivity),
              link(g.draw),
              link(g.output),
              control(ctx.card, g.run),
            ]),
          )
        : note("Enable per-machine entities in Configure, or change your search."),
    );
  };
  draw(ctx.card.machineQuery);
  return box(
    "",
    el("h2", {}, "Production lines"),
    groups.length
      ? table(
          ["Recipe", "Machines", "State", "All machines"],
          groups.map((g) => [
            g.label,
            g.run.attributes.members,
            g.run.attributes.mixed ? "Mixed" : show(g.run),
            control(ctx.card, g.run),
          ]),
        )
      : note("Line controls require per-machine entities and a control token."),
    el("h2", {}, "Machines"),
    box(
      "tools",
      el("input", {
        type: "search",
        placeholder: "Machine or recipe",
        value: ctx.card.machineQuery || "",
        oninput: (e) => draw((ctx.card.machineQuery = e.target.value.toLowerCase())),
      }),
    ),
    result,
  );
}

function fluids(ctx) {
  const networks = ctx.groups.filter((g) => g.source === "getPipes");
  return box(
    "",
    el("h2", {}, "Fluid networks"),
    networks.length
      ? table(
          ["Network", "Status", "Fill", "Peak m³/min", "Supply", "Demand", "Lowest tank %"],
          networks.map((g) => [
            link(g.status, g.label),
            txt(show(g.status), active(g.problem) ? "warn" : "good"),
            meter(g.fill),
            link(g.flow),
            link(g.supply),
            link(g.demand),
            link(g.tank),
          ]),
        )
      : note("No loaded pipe networks."),
    note(
      "Peak flow is a segment snapshot. Supply and demand are rated values for directly connected buildings.",
    ),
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
  if (summary.length)
    pane.append(
      table(
        ["Type", "Total", "Producing", "Idle", "Standby", "No power"],
        summary.map((g) => [
          g.label,
          link(g.count),
          link(g.producing),
          link(g.idle),
          link(g.standby),
          link(g.unpowered),
        ]),
      ),
    );
  pane.append(power(ctx));
  return pane;
}

class Operations extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.page = "Overview";
    this.main = el("main");
    this.shadowRoot.append(el("style", {}, css), el("ha-card", {}, this.main));
  }
  setConfig(config) {
    this.config = config;
    this.entry = config.entry;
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
    const all = Object.values(this.hass.states).filter((s) => s.attributes.sf_entry);
    const servers = all.filter((s) => s.attributes.sf_metric === "online");
    const server =
      servers.find((s) => s.attributes.sf_entry === this.entry) || (!this.config.entry && servers[0]);
    if (!server) {
      this.dispose?.();
      this.dispose = null;
      this.key = null;
      this.live = null;
      this.main.replaceChildren(note("Waiting for a Satisfactory integration entry."));
      return;
    }
    this.entry = server.attributes.sf_entry;
    const own = all.filter((s) => s.attributes.sf_entry === this.entry);
    const world = own.find((s) => s.attributes.sf_metric === "world");
    const save = world?.attributes.active_save || "";
    const states = own.filter((s) => !s.attributes.sf_save || s.attributes.sf_save === save);
    const session = states.find((s) => s.attributes.sf_metric === "activeSessionName");
    const pages = save
      ? ["Overview", "Power", "Production", "Machines", "Fluids", "Map", "Planner"]
      : ["Overview"];
    if (!pages.includes(this.page)) this.page = "Overview";
    const key = [
      this.entry,
      save,
      this.page,
      active(server),
      world?.attributes.controls,
      this.hass.user?.is_admin,
    ].join(":");
    if (!force && this.key === key) {
      if (this.live) {
        this.live.states = states;
        this.live.groups = group(states);
        return;
      }
      if (this.previous?.length === states.length && states.every((s, i) => s === this.previous[i]))
        return;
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
    const ctx = {
      card: this,
      states,
      groups: group(states),
      save,
      entry,
      options: world?.attributes || {},
      ws: (action, fields = {}) =>
        this.hass.callWS({ type: "satisfactory/dashboard", entry, save, action, ...fields }),
      control: (s) => control(this, s),
    };
    const title = alive(world)
      ? world.state
      : alive(session)
        ? session.state
        : this.config.title || server.attributes.friendly_name?.replace(/ Server reachable$/, "");
    const status = active(server)
      ? active(own.find((s) => s.attributes.sf_metric === "paused"))
        ? "Paused"
        : "Online"
      : "Server offline";
    const header = box(
      "between",
      box(
        "",
        box("kicker", "Satisfactory  /  " + (this.config.title || "Operations")),
        el("h1", {}, title),
      ),
      box(
        "row",
        servers.length > 1 && !this.config.entry
          ? el(
              "select",
              {
                onchange: (e) => {
                  this.entry = e.target.value;
                  this.render(true);
                },
              },
              servers.map((s) =>
                option(s.attributes.sf_entry, s.attributes.friendly_name, s === server),
              ),
            )
          : null,
        txt("● " + status, active(server) ? "good" : "bad"),
      ),
    );
    const nav = el(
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
    this.message = box("bad");
    const content = box(force ? "page enter" : "page");
    this.main.replaceChildren(header, nav, this.message, content);
    if (["Map", "Planner"].includes(this.page)) {
      this.live = ctx;
      this.dispose = (this.page === "Map" ? factoryMap : planner)(ctx, content);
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
if (!customElements.get("ll-strategy-dashboard-satisfactory-ops"))
  customElements.define("ll-strategy-dashboard-satisfactory-ops", Strategy);
