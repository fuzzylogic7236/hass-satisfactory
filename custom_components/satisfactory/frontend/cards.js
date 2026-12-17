// One configuration contract for the picker, YAML, and the visual editor.
import { el, option, field } from "./ui.js";
import { layerNames, defaultLayers } from "./map.js";
import { readSnapshot } from "./resources.js";
import { metricSource } from "./units.js";

const toggle = (label, value = true) => ({ label, value });
const select = (label, options) => ({ label, options, value: Object.keys(options)[0] });
const number = (label, value, min, max, step = 1) => ({ label, value, min, max, step });
const limit = number("Maximum rows", 10, 1, 100);
const controls = toggle("Show game controls when a token is configured", false);
const appearance = {
  theme: select("Theme", { inherit: "Inherit Home Assistant", custom: "Custom · Satisfactory" }),
  accent_color: { label: "Accent color", value: "#ffae55", color: true },
};
const layout = select("Layout", {
  standard: "Standard · title only",
  compact: "Compact · no default header",
  full: "Full · server and status",
});
const images = select("Item images", {
  frm: "FRM server with fallback symbols",
  local: "Local PNGs with fallback symbols",
  symbols: "Built-in symbols only",
});
export const storageSources = {
  stock: "Stock",
  containers: "Containers",
  depot: "Dimensional Depot",
  buffers: "Buffers",
};
export function storageFilters(source, low) {
  const choices = { all: "All" };
  if (source !== "containers") choices.falling = "Depleting";
  if (source !== "stock") {
    choices.low = "Fill ≤ " + low + "%";
    choices.full = source === "containers" ? "No free slots" : "Full";
  }
  return choices;
}
const categories = {
  all: "All buildings",
  getFactory: "Factories",
  getExtractor: "Extractors",
  getGenerators: "Generators",
};

export const cards = {
  metric: {
    title: "Metric",
    description: "One server, world or factory reading.",
    native: true,
    size: 2,
    unit: { sources: ["getFactory", "getExtractor", "getGenerators"] },
    fields: {
      metric: select("Reading", {
        numConnectedPlayers: "Players",
        online: "Server status",
        averageTickRate: "Tick rate",
        techTier: "Tech tier",
        gamePhase: "Game phase",
        activeSchematic: "Active schematic",
        totalGameDuration: "Save play time",
        isGameRunning: "Game running",
        isGamePaused: "Game paused",
        clock: "World time",
        days: "Day",
        since_death: "Days since last death",
        producing: "Producing machines",
        idle: "Idle machines",
        starved: "Input shortages",
        blocked: "Output blockages",
        shards: "Factory power shards",
        somersloops: "Factory Somersloops",
        low_fuel: "Low fuel reserves",
        nuclear: "Nuclear alarms",
        generator_health: "Generator health",
        factory_efficiency: "Factory efficiency",
        entity: "Other Satisfactory entity",
      }),
      entity: { label: "Satisfactory entity", value: "", placeholder: "sensor.entity_id" },
    },
  },
  circuit: {
    title: "Circuit",
    description: "One power grid or its battery reserves.",
    size: 2,
    unit: { sources: ["getPower"], target: "circuit", anchor: "PowerCapacity" },
    fields: {
      circuit: { label: "Circuit", value: "" },
      metric: select("Reading", {
        load: "Load",
        PowerConsumed: "Draw",
        PowerProduction: "Generation",
        PowerCapacity: "Capacity",
        headroom: "Headroom",
        peak_headroom: "Peak headroom",
        BatteryPercent: "Battery charge",
        BatteryDifferential: "Battery balance",
        runtime: "Battery runtime",
        reserve: "Power reserve",
      }),
    },
  },
  item: {
    title: "Item",
    description: "One tracked material with production and consumption.",
    size: 2,
    unit: { sources: ["getProdStats"], target: "item", anchor: "made" },
    fields: {
      item: { label: "Tracked item", value: "" },
      metric: select("Reading", {
        net: "Net rate",
        made: "Output",
        used: "Consumption",
        efficiency: "Efficiency",
        coverage: "Demand coverage",
      }),
      show_comparison: toggle("Compare output with the previous five polls", false),
      icons: images,
    },
  },
  machine: {
    title: "Machine",
    description: "Status, productivity or power for an individual machine.",
    size: 2,
    unit: {
      sources: ["getFactory", "getExtractor", "getGenerators"],
      target: "machine",
      anchor: "status",
    },
    fields: {
      machine: { label: "Machine", value: "" },
      show_controls: controls,
      metric: select("Reading", {
        status: "Status",
        speed: "Clock speed",
        productivity: "Productivity",
        draw: "Power draw",
        output: "Generator output",
      }),
    },
  },
  pipe: {
    title: "Pipe network",
    description: "Fill, flow or status of one fluid network.",
    size: 2,
    unit: { sources: ["getPipes"], target: "network", anchor: "status" },
    fields: {
      network: { label: "Pipe network", value: "" },
      metric: select("Reading", {
        fill: "Fill",
        load: "Load",
        flow: "Peak flow",
        status: "Status",
        supply: "Supply",
        demand: "Demand",
        tank: "Lowest tank",
      }),
    },
  },
  stock: {
    title: "Stock",
    description: "One stored item, container, Depot item or fluid buffer.",
    size: 2,
    unit: { sources: [] },
    fields: {
      source: select("Inventory", storageSources),
      target: { label: "Item or building", value: "", placeholder: "Name or ID" },
      icons: images,
    },
  },
  server: {
    title: "Server",
    description: "Players, tick rate, game phase, running state and save play time.",
    native: true,
    size: 4,
    fields: {
      show_session: toggle("Show session details and play time"),
      show_health: toggle("Show API health and last successful updates"),
      show_recorder: toggle("Show Recorder export for administrators", false),
    },
  },
  alerts: {
    title: "Alerts",
    description: "Server outages, power failures, shortages and fluid warnings.",
    native: true,
    size: 3,
    fields: {
      severity: select("Severity", { all: "All active alerts", critical: "Critical only" }),
      limit,
    },
  },
  power: {
    title: "Power",
    description: "Generation, consumption, grid load, battery reserves and history.",
    size: 9,
    fields: {
      circuit: { label: "Circuit", value: "" },
      hours: number("History hours (0 hides graph)", 2, 0, 48),
      show_switches: toggle("Show power switches", false),
      show_controls: controls,
    },
  },
  production: {
    title: "Production",
    description: "Compare production, consumption and efficiency by item.",
    size: 7,
    fields: {
      filter: select("Initial filter", {
        all: "All tracked items",
        short: "Shortfalls",
        sustained: "Sustained shortfalls",
        anomaly: "Production anomalies",
        gap: "Below maximum demand",
        extra: "Surplus",
      }),
      sort: select("Sort by", {
        net: "Lowest net rate",
        coverage: "Lowest demand coverage",
        made: "Highest production",
        efficiency: "Lowest efficiency",
        name: "Item name",
      }),
      show_search: toggle("Show search and filters"),
      show_comparison: toggle("Compare output with the previous five polls"),
      limit,
    },
  },
  resources: {
    title: "Resources",
    description:
      "An illustrated catalog grouped by production steps, with live rates and recipe details.",
    size: 12,
    fields: {
      filter: select("Initial activity", {
        all: "All items",
        active: "In use",
        short: "Shortfalls",
        gap: "Below maximum demand",
        extra: "Surplus",
        idle: "Idle",
      }),
      sort: select("Order within each level", {
        name: "Name",
        made: "Highest output",
        net: "Lowest net",
        coverage: "Lowest demand coverage",
        efficiency: "Lowest efficiency",
      }),
      icons: images,
    },
  },
  storage: {
    title: "Storage",
    description: "Find stored items, free slots, Depot limits and draining fluid buffers.",
    size: 9,
    fields: {
      source: select("Initial inventory", storageSources),
      filter: select("Initial filter", {
        all: "All",
        falling: "Depleting",
        low: "Low fill",
        full: "Full",
      }),
      low_threshold: number("Low fill threshold (%)", 20, 1, 99),
      icons: images,
    },
  },
  factory: {
    title: "Factory",
    description: "Building activity, recipes, productivity and optional standby controls.",
    size: 7,
    fields: {
      category: select("Building type", categories),
      show_machines: toggle("Show individual machines when enabled"),
      show_controls: controls,
      limit,
    },
  },
  fluids: {
    title: "Fluids",
    description: "Pipe load, fluid levels, rated demand and tank warnings.",
    size: 6,
    fields: {
      problems_only: toggle("Only show networks with a flow problem", false),
      limit,
    },
  },
  map: {
    title: "Map",
    description: "Explore the world with live layers, pins, search and zoom.",
    size: 10,
    fields: {
      height: number("Map height (px)", 420, 240, 1200),
      default_zoom: number("Initial zoom", 1, 1, 256, 0.25),
      animate_flow_direction: toggle("Animate flow direction", false),
      continuous_belt_pipe: toggle("Continuous Belt/Pipe", false),
      show_search: toggle("Show map search"),
      show_layer_controls: toggle("Show layer controls"),
      show_controls: controls,
      layers: { label: "Initial layers", value: defaultLayers.map((l) => l.toLowerCase()) },
    },
  },
  planner: {
    title: "Planner",
    description: "Plan target rates, recipes, machine counts and resource needs.",
    size: 7,
    fields: {
      item: { label: "Initial item name or class", value: "", placeholder: "First craftable item" },
      rate: number("Target per minute", 60, 0.001, 1000000, "any"),
      objective: select("Optimize for", { inputs: "Fewest raw units", power: "Lowest estimated MW" }),
      miner: number("Miner tier", 1, 1, 3),
      surplus: toggle("Reuse current surplus", false),
    },
  },
};

const coordinate = (label) => number(label, 0, -2000000, 2000000);
Object.assign(cards, {
  "production-target": {
    title: "Production Target",
    description: "Output against a per-minute goal for one tracked item.",
    size: 2,
    unit: cards.item.unit,
    fields: {
      item: cards.item.fields.item,
      target_rate: number("Target per minute", 60, 0.001, 1e9, "any"),
      icons: images,
    },
  },
  bottleneck: {
    title: "Bottleneck",
    description: "The largest current shortfall among tracked items.",
    size: 2,
    unit: { sources: ["getProdStats"] },
    fields: { sustained_only: toggle("Only sustained shortfalls", false), icons: images },
  },
  trend: {
    title: "Trend",
    description: "Recorded history for one numeric reading.",
    native: true,
    size: 2,
    unit: cards.metric.unit,
    fields: {
      metric: select("Reading", {
        averageTickRate: "Tick rate",
        numConnectedPlayers: "Players",
        techTier: "Tech tier",
        totalGameDuration: "Save play time",
        days: "Day",
        producing: "Producing machines",
        idle: "Idle machines",
        factory_efficiency: "Factory efficiency",
        entity: "Other numeric sensor",
      }),
      entity: { ...cards.metric.fields.entity, label: "Numeric sensor" },
      compare_previous: toggle("Compare average with the previous period", false),
    },
  },
  "mini-map": {
    title: "Mini Map",
    description: "A fixed area or a live player on a compact map.",
    size: 4,
    unit: { sources: [] },
    fields: {
      player: { label: "Follow player", value: "", placeholder: "Leave blank for fixed coordinates" },
      center_x: { ...coordinate("Center X (cm)"), value: 50302 },
      center_y: coordinate("Center Y (cm)"),
      default_zoom: number("Zoom", 16, 1, 256, 0.25),
      height: number("Map height (px)", 180, 96, 800),
      layers: { label: "Map layers", value: ["players", "markers"] },
      animate_flow_direction: toggle("Animate flow direction", false),
      continuous_belt_pipe: toggle("Continuous Belt/Pipe", true),
    },
  },
  player: {
    title: "Player",
    description: "Player presence, world coordinates and altitude.",
    size: 2,
    unit: { sources: [] },
    fields: {
      player: { label: "Player", value: "" },
      metric: select("Reading", { online: "Online status", altitude: "Altitude (m)" }),
    },
  },
  "production-line": {
    title: "Production Line",
    description: "Machines and per-product output for one recipe.",
    size: 2,
    unit: { sources: ["getFactory"] },
    fields: {
      recipe: { label: "Recipe", value: "" },
      product: { label: "Output item", value: "" },
      metric: select("Reading", {
        rate: "Output per minute",
        running: "Producing machines",
        standby: "Standby machines",
      }),
      show_controls: controls,
    },
  },
  "alert-counter": {
    title: "Alert Counter",
    description: "Count active problems and open their details.",
    size: 2,
    native: true,
    unit: { sources: ["getPower", "getProdStats", "getPipes", "getFactory", "getGenerators"] },
    fields: {
      severity: select("Severity", {
        all: "All alerts",
        critical: "Critical only",
        warning: "Warnings only",
      }),
    },
  },
  "storage-depletion": {
    title: "Storage Depletion",
    description: "Estimated time to empty for one item or the earliest depletion.",
    size: 2,
    unit: { sources: [] },
    fields: {
      source: select("Inventory", { stock: "Stock", depot: "Dimensional Depot", buffers: "Buffers" }),
      target: cards.stock.fields.target,
      icons: images,
    },
  },
});

const optionalNumber = (label) => ({ ...number(label, null, -1e12, 1e12, "any"), optional: true });
const background = {
  background: select("Background", {
    inherit: "Use theme",
    custom: "Custom color",
    transparent: "Transparent",
  }),
  background_color: { label: "Background color", value: "#18252e", color: true },
};
function unitFields(kind) {
  const mini = kind === "mini-map";
  const actions = { default: "Card default" };
  if (
    !["stock", "storage-depletion", "player", "mini-map", "alert-counter", "production-line"].includes(
      kind,
    )
  )
    actions["more-info"] = "More information";
  if (["machine", "production-line"].includes(kind)) actions.toggle = "Confirm standby or start";
  const tap = {
    tap_action: select("Tap action", {
      ...actions,
      navigate: "Navigate",
      map: "Open map",
      none: "No action",
    }),
    navigation_path: { label: "Dashboard path", value: "", placeholder: "/lovelace/factory" },
  };
  if (mini) return { ...background, show_details: toggle("Show map status", false), ...tap };
  return {
    display: {
      ...select("Display style", {
        tile: "Tile",
        statistic: "Statistic",
        gauge: "Gauge",
        progress: "Progress bar",
        sparkline: "Sparkline",
      }),
      value: kind === "trend" ? "sparkline" : kind === "production-target" ? "progress" : "tile",
    },
    orientation: select("Orientation", { horizontal: "Horizontal", vertical: "Vertical" }),
    show_icon: toggle("Show icon"),
    icon_position: select("Icon position", {
      left: "Left",
      top: "Top",
      right: "Right",
      hidden: "Hidden",
    }),
    show_name: toggle("Show name"),
    show_details: toggle("Show details"),
    ...background,
    min: optionalNumber("Scale minimum"),
    max: optionalNumber("Scale maximum"),
    hours: number("Trend hours", 2, 1, 48),
    threshold_direction: select("Threshold direction", { above: "At or above", below: "At or below" }),
    warning: optionalNumber("Warning threshold"),
    critical: optionalNumber("Critical threshold"),
    warning_color: { label: "Warning color", value: "#e29424", color: true },
    critical_color: { label: "Critical color", value: "#d94343", color: true },
    ...tap,
  };
}
function fields(kind) {
  const definition = cards[kind];
  return {
    title: {
      label: "Title",
      value: "",
      placeholder: definition?.unit ? "Automatic" : definition?.title || "Operations",
    },
    entry: { label: "Server", value: "" },
    ...appearance,
    ...definition?.fields,
    ...(definition?.unit ? unitFields(kind) : definition ? { layout, ...background } : background),
  };
}

export function cardConfig(kind, config) {
  const result = { ...config };
  if (kind === "trend" && config.entity && config.metric == null) result.metric = "entity";
  for (const [key, spec] of Object.entries(fields(kind))) {
    let value = result[key] ?? spec.value;
    if (key === "layers") {
      if (!Array.isArray(value)) throw Error("Choose a list of map layers.");
      value = [...new Set(value.map((l) => String(l).toLowerCase()))];
      const known = layerNames.map((l) => l.toLowerCase());
      const unknown = value.find((l) => !known.includes(l));
      if (unknown !== undefined) throw Error("Unknown map layer " + unknown);
    } else {
      if (["circuit", "network", "target", "machine"].includes(key) && typeof value === "number")
        value = String(value);
      if (
        spec.optional ? value != null && typeof value !== "number" : typeof value !== typeof spec.value
      )
        throw Error("Invalid value for " + spec.label);
      if (spec.color && !/^#[0-9a-f]{6}$/i.test(value)) throw Error("Enter a six-digit hex color.");
      if (spec.options && !Object.hasOwn(spec.options, value))
        throw Error("Unknown choice for " + spec.label);
      if (
        typeof value === "number" &&
        (!Number.isFinite(value) ||
          value < spec.min ||
          value > spec.max ||
          (spec.step !== "any" && !Number.isInteger((value - spec.min) / spec.step)))
      )
        throw Error(
          spec.label + " must be between " + spec.min + " and " + spec.max + " in valid increments.",
        );
    }
    result[key] = value;
  }
  if (result.navigation_path && !/^\/(?!\/)[^\\\s]*$/.test(result.navigation_path))
    throw Error("Use a local dashboard path starting with a single slash.");
  if (result.min != null && result.max != null && result.min >= result.max)
    throw Error("Scale maximum must exceed minimum.");
  if (
    kind === "storage" &&
    !Object.hasOwn(storageFilters(result.source, result.low_threshold), result.filter)
  )
    throw Error("Choose a filter that applies to the selected inventory.");
  return result;
}

export const serverLabel = (s) =>
  s.attributes.friendly_name?.replace(/ Server reachable$/, "") || s.attributes.sf_entry;

const editorStyle = `
:host{display:block;color:var(--primary-text-color);font:inherit}
*{box-sizing:border-box}
form{display:grid;gap:16px;padding:8px 0}
label,fieldset{display:grid;gap:6px;min-width:0}
legend,label>span{font-size:13px;color:var(--secondary-text-color)}
input,select,fieldset{font:inherit;color:inherit;border:1px solid var(--divider-color,#89949e);border-radius:8px;min-width:0;padding:11px;background:var(--card-background-color,transparent)}
input:focus-visible,select:focus-visible{outline:2px solid var(--primary-color,#03a9f4)}
input[type=checkbox]{width:18px;height:18px;accent-color:var(--primary-color);padding:0;margin:0}
input[type=color]{width:100%;height:42px;padding:5px}
.check{display:flex;gap:10px;align-items:center;cursor:pointer;min-height:32px}
fieldset{margin:0;grid-template-columns:repeat(auto-fit,minmax(115px,1fr))}
`;

// A plain custom editor works on HA versions predating getConfigForm.
class CardEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }
  setConfig(config) {
    this.config = { ...config };
    this.render();
  }
  set hass(value) {
    this._hass = value;
    this.render();
  }
  changed(key, value) {
    const config = { ...this.config, [key]: value };
    if (value === "" || value == null) delete config[key];
    if (key === "entry" && this.config.entry !== value) {
      const target = cards[this.kind]?.unit?.target;
      if (target) delete config[target];
      delete config.circuit;
      delete config.entity;
      delete config.target;
      delete config.player;
      delete config.recipe;
      delete config.product;
    }
    if (key === "recipe") delete config.product;
    if (key === "tap_action" && value !== "navigate") delete config.navigation_path;
    if (key === "source") delete config.target;
    if (key === "source" && !Object.hasOwn(storageFilters(value, config.low_threshold), config.filter))
      delete config.filter;
    this.config = config;
    this.render();
    this.dispatchEvent(
      new CustomEvent("config-changed", {
        detail: { config },
        bubbles: true,
        composed: true,
      }),
    );
  }
  remoteChoices(id, save, values, choices, action) {
    const key = JSON.stringify([this._hass?.user?.id, id, save]);
    if (key !== this.stockKey) {
      this.stockKey = key;
      this.inventory = null;
      if (id && save && this._hass?.callWS) {
        readSnapshot(this._hass, id, save, action)
          .then((result) => {
            if (key !== this.stockKey) return;
            this.inventory = result;
            this.render();
          })
          .catch(() => {}); // Manual name/ID entry remains available.
      }
    }
    if (action === "players" || action === "lines") {
      if (!Array.isArray(this.inventory) || !this.inventory.length) return;
      const list = (rows) => rows.map((r) => [String(r.id || r.name), r.name]);
      if (action === "players")
        choices.player = [
          ["", this.kind === "mini-map" ? "Fixed coordinates" : "Automatic · online first"],
          ...list(this.inventory),
        ];
      else {
        choices.recipe = [["", "First recipe"], ...list(this.inventory)];
        const recipe = values.recipe
          ? this.inventory.find((r) => r.id === values.recipe)
          : this.inventory[0];
        if (recipe?.products.length) choices.product = [["", "First output"], ...list(recipe.products)];
      }
      return;
    }
    const rows = this.inventory?.[values.source];
    if (!rows?.length) return;
    const buildings = ["containers", "buffers"].includes(values.source);
    const options = rows
      .map((r) => [r.id, buildings ? r.name + " · " + r.id.split("_").at(-1) : r.name])
      .sort((a, b) => a[1].localeCompare(b[1], undefined, { numeric: true }));
    choices.target = [
      ["", this.kind === "storage-depletion" ? "Earliest depletion" : "Automatic · first available"],
      ...options,
    ];
  }
  render() {
    if (!this.config) return;
    const values = cardConfig(this.kind, this.config);
    const states = Object.values(this._hass?.states || {});
    const servers = states.filter((s) => s.attributes.sf_metric === "online");
    const choices = {
      entry: [["", "Automatic"], ...servers.map((s) => [s.attributes.sf_entry, serverLabel(s)])],
      circuit: [["", "All circuits"]],
    };
    if (this.kind === "storage")
      choices.filter = Object.entries(storageFilters(values.source, values.low_threshold));
    const unit = cards[this.kind]?.unit;
    const id = values.entry || chooseServer(states, servers, this.kind, values)?.attributes.sf_entry;
    const save = states.find(({ attributes: a }) => a.sf_entry === id && a.sf_metric === "world")
      ?.attributes.active_save;
    const active = states.filter(
      ({ attributes: a }) => id && a.sf_entry === id && (!a.sf_save || a.sf_save === save),
    );
    const action = {
      stock: "storage",
      "storage-depletion": "storage",
      "production-line": "lines",
      player: "players",
      "mini-map": "players",
    }[this.kind];
    if (action) this.remoteChoices(id, save, values, choices, action);
    if (this.kind === "power" || unit?.target) {
      const { target, anchor, sources } = unit || cards.circuit.unit;
      const options = active
        .filter(({ attributes: a }) => sources.includes(a.sf_source) && a.sf_metric === anchor)
        .map(({ attributes: a }) => [String(a.sf_id), a.sf_label])
        .sort((a, b) => String(a[1]).localeCompare(String(b[1]), undefined, { numeric: true }));
      choices[target] = [["", unit ? "Automatic · first available" : "All circuits"], ...options];
    }
    if (["metric", "trend"].includes(this.kind) && values.metric === "entity")
      choices.entity = [
        ["", "Select entity"],
        ...(this.kind === "trend"
          ? active.concat(states.filter((s) => !s.attributes.sf_entry && !s.attributes.sf_save))
          : active
        )
          .filter(
            (s) =>
              s.attributes.sf_source !== "map" &&
              (this.kind !== "trend" ||
                (s.entity_id.startsWith("sensor.") &&
                  (Number.isFinite(Number(s.state)) || s.attributes.unit_of_measurement))),
          )
          .map((s) => [s.entity_id, s.attributes.friendly_name || s.entity_id]),
      ];
    const fingerprint = JSON.stringify([choices, values]);
    if (this.last === fingerprint) return;
    this.last = fingerprint;
    const form = el("form", { onsubmit: (e) => e.preventDefault() });
    const check = (text, checked, change) =>
      el(
        "label",
        { class: "check" },
        el("input", { type: "checkbox", checked, onchange: (e) => change(e.target.checked) }),
        text,
      );
    for (const [key, spec] of Object.entries(fields(this.kind))) {
      if (key === "accent_color" && values.theme !== "custom") continue;
      if (key === "background_color" && values.background !== "custom") continue;
      if (
        (key === "warning_color" && values.warning == null) ||
        (key === "critical_color" && values.critical == null)
      )
        continue;
      if (key === "icon_position" && !values.show_icon) continue;
      if (["min", "max"].includes(key) && !["gauge", "progress"].includes(values.display)) continue;
      if (["hours", "compare_previous"].includes(key) && unit && values.display !== "sparkline")
        continue;
      if (key === "navigation_path" && values.tap_action !== "navigate") continue;
      if (key === "product" && values.metric !== "rate") continue;
      if (["center_x", "center_y"].includes(key) && values.player) continue;
      if (key === "entity" && values.metric !== "entity") continue;
      const value = values[key];
      const update = (v) => this.changed(key, v);
      if (key === "layers") {
        form.append(
          el(
            "fieldset",
            {},
            el("legend", {}, spec.label),
            layerNames.map((name) => {
              const layer = name.toLowerCase();
              return check(name, value.includes(layer), (on) =>
                update(on ? [...value, layer] : value.filter((l) => l !== layer)),
              );
            }),
          ),
        );
      } else if (typeof value === "boolean") {
        form.append(check(spec.label, value, update));
      } else if (choices[key] || spec.options) {
        const items = choices[key] || Object.entries(spec.options);
        if (!items.some(([id]) => id === value)) {
          const named =
            ["item", "machine", "network", "target", "circuit", "player", "product"].includes(key) &&
            items.find(([, name]) => name.toLowerCase() === String(value).toLowerCase());
          if (named) named[0] = value;
          else items.push([value, value + " (unavailable)"]);
        }
        form.append(
          field(
            spec.label,
            el(
              "select",
              { "aria-label": spec.label, onchange: (e) => update(e.target.value) },
              items.map(([id, text]) => option(id, text, id === value)),
            ),
          ),
        );
      } else {
        const numeric = typeof value === "number" || spec.optional;
        form.append(
          field(
            spec.label,
            el("input", {
              "aria-label": spec.label,
              type: spec.color ? "color" : numeric ? "number" : "text",
              value,
              placeholder: spec.placeholder,
              min: spec.min,
              max: spec.max,
              step: spec.step,
              onchange: ({ target }) => {
                if (!target.reportValidity()) return;
                update(
                  numeric
                    ? target.value === ""
                      ? spec.value
                      : target.valueAsNumber
                    : target.value.trim(),
                );
              },
            }),
          ),
        );
      }
    }
    this.shadowRoot.replaceChildren(el("style", {}, editorStyle), form);
  }
}

export function chooseServer(states, servers, kind, config) {
  if (["metric", "trend"].includes(kind) && config.metric === "entity" && config.entity) {
    const owner = states.find((s) => s.entity_id === config.entity)?.attributes.sf_entry;
    if (owner) return servers.find((s) => s.attributes.sf_entry === owner);
  }
  const preferWorld = ["metric", "trend"].includes(kind)
    ? metricSource(config.metric) !== "server"
    : cards[kind] && !cards[kind].native;
  if (preferWorld) {
    const loaded = new Set(
      states
        .filter((s) => s.attributes.sf_metric === "world" && s.attributes.active_save)
        .map((s) => s.attributes.sf_entry),
    );
    const available = servers.find((s) => loaded.has(s.attributes.sf_entry));
    if (available) return available;
  }
  return servers[0];
}

export function cardEditor(kind) {
  const editor = document.createElement("satisfactory-card-editor");
  editor.kind = kind;
  return editor;
}

export function registerCards(Base, selection = null) {
  const editor = "satisfactory-card-editor";
  if (!customElements.get(editor)) customElements.define(editor, CardEditor);
  const picker = (window.customCards ||= []);
  const visible = selection == null ? null : new Set(selection.split(","));
  // Keep every custom element defined so existing cards and manual YAML still work.
  const owned = new Set(Object.keys(cards).map((kind) => "satisfactory-" + kind));
  for (let i = picker.length - 1; i >= 0; i--) if (owned.has(picker[i].type)) picker.splice(i, 1);
  for (const [kind, definition] of Object.entries(cards)) {
    const type = "satisfactory-" + kind;
    if (!customElements.get(type)) {
      customElements.define(
        type,
        class extends Base {
          static kind = kind;
          static getConfigElement() {
            return cardEditor(kind);
          }
          static getStubConfig() {
            return {};
          }
          getGridOptions() {
            if (definition.unit) return { columns: 6, rows: "auto", min_columns: 3, min_rows: 1 };
            if (this.config?.layout === "compact") return { columns: 6, rows: "auto", min_columns: 3 };
            return { columns: 12, rows: "auto", min_columns: 6 };
          }
          getCardSize() {
            return definition.size;
          }
        },
      );
    }
    if (!visible || visible.has(kind))
      picker.push({
        type,
        name: "Satisfactory • " + definition.title,
        description: definition.description + (definition.native ? "" : " Requires FRM."),
        preview: !!definition.native,
        documentationURL: "https://github.com/fuzzylogic7236/hass-satisfactory#standalone-cards",
      });
  }
}
