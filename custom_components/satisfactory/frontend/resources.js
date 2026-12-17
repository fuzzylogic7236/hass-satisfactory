import { box, button, el, fmt, note, option } from "./ui.js";

export const gridCss = `
.resources{--tile:158px}
.resources .tools{margin:14px 0 8px}
.resources .tools input{min-width:100px;flex:1 1 160px}
.resources .tools select{max-width:100%}
.resources .catalog{overflow:auto;max-height:min(80vh,1050px);scrollbar-width:thin;scrollbar-color:var(--sub) transparent}
.resources .tier{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,var(--tile)),1fr));gap:10px}
.resources h2{margin:0;padding:14px 0 9px;font-size:15px;color:var(--ink);position:sticky;background:var(--surface);top:0;z-index:1}
.resources h2 small{margin-left:8px;font-weight:400}
.resources .tile{display:grid;gap:8px;background:var(--field);padding:12px;text-align:left;min-width:0;border-color:var(--line);align-content:start}
.resources .tile:hover{border-color:var(--sub);background:var(--hover)}
.resources .tile.loss{border-bottom:2px solid var(--red)}
.resources .product{display:flex;align-items:center;gap:8px;min-height:48px;overflow-wrap:anywhere;font-weight:600;line-height:1.25}
.resources .icon{display:grid;place-items:center;width:44px;height:44px;flex:none}
.resources .icon>*{width:100%;height:100%;object-fit:contain}
.resources .output{font-size:21px;font-weight:600;line-height:1.2;letter-spacing:-.02em;overflow-wrap:anywhere}
.resources .output small{font-size:12px;font-weight:400}
.resources .pair{display:flex;justify-content:space-between;align-items:baseline;gap:4px;flex-wrap:wrap;font-size:13px}
.resources .meter{min-width:0;height:4px}
.resources dialog{background:var(--panel);color:var(--ink);border:1px solid var(--line);border-radius:12px;padding:20px;width:min(430px,92vw);overflow-wrap:anywhere}
.resources dialog::backdrop{background:#050b11b8}
.resources dialog .pair{padding:8px 0;border-bottom:1px solid var(--line);font-size:14px}
.resources dialog .product{font-size:18px;flex:1}
.resources dialog h3{margin:18px 0 6px}
.resources .summary{font-size:13px;margin:8px 0}
.resources .summary b{color:var(--ink)}
@container(max-width:395px){.resources{--tile:135px}.resources .tile{padding:9px}.resources .icon{width:36px;height:36px}.resources .product{font-size:13px}}
`;

// Small original material symbols also work on dedicated hosts without FRM icons.
const symbols = [
  [
    /water|liquid|fluid|gas|oil|acid|fuel|solution|nitrogen|^pipe /,
    "#59c8ff",
    [
      "M24 3Q9 22 9 30a15 15 0 0 0 30 0Q39 22 24 3",
      "M24 3v42a15 15 0 0 0 15-15Q39 22 24 3",
      "M14 31q-1-5 6-13l-2 10q0 6 4 10-7 0-8-7",
    ],
  ],
  [
    /ingot|bar_c/,
    "#f0aa68",
    ["M4 26 28 12 40 17 44 28 20 42 3 35Z", "M20 42 18 31 40 17 44 28Z", "M4 26 28 12 40 17 18 31Z"],
  ],
  [
    /plate|sheet|beam|frame/,
    "#91b3ce",
    [
      "M3 16 27 4 45 13 45 19 21 31 3 22Z M3 27 21 36 45 24 45 30 21 43 3 34Z",
      "M21 25 45 13 45 19 21 31Z M21 36 45 24 45 30 21 43Z",
      "M3 16 27 4 45 13 21 25Z",
    ],
  ],
  [
    /ore|coal|sulfur|stone|quartz|limestone|bauxite|sam_c/,
    "#c99f7b",
    [
      "M3 31 10 14 24 5 39 13 45 32 32 41 13 40Z",
      "M3 31 17 28 29 16 39 13 45 32 32 41 13 40 17 28Z",
      "M10 14 24 5 39 13 29 16 17 28Z",
    ],
  ],
  [
    /wire|cable/,
    "#ffa062",
    [
      "M8 13H40V36A16 7 0 0 1 8 36Z",
      "M8 18A16 7 0 0 0 40 18V21A16 7 0 0 1 8 21Z M8 26A16 7 0 0 0 40 26V29A16 7 0 0 1 8 29Z M8 34A16 7 0 0 0 40 34V37A16 7 0 0 1 8 37Z",
      "M8 13A16 7 0 1 1 40 13A16 7 0 1 1 8 13M18 13A6 3 0 1 0 30 13A6 3 0 1 0 18 13",
    ],
  ],
  [
    /tube|rod|pipe|screw/,
    "#ffa062",
    [
      "M4 30 9 37 18 38 42 20 40 12 34 9 28 9 5 26Z",
      "M9 37 15 34 40 12 42 20 18 38Z",
      "M5 26 28 9 34 9 12 28Z",
    ],
  ],
  [
    /circuit|computer|connector|processor|control|oscillator/,
    "#54cfa7",
    ["M5 8H43V40H5Z", "M14 15H34V34H14Z", "M19 19H29V29H19Z M9 12H13V16H9Z M36 30H40V36H36Z"],
  ],
  [
    /rotor|stator|motor|bearing|gear/,
    "#baa8ff",
    [
      "M20 2H28L30 8 38 7 42 13 39 19 46 22V29L39 31 40 38 33 43 28 39 24 46 17 44 16 37 8 37 4 29 9 24 3 18 7 10 15 12Z",
      "M24 10A14 14 0 1 1 23.9 10",
      "M24 18A6 6 0 1 1 23.9 18",
    ],
  ],
  [
    /.*/,
    "#9eb4c7",
    ["M4 14 24 4 44 14V35L24 45 4 35Z", "M24 24 44 14V35L24 45Z", "M4 14 24 4 44 14 24 24Z"],
  ],
];

const materials = [
  [/caterium|oregold|goldingot/, "#f4c450"],
  [/coal|oil/, "#727988"],
  [/copper/, "#e98a5e"],
  [/steel/, "#829db2"],
  [/iron/, "#b9c8d7"],
  [/sulfur/, "#f9de54"],
  [/limestone/, "#e2cdae"],
  [/quartz/, "#efa5bb"],
  [/bauxite/, "#d07660"],
  [/uranium/, "#b8ec66"],
  [/fuel/, "#efab46"],
];
function symbol(row) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 48 48");
  const text = [row.transport, row.id, row.name].join(" ").toLowerCase();
  const [, base, paths] = symbols.find(([pattern]) => pattern.test(text));
  const color = materials.find(([pattern]) => pattern.test(text))?.[1] || base;
  paths.forEach((d, i) => {
    const path = document.createElementNS(svg.namespaceURI, "path");
    path.setAttribute("d", d);
    path.setAttribute("fill", [color, "#061629", "#ffffff"][i]);
    path.setAttribute("opacity", [1, 0.36, 0.37][i]);
    svg.append(path);
  });
  return svg;
}

// Only request visible icons. Cache the result for this card and save, including
// misses, so changing a filter never floods a server without generated PNGs.
export function icons(ctx) {
  const source = ctx.config.icons || "frm";
  const cache = new Map(),
    queue = [],
    abort = new AbortController();
  let busy = 0;
  function drain() {
    while (queue.length && busy < 4 && !abort.signal.aborted) {
      const node = queue.shift();
      if (!node.isConnected) continue;
      const id = node.dataset.item;
      if (!cache.has(id)) {
        busy++;
        const path =
          source === "local"
            ? "/local/satisfactory-icons/" + id + ".png"
            : "/api/satisfactory/" + encodeURIComponent(ctx.entry) + "/icons/" + id;
        cache.set(
          id,
          ctx.card.hass
            .fetchWithAuth(path, { signal: abort.signal })
            .then(async (response) => {
              if (response.status !== 200) return null;
              const blob = await response.blob();
              if (abort.signal.aborted || !blob.size || blob.type !== "image/png") return null;
              return URL.createObjectURL(blob);
            })
            .catch(() => null)
            .finally(() => {
              busy--;
              drain();
            }),
        );
      }
      cache.get(id).then((url) => {
        if (!url || abort.signal.aborted || !node.isConnected) return;
        const image = el("img", { alt: "", onload: () => node.replaceChildren(image) });
        image.src = url;
      });
    }
  }
  const observer = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries)
      if (isIntersecting) {
        observer.unobserve(target);
        queue.push(target);
      }
    drain();
  });
  return {
    create(row) {
      const icon = el("span", { class: "icon", "aria-hidden": "true" }, symbol(row));
      if (source !== "symbols" && /^[a-z0-9_]{1,192}$/i.test(row.id)) {
        icon.dataset.item = row.id;
        observer.observe(icon);
      }
      return icon;
    },
    reset() {
      observer.disconnect();
      queue.length = 0;
    },
    dispose() {
      observer.disconnect();
      queue.length = 0;
      abort.abort();
      for (const promise of cache.values())
        promise.then((url) => {
          if (url) URL.revokeObjectURL(url);
        });
    },
  };
}

const levelLabel = (level) =>
  level == null ? "Unclassified" : level === 0 ? "Level 0 · Raw inputs" : "Level " + level;
const signed = (n) => (n == null ? "—" : (n > 0 ? "+" : "") + fmt(n, 2));
const balance = (n) => (n < 0 ? "bad" : n > 0 ? "good" : "sub");
const active = (row) => row.made > 0 || row.used > 0;
export const pair = (name, value, cls = "") =>
  box("pair", el("small", {}, name), el("span", { class: cls }, value));

export function resources(ctx, pane) {
  const images = icons(ctx);
  const config = ctx.config;
  const total = box("summary sub"),
    grid = box("catalog"),
    status = note("Reading the resource catalog…");
  const details = el("dialog", { "aria-label": "Resource details" });
  let selected = null,
    rows = [];
  const search = el("input", {
    type: "search",
    "aria-label": "Search resources",
    placeholder: "Find a resource",
    oninput: filter,
  });
  const picker = (label, values, value) =>
    el(
      "select",
      { "aria-label": label, onchange: filter },
      Object.entries(values).map(([id, name]) => option(id, name, id === value)),
    );
  const level = picker("Make level", { all: "All levels" }, "all");
  const scope = picker(
    "Resource activity",
    {
      all: "All items",
      active: "In use",
      short: "Shortfalls",
      gap: "Below maximum demand",
      extra: "Surplus",
      idle: "Idle",
    },
    config.filter || "all",
  );
  const sort = picker(
    "Order within each level",
    {
      name: "Name",
      made: "Highest output",
      net: "Lowest net",
      coverage: "Lowest demand coverage",
      efficiency: "Lowest efficiency",
    },
    config.sort || "name",
  );
  const tools = box("tools", search, level, scope, sort);
  pane.append(el("style", {}, gridCss), box("resources", tools, total, status, grid, details));
  details.addEventListener("close", () => {
    if (!details.open) selected = null;
  });
  function open(row) {
    selected = row.id;
    const recipe = row.recipe;
    details.replaceChildren(
      box(
        "between",
        box("product", images.create(row), row.name),
        button("Close", () => details.close()),
      ),
      note(levelLabel(row.level) + (row.transport ? " · " + row.transport : "")),
      pair("Produced / min", fmt(row.made, 2)),
      pair("Consumed / min", fmt(row.used, 2)),
      pair("Net / min", signed(row.net), balance(row.net)),
      pair("Production capacity / min", fmt(row.capacity, 2)),
      pair("Maximum demand / min", fmt(row.demand, 2)),
      pair("Demand coverage", row.coverage == null ? "—" : fmt(row.coverage) + "%"),
      pair("Potential shortfall / min", fmt(row.gap, 2), row.gap > 0 ? "warn" : ""),
      pair("Efficiency", row.efficiency == null ? "—" : fmt(row.efficiency) + "%"),
      ...(recipe
        ? [
            el("h3", {}, "Example route · " + recipe.machine),
            box("", recipe.name + " · " + fmt(recipe.output, 2) + "/min per machine"),
            note("Inputs · " + recipe.inputs.join(", ")),
          ]
        : []),
    );
    if (!details.open) details.showModal();
  }
  function tile(row) {
    const bar = el("div", { style: { width: Math.min(100, Math.max(0, row.efficiency || 0)) + "%" } });
    const b = button("", () => open(row), "tile" + (row.net < 0 ? " loss" : ""));
    b.append(
      box("product", images.create(row), row.name),
      box("output", fmt(row.made, 2), " ", el("small", {}, "out/min")),
      pair("Used/min", fmt(row.used, 2)),
      pair("Net/min", signed(row.net), balance(row.net)),
      pair("Coverage", row.coverage == null ? "—" : fmt(row.coverage) + "%", row.gap > 0 ? "warn" : ""),
      pair("Efficiency", row.efficiency == null ? "—" : fmt(row.efficiency) + "%"),
      box("meter", bar),
    );
    return b;
  }
  function filter() {
    grid.scrollTop = 0;
    draw();
  }
  function draw() {
    const query = search.value.trim().toLowerCase(),
      key = sort.value;
    const match = {
      all: () => true,
      active,
      short: (r) => r.net < 0,
      gap: (r) => r.gap > 0,
      extra: (r) => r.net > 0,
      idle: (r) => r.made === 0 && r.used === 0,
    }[scope.value];
    const shown = rows.filter(
      (r) =>
        (level.value === "all" || String(r.level) === level.value) &&
        match(r) &&
        (r.name + " " + r.id).toLowerCase().includes(query),
    );
    shown.sort((a, b) => {
      const depth = (a.level ?? Infinity) - (b.level ?? Infinity);
      if (depth) return depth;
      if (key !== "name") {
        const diff =
          (a[key] == null) - (b[key] == null) || (a[key] - b[key]) * (key === "made" ? -1 : 1);
        if (diff) return diff;
      }
      return a.name.localeCompare(b.name);
    });
    total.textContent =
      shown.length +
      " of " +
      rows.length +
      " items · " +
      rows.filter(active).length +
      " in use · " +
      rows.filter((r) => r.net < 0).length +
      " shortfalls";
    images.reset();
    const groups = new Map();
    for (const r of shown) {
      if (!groups.has(r.level)) groups.set(r.level, []);
      groups.get(r.level).push(r);
    }
    const y = grid.scrollTop;
    const focus = grid.contains(pane.getRootNode().activeElement)
      ? pane.getRootNode().activeElement.dataset.id
      : null;
    const children = [];
    for (const [depth, items] of groups) {
      const cells = items.map((r) => {
        const b = tile(r);
        b.dataset.id = r.id;
        return b;
      });
      children.push(
        el("h2", {}, levelLabel(depth), el("small", {}, String(items.length))),
        box("tier", cells),
      );
    }
    grid.replaceChildren(...children);
    if (!shown.length)
      grid.append(
        note(rows.length ? "No resources match these filters." : "No resources reported yet."),
      );
    grid.scrollTop = y;
    if (focus)
      [...grid.querySelectorAll("button")]
        .find((b) => b.dataset.id === focus)
        ?.focus({ preventScroll: true });
    if (selected && details.open) {
      const current = rows.find((r) => r.id === selected);
      if (current) open(current);
      else details.close();
    }
  }
  return watchSnapshot(
    ctx,
    pane,
    "resources",
    details,
    images,
    (data) => {
      rows = data.items;
      const selectedLevel = level.value;
      const depths = [...new Set(rows.map((r) => r.level))].sort(
        (a, b) => (a ?? Infinity) - (b ?? Infinity),
      );
      level.replaceChildren(
        option("all", "All levels"),
        ...depths.map((d) => option(String(d), levelLabel(d), String(d) === selectedLevel)),
      );
      status.textContent = !data.has_production
        ? "Production readings unavailable. Rates will refresh automatically."
        : !data.has_recipes
          ? "Recipe data unavailable. Some items have no level."
          : "";
      status.hidden = !status.textContent;
      draw();
    },
    (error) => {
      status.hidden = false;
      status.textContent = error.message || "Resource data unavailable. Retrying…";
      rows = [];
      draw();
    },
  );
}

// Share simultaneous read-only tile requests within one connection and save.
const pendingReads = new WeakMap();
export function readSnapshot(hass, entry, save, action = "storage", layer) {
  const connection = hass.connection || hass;
  if (!pendingReads.has(connection)) pendingReads.set(connection, new Map());
  const requests = pendingReads.get(connection);
  if (action === "players") layer = "Players";
  const request = layer ? { action: "layer", layer } : { action };
  const key = JSON.stringify([hass.user?.id, entry, save, request.action, request.layer]);
  if (!requests.has(key))
    requests.set(
      key,
      hass
        .callWS({ type: "satisfactory/dashboard", entry, save, ...request })
        .finally(() => requests.delete(key)),
    );
  return requests.get(key);
}

// Visible cards share the same refresh cadence and release all icon URLs on teardown.
export function watchSnapshot(ctx, pane, action, details, images, update, failed) {
  let stopped = false,
    pending = false,
    visible = false,
    due = 0;
  async function refresh() {
    if (stopped || pending || !visible || document.hidden || Date.now() < due) return;
    pending = true;
    try {
      const data = await readSnapshot(ctx.card.hass, ctx.entry, ctx.save, action);
      if (stopped) return;
      update(data);
      due =
        Date.now() +
        1000 *
          (action === "players" ? ctx.options.map_interval || 5 : ctx.options.factory_interval || 60);
    } catch (error) {
      if (stopped) return;
      failed(error);
      due = Date.now() + 15000;
    } finally {
      pending = false;
    }
  }
  const observer = new IntersectionObserver(([state]) => {
    visible = state.isIntersecting;
    refresh();
  });
  observer.observe(pane);
  const timer = setInterval(refresh, action === "players" ? 1000 : 3000);
  document.addEventListener("visibilitychange", refresh);
  return () => {
    stopped = true;
    observer.disconnect();
    clearInterval(timer);
    document.removeEventListener("visibilitychange", refresh);
    details?.close();
    images?.dispose();
  };
}
