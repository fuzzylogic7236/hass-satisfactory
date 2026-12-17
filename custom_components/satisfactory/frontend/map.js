import { el, box, button, option, fmt, note } from "./ui.js";
import { mapMarkers } from "./markers.js";
import { beltColor, drawRoute, flowOverlay, lineDistance, routeDetails } from "./transport.js";

const colors = {
  Players: "#ffb956",
  Trains: "#f29db7",
  Drones: "#f1bdf7",
  Vehicles: "#f6dc8f",
  Machines: "#98d9bc",
  Generators: "#fc937b",
  Miners: "#bbd08c",
  Switches: "#ffd067",
  Markers: "#edf6ff",
  Pipes: "#68c6eb",
  Belts: "#c0b299",
  Rails: "#fcdbb6",
  Nodes: "#bb9afa",
  Slugs: "#98d65a",
  Artifacts: "#fe81df",
  "Drop pods": "#e3d3a3",
  Stations: "#d8ced2",
};
const moving = ["Players", "Trains", "Drones", "Vehicles"];
const isRoute = (layer) => layer === "Belts" || layer === "Pipes";
export const layerNames = Object.keys(colors);
export const defaultLayers = ["Players", "Machines", "Miners", "Generators", "Markers", "Switches"];
const size = 750000,
  mid = 50301.83203125;

export function factoryMap(ctx, pane) {
  const config = ctx.config;
  const mini = !!ctx.onMapTap;
  let followStatus = mini && config.player ? "Locating player…" : "";
  const key = "sf:map:" + ctx.card.hass.user?.id + ":" + ctx.entry + ":" + ctx.save;
  const settings = JSON.parse(localStorage.getItem(key) || "{}");
  // Each standalone card starts from its own layer choices. Only the operations
  // dashboard persists its layer toggles. Old browser pins are never auto-shared.
  const layers = new Set(
    config.layers
      ? layerNames.filter((l) => config.layers.includes(l.toLowerCase()))
      : (settings.layers || defaultLayers).filter((l) => Object.hasOwn(colors, l)),
  );
  const save = (changes) => {
    const current = JSON.parse(localStorage.getItem(key) || "{}");
    localStorage.setItem(key, JSON.stringify({ ...current, ...changes }));
    if (changes.pins) window.dispatchEvent(new CustomEvent("satisfactory-pins", { detail: key }));
  };
  if (mini && config.player) layers.add("Players");
  const cache = {},
    pending = new Set(),
    errors = new Set(),
    due = {};
  const frame = box(""),
    info = box("map-info"),
    canvas = el("canvas", {
      tabIndex: 0,
      style: config.height ? { height: config.height + "px" } : {},
      "aria-label": "Satisfactory world map",
      title: "Drag to pan. Pinch or scroll to zoom. Tap or click for details or to place a marker.",
    });
  const context = canvas.getContext("2d");
  const viewport = box("map-view", canvas);
  let continuous = config.continuous_belt_pipe ?? settings.continuous_belt_pipe ?? false;
  let flow =
    (config.animate_flow_direction ?? settings.animate_flow_direction) ? flowOverlay(viewport) : null;
  let zoom = config.default_zoom || 1,
    x = config.center_x ?? mid,
    y = config.center_y ?? 0,
    selected,
    selectedLayer,
    stopped = false,
    paint = 0,
    width = 1,
    height = 1;
  let terrain,
    url,
    visible = !mini,
    mapVisible = true;
  const status = note("Loading map…");
  const search = el("input", {
    type: "search",
    placeholder: "Find on map",
    "aria-label": "Find on map",
    oninput: redraw,
  });
  const purity = el(
    "select",
    { onchange: redraw, "aria-label": "Resource purity" },
    option("", "All purities"),
    ["Impure", "Normal", "Pure"].map((v) => option(v, v)),
  );
  const free = el("input", { type: "checkbox", onchange: redraw });
  const layerInputs = new Map();
  const directory = mapMarkers(ctx, frame, settings, key, save, {
    redraw,
    center: () => [Math.round(x), Math.round(y), 0],
    enable() {
      if (!layers.has("Markers")) setLayer("Markers", true);
      directory.refresh();
    },
    reconcile(rows) {
      if (selectedLayer !== "Markers") return;
      const next = rows.find(
        (o) => o.source === selected.source && (selected.id ? o.id === selected.id : o === selected),
      );
      if (!next || !directory.visible(next)) clearSelection();
      else if (next !== selected) {
        if (JSON.stringify(next) !== JSON.stringify(selected)) showDetails(next, "Markers");
        else selected = next;
      }
    },
    zoom(obj) {
      search.value = "";
      [x, y] = obj.p;
      zoom = Math.max(zoom, 32);
      showDetails(obj, "Markers");
      redraw();
      canvas.scrollIntoView({ block: "nearest" });
    },
  });
  function redraw() {
    if (!paint && !stopped) paint = requestAnimationFrame(draw);
  }
  function scale() {
    return (Math.min(width, height) / size) * zoom;
  }
  function screen([a, b]) {
    return [width / 2 + (a - x) * scale(), height / 2 + (b - y) * scale()];
  }
  function world(a, b) {
    return [x + (a - width / 2) / scale(), y + (b - height / 2) / scale(), 0];
  }
  const hits = [];
  function draw() {
    paint = 0;
    const c = context,
      ratio = Math.min(devicePixelRatio, 2);
    width = canvas.clientWidth || 1;
    height = canvas.clientHeight || 1;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    c.scale(ratio, ratio);
    c.fillStyle = "#0c1319";
    c.fillRect(0, 0, width, height);
    if (terrain) {
      const [left, top] = screen([mid - size / 2, -size / 2]);
      c.globalAlpha = 0.78;
      c.drawImage(terrain, left, top, size * scale(), size * scale());
      c.globalAlpha = 1;
    }
    const distance = 10 ** Math.floor(Math.log10(250 / scale()));
    c.strokeStyle = "rgba(189,217,233,.12)";
    c.beginPath();
    const [west, north] = world(0, 0);
    for (let a = Math.ceil(west / distance) * distance; a < west + width / scale(); a += distance) {
      const u = screen([a, 0])[0];
      c.moveTo(u, 0);
      c.lineTo(u, height);
    }
    for (let b = Math.ceil(north / distance) * distance; b < north + height / scale(); b += distance) {
      const v = screen([0, b])[1];
      c.moveTo(0, v);
      c.lineTo(width, v);
    }
    c.stroke();
    hits.length = 0;
    const q = search.value.toLowerCase();
    const runs = flow && new Map();
    const mask = flow && new Path2D();
    const hasRoutes = layers.has("Belts") || layers.has("Pipes");
    if (hasRoutes || layers.has("Markers")) c.font = "12px system-ui";
    // Transport lines belong underneath machine, player and pin markers.
    const priority = (layer) => (layer === "Markers" ? 2 : isRoute(layer) ? 0 : 1);
    const order = [...layers].sort((a, b) => priority(a) - priority(b));
    for (const layer of order) {
      const isMarker = layer === "Markers";
      for (const obj of isMarker ? directory.rows() : cache[layer] || []) {
        if (isMarker) {
          if (!directory.visible(obj) || !directory.matches(obj, q)) continue;
        } else if (q && ![obj.name, obj.Recipe, obj.Fluid].join(" ").toLowerCase().includes(q))
          continue;
        if (
          layer === "Nodes" &&
          ((purity.value && obj.Purity !== purity.value) || (free.checked && obj.Exploited))
        )
          continue;
        const [a, b] = screen(obj.p);
        const route = isRoute(layer) && obj.path?.length >= 2;
        const tint =
          layer === "Belts" && obj.run != null ? beltColor(obj.run) : colors[layer] || "#ffffff";
        const marker = a >= 0 && a <= width && b >= 0 && b <= height && !(route && continuous);
        let points;
        if (route) {
          const focus = selectedLayer === layer && obj.run != null && selected?.run === obj.run;
          points = drawRoute(c, obj, layer, obj.path.map(screen), width, height, tint, focus, runs);
        } else if (obj.path) {
          c.strokeStyle = tint;
          c.lineWidth = 1.5;
          c.beginPath();
          for (const p of obj.path) c.lineTo(...screen(p));
          c.stroke();
        }
        if (marker || points) hits.push({ a, b, layer, obj, points, marker });
        if (!marker) continue;
        const large = moving.includes(layer);
        if (isMarker) {
          directory.draw(c, obj, a, b, selected === obj);
          mask?.rect(a - 13, b - 13, 26, 26);
        } else {
          c.fillStyle = obj.IsPaused ? "#7c878f" : tint;
          c.strokeStyle = "#101820";
          c.lineWidth = 1;
          c.beginPath();
          c.arc(a, b, large ? 5 : Math.min(5, 2 + zoom * 0.1), 0, Math.PI * 2);
          c.fill();
          c.stroke();
          mask?.rect(a - 6, b - 6, 12, 12);
        }
        if (large || q || zoom > 45 || (isMarker && (zoom >= 5 || selected === obj))) {
          c.fillStyle = "#fff";
          c.strokeStyle = "#101820";
          c.lineWidth = 3;
          const labelY = hasRoutes && b > 21 ? b - 8 : b + 3;
          const labelWidth = c.measureText(obj.name).width;
          const gap = isMarker ? 16 : 8;
          const labelX = a + gap + labelWidth > width ? a - gap - labelWidth : a + gap;
          c.strokeText(obj.name, labelX, labelY);
          c.fillText(obj.name, labelX, labelY);
          mask?.rect(labelX - 2, labelY - 12, labelWidth + 4, 16);
        }
        if (selected === obj && !isMarker) {
          c.strokeStyle = "#ffb956";
          c.beginPath();
          c.arc(a, b, 9, 0, Math.PI * 2);
          c.stroke();
        }
      }
    }
    mask?.rect(10, height - 34, 124, 26);
    const hint = flow?.update(runs, width, height, ratio, mask);
    if (mini) {
      status.textContent =
        followStatus ||
        (errors.size
          ? "Unavailable · " + [...errors].join(", ")
          : hits.length + " visible · " + fmt(zoom) + "×");
      status.hidden = !config.show_details && !followStatus && !errors.size;
      return;
    }
    c.fillStyle = "#0c1319";
    c.fillRect(10, height - 34, 124, 26);
    c.fillStyle = "white";
    c.font = "12px system-ui";
    c.fillText(fmt(distance / 100) + " m grid · " + fmt(zoom) + "×", 16, height - 16);
    status.textContent =
      hits.length +
      " visible" +
      (hint ? " · " + hint : "") +
      (terrain ? "" : " · Coordinate view") +
      (errors.size ? " · Unavailable " + [...errors].join(", ") : "");
  }
  function magnify(f, from = [width / 2, height / 2], to = from) {
    // Keep the same world point under the cursor or moving pinch midpoint.
    const [u, v] = world(...from);
    zoom = Math.min(256, Math.max(0.75, zoom * f));
    const [l, t] = world(...to);
    x += u - l;
    y += v - t;
    redraw();
  }
  function inspect(e) {
    const a = e.offsetX,
      b = e.offsetY;
    // Prefer actual markers over the line underneath. Hidden vertices aren't hits.
    let hit,
      nearest = 11;
    for (const h of hits) {
      const distance = h.marker ? Math.hypot(h.a - a, h.b - b) : Infinity;
      if (distance <= nearest) {
        nearest = distance;
        hit = h;
      }
    }
    if (!hit) {
      nearest = 6;
      for (const h of hits) {
        if (!h.points) continue;
        const distance = lineDistance(h.points, a, b);
        if (distance <= nearest) {
          nearest = distance;
          hit = h;
        }
      }
    }
    showDetails(hit?.obj || { name: "Location", p: world(a, b).map(Math.round) }, hit?.layer);
    redraw();
  }
  function showDetails(obj, layer) {
    selected = obj;
    selectedLayer = layer;
    const row = box("row", el("strong", {}, obj.name), el("small", {}, obj.p.join(", ")));
    const detail =
      layer === "Markers"
        ? []
        : obj.run != null
          ? routeDetails(layer, obj, cache[layer])
          : Object.entries(obj)
              .filter(([k]) => !["name", "id", "p", "path"].includes(k))
              .map(([k, v]) => k + " " + v);
    if (layer !== "Markers" && obj.id) {
      const entity = ctx.groups.find((g) => g.id === obj.id);
      const toggle = ctx.control(entity?.run || entity?.state);
      if (toggle) row.append(toggle);
    }
    info.replaceChildren(row, note(detail.join("  ·  ")));
    directory.details(obj, row, info);
  }
  function clearSelection(layer) {
    if (!layer || selectedLayer === layer) {
      selected = selectedLayer = null;
      info.replaceChildren();
    }
  }
  canvas.onwheel = (e) => {
    e.preventDefault();
    magnify(e.deltaY > 0 ? 0.8 : 1.25, [e.offsetX, e.offsetY]);
  };
  const pointers = new Map();
  let tap = null;
  function gesture() {
    const [p, q] = pointers.values();
    if (!q) return { center: p, span: 1 };
    return {
      center: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2],
      span: Math.max(1, Math.hypot(p[0] - q[0], p[1] - q[1])),
    };
  }
  function isTap(e) {
    return tap && Math.hypot(tap[0] - e.offsetX, tap[1] - e.offsetY) < 5;
  }
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    const point = [e.offsetX, e.offsetY];
    pointers.set(e.pointerId, point);
    tap = pointers.size === 1 ? point : null;
  };
  canvas.onpointermove = (e) => {
    if (!pointers.has(e.pointerId)) return;
    if (!isTap(e)) tap = null;
    const before = gesture();
    pointers.set(e.pointerId, [e.offsetX, e.offsetY]);
    const after = gesture();
    magnify(after.span / before.span, before.center, after.center);
  };
  function releasePointer(e) {
    if (!pointers.delete(e.pointerId)) return;
    if (e.type === "pointerup" && isTap(e)) inspect(e);
    tap = null;
  }
  canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = releasePointer;
  async function fetchLayer(layer) {
    pending.add(layer);
    try {
      const rows = await ctx.ws("layer", { layer });
      if (stopped) return;
      if (layer === "Markers") directory.setGame(rows);
      else cache[layer] = rows;
      if (mini && layer === "Players" && config.player) {
        const matches = rows.filter((row) => row.name?.toLowerCase() === config.player.toLowerCase());
        const player =
          rows.find((row) => row.id === config.player) || (matches.length === 1 ? matches[0] : null);
        followStatus = !player
          ? "Player unavailable"
          : player.Online === false
            ? player.name + " · Offline"
            : "";
        if (player && player.Online !== false) [x, y] = player.p;
      }
      if (selectedLayer === layer && isRoute(layer)) {
        const next = selected.id && rows.find((row) => row.id === selected.id);
        if (next) showDetails(next, layer);
        else clearSelection(layer);
      }
      errors.delete(layer);
    } catch {
      errors.add(layer);
      if (mini && layer === "Players" && config.player) followStatus = "Player data unavailable";
      delete cache[layer];
      if (layer === "Markers") directory.setGame([]);
      else clearSelection(layer);
    } finally {
      pending.delete(layer);
      due[layer] =
        Date.now() +
        1000 *
          (moving.includes(layer) ? ctx.options.map_interval || 5 : ctx.options.factory_interval || 60);
      redraw();
    }
  }
  function syncMotion() {
    if (!flow) return;
    const paused = ctx.states.some(
      ({ attributes, state }) =>
        (attributes.sf_metric === "paused" && state === "on") ||
        (attributes.sf_metric === "online" && state !== "on"),
    );
    flow.setVisible(mapVisible && !paused);
  }
  function refresh() {
    if (stopped || document.hidden || !visible) return;
    syncMotion();
    if (layers.has("Markers")) directory.refresh();
    for (const l of layers) if (!pending.has(l) && !(due[l] > Date.now())) fetchLayer(l);
  }
  function setLayer(layer, enabled) {
    layerInputs.get(layer).checked = enabled;
    if (enabled) layers.add(layer);
    else {
      layers.delete(layer);
      errors.delete(layer);
      clearSelection(layer);
    }
    if (!config.layers) save({ layers: [...layers] });
    redraw();
    refresh();
  }
  const controls = box(
    "layers",
    layerNames.map((layer) => {
      const input = el("input", {
        type: "checkbox",
        checked: layers.has(layer),
        onchange: () => setLayer(layer, input.checked),
      });
      layerInputs.set(layer, input);
      return el(
        "label",
        {},
        input,
        el("span", {
          "aria-hidden": "true",
          style: {
            width: "10px",
            height: "10px",
            border: "1px solid var(--sub)",
            background: colors[layer],
            borderRadius: "50%",
          },
        }),
        layer,
      );
    }),
  );
  function displayOption(label, key, checked, change) {
    return el(
      "label",
      { class: "check" },
      el("input", {
        type: "checkbox",
        checked,
        onchange: (e) => {
          const value = e.target.checked;
          change(value);
          save({ [key]: value });
          redraw();
        },
      }),
      label,
    );
  }
  const toolbar = box(
    "tools",
    button("−", () => magnify(0.5)),
    button("+", () => magnify(2)),
    button("Reset", () => {
      zoom = config.default_zoom || 1;
      x = config.center_x ?? mid;
      y = config.center_y ?? 0;
      redraw();
    }),
    config.show_search === false ? null : search,
    button("Browse markers", directory.browse),
  );
  if (mini) {
    canvas.onwheel =
      canvas.onpointerdown =
      canvas.onpointermove =
      canvas.onpointerup =
      canvas.onpointercancel =
      canvas.onlostpointercapture =
        null;
    canvas.tabIndex = -1;
    canvas.title = config.title || "Mini map";
    frame.classList.add("mini");
    if (config.title) frame.append(el("h3", {}, config.title));
    if (config.tap_action !== "none") {
      viewport.setAttribute("role", "button");
      viewport.setAttribute("aria-label", config.tap_action === "navigate" ? "Navigate" : "Open map");
      viewport.tabIndex = 0;
      const activate = () => ctx.onMapTap([x, y, 0]);
      viewport.onclick = activate;
      viewport.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          activate();
        }
      };
    }
  } else frame.append(toolbar);
  if (!mini && config.show_layer_controls !== false) {
    const filters = [purity, el("label", { class: "check" }, free, "Free nodes")];
    if (config.layers) {
      frame.append(
        el("details", {}, el("summary", {}, "Map layers and resources"), controls, box("row", filters)),
      );
    } else {
      toolbar.append(...filters);
      frame.append(
        controls,
        box(
          "row",
          displayOption("Animate flow direction", "animate_flow_direction", !!flow, (enabled) => {
            flow?.dispose();
            flow = enabled ? flowOverlay(viewport) : null;
            syncMotion();
          }),
          displayOption("Continuous Belt/Pipe", "continuous_belt_pipe", continuous, (enabled) => {
            continuous = enabled;
          }),
        ),
      );
    }
  }
  frame.append(viewport, info, status);
  pane.append(frame);
  const observer = new ResizeObserver(redraw);
  observer.observe(canvas);
  const view = new IntersectionObserver((entries) => {
    if (stopped) return;
    for (const entry of entries) {
      if (entry.target === viewport) {
        mapVisible = entry.isIntersecting;
        syncMotion();
      } else {
        visible = entry.isIntersecting;
        if (visible) refresh();
      }
    }
  });
  view.observe(frame);
  view.observe(viewport);
  const timer = setInterval(refresh, 1000);
  refresh();
  ctx.card.hass
    .fetchWithAuth("/api/satisfactory/" + ctx.entry + "/terrain")
    .then(async (resp) => {
      if (!resp.ok || stopped) return;
      const blob = await resp.blob();
      if (stopped) return;
      const image = new Image();
      image.src = url = URL.createObjectURL(blob);
      await image.decode();
      terrain = image;
      redraw();
    })
    .catch(() => redraw());
  return () => {
    stopped = true;
    directory.dispose();
    observer.disconnect();
    view.disconnect();
    clearInterval(timer);
    cancelAnimationFrame(paint);
    flow?.dispose();
    if (url) URL.revokeObjectURL(url);
  };
}
