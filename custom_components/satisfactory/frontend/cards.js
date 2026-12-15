// One configuration contract for the picker, YAML, and the visual editor.
import { el, option, field } from "./ui.js";
import { layerNames, defaultLayers } from "./map.js";

const toggle = (label, value = true) => ({ label, value });
const select = (label, options) => ({ label, options, value: Object.keys(options)[0] });
const number = (label, value, min, max, step = 1) => ({ label, value, min, max, step });
const limit = number("Maximum rows", 10, 1, 100);
const controls = toggle("Show game controls when a token is configured", false);
const categories = {
  all: "All buildings",
  getFactory: "Factories",
  getExtractor: "Extractors",
  getGenerators: "Generators",
};

export const cards = {
  server: {
    title: "Server",
    description: "Connection, players, tick rate, tier and optional world time.",
    native: true,
    size: 4,
    fields: {
      show_session: toggle("Show world time and day when available"),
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
        extra: "Surplus",
      }),
      sort: select("Sort by", {
        net: "Lowest net rate",
        made: "Highest production",
        efficiency: "Lowest efficiency",
        name: "Item name",
      }),
      show_search: toggle("Show search and filters"),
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
        extra: "Surplus",
        idle: "Idle",
      }),
      sort: select("Order within each level", {
        name: "Name",
        made: "Highest output",
        net: "Lowest net",
        efficiency: "Lowest efficiency",
      }),
      icons: select("Item images", {
        frm: "FRM server with fallback symbols",
        local: "Local PNGs with fallback symbols",
        symbols: "Built-in symbols only",
      }),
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

function fields(kind) {
  return {
    title: { label: "Title", value: "", placeholder: cards[kind].title },
    entry: { label: "Server", value: "" },
    ...cards[kind].fields,
  };
}

export function cardConfig(kind, config) {
  const result = { ...config };
  for (const [key, spec] of Object.entries(fields(kind))) {
    let value = config[key] ?? spec.value;
    if (key === "layers") {
      if (!Array.isArray(value)) throw Error("Choose a list of map layers.");
      value = [...new Set(value.map((l) => String(l).toLowerCase()))];
      const known = layerNames.map((l) => l.toLowerCase());
      const unknown = value.find((l) => !known.includes(l));
      if (unknown !== undefined) throw Error("Unknown map layer " + unknown);
    } else {
      if (key === "circuit" && typeof value === "number") value = String(value);
      if (typeof value !== typeof spec.value) throw Error("Invalid value for " + spec.label);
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
    if (value === "") delete config[key];
    if (key === "entry") delete config.circuit;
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
  render() {
    if (!this.config) return;
    const values = cardConfig(this.kind, this.config);
    const states = Object.values(this._hass?.states || {});
    const servers = states.filter((s) => s.attributes.sf_metric === "online");
    const choices = {
      entry: [["", "Automatic"], ...servers.map((s) => [s.attributes.sf_entry, serverLabel(s)])],
      circuit: [["", "All circuits"]],
    };
    if (this.kind === "power") {
      const id = values.entry || chooseServer(states, servers, true)?.attributes.sf_entry;
      for (const { attributes: a } of states)
        if (a.sf_entry === id && a.sf_source === "getPower" && a.sf_metric === "PowerCapacity")
          choices.circuit.push([a.sf_id, a.sf_label]);
    }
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
        if (!items.some(([id]) => id === value)) items.push([value, value + " (unavailable)"]);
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
        const numeric = typeof value === "number";
        form.append(
          field(
            spec.label,
            el("input", {
              "aria-label": spec.label,
              type: numeric ? "number" : "text",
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

export function chooseServer(states, servers, preferWorld) {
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

export function registerCards(Base) {
  const editor = "satisfactory-card-editor";
  if (!customElements.get(editor)) customElements.define(editor, CardEditor);
  const picker = (window.customCards ||= []);
  for (const [kind, definition] of Object.entries(cards)) {
    const type = "satisfactory-" + kind;
    if (!customElements.get(type)) {
      customElements.define(
        type,
        class extends Base {
          static kind = kind;
          static getConfigElement() {
            const element = document.createElement(editor);
            element.kind = kind;
            return element;
          }
          static getStubConfig() {
            return {};
          }
          getGridOptions() {
            return { columns: 12, rows: "auto", min_columns: 6 };
          }
          getCardSize() {
            return definition.size;
          }
        },
      );
    }
    if (!picker.some((entry) => entry.type === type))
      picker.push({
        type,
        name: "Satisfactory • " + definition.title,
        description: definition.description + (definition.native ? "" : " Requires FRM."),
        preview: kind === "server" || kind === "alerts",
        documentationURL: "https://github.com/fuzzylogic7236/hass-satisfactory#standalone-cards",
      });
  }
}
