import { el, field, option, note, box, button, fmt, table, svg } from "./ui.js";
import { sharedPlans } from "./shared.js";

function diagram(book, plan) {
  const labels = book.names;
  const steps = [
    ...plan.inputs.map((r) => ({
      name: labels[r.item],
      outputs: { [r.item]: r.rate },
      inputs: {},
      count: r.count,
      machine: r.machine,
    })),
    ...Object.entries(plan.reuse).map(([k, v]) => ({
      name: labels[k],
      outputs: { [k]: v },
      inputs: {},
      machine: "Surplus",
      count: 1,
    })),
    ...plan.steps,
  ];
  const producers = new Map();
  for (const s of steps)
    for (const k in s.outputs) {
      if (!producers.has(k)) producers.set(k, []);
      producers.get(k).push(s);
    }
  const links = [];
  function place(s, path = new Set()) {
    if (path.has(s)) return 0;
    if (s.col != null) return s.col;
    path.add(s);
    let col = 0;
    for (const k in s.inputs)
      for (const p of producers.get(k) || []) {
        if (p === s) continue;
        col = Math.max(col, 1 + place(p, path));
        links.push([p, s, k]);
      }
    path.delete(s);
    return (s.col = col);
  }
  const lanes = [];
  for (const s of steps) {
    const col = place(s);
    s.x = 12 + col * 266;
    s.y = 18 + 96 * (lanes[col] || 0);
    lanes[col] = (lanes[col] || 0) + 1;
  }
  const drawing = svg("svg", {
    width: Math.max(lanes.length, 1) * 266,
    height: Math.max(1, ...lanes) * 96 + 20,
    role: "img",
    "aria-label": "Recipe dependencies, inputs on the left",
  });
  for (const [a, b, k] of links) {
    const path = svg("path", {
      d:
        "M" +
        (a.x + 200) +
        " " +
        (a.y + 31) +
        " C " +
        (a.x + 240) +
        " " +
        (a.y + 31) +
        " " +
        (b.x - 40) +
        " " +
        (b.y + 31) +
        " " +
        b.x +
        " " +
        (b.y + 31),
      fill: "none",
      stroke: "var(--sub)",
      "stroke-width": 1.6,
    });
    path.append(svg("title", {}, labels[k]));
    drawing.append(path);
  }
  for (const s of steps) {
    const block = svg("g", { transform: "translate(" + s.x + "," + s.y + ")" });
    block.append(
      svg("title", {}, s.name),
      svg("rect", {
        width: 200,
        height: 62,
        rx: 6,
        fill: "var(--panel)",
        stroke: s.id ? "var(--sub)" : "var(--live)",
      }),
      svg(
        "text",
        { x: 12, y: 23, fill: "var(--ink)", "font-size": 13 },
        s.name.length > 25 ? s.name.slice(0, 23) + "…" : s.name,
      ),
      svg(
        "text",
        { x: 12, y: 45, fill: "var(--sub)", "font-size": 11 },
        (s.count ? s.count + " × " : "") + s.machine,
      ),
    );
    drawing.append(block);
  }
  return box("trace", drawing);
}

function renderPlan(ctx, book, plan) {
  const label = (k) => book.names[k] || k;
  const best = (metric) =>
    ctx.groups
      .filter((g) => g.source === "getPower" && Number.isFinite(Number(g[metric]?.state)))
      .reduce((max, g) => Math.max(max, Number(g[metric].state)), -Infinity);
  const spare = best("headroom"),
    peak = best("peak_headroom");
  const stat = (s, v) => box("", box("sub", s), box("value", v));
  const list = (name, dict) =>
    Object.keys(dict).length
      ? box(
          "",
          el("h2", {}, name),
          table(
            ["Material", "Per minute"],
            Object.entries(dict).map(([k, v]) => [label(k), fmt(v, 3)]),
          ),
        )
      : null;
  const transport = (k, v) => {
    const liquid =
      /liquid|gas|water|aluminasolution|acid|nitrogen|fuel_c|oilresidue/i.test(k) &&
      !/packaged/i.test(k);
    const tiers = liquid ? [300, 600] : [60, 120, 270, 480, 780, 1200];
    const qty = Math.max(1, Math.ceil((v - 1e-6) / tiers.at(-1)));
    return (
      (qty > 1 ? qty + " × " : "") +
      (liquid ? "Pipe" : "Belt") +
      " Mk." +
      (tiers.findIndex((t) => t * qty >= v - 1e-6) + 1)
    );
  };
  return box(
    "",
    box(
      "stats",
      stat(
        "Machines",
        plan.steps.reduce((v, s) => v + s.count, 0),
      ),
      stat("Estimated load", fmt(plan.mw) + " MW"),
      stat("Most spare on one circuit", Number.isFinite(spare) ? fmt(spare) + " MW" : "—"),
      stat("Most spare at peak demand", Number.isFinite(peak) ? fmt(peak) + " MW" : "—"),
    ),
    Number.isFinite(spare) && spare < plan.mw
      ? box("warn", "This estimate exceeds the spare capacity of every individual circuit.")
      : Number.isFinite(peak) && peak < plan.mw
        ? box("warn", "No reported circuit has enough spare capacity for this plan at maximum demand.")
        : null,
    el("h2", {}, "Recipe flow"),
    diagram(book, plan),
    table(
      ["Recipe", "Building", "Count", "Clock %", "Est. MW"],
      plan.steps.map((s) => [
        s.name + (s.unlocked ? "" : " · Locked"),
        s.machine,
        s.count,
        fmt(s.clock, 2),
        fmt(s.mw),
      ]),
    ),
    el("h2", {}, "New inputs"),
    table(
      ["Material", "Per minute", "Source", "Needed", "Free nodes"],
      plan.inputs.map((i) => [
        label(i.item),
        fmt(i.rate, 3),
        i.machine,
        i.count || "—",
        i.free == null ? "—" : el("span", { class: i.free < i.count ? "bad" : "" }, i.free),
      ]),
    ),
    box("grid", list("Surplus reused", plan.reuse), list("Excess output", plan.excess)),
    el("h2", {}, "Transport estimates"),
    table(
      ["Material", "Aggregate per minute", "Suggested tier"],
      Object.entries(plan.demand).map(([k, v]) => [label(k), fmt(v, 2), transport(k, v)]),
    ),
    note(
      "Nominal power scales linearly with clock. Variable loads, pumps and logistics may need more. Transport tiers assume one shared route per material. No changes are sent to the game.",
    ),
  );
}

export function planner(ctx, pane) {
  const config = ctx.config;
  const key = "sf:plans:" + ctx.card.hass.user?.id + ":" + ctx.entry + ":" + ctx.save;
  const saved = JSON.parse(localStorage.getItem(key) || "[]");
  let stopped = false,
    revision = 0;
  const out = box("");
  pane.append(note("Reading recipes and resource nodes…"));
  async function start() {
    const book = await ctx.ws("recipes");
    if (stopped) return;
    const targets = [...new Set(book.recipes.flatMap((r) => Object.keys(r.outputs)))].sort((a, b) =>
      book.names[a].localeCompare(book.names[b]),
    );
    if (!targets.length) {
      pane.replaceChildren(note("No craftable items returned by FRM."));
      return;
    }
    const requested = config.item?.trim().toLowerCase();
    const selected = targets.find(
      (k) => k.toLowerCase() === requested || book.names[k].toLowerCase() === requested,
    );
    const target = el(
      "select",
      {},
      targets.map((k) => option(k, book.names[k], k === selected)),
    );
    const rate = el("input", {
      type: "number",
      min: 0.001,
      max: 1000000,
      value: config.rate ?? 60,
      step: "any",
      required: true,
    });
    const objective = el(
      "select",
      {},
      option("inputs", "Fewest raw units"),
      option("power", "Lowest estimated MW", config.objective === "power"),
    );
    const miner = el(
      "select",
      {},
      [1, 2, 3].map((i) => option(i, "Mk." + i, i === config.miner)),
    );
    const purity = el(
      "select",
      {},
      ["Impure", "Normal", "Pure"].map((v) => option(v, v, v === "Normal")),
    );
    const locked = el("input", { type: "checkbox" }),
      surplus = el("input", { type: "checkbox", checked: !!config.surplus });
    const check = (input, label) => el("label", { class: "check" }, input, label);
    const disabled = new Set();
    const choices = box("layers");
    const filter = el("input", { type: "search", placeholder: "Find a recipe", oninput: drawChoices });
    function drawChoices() {
      const q = filter.value.toLowerCase();
      choices.replaceChildren(
        ...book.recipes
          .filter((r) => r.name.toLowerCase().includes(q))
          .map((r) =>
            check(
              el("input", {
                type: "checkbox",
                checked: !disabled.has(r.id),
                onchange: (e) => {
                  if (e.target.checked) disabled.delete(r.id);
                  else disabled.add(r.id);
                },
              }),
              r.name + (r.unlocked ? "" : " · Locked"),
            ),
          ),
      );
    }
    const settings = () => ({
      item: target.value,
      rate: Number(rate.value),
      objective: objective.value,
      miner: Number(miner.value),
      purity: purity.value,
      locked: locked.checked,
      surplus: surplus.checked,
      exclude: [...disabled],
    });
    async function run() {
      if (!rate.reportValidity()) return;
      const current = ++revision;
      out.replaceChildren(note("Balancing inputs and byproducts…"));
      try {
        const plan = await ctx.ws("solve", { settings: settings() });
        if (!stopped && current === revision) out.replaceChildren(renderPlan(ctx, book, plan));
      } catch (err) {
        if (current === revision) out.replaceChildren(box("warn", err.message || "Plan unavailable."));
      }
    }
    const savedList = box("tools");
    function loadInputs(s) {
      target.value = s.item;
      rate.value = s.rate;
      objective.value = s.objective;
      miner.value = s.miner;
      purity.value = s.purity;
      locked.checked = s.locked;
      surplus.checked = s.surplus;
      disabled.clear();
      for (const k of s.exclude || []) disabled.add(k);
      drawChoices();
      run();
    }
    function showSaved() {
      savedList.replaceChildren(
        ...saved.map((p, i) =>
          box(
            "row",
            button(p.name, () => loadInputs(p.settings)),
            button("×", () => {
              if (confirm("Remove saved plan " + p.name + "?")) {
                saved.splice(i, 1);
                persist();
              }
            }),
          ),
        ),
      );
    }
    function persist() {
      localStorage.setItem(key, JSON.stringify(saved));
      showSaved();
    }
    const save = button("Save inputs", () => {
      const name = prompt(
        "Name this plan",
        book.names[target.value] + " · " + rate.value + "/min",
      )?.trim();
      if (!name) return;
      saved.push({ name, settings: settings() });
      persist();
    });
    const edit = el("details", {}, el("summary", {}, "Choose allowed recipes"), filter, choices);
    edit.ontoggle = () => {
      if (edit.open) drawChoices();
    };
    showSaved();
    pane.replaceChildren(
      ctx.card.kind ? "" : el("h2", {}, "Production planner"),
      requested && !selected ? note("The configured item is unavailable. Choose another target.") : "",
      savedList,
      ctx.options.shared_records ? sharedPlans(ctx, saved, loadInputs, settings) : "",
      box(
        "tools",
        field("Target", target),
        field("Per minute", rate),
        field("Optimize for", objective),
        field("Miner", miner),
        field("Purity", purity),
      ),
      box("layers", check(locked, "Include locked recipes"), check(surplus, "Reuse current surplus")),
      edit,
      box("tools", button("Calculate", run, "primary"), save),
      note(
        "Inputs are saved in this browser for this world. Calculations use the current recipe catalog.",
      ),
      out,
    );
  }
  start().catch((err) => pane.replaceChildren(note(err.message || "Recipe data unavailable.")));
  return () => {
    stopped = true;
    revision++;
  };
}
