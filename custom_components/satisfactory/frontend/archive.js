import { el, box, field, button, option, fmt, note, table, svg } from "./ui.js";

const stamp = (t) =>
  new Date(t * 1000).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const elapsed = (s) => Math.floor(s / 3600) + "h " + Math.floor((s % 3600) / 60) + "m";
const labels = {
  history: "All metrics",
  power_history: "Power",
  production_history: "Production",
  inventory_history: "Inventory",
  machine_history: "Machines",
  factory_comparison: "Factory areas",
  player_history: "Players",
  player_activity: "Heatmap",
  world_timeline: "Timeline",
};
function chart(data, root, hours) {
  const { rows, average, previous, forecast } = data;
  if (!rows.length) return root.append(note("No readings in this period."));
  const lo = Math.min(...rows.map((r) => r.low ?? r.value)),
    hi = Math.max(...rows.map((r) => r.high ?? r.value));
  const first = rows[0].t,
    last = rows.at(-1).t;
  const x = (t) => 12 + (876 * (t - first)) / Math.max(1, last - first);
  const y = (v) => (hi === lo ? 102 : 180 - (154 * (v - lo)) / (hi - lo));
  const graph = svg("svg", {
    viewBox: "0 0 900 208",
    role: "img",
    "aria-label": "Metric trend",
    style: "display:block;width:100%;color:var(--primary-color,#f49e42)",
  });
  for (let y of [26, 103, 180])
    graph.append(svg("path", { d: "M12 " + y + "h876", stroke: "currentColor", opacity: 0.16 }));
  graph.append(
    svg("path", {
      d: rows
        .map(
          (r, i) =>
            (!i || r.t - rows[i - 1].t > Math.max(hours * 7.5, r.resolution) * 2.5 ? "M" : "L") +
            x(r.t) +
            " " +
            y(r.value),
        )
        .join(" "),
      stroke: "currentColor",
      "stroke-width": 3,
      fill: "none",
    }),
  );
  const readout = box("sub", "Move across the chart to inspect a reading.");
  const dot = svg("circle", { cx: x(last), cy: y(rows.at(-1).value), r: 6, fill: "currentColor" });
  graph.append(dot);
  graph.onpointermove = (e) => {
    const rect = graph.getBoundingClientRect(),
      px = ((e.clientX - rect.left) * 900) / rect.width;
    const v = rows.reduce((a, b) => (Math.abs(x(a.t) - px) < Math.abs(x(b.t) - px) ? a : b));
    dot.setAttribute("cx", x(v.t));
    dot.setAttribute("cy", y(v.value));
    readout.textContent =
      stamp(v.t) + "  ·  " + fmt(v.value, 2) + "  ·  " + v.samples + " observations";
  };
  root.append(
    box(
      "between",
      el("h2", {}, fmt(average, 2) + " average"),
      box(
        "sub",
        "Previous period " + fmt(previous, 2) + "  ·  Range " + fmt(lo, 2) + " – " + fmt(hi, 2),
      ),
    ),
    graph,
    box("between", stamp(first), stamp(last)),
    readout,
  );
  if (forecast)
    root.append(
      note(
        forecast.status +
          (forecast.samples
            ? " · " +
              fmt(forecast.per_minute, 2) +
              "/min · " +
              (forecast.minutes_to_empty == null
                ? "No projected depletion"
                : elapsed(forecast.minutes_to_empty * 60) + " to empty")
            : ""),
      ),
    );
}

async function heat(ctx, root, d, signal) {
  if (!d.rows.length) return root.append(note("No recorded positions in this period."));
  const canvas = el("canvas", {
    width: 1000,
    height: 1000,
    style: {
      display: "block",
      width: "100%",
      maxWidth: "680px",
      background: "#14222c",
      borderRadius: "8px",
      margin: "16px auto",
    },
    role: "img",
    "aria-label": "Player position heatmap",
  });
  const g = canvas.getContext("2d");
  const info = box("sub", "Brighter areas have more recorded visits. Each cell is 75 m wide.");
  root.append(canvas, info);
  if (d.areas.length)
    root.append(
      table(
        ["Factory area", "Observations", "Approx. time"],
        d.areas.map((a) => [a.area, a.samples, elapsed(a.samples * 15)]),
      ),
    );
  try {
    const resp = await ctx.card.hass.fetchWithAuth("/api/satisfactory/" + ctx.entry + "/terrain", {
      signal,
    });
    if (!resp.ok) throw Error();
    const terrain = await createImageBitmap(await resp.blob());
    g.globalAlpha = 0.65;
    g.drawImage(terrain, 0, 0, 1000, 1000);
    terrain.close();
    g.globalAlpha = 1;
  } catch {
    info.append(" Terrain unavailable. Showing the coordinate grid.");
  }
  g.strokeStyle = "#ffffff22";
  for (let i = 0; i < 1000; i += 100) g.strokeRect(i, i, 1000, 1000);
  const max = Math.max(...d.rows.map((r) => r.n));
  for (const r of [...d.rows].reverse()) {
    const x = (r.x + 0.5) * 10 + 500 - 50301.83203125 / 750,
      y = (r.y + 0.5) * 10 + 500;
    const f = Math.log1p(r.n) / Math.log1p(max);
    const color = g.createRadialGradient(x, y, 0, x, y, 12);
    color.addColorStop(
      0,
      "rgba(255," + Math.floor(85 + 158 * f) + ",65," + (0.45 + 0.55 * f) + ")",
    );
    color.addColorStop(1, "rgba(250,87,29,0)");
    g.fillStyle = color;
    g.fillRect(x - 12, y - 12, 24, 24);
  }
  canvas.onpointermove = (e) => {
    const rect = canvas.getBoundingClientRect(),
      x = Math.floor(((e.clientX - rect.left) / rect.width - 0.5) * 100 + 50301.83203125 / 7500),
      y = Math.floor(((e.clientY - rect.top) / rect.height - 0.5) * 100);
    info.textContent =
      "X " +
      x * 75 +
      " m  ·  Y " +
      y * 75 +
      " m  ·  " +
      (d.rows.find((r) => r.x === x && r.y === y)?.n || 0) +
      " observations";
  };
}

export function archive(ctx, pane) {
  let run = 0,
    selected = ctx.initial || "",
    player = "",
    abort;
  const view = el(
    "select",
    {
      onchange: () => {
        selected = "";
        load();
      },
    },
    Object.entries(labels).map(([id, name]) => option(id, name)),
  );
  const range = el(
    "select",
    { onchange: load },
    [
      [1, "1 hour"],
      [6, "6 hours"],
      [24, "24 hours"],
      [168, "7 days"],
      [720, "30 days"],
      [2160, "90 days"],
      [8760, "1 year"],
    ].map(([h, label]) => option(h, label, h === 24)),
  );
  const until = el("input", {
    type: "datetime-local",
    onchange: load,
    title: "Leave blank for now",
  });
  const filter = box("row"),
    output = box(""),
    status = box("sub");
  const holder = box(
    "archive",
    el(
      "style",
      {},
      `
    .archive{display:grid;gap:18px;min-width:0;overflow-wrap:anywhere}
    .archive .row{display:flex;flex-wrap:wrap;align-items:end;gap:12px}
    .archive .between{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:baseline}
    .archive label{display:grid;min-width:0;max-width:100%;gap:4px}
    .archive select,.archive input{max-width:100%;min-width:0;width:100%;font:inherit}
    .archive .sub{font-size:13px;color:var(--secondary-text-color)}
    .archive .scroll{max-height:500px;overflow:auto}
    .archive table{width:100%;text-align:left}.archive td,.archive th{padding:9px 6px}
    .archive h2{margin:12px 0;font-size:24px}
    .archive>div{min-width:0}
    @media(prefers-reduced-motion:no-preference){.archive .reveal{animation:archiveIn .17s ease-out}@keyframes archiveIn{from{opacity:.4;transform:translateY(3px)}}}
  `,
    ),
    box(
      "row",
      field("View", view),
      field("Period", range),
      field("End time", until),
      button("Refresh", load),
    ),
    filter,
    output,
    status,
  );
  pane.append(holder);
  async function load() {
    const id = ++run,
      op = view.value,
      hours = Number(range.value);
    abort?.abort();
    abort = new AbortController();
    const query = (op, opts = {}) =>
      ctx.ws("archive", {
        settings: {
          op,
          hours,
          ...(until.value ? { until: Math.floor(new Date(until.value).getTime() / 1000) } : {}),
          ...opts,
        },
      });
    output.replaceChildren(note("Loading history…"));
    filter.replaceChildren();
    status.textContent = "";
    try {
      const isPlayer = op.startsWith("player_");
      const d = await query(isPlayer ? "player_history" : op);
      if (id !== run) return;
      output.replaceChildren();
      output.className = "reveal";
      status.textContent =
        "Last database write " +
        (d.last_write ? stamp(d.last_write) : "unknown") +
        "  ·  " +
        d.pending +
        " batches waiting";
      if (isPlayer) {
        if (!d.rows.some((r) => r.player === player)) player = "";
        filter.append(
          field(
            "Player",
            el(
              "select",
              {
                onchange: (e) => {
                  player = e.target.value;
                  load();
                },
              },
              option("", "All players"),
              d.rows.map((r) => option(r.player, r.name || r.player, r.player === player)),
            ),
          ),
        );
        const result = await query(op === "player_activity" ? op : "player_sessions", { player });
        if (id !== run) return;
        if (op === "player_activity") return await heat(ctx, output, result, abort.signal);
        if (!d.rows.length) return output.append(note("No observed sessions in this period."));
        output.append(
          table(
            ["Player", "Playtime", "Sessions", "Last seen"],
            d.rows
              .filter((r) => !player || r.player === player)
              .map((r) => [r.name, elapsed(r.seconds), r.sessions, stamp(r.last_seen)]),
          ),
          el("h2", {}, "Sessions"),
          table(
            ["Player", "First seen", "Last seen", "Time in period", "End"],
            result.rows.map((r) => [
              r.name,
              stamp(r.started),
              stamp(r.seen),
              elapsed(r.seconds),
              r.reason || "Open",
            ]),
          ),
          note(
            "Times are estimates from online observations. Character IDs may change after a respawn.",
          ),
        );
      } else if (op === "world_timeline") {
        output.append(
          d.rows.length
            ? table(
                ["Time", "Event", "Subject", "Details"],
                d.rows.map((r) => [
                  stamp(r.t),
                  r.kind.replaceAll("_", " "),
                  r.detail.name || r.subject,
                  r.detail.after != null
                    ? String(r.detail.before) + " → " + String(r.detail.after)
                    : r.detail.reason || "",
                ]),
              )
            : note("No events recorded in this period."),
        );
      } else if (op === "factory_comparison") {
        const places = await ctx.ws("places");
        if (id !== run) return;
        output.append(
          d.rows.length
            ? table(
                ["Factory", "Metric", "Average", "Previous", "Change"],
                d.rows.map((r) => {
                  const [scope, ...what] = r.metric.split("/");
                  return [
                    places.records.find((v) => v.id === scope.slice(5))?.name || scope,
                    what.join(" / "),
                    fmt(r.average, 2),
                    fmt(r.previous, 2),
                    r.previous == null || r.average == null ? "—" : fmt(r.average - r.previous, 2),
                  ];
                }),
              )
            : note("No area readings yet. Save an area or equipment group on the map."),
        );
      } else {
        if (!d.rows.length) return output.append(note("No metrics collected yet."));
        if (!d.rows.includes(selected))
          selected = d.rows.includes("server/native/numConnectedPlayers")
            ? "server/native/numConnectedPlayers"
            : d.rows[0];
        const pick = el("select", {
          onchange: (e) => {
            selected = e.target.value;
            load();
          },
        });
        const search = el("input", {
          type: "search",
          placeholder: "Filter metrics",
          oninput: populate,
        });
        function populate() {
          const list = d.rows
            .filter((k) => k.toLowerCase().includes(search.value.toLowerCase()))
            .slice(0, 400);
          if (!list.includes(selected)) list.unshift(selected);
          pick.replaceChildren(list.map((k) => option(k, k, k === selected)));
        }
        populate();
        filter.append(field("Search", search), field("Metric", pick));
        const result = await query("history", { metric: selected });
        if (id === run) chart(result, output, hours);
      }
    } catch {
      if (id === run)
        output.replaceChildren(
          note("History unavailable. Check the connection, save and end time."),
        );
    }
  }
  load();
  return () => {
    run++;
    abort?.abort();
  };
}
