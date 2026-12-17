import { box, button, el, field, note, option } from "./ui.js";
import { iconName, markerArt } from "./marker-icons.js";

const sourceName = { game: "In game", ha: "Home Assistant", local: "This browser" };
const category = (o) => o.category || "Uncategorized";
const message = (err) => err?.message || "Could not update markers.";
const coordinate = (name, value) =>
  el("input", {
    type: "number",
    "aria-label": name,
    required: true,
    min: -2000000,
    max: 2000000,
    step: "any",
    value,
  });
const css = `
.marker-dialog{width:min(520px,94vw);max-height:88dvh;background:var(--panel);color:var(--ink);border:1px solid var(--line);border-radius:12px;padding:18px;font:inherit;overflow:auto}
.marker-dialog::backdrop{background:#050b10af}
.marker-dialog h2{margin:0}.marker-dialog .between{gap:8px}
.marker-dialog .tools{margin:12px 0}
.marker-dialog .marker-search{flex:1;min-width:120px}
.marker-dialog .layers{gap:6px 12px;max-height:112px;overflow:auto}
.marker-dialog .layers label{overflow-wrap:anywhere;cursor:pointer}
.marker-dialog .layers input{flex:none}
.marker-list{max-height:42dvh;overflow:auto}
.marker-list button{border:0;border-top:1px solid var(--line);border-radius:0;display:flex;width:100%;gap:12px;align-items:center;background:transparent;text-align:left;padding:11px 5px}
.marker-list button:hover{background:var(--hover)}.marker-list button>span{display:grid;flex:1;overflow-wrap:anywhere}
.marker-dialog .badge,.map-info .badge{width:28px;height:28px;flex:none;cursor:inherit}
.marker-form{display:grid;gap:12px;margin-top:14px}
.marker-form textarea{resize:vertical;border-radius:6px;padding:9px 12px;background:var(--field);border:1px solid var(--line);font:inherit;color:inherit}
.marker-form label,.marker-form label>*{min-width:0;width:100%}
.marker-form .coords{display:grid;grid-template-columns:repeat(auto-fit,minmax(116px,1fr));gap:8px}
.marker-form .appearance{display:grid;grid-template-columns:1fr 76px 32px;gap:10px;align-items:end}
.marker-form input[type=color]{padding:3px;height:40px}
.marker-form .badge{margin-bottom:6px}
.marker-form .bad:empty,.map-info .note:empty{display:none}
.marker-description{white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0}
.map-info .altitude{display:flex;align-items:center;gap:6px;flex-direction:row;color:var(--sub);font-size:13px}
.map-info .altitude input{width:116px}.map-info .marker-actions{margin-top:10px}
`;

export function mapMarkers(ctx, host, settings, key, save, view) {
  const dialog = el("dialog", { class: "marker-dialog", "aria-label": "Map markers" });
  host.append(el("style", {}, css), dialog);
  let game = [],
    shared = [],
    local = [];
  const hidden = new Set(settings.hiddenCategories || []);
  const art = markerArt(() => {
    view.redraw();
    host.querySelectorAll(".badge").forEach((c) => c.repaint());
  });
  let editable = false,
    revision = -1,
    stopped = false,
    watching = false,
    unsubscribe;
  let nextRead = 0,
    pending,
    error = "",
    listing;
  const rows = () => [...game, ...shared, ...local];
  const visible = (o) => !hidden.has(o.category || "");
  const matches = (o, q) =>
    [o.name, o.description, category(o), sourceName[o.source], iconName(o.icon)]
      .join(" ")
      .toLowerCase()
      .includes(q);
  function changed() {
    if (stopped) return;
    view.reconcile(rows());
    listing?.();
    view.redraw();
  }
  function readLocal() {
    local = (JSON.parse(localStorage.getItem(key) || "{}").pins || []).map((o) => ({
      ...o,
      source: "local",
    }));
  }
  readLocal();
  function localChanged(event) {
    if ((event.key || event.detail) !== key) return;
    readLocal();
    changed();
  }
  window.addEventListener("satisfactory-pins", localChanged);
  window.addEventListener("storage", localChanged);
  function apply(data) {
    if (stopped || data.revision < revision) return;
    error = "";
    editable = data.editable && !ctx.card.preview;
    revision = data.revision;
    art.setFiles(data.icons || []);
    shared = data.markers.map((o) => ({ ...o, source: "ha" }));
    changed();
  }
  async function read() {
    if (stopped) return;
    // Coalesce notifications without losing a write that raced a list response.
    if (pending) {
      nextRead = 0;
      return pending;
    }
    nextRead = Date.now() + 15000;
    pending = ctx
      .ws("markers")
      .then(apply)
      .catch((err) => {
        error = message(err);
        editable = false;
        shared = [];
        changed();
      })
      .finally(() => {
        pending = null;
        if (!nextRead && !stopped) read();
      });
    return pending;
  }
  function refresh() {
    const connection = ctx.card.hass.connection;
    if (!watching && Date.now() >= nextRead && connection?.subscribeMessage) {
      watching = true;
      connection
        .subscribeMessage(read, {
          type: "satisfactory/dashboard",
          action: "watch_markers",
          entry: ctx.entry,
          save: ctx.save,
        })
        .then((off) => {
          if (stopped) off();
          else unsubscribe = off;
        })
        .catch(() => {
          watching = false;
        });
    }
    if (Date.now() >= nextRead && (!unsubscribe || error)) read();
  }
  function badge(obj) {
    const canvas = el("canvas", { class: "badge", width: 56, height: 56, "aria-hidden": "true" });
    const c = canvas.getContext("2d");
    c.scale(2, 2);
    canvas.repaint = () => {
      c.clearRect(0, 0, 28, 28);
      art.draw(c, obj, 14, 14);
    };
    canvas.repaint();
    return canvas;
  }
  function reveal(obj) {
    if (hidden.delete(obj.category || "")) save({ hiddenCategories: [...hidden] });
    dialog.close();
    view.zoom(obj);
  }
  function show(title, ...children) {
    listing = null;
    dialog.replaceChildren(
      box(
        "between",
        el("h2", {}, title),
        button("Close", () => dialog.close()),
      ),
      ...children,
    );
    if (!dialog.open) dialog.showModal();
  }
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    listing = null;
    dialog.replaceChildren();
  });
  function browse() {
    view.enable();
    const list = box("marker-list"),
      filters = box("layers"),
      count = el("small");
    const search = el("input", {
      class: "marker-search",
      type: "search",
      placeholder: "Search markers",
      "aria-label": "Search markers",
      oninput: renderList,
    });
    function renderList() {
      const query = search.value.trim().toLowerCase();
      const results = rows()
        .filter((o) => visible(o) && matches(o, query))
        .sort((a, b) => a.name.localeCompare(b.name));
      count.textContent = results.length + " of " + rows().length + " markers";
      list.replaceChildren(
        ...results.map((o) => {
          const b = button("", () => reveal(o));
          b.setAttribute("aria-label", "Zoom to " + o.name);
          b.append(
            badge(o),
            el(
              "span",
              {},
              el("strong", {}, o.name),
              el("small", {}, sourceName[o.source] + " · " + category(o)),
            ),
            el("small", {}, "Zoom ↗"),
          );
          return b;
        }),
      );
      if (!results.length) list.append(note("No matching markers."));
      if (error) list.append(note(error));
    }
    function render() {
      const categories = [...new Set(rows().map((o) => o.category || ""))].sort();
      filters.replaceChildren(
        ...categories.map((name) =>
          el(
            "label",
            {},
            el("input", {
              type: "checkbox",
              checked: !hidden.has(name),
              onchange: ({ target }) => {
                if (target.checked) hidden.delete(name);
                else hidden.add(name);
                save({ hiddenCategories: [...hidden] });
                view.reconcile(rows());
                view.redraw();
                renderList();
              },
            }),
            name || "Uncategorized",
          ),
        ),
      );
      renderList();
    }
    show(
      "Markers",
      box(
        "tools",
        search,
        button("New marker", () => edit({ p: view.center() }), "primary"),
      ),
      box(
        "between",
        el("strong", {}, "Visible categories"),
        button(
          "Show all",
          () => {
            hidden.clear();
            save({ hiddenCategories: [] });
            view.redraw();
            render();
          },
          "link",
        ),
      ),
      filters,
      count,
      list,
    );
    listing = render;
    render();
    search.focus();
  }
  async function write(action, fields, obj) {
    const result = await ctx.ws(action, {
      settings: {
        ...fields,
        ...(obj ? { id: obj.id, version: obj.version } : {}),
      },
    });
    apply(result);
    return shared.find((o) => o.id === result.id);
  }
  function writeLocal(obj, fields) {
    if (obj && !local.includes(obj)) throw Error("Marker changed. Open it again.");
    const next = local.filter((o) => o !== obj);
    if (fields)
      next.push({ ...fields, id: obj?.id || crypto.getRandomValues(new Uint32Array(4)).join("-") });
    save({ pins: next });
    return local.at(-1);
  }
  function remove(obj) {
    const problem = el("span", { class: "bad", role: "alert" });
    const confirm = button(
      "Delete marker",
      async () => {
        confirm.disabled = true;
        try {
          if (obj.source === "ha") await write("delete_marker", {}, obj);
          else writeLocal(obj, null);
          if (!stopped) dialog.close();
        } catch (err) {
          problem.textContent = message(err);
          confirm.disabled = false;
        }
      },
      "bad",
    );
    show(
      "Delete " + obj.name + "?",
      note(
        obj.source === "ha"
          ? "This removes the marker for everyone on this save."
          : "This removes the pin from this browser.",
      ),
      problem,
      confirm,
    );
  }
  async function edit(obj, existing = false) {
    view.enable();
    if (revision < 0) await (pending || read());
    if (stopped) return;
    if (existing && obj.source === "ha" && !editable) return;
    const name = el("input", {
      required: true,
      maxLength: 100,
      value: obj.name || "",
      "aria-label": "Marker name",
    });
    const description = el("textarea", { rows: 3, maxLength: 1000, value: obj.description || "" });
    const group = el("input", {
      maxLength: 100,
      value: obj.category || "",
      placeholder: "Uncategorized",
    });
    group.setAttribute("list", "marker-groups");
    const groups = el(
      "datalist",
      { id: "marker-groups" },
      [
        ...new Set(
          rows()
            .map((o) => o.category)
            .filter(Boolean),
        ),
      ].map((n) => option(n, n)),
    );
    const preview = { icon: obj.icon ?? 350, color: obj.color || "#ffae55" };
    const sample = badge(preview);
    const color = el("input", {
      type: "color",
      value: preview.color,
      oninput: () => {
        preview.color = color.value;
        sample.repaint();
      },
    });
    const choices = art.choices();
    if (!choices.includes(preview.icon)) choices.push(preview.icon);
    const icon = el(
      "select",
      {
        "aria-label": "Icon",
        onchange: () => {
          preview.icon = Number(icon.value);
          sample.repaint();
        },
      },
      choices.map((id) => option(id, iconName(id), id === preview.icon)),
    );
    const scope = el(
      "select",
      { disabled: existing, "aria-label": "Save to" },
      editable
        ? option("ha", "Home Assistant · shared with this save", !existing || obj.source === "ha")
        : null,
      option("local", "This browser only", !editable || (existing && obj.source === "local")),
    );
    const coords = ["X (cm)", "Y (cm)", "Altitude Z (cm)"].map((label, i) =>
      coordinate(label, obj.p[i]),
    );
    const problem = el("span", { class: "bad", role: "alert" }, error);
    const submit = el("button", { type: "submit", class: "primary" }, "Save marker");
    const form = el(
      "form",
      {
        class: "marker-form",
        onsubmit: async (e) => {
          e.preventDefault();
          if (submit.disabled) return;
          const fields = {
            name: name.value.trim(),
            description: description.value.trim(),
            category: group.value.trim(),
            color: color.value,
            icon: Number(icon.value),
            p: coords.map((c) => c.valueAsNumber),
          };
          if (!fields.name) {
            problem.textContent = "Enter a marker name.";
            return;
          }
          submit.disabled = true;
          try {
            const target = existing ? obj : null;
            const item =
              scope.value === "ha"
                ? await write("save_marker", fields, target)
                : writeLocal(target, fields);
            if (!stopped && item) reveal(item);
          } catch (err) {
            problem.textContent = message(err);
            submit.disabled = false;
          }
        },
      },
      field("Save to", scope),
      field("Name", name),
      field("Description", description),
      field("Category", group),
      groups,
      box("appearance", field("Icon", icon), field("Color", color), sample),
      box(
        "coords",
        coords.map((c) => field(c.getAttribute("aria-label"), c)),
      ),
      problem,
      submit,
    );
    show(existing ? "Edit marker" : "New marker", form);
    name.focus();
  }
  function details(obj, row, info) {
    const actions = box("row marker-actions");
    const feedback = el("small", { role: "status" });
    if (obj.source) {
      row.prepend(badge(obj));
      info.append(
        el("small", {}, [sourceName[obj.source], category(obj), iconName(obj.icon, true)].join(" · ")),
      );
      if (obj.description) info.append(box("marker-description", obj.description));
      actions.append(button("Zoom to marker", () => reveal(obj)));
    }
    if (obj.source === "local" || (obj.source === "ha" && editable)) {
      actions.append(
        button("Edit", () => edit(obj, true)),
        button("Delete", () => remove(obj), "bad"),
      );
    }
    if (!obj.source || obj.source === "game" || (obj.source === "local" && editable)) {
      actions.append(button(obj.source ? "Save a copy" : "Add marker", () => edit(obj)));
    }
    if (ctx.options.controls && ctx.card.hass.user?.is_admin) {
      const z = coordinate("Ping altitude (cm)", obj.p[2] ?? 0);
      const ping = button(
        "Ping",
        async () => {
          if (!z.reportValidity()) return;
          ping.disabled = true;
          try {
            await ctx.ws("ping", { settings: { x: obj.p[0], y: obj.p[1], z: z.valueAsNumber } });
            feedback.textContent = "Ping sent.";
          } catch (err) {
            feedback.textContent = message(err);
          } finally {
            ping.disabled = false;
          }
        },
        "primary",
      );
      actions.append(el("label", { class: "altitude" }, "Z (cm)", z), ping);
    }
    info.append(actions, feedback);
  }
  return {
    browse,
    details,
    refresh,
    rows,
    visible,
    matches,
    draw: art.draw,
    setGame(items) {
      game = items.map((o) => ({ ...o, name: o.name || iconName(o.icon), source: "game" }));
      changed();
    },
    dispose() {
      stopped = true;
      unsubscribe?.();
      art.dispose();
      dialog.close();
      window.removeEventListener("satisfactory-pins", localChanged);
      window.removeEventListener("storage", localChanged);
    },
  };
}
