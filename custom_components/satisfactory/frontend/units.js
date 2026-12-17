// Scope entity and remote tiles to one server and its active save.
import { box, el, fmt, note } from "./ui.js";
import { icons, watchSnapshot } from "./resources.js";
import { unitTile, dialog, openMap } from "./tile.js";

const live = (s) => s && !["unavailable", "unknown"].includes(s.state);
const num = (s) => (live(s) && Number.isFinite(Number(s.state)) ? Number(s.state) : null);
const on = (s) => s?.state === "on";
export function outputChange(g) {
  const change = g.made?.attributes.change_percent;
  if (!live(g.made) || !Number.isFinite(change)) return "—";
  return (change > 0 ? "+" : "") + fmt(change) + "%";
}
const percent = (n) => (n == null ? "—" : fmt(n) + "%");
const units = {
  BatteryPercent: "%",
  load: "%",
  fill: "%",
  tank: "%",
  efficiency: "%",
  coverage: "%",
  speed: "%",
  productivity: "%",
  headroom: "MW",
  peak_headroom: "MW",
  PowerConsumed: "MW",
  PowerProduction: "MW",
  PowerCapacity: "MW",
  BatteryDifferential: "MW",
  draw: "MW",
  output: "MW",
  net: "/min",
  made: "/min",
  used: "/min",
  flow: "m³/min",
  supply: "m³/min",
  demand: "m³/min",
};
const symbols = {
  numConnectedPlayers: "account-group",
  online: "server",
  averageTickRate: "pulse",
  techTier: "stairs-up",
  gamePhase: "rocket-launch-outline",
  activeSchematic: "file-document-outline",
  isGamePaused: "pause-circle-outline",
  isGameRunning: "play-circle-outline",
  days: "weather-sunny",
  since_death: "heart-pulse",
  clock: "clock-outline",
  totalGameDuration: "timer-outline",
  circuit: "flash",
  pipe: "pipe",
  machine: "cog-outline",
};
export function findUnit(rows, target) {
  if (!target) return rows[0];
  const match = rows.find((row) => String(row.id) === target);
  if (match) return match;
  const matches = rows.filter(
    (row) => (row.name || row.label || "").toLowerCase() === target.toLowerCase(),
  );
  return matches.length === 1 ? matches[0] : null;
}

export function metricSource(key) {
  return ["clock", "days", "since_death"].includes(key)
    ? "getSessionInfo"
    : [
          "producing",
          "idle",
          "starved",
          "blocked",
          "shards",
          "somersloops",
          "factory_efficiency",
        ].includes(key)
      ? "getFactory"
      : ["low_fuel", "nuclear", "generator_health"].includes(key)
        ? "getGenerators"
        : "server";
}

function metricGroup(groups, key) {
  const source = metricSource(key);
  return groups.find(
    (g) =>
      g.source === source && (!["getFactory", "getGenerators"].includes(source) || g.id === "summary"),
  );
}

export function renderUnit(ctx, pane, definition) {
  const { config, card, groups } = ctx;
  const kind = card.kind,
    key = config.metric,
    spec = definition.unit;
  if (["bottleneck", "production-target"].includes(kind)) return production(ctx, pane);
  const generic = ["metric", "trend"].includes(kind),
    custom = generic && key === "entity";
  const group = generic
    ? metricGroup(groups, key)
    : findUnit(
        groups
          .filter((g) => spec.sources.includes(g.source) && g[spec.anchor])
          .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true })),
        config[spec.target],
      );
  const state = custom
    ? ctx.states.find((s) => s.entity_id === config.entity)
    : group?.[
        {
          runtime: "BatteryTimeEmpty",
          reserve: "headroom",
          generator_health: "generator_warning",
          factory_efficiency: "productivity",
        }[key] || key
      ];
  if (!state) {
    const help = custom
      ? kind === "trend"
        ? "Choose a numeric sensor available to this card."
        : "Choose a Satisfactory entity available in this save."
      : generic && !ctx.save
        ? "This reading requires FRM and a loaded save."
        : kind === "machine" && !ctx.options.machines
          ? "Enable per-machine entities in Configure."
          : (config.title || config[spec.target] || definition.title) +
            " · Reading unavailable in this save.";
    pane.append(note(help));
    return;
  }
  const reading = definition.fields.metric.options[key];
  const raw = state.state;
  let label = generic
    ? custom
      ? state.attributes.friendly_name || state.entity_id
      : reading
    : group.label;
  let value = num(state) != null ? fmt(raw, 2) : raw;
  let unit = state.attributes.unit_of_measurement || units[key];
  let numeric = num(state),
    maximum,
    historyState;
  if (key === "numConnectedPlayers") maximum = num(group.playerLimit);
  if (unit === "MW") maximum = num(group.PowerCapacity);
  if (
    key === "runtime" ||
    key === "reserve" ||
    key === "generator_health" ||
    key === "factory_efficiency"
  ) {
    const total = Number(state.attributes.total),
      affected = Number(state.attributes.affected);
    const draining = num(group.BatteryDifferential) < 0 || on(group.draining);
    const stat =
      key === "generator_health"
        ? {
            label: reading,
            icon: "engine-outline",
            value: Number.isFinite(affected) ? fmt(affected) + " / " + fmt(total) : "Unknown",
            numeric: Number.isFinite(affected) ? affected : null,
            maximum: total,
            historyState: null,
            detail: "Generators with warnings",
            tone: affected > 0 ? "warn" : "good",
          }
        : key === "factory_efficiency"
          ? {
              label: reading,
              icon: "factory",
              value: fmt(numeric),
              unit: "%",
              numeric,
              level: numeric,
              detail: "Average productivity",
            }
          : key === "runtime"
            ? {
                label: group.label + " · Runtime",
                icon: "battery-clock-outline",
                value:
                  draining && numeric > 0
                    ? fmt(numeric / 60)
                    : num(group.BatteryCapacity) === 0
                      ? "No battery"
                      : draining
                        ? "Unknown"
                        : "Not draining",
                unit: draining && numeric > 0 ? "min" : "",
                numeric: draining && numeric > 0 ? numeric / 60 : null,
                historyScale: 1 / 60,
                detail: percent(num(group.BatteryPercent)) + " charged",
                tone: draining ? "warn" : "",
              }
            : {
                label: group.label + " · Reserve",
                icon: "flash",
                value: fmt(numeric),
                unit: "MW",
                numeric,
                maximum,
                detail: "At peak " + fmt(num(group.peak_headroom)) + " MW",
                tone: numeric < 0 ? "bad" : on(group.peak_risk) ? "warn" : "",
              };
    if (
      (!live(state) && key !== "runtime") ||
      (key === "runtime" &&
        num(group.BatteryCapacity) !== 0 &&
        !live(group.BatteryDifferential) &&
        !live(group.draining))
    )
      Object.assign(stat, { value: "Unavailable", numeric: null, level: null, tone: "", unit: null });
    pane.append(unitTile(ctx, { ...stat, state }));
    return;
  }
  let icon = symbols[key] || symbols[kind] || "factory";
  let detail = "",
    tone = "",
    level,
    images;
  if (kind === "trend" && live(state) && numeric == null) {
    pane.append(note("Choose a numeric reading for Trend."));
    return;
  }
  if (custom) {
    value = card.hass.formatEntityState?.(state) || value;
    if (card.hass.formatEntityState) unit = null;
    icon = "chart-line";
  } else if (generic) {
    if (key === "numConnectedPlayers" && live(group.playerLimit))
      value += " / " + group.playerLimit.state;
    if (key === "totalGameDuration" && num(state) != null) {
      value = Math.floor(num(state) / 3600) + " h " + Math.floor((num(state) % 3600) / 60) + " min";
      unit = null;
    }
    if (key === "gamePhase") value = raw.replace(/^Project Assembly /, "");
    if (key === "online") {
      value = on(state) ? "Online" : "Offline";
      tone = on(state) ? "good" : "bad";
    }
    if (key === "isGamePaused") value = on(state) ? "Paused" : "Unpaused";
    if (key === "isGameRunning") value = on(state) ? "Running" : "Stopped";
    if (["blocked", "starved", "low_fuel", "nuclear"].includes(key) && num(state) > 0)
      tone = key === "nuclear" ? "bad" : "warn";
    if (key === "averageTickRate") unit = "TPS";
    if (["online", "isGameRunning", "isGamePaused"].includes(key)) {
      numeric = live(state) ? Number(on(state)) : null;
      maximum = 1;
      historyState = null;
    }
    if (key === "numConnectedPlayers" && num(group.playerLimit) != null && num(state) != null)
      detail = fmt(Math.max(0, num(group.playerLimit) - num(state))) + " spaces free";
    else if (key === "averageTickRate" && live(group.isGamePaused))
      detail = on(group.isGamePaused) ? "Paused" : on(group.isGameRunning) ? "Running" : "";
    else if (key === "gamePhase" && live(group.activeSchematic)) detail = group.activeSchematic.state;
    else if (live(group.count)) detail = fmt(group.count.state) + " buildings";
    else if (live(group.activeSessionName)) detail = group.activeSessionName.state;
  } else if (kind === "circuit") {
    const battery = key.startsWith("Battery");
    if (battery) {
      icon = "battery-charging";
      const diff = num(group.BatteryDifferential);
      const eta = diff < 0 ? num(group.BatteryTimeEmpty) : num(group.BatteryTimeFull);
      detail =
        diff == null
          ? ""
          : diff === 0
            ? "Balanced"
            : eta > 0
              ? (diff < 0 ? "Empty" : "Full") + " in " + Math.ceil(eta / 60) + " min"
              : diff < 0
                ? "Discharging"
                : "Charging";
      if (diff < 0) tone = "warn";
    } else {
      detail =
        key === "load"
          ? fmt(num(group.PowerConsumed)) + " / " + fmt(num(group.PowerCapacity)) + " MW"
          : live(group.load)
            ? percent(num(group.load)) + " load"
            : "";
      if (on(group.overload) || on(group.fuse)) {
        tone = "bad";
        detail = on(group.fuse) ? "Fuse tripped" : "Overloaded";
      } else if (on(group.peak_risk)) {
        tone = "warn";
        detail = "Peak demand risk";
      }
    }
    label = group.label + " · " + reading;
  } else if (kind === "item") {
    if (config.show_icon) {
      images = icons(ctx);
      icon = images.create({ id: group.id, name: group.label });
    }
    label = group.label + " · " + reading;
    if (key === "net") {
      detail = "Made " + fmt(num(group.made)) + " · Used " + fmt(num(group.used));
      if (num(state) > 0) value = "+" + value;
      tone = num(state) < 0 ? "bad" : num(state) > 0 ? "good" : "";
    } else {
      detail = "Net " + fmt(num(group.net)) + "/min";
      if (key === "coverage" && state.attributes.potential_shortfall > 0) tone = "warn";
    }
    if (config.show_comparison) {
      const average = group.made?.attributes.previous_average;
      detail =
        live(group.made) && Number.isFinite(average)
          ? "Prior avg " +
            fmt(average, 2) +
            "/min" +
            (average > 0 && !on(group.production_anomaly) ? " (" + outputChange(group) + ")" : "")
          : "Waiting for five prior output readings";
    }
    if (on(group.production_anomaly)) {
      const { drop_percent, baseline_rate } = group.production_anomaly.attributes;
      detail = "Down " + fmt(drop_percent) + "% from " + fmt(baseline_rate, 2) + "/min · " + detail;
      if (tone !== "bad") tone = "warn";
    }
  } else if (kind === "machine") {
    const a = group.status.attributes;
    if (key !== "status") label += " · " + reading;
    detail = a.diagnostics?.[0] || (key === "status" ? a.recipe : group.status.state);
    if (a.diagnostics?.length || group.status.state === "No power") tone = "warn";
  } else {
    if (key !== "status") label += " · " + reading;
    detail = key === "status" ? percent(num(group.fill)) + " filled" : group.status.state;
    if (on(group.problem)) tone = "warn";
  }
  if (unit === "%" && num(state) != null) level = num(state);
  if (!live(state)) {
    value = raw === "unavailable" ? "Unavailable" : "Unknown";
    unit = null;
    tone = "";
    detail = "";
  }
  const position = group?.status?.attributes.location;
  const point = Array.isArray(position)
    ? position
    : position
      ? [position.x ?? position.X, position.y ?? position.Y]
      : null;
  const control = kind === "machine" ? group.run : null;
  pane.append(
    unitTile(ctx, {
      label,
      value,
      unit,
      detail,
      tone,
      icon,
      level,
      numeric,
      maximum,
      state,
      historyState,
      control,
      point: point?.every(Number.isFinite) ? point : null,
    }),
  );
  if (control && ctx.options.controls && config.tap_action !== "toggle") {
    const action = ctx.control(control);
    if (action) pane.append(box("unit-extra", "Machine", action));
  }
  return () => images?.dispose();
}

function production(ctx, pane) {
  const { card, config } = ctx;
  const target = card.kind === "production-target";
  const sustained = !target && config.sustained_only;
  const rows = ctx.groups.filter((g) => g.source === "getProdStats");
  const g = target
    ? findUnit(
        rows.filter((g) => g.made).sort((a, b) => a.label.localeCompare(b.label)),
        config.item,
      )
    : rows
        .filter((g) => num(g.net) != null && (!sustained || live(g.sustained_shortage)))
        .sort(
          (a, b) =>
            (sustained && Number(on(b.sustained_shortage)) - Number(on(a.sustained_shortage))) ||
            num(a.net) - num(b.net) ||
            a.label.localeCompare(b.label),
        )[0];
  const state = target ? g?.made : g?.net;
  if (num(state) == null) {
    pane.append(
      note(
        target
          ? "Select a tracked item with an output reading."
          : "Waiting for tracked material balances.",
      ),
    );
    return;
  }
  const amount = num(state);
  const healthy = !target && (amount >= 0 || (sustained && !on(g.sustained_shortage)));
  const images = config.show_icon && !healthy ? icons(ctx) : null;
  const numeric = target ? (100 * amount) / config.target_rate : healthy ? 0 : -amount;
  const opts = target
    ? {
        value: fmt(numeric) + "%",
        detail: fmt(amount, 2) + " / " + fmt(config.target_rate, 2) + " per min",
        level: numeric,
        tone: numeric >= 100 ? "good" : "",
        state,
        historyScale: 100 / config.target_rate,
      }
    : {
        value: healthy ? (sustained ? "Clear" : "Balanced") : fmt(amount, 2),
        unit: healthy ? "" : "/min",
        tone: healthy ? "good" : "bad",
        detail: healthy
          ? sustained
            ? "No sustained shortfalls"
            : "No tracked shortfalls"
          : on(g.sustained_shortage)
            ? "Short for " + fmt(g.sustained_shortage.attributes.shortfall_minutes) + " min"
            : "Made " + fmt(num(g.made)) + " · Used " + fmt(num(g.used)),
        state: healthy ? null : sustained ? g.sustained_shortage : state,
        historyState: null,
        series: sustained ? "sustained-deficit" : "worst-deficit",
        onclick: healthy
          ? () =>
              dialog(ctx, "Material balance", (body) => {
                body.append(
                  note(
                    sustained
                      ? "No tracked shortfalls have reached the configured duration."
                      : "No tracked items have a negative net rate.",
                  ),
                );
              })
          : null,
      };
  pane.append(
    unitTile(ctx, {
      ...opts,
      numeric,
      label: healthy ? "Bottleneck" : g.label + (target ? " · Target" : ""),
      icon: images?.create({ id: g.id, name: g.label }) || "check-circle-outline",
    }),
  );
  return () => images?.dispose();
}

function playerTile(ctx, rows) {
  const { config } = ctx;
  const row = config.player
    ? findUnit(rows, config.player)
    : rows.find((r) => r.Online === true) || rows[0];
  if (!row) return note(config.player ? "Selected player unavailable." : "No players reported.");
  const position = row.p;
  const present = row.Online === true ? "Online" : row.Online === false ? "Offline" : "Unknown";
  const altitude = config.metric === "altitude";
  const numeric = altitude
    ? position[2] / 100
    : typeof row.Online === "boolean"
      ? Number(row.Online)
      : null;
  return unitTile(ctx, {
    label: row.name,
    icon: "account",
    tone: row.Online === true ? "good" : "",
    point: position,
    value: altitude ? fmt(numeric) : present,
    numeric,
    maximum: altitude ? undefined : 1,
    unit: altitude ? "m" : "",
    detail:
      (altitude ? present + " · " : "") +
      "X " +
      fmt(position[0] / 100) +
      " · Y " +
      fmt(position[1] / 100) +
      (altitude ? "" : " · Z " + fmt(position[2] / 100)) +
      " m",
    onclick: () => openMap(ctx, position),
  });
}

function lineDetails(row) {
  return box(
    "",
    note(row.running + " producing · " + row.standby + " standby · " + row.total + " total"),
    row.products.map((item) =>
      box("between issue", item.name, fmt(item.rate, 2) + " / " + fmt(item.capacity, 2) + " per min"),
    ),
  );
}

function lineTile(ctx, rows) {
  const { config } = ctx;
  const row = findUnit(rows, config.recipe);
  if (ctx.lineInfo && row?.id !== ctx.lineInfo.id) ctx.card.closePopup?.();
  ctx.lineInfo?.body.replaceChildren(lineDetails(row));
  if (!row) return note("No matching recipe in the current factory.");
  const product = findUnit(row.products, config.product);
  const control = ctx.groups.find((g) => g.source === "getFactory" && g.id === "group:" + row.id)?.run;
  const output = config.metric === "rate";
  const numeric = output ? product?.rate : row[config.metric];
  const maximum = output ? product?.capacity : row.total;
  const view = box(
    "line-tile",
    unitTile(ctx, {
      label: row.name,
      icon: "factory",
      value: fmt(numeric, 2),
      numeric,
      maximum,
      unit: output ? "/min" : config.metric === "standby" ? "standby" : "producing",
      level: maximum > 0 && numeric != null ? (numeric * 100) / maximum : null,
      detail:
        output && !product
          ? "Output unavailable"
          : (output ? product.name + " · " : "") + row.running + "/" + row.total + " producing",
      control,
      onclick: () =>
        dialog(ctx, row.name, (body) => {
          ctx.lineInfo = { id: row.id, body };
          body.append(lineDetails(row));
          return () => {
            ctx.lineInfo = null;
          };
        }),
    }),
  );
  if (ctx.options.controls && config.tap_action !== "toggle") {
    const action = ctx.control(control);
    if (action) view.append(box("unit-extra", "Entire line", action));
  }
  return view;
}

export function remoteUnit(ctx, pane) {
  const player = ctx.card.kind === "player";
  let current;
  const draw = () => {
    if (!current) return;
    pane.replaceChildren(player ? playerTile(ctx, current) : lineTile(ctx, current));
  };
  if (!player) ctx.update = draw;
  pane.append(note("Loading…"));
  return watchSnapshot(
    ctx,
    pane,
    player ? "players" : "lines",
    null,
    null,
    (rows) => {
      current = rows;
      draw();
    },
    () => {
      current = null;
      if (ctx.lineInfo) ctx.card.closePopup?.();
      pane.replaceChildren(note(player ? "Player data unavailable." : "Factory readings unavailable."));
    },
  );
}
