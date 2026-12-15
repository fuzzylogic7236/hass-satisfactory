import { el, box, button, option, fmt, note } from "./ui.js";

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
export const layerNames = Object.keys(colors);
export const defaultLayers = ["Players", "Machines", "Miners", "Generators", "Markers", "Switches"];
const size = 750000,
  mid = 50301.83203125;

export function factoryMap(ctx, pane) {
  const config = ctx.config;
  const key = "sf:map:" + ctx.card.hass.user?.id + ":" + ctx.entry + ":" + ctx.save;
  const settings = JSON.parse(localStorage.getItem(key) || "{}");
  // Each standalone card starts from its own layer choices. Only the operations
  // dashboard persists its layer toggles. Pins belong to the user and world.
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
  let pins = settings.pins || [];
  function reloadPins(event) {
    if ((event.key || event.detail) !== key) return;
    if (pins.includes(selected)) {
      selected = null;
      info.replaceChildren();
    }
    pins = JSON.parse(localStorage.getItem(key) || "{}").pins || [];
    redraw();
  }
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
      title: "Drag to pan, scroll to zoom. Click for details or to place a pin.",
    });
  const context = canvas.getContext("2d");
  let zoom = config.default_zoom || 1,
    x = mid,
    y = 0,
    drag = null,
    selected,
    stopped = false,
    paint = 0,
    width = 1,
    height = 1;
  let terrain,
    url,
    visible = true;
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
    for (const layer of [...layers, "Pins"]) {
      const tint = colors[layer] || "#ffffff";
      for (const obj of layer === "Pins" ? pins : cache[layer] || []) {
        if (q && !(obj.name + " " + (obj.Recipe || "")).toLowerCase().includes(q)) continue;
        if (
          layer === "Nodes" &&
          ((purity.value && obj.Purity !== purity.value) || (free.checked && obj.Exploited))
        )
          continue;
        const [a, b] = screen(obj.p);
        if (obj.path) {
          c.strokeStyle = tint;
          c.lineWidth = 1.5;
          c.beginPath();
          for (const p of obj.path) c.lineTo(...screen(p));
          c.stroke();
        }
        if (a < 0 || a > width || b < 0 || b > height) continue;
        hits.push({ a, b, layer, obj });
        const large = moving.includes(layer) || layer === "Pins";
        c.fillStyle = obj.IsPaused ? "#7c878f" : tint;
        c.strokeStyle = "#101820";
        c.lineWidth = 1;
        c.beginPath();
        c.arc(a, b, large ? 5 : Math.min(5, 2 + zoom * 0.1), 0, Math.PI * 2);
        c.fill();
        c.stroke();
        if (large || q || zoom > 45) {
          c.fillStyle = "#fff";
          c.lineWidth = 3;
          c.strokeText(obj.name, a + 8, b + 3);
          c.fillText(obj.name, a + 8, b + 3);
        }
        if (selected === obj) {
          c.strokeStyle = "#ffb956";
          c.beginPath();
          c.arc(a, b, 9, 0, Math.PI * 2);
          c.stroke();
        }
      }
    }
    c.fillStyle = "#0c1319";
    c.fillRect(10, height - 34, 124, 26);
    c.fillStyle = "white";
    c.font = "12px system-ui";
    c.fillText(fmt(distance / 100) + " m grid · " + fmt(zoom) + "×", 16, height - 16);
    status.textContent =
      hits.length +
      " visible" +
      (terrain ? "" : " · Coordinate view") +
      (errors.size ? " · Unavailable " + [...errors].join(", ") : "");
  }
  function magnify(f, a = width / 2, b = height / 2) {
    const [u, v] = world(a, b);
    zoom = Math.min(256, Math.max(0.75, zoom * f));
    const [l, t] = world(a, b);
    x += u - l;
    y += v - t;
    redraw();
  }
  function inspect(e) {
    const a = e.offsetX,
      b = e.offsetY;
    const distance = (h) => Math.hypot(h.a - a, h.b - b);
    const hit = hits.filter((h) => distance(h) < 11).sort((r, s) => distance(r) - distance(s))[0];
    const obj = hit?.obj || { name: "Location", p: world(a, b).map(Math.round) };
    selected = obj;
    redraw();
    const row = box("row", el("strong", {}, obj.name), el("small", {}, obj.p.join(", ")));
    const detail = Object.entries(obj)
      .filter(([k]) => !["name", "id", "p", "path"].includes(k))
      .map(([k, v]) => k + " " + v);
    if (obj.id) {
      const entity = ctx.groups.find((g) => g.id === obj.id);
      const toggle = ctx.control(entity?.run || entity?.state);
      if (toggle) row.append(toggle);
    }
    if (ctx.options.controls && ctx.card.hass.user?.is_admin)
      row.append(
        button("Ping", async () => {
          const [x, y, z] = obj.p;
          try {
            await ctx.ws("ping", { settings: { x, y, z } });
          } catch (err) {
            ctx.card.error(err);
          }
        }),
      );
    if (hit?.layer === "Pins")
      row.append(
        button("Remove pin", () => {
          const index = pins.indexOf(obj);
          if (index < 0) return;
          pins.splice(index, 1);
          save({ pins });
          info.replaceChildren();
          redraw();
        }),
      );
    else
      row.append(
        button("Add pin", () => {
          const name = prompt("Pin name", obj.name)?.trim();
          if (name) {
            pins.push({ name: name.slice(0, 50), p: obj.p });
            save({ pins });
            redraw();
          }
        }),
      );
    info.replaceChildren(row, note(detail.join("  ·  ")));
  }
  canvas.onwheel = (e) => {
    e.preventDefault();
    magnify(e.deltaY > 0 ? 0.8 : 1.25, e.offsetX, e.offsetY);
  };
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    drag = [e.clientX, e.clientY, x, y];
  };
  canvas.onpointermove = (e) => {
    if (!drag) return;
    x = drag[2] - (e.clientX - drag[0]) / scale();
    y = drag[3] - (e.clientY - drag[1]) / scale();
    redraw();
  };
  canvas.onpointerup = (e) => {
    if (drag && Math.hypot(drag[0] - e.clientX, drag[1] - e.clientY) < 5) inspect(e);
    drag = null;
  };
  canvas.onpointercancel = () => {
    drag = null;
  };
  async function fetchLayer(layer) {
    pending.add(layer);
    try {
      cache[layer] = await ctx.ws("layer", { layer });
      errors.delete(layer);
    } catch {
      errors.add(layer);
      delete cache[layer];
    } finally {
      pending.delete(layer);
      due[layer] =
        Date.now() +
        1000 *
          (moving.includes(layer) ? ctx.options.map_interval || 5 : ctx.options.factory_interval || 60);
      redraw();
    }
  }
  function refresh() {
    if (stopped || document.hidden || !visible) return;
    for (const l of layers) if (!pending.has(l) && !(due[l] > Date.now())) fetchLayer(l);
  }
  const controls = box(
    "layers",
    layerNames.map((l) =>
      el(
        "label",
        { style: { color: colors[l] } },
        el("input", {
          type: "checkbox",
          checked: layers.has(l),
          onchange: (e) => {
            if (e.target.checked) layers.add(l);
            else {
              layers.delete(l);
              errors.delete(l);
            }
            if (!config.layers) save({ layers: [...layers] });
            redraw();
            refresh();
          },
        }),
        l,
      ),
    ),
  );
  const toolbar = box(
    "tools",
    button("−", () => magnify(0.5)),
    button("+", () => magnify(2)),
    button("Reset", () => {
      zoom = config.default_zoom || 1;
      x = mid;
      y = 0;
      redraw();
    }),
    config.show_search === false ? null : search,
  );
  frame.append(toolbar);
  if (config.show_layer_controls !== false) {
    const filters = [purity, el("label", { class: "check" }, free, "Free nodes")];
    if (config.layers) {
      frame.append(
        el("details", {}, el("summary", {}, "Map layers and resources"), controls, box("row", filters)),
      );
    } else {
      toolbar.append(...filters);
      frame.append(controls);
    }
  }
  frame.append(canvas, info, status);
  pane.append(frame);
  const observer = new ResizeObserver(redraw);
  observer.observe(canvas);
  const view = new IntersectionObserver((entries) => {
    visible = entries[0].isIntersecting;
    if (visible) refresh();
  });
  view.observe(frame);
  window.addEventListener("satisfactory-pins", reloadPins);
  window.addEventListener("storage", reloadPins);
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
    window.removeEventListener("satisfactory-pins", reloadPins);
    window.removeEventListener("storage", reloadPins);
    observer.disconnect();
    view.disconnect();
    clearInterval(timer);
    cancelAnimationFrame(paint);
    if (url) URL.revokeObjectURL(url);
  };
}
