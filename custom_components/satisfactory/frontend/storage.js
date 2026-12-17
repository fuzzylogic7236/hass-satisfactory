import { box, button, el, fmt, note, option } from "./ui.js";
import { gridCss, icons, pair, watchSnapshot } from "./resources.js";
import { storageFilters, storageSources } from "./cards.js";
import { findUnit } from "./units.js";
import { unitTile } from "./tile.js";

const css = `
.storage{--tile:188px}
.storage .sources{display:flex;flex-wrap:wrap;gap:5px;margin-top:16px}
.storage .sources button{flex:auto;padding:7px 10px;font-size:13px;font-weight:550}
.storage .sources [aria-pressed=true]{background:color-mix(in srgb,var(--accent) 15%,transparent);color:var(--ink);border-color:var(--accent)}
.storage .tile.low{border-bottom-color:var(--orange)}
.storage .tile .sub,.storage .pair{overflow-wrap:anywhere}
.storage .tile .output small{margin-left:4px}
.storage .summary{min-height:20px;margin:10px 0}
.storage .summary:empty{display:none}
.storage dialog{max-height:80vh}
.storage .location{margin:6px 0 10px}
.storage .tools select{flex:0 1 auto}
@container(max-width:455px){.storage{--tile:145px}.storage .tools{gap:6px}.storage .sources button{flex:1 1 40%}}
`;

const percent = (r) => (r.capacity > 0 && r.amount != null ? (r.amount * 100) / r.capacity : null);
const eta = (minutes) =>
  minutes < 1
    ? "<1 min"
    : minutes < 60
      ? Math.ceil(minutes) + " min"
      : minutes < 1440
        ? fmt(minutes / 60) + " h"
        : fmt(minutes / 1440) + " d";
const label = (r) => r.name + " · " + r.id.split("_").at(-1);
const place = (r) =>
  r.location
    ? box("location sub", "XYZ · " + r.location.map((n) => fmt(n, 0)).join(" / ") + " cm")
    : null;

export function storage(ctx, pane) {
  const depletion = ctx.card.kind === "storage-depletion";
  const single = ctx.card.kind === "stock" || depletion;
  const images = icons(ctx);
  const low = ctx.config.low_threshold ?? 20;
  let source = ctx.config.source || "stock",
    data,
    selected;
  const grid = box("catalog tier"),
    summary = box("summary sub"),
    status = note("Reading storage…");
  const dialog = el("dialog", {
    "aria-label": "Inventory details",
    onclose: () => {
      selected = null;
    },
  });
  const search = el("input", {
    type: "search",
    "aria-label": "Search inventory",
    placeholder: "Find an item or building",
    oninput: filter,
  });
  const scope = el("select", { "aria-label": "Inventory filter", onchange: filter });
  const tabs = box(
    "sources",
    Object.entries(storageSources).map(([id, title]) => {
      const b = button(title, () => switchTo(id, "all"));
      b.dataset.source = id;
      return b;
    }),
  );
  pane.append(el("style", {}, gridCss, css));
  if (single) pane.append(status, grid, box("resources storage", dialog));
  else
    pane.append(
      box("resources storage", tabs, box("tools", search, scope), summary, status, grid, dialog),
    );

  function switchTo(id, initial) {
    source = id;
    for (const tab of tabs.children)
      tab.setAttribute("aria-pressed", String(tab.dataset.source === id));
    const choices = storageFilters(source, low);
    scope.replaceChildren(
      ...Object.entries(choices).map(([key, title]) => option(key, title, key === initial)),
    );
    search.value = "";
    filter();
  }
  function filter() {
    grid.scrollTop = 0;
    draw();
  }
  function heading(row) {
    const name = source === "containers" ? label(row) : row.name;
    const product =
      source === "containers"
        ? row.items[0]
        : source === "buffers"
          ? { id: row.fluid, name: row.name, transport: "fluid" }
          : row;
    return box("product", images.create(product || { id: "", name: "Container" }), name);
  }
  function open(row) {
    selected = row.id;
    const fluid = source === "buffers";
    const unit = fluid ? " m³" : source === "containers" ? " slots" : " items";
    const content = [
      box(
        "between",
        heading(row),
        button("Close", () => dialog.close()),
      ),
      pair(source === "containers" ? "Occupied" : "Stored", fmt(row.amount, 2) + unit),
    ];
    if (source !== "stock")
      content.push(
        pair("Capacity", fmt(row.capacity, 2) + unit),
        pair(
          "Remaining space",
          row.capacity != null && row.amount != null
            ? fmt(Math.max(0, row.capacity - row.amount), 2) + unit
            : "—",
        ),
      );
    if (row.stack > 0) content.push(pair("Stack size", fmt(row.stack)));
    if (fluid)
      content.push(
        pair("Inflow · m³/min", fmt(row.inflow, 2)),
        pair("Outflow · m³/min", fmt(row.outflow, 2)),
        pair("Flow limit · m³/min", fmt(row.flow_limit, 2)),
        el("h3", {}, row.building + " · " + row.id.split("_").at(-1)),
      );
    content.push(place(row));
    if (source !== "containers") {
      if (row.rate != null) content.push(pair("Observed change / min", fmt(row.rate, 2) + unit));
      if (row.smoothed_rate != null)
        content.push(
          pair(
            "Forecast rate / min",
            fmt(row.smoothed_rate, 2) +
              unit +
              " · " +
              row.rate_samples +
              (row.rate_samples === 1 ? " interval" : " intervals"),
          ),
        );
      if (row.minutes > 0) content.push(pair("Estimated empty in", eta(row.minutes), "warn"));
      content.push(
        note(
          data.paused
            ? "Estimates are suspended while the game is paused or the session is unavailable."
            : row.rate == null
              ? "Waiting for consecutive readings of this inventory."
              : "Forecasts smooth consecutive declines. Transfers and manual withdrawals affect the estimate.",
        ),
      );
    }
    if (source === "stock") {
      content.push(el("h3", {}, "Stored in"));
      for (const container of data.containers) {
        const item = container.items.find((i) => i.id === row.id);
        if (item) content.push(pair(label(container), fmt(item.amount)), place(container));
      }
    }
    if (source === "containers") {
      content.push(el("h3", {}, "Contents"));
      for (const item of row.items) content.push(pair(item.name, fmt(item.amount)));
      if (!row.items.length) content.push(note("Empty container"));
    }
    dialog.replaceChildren(...content.filter(Boolean));
    if (!dialog.open) dialog.showModal();
  }
  function tile(row) {
    const pct = percent(row);
    const lowFill = pct != null && pct <= low;
    const b = button("", () => open(row), "tile" + (lowFill ? " low" : ""));
    b.dataset.id = row.id;
    const isBox = source === "containers";
    b.append(
      heading(row),
      box(
        "output",
        fmt(row.amount, 2),
        el("small", {}, source === "buffers" ? "m³" : isBox ? "slots used" : "items"),
      ),
    );
    if (source === "stock") b.append(pair("Containers", fmt(row.locations)));
    else {
      b.append(
        pair(
          "Capacity",
          fmt(row.capacity, 2) + (pct == null ? "" : " · " + fmt(pct) + "%"),
          lowFill ? "warn" : "",
        ),
      );
      if (pct != null)
        b.append(
          box(
            "meter",
            el("div", {
              class: lowFill ? "warn" : "",
              style: { width: Math.min(100, Math.max(0, pct)) + "%" },
            }),
          ),
        );
    }
    if (isBox)
      b.append(pair("Free slots", pct == null ? "—" : fmt(Math.max(0, row.capacity - row.amount))));
    if (source === "buffers") b.append(box("sub", label({ name: row.building, id: row.id })));
    if (!isBox && row.rate != null)
      b.append(
        pair(
          "Change/min",
          (row.rate > 0 ? "+" : "") + fmt(row.rate, 2),
          row.rate < 0 ? "warn" : row.rate > 0 ? "good" : "",
        ),
      );
    if (row.minutes > 0) b.append(pair("Empty in", "≈ " + eta(row.minutes), "warn"));
    return b;
  }
  function draw() {
    if (!data) return;
    const rows = data[source];
    const missing = data.unavailable.includes(source === "stock" ? "containers" : source);
    if (single) {
      const row =
        depletion && !ctx.config.target
          ? rows.filter((r) => r.minutes > 0).sort((a, b) => a.minutes - b.minutes)[0]
          : findUnit(rows, ctx.config.target);
      images.reset();
      const focus = grid.contains(pane.getRootNode().activeElement);
      grid.replaceChildren();
      status.hidden = !!row;
      if (!row) {
        dialog.close();
        status.textContent = missing
          ? storageSources[source] + " unavailable."
          : ctx.config.target
            ? ctx.config.target + " · No unique match in this save."
            : depletion && rows.length
              ? data.paused
                ? "Game paused"
                : rows.some((r) => r.rate != null)
                  ? "No declining inventory"
                  : "Waiting for a second reading"
              : "This inventory is empty.";
        return;
      }
      const fluid = source === "buffers",
        container = source === "containers";
      const pct = percent(row);
      const icon = container
        ? "package-variant-closed"
        : ctx.config.show_icon
          ? images.create(fluid ? { id: row.fluid, name: row.name, transport: "fluid" } : row)
          : null;
      const detail =
        row.minutes > 0
          ? "Empty in ≈ " + eta(row.minutes)
          : pct != null
            ? fmt(pct) +
              "% · " +
              (container
                ? fmt(Math.max(0, row.capacity - row.amount)) + " free"
                : fmt(row.capacity) + " max")
            : source === "stock"
              ? fmt(row.locations) + " container" + (row.locations === 1 ? "" : "s")
              : storageSources[source];
      const b = unitTile(ctx, {
        label: container || fluid ? label(row) : source === "depot" ? "Depot · " + row.name : row.name,
        value: fmt(row.amount, 2),
        unit: fluid ? "m³" : container ? "slots" : "items",
        icon,
        detail,
        level: pct,
        numeric: row.amount,
        maximum: row.capacity,
        point: row.location,
        tone: row.minutes > 0 || (pct != null && pct <= low) ? "warn" : "",
        ...(depletion
          ? {
              numeric: row.minutes,
              level: null,
              maximum: null,
              unit: "",
              value: data.paused
                ? "Paused"
                : row.minutes > 0
                  ? "≈ " + eta(row.minutes)
                  : row.amount === 0
                    ? "Empty"
                    : row.rate == null
                      ? "Waiting"
                      : "Stable",
              detail:
                fmt(row.amount, 2) +
                (fluid ? " m³" : " items") +
                (row.rate == null
                  ? ""
                  : " · " +
                    fmt(row.smoothed_rate ?? row.rate, 2) +
                    "/min" +
                    (row.rate_samples > 1 ? " avg" : "")),
              tone: row.minutes > 0 ? "warn" : "",
              series: row.id,
            }
          : {}),
        onclick: () => open(row),
      });
      grid.append(b);
      if (focus) b.focus({ preventScroll: true });
      if (dialog.open) {
        if (row.id === selected) open(row);
        else dialog.close();
      }
      return;
    }
    const query = search.value.trim().toLowerCase();
    const visible = rows
      .filter((r) => {
        const match = [r.name, r.id, r.building, r.fluid, ...(r.items || []).map((i) => i.name)]
          .join(" ")
          .toLowerCase()
          .includes(query);
        if (!match) return false;
        if (scope.value === "falling") return r.rate < 0;
        if (scope.value === "low") return percent(r) != null && percent(r) <= low;
        if (scope.value === "full") return percent(r) >= 100;
        return true;
      })
      .sort(
        (a, b) =>
          (a.minutes ?? Infinity) - (b.minutes ?? Infinity) ||
          a.name.localeCompare(b.name) ||
          a.id.localeCompare(b.id),
      );
    const depleting = rows.filter((r) => r.minutes > 0).length;
    summary.textContent = missing
      ? ""
      : visible.length +
        " of " +
        rows.length +
        " shown" +
        (source === "containers"
          ? " · Slot occupancy"
          : data.paused
            ? " · Paused"
            : depleting
              ? " · " + depleting + " depleting · Earliest first"
              : rows.length && !rows.some((r) => r.rate != null)
                ? " · Waiting for a second reading"
                : "");
    status.textContent = missing
      ? storageSources[source] + " unavailable. Retrying automatically."
      : !rows.length
        ? "This inventory is empty."
        : !visible.length
          ? "No matches for these filters."
          : "";
    status.hidden = !status.textContent;
    const focused = grid.contains(pane.getRootNode().activeElement)
      ? pane.getRootNode().activeElement.dataset.id
      : null;
    const y = grid.scrollTop;
    images.reset();
    grid.replaceChildren(...visible.map(tile));
    grid.scrollTop = y;
    if (focused)
      [...grid.children].find((b) => b.dataset.id === focused)?.focus({ preventScroll: true });
    if (dialog.open) {
      const current = rows.find((r) => r.id === selected);
      if (current) open(current);
      else dialog.close();
    }
  }
  switchTo(source, ctx.config.filter || "all");
  return watchSnapshot(
    ctx,
    pane,
    "storage",
    dialog,
    images,
    (snapshot) => {
      data = snapshot;
      draw();
    },
    (error) => {
      data = null;
      images.reset();
      grid.replaceChildren();
      dialog.close();
      summary.textContent = "";
      status.hidden = false;
      status.textContent = error.message || "Storage unavailable. Retrying…";
    },
  );
}
