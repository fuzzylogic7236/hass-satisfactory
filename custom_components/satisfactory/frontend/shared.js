import { box, button, el, field, note, option } from "./ui.js";

// The two dashboards use the same record API. Local pins and plans stay private.
export function editor(ctx, redraw, navigate) {
  const frame = el(
    "details",
    {},
    el("summary", {}, "Factory areas and equipment groups"),
  );
  const list = box("tools"),
    alerts = note(""),
    controls = box("tools");
  frame.append(list, controls, alerts);
  let records = [],
    mode = "",
    points = [],
    ids = new Set(),
    editing = null,
    editable = false,
    stopped = false;
  const name = el("input", {
    placeholder: "North Industrial Park",
    maxLength: 100,
  });
  const bottom = el("input", { type: "number", placeholder: "Any" });
  const top = el("input", { type: "number", placeholder: "Any" });
  const count = note("");
  const status = () => {
    count.textContent =
      mode === "area"
        ? points.length + " vertices · Tap the map to add a corner"
        : ids.size + " selected · Tap equipment to toggle";
    redraw();
  };
  function start(kind, o) {
    editing = o;
    mode = kind;
    name.value = o?.name || "";
    bottom.value = o?.min ?? "";
    top.value = o?.max ?? "";
    points = o?.points?.slice() || [];
    ids = new Set(o?.ids || []);
    controls.replaceChildren(field("Name", name));
    if (kind === "area")
      controls.append(
        field("Minimum Z (cm)", bottom),
        field("Maximum Z (cm)", top),
        button("Undo corner", () => {
          points.pop();
          status();
        }),
      );
    controls.append(
      button("Clear selection", () => {
        points = [];
        ids.clear();
        status();
      }),
      count,
      button("Save", save, "primary"),
      button("Cancel", cancel),
    );
    status();
  }
  function cancel() {
    mode = "";
    points = [];
    ids.clear();
    editing = null;
    controls.replaceChildren();
    redraw();
  }
  async function save() {
    const value = { name: name.value.trim() };
    if (mode === "area") {
      value.points = points;
      if (bottom.value !== "") value.min = bottom.valueAsNumber;
      if (top.value !== "") value.max = top.valueAsNumber;
    } else value.ids = [...ids];
    await write(mode, value, editing);
  }
  async function write(kind, value, o) {
    try {
      await ctx.ws("edit_place", {
        settings: { kind, value, id: o?.id, version: o?.version },
      });
      cancel();
      await refresh();
    } catch (e) {
      alerts.textContent = e.message || "Could not save";
    }
  }
  async function refresh() {
    try {
      const data = await ctx.ws("places");
      if (stopped) return;
      records = data.records.filter((o) => ["area", "group"].includes(o.kind));
      editable = data.editable;
      alerts.textContent =
        (data.conflicts
          ? data.conflicts + " conflicts · Review in MCP. "
          : "") + (data.sync?.status ? "Sync " + data.sync.status : "");
      list.replaceChildren();
      if (editable)
        list.append(
          button("Draw area", () => start("area")),
          button("Create group", () => start("group")),
        );
      for (const o of records) {
        const r = box(
          "row",
          o.kind === "area"
            ? button(o.name, () => navigate(o.points[0]))
            : el("strong", {}, o.name + " · " + o.ids.length),
        );
        if (editable)
          r.append(
            button("Edit", () => start(o.kind, o)),
            button("Remove", () => {
              if (confirm("Remove " + o.name + "?")) write(o.kind, null, o);
            }),
          );
        list.append(r);
      }
      redraw();
    } catch (e) {
      alerts.textContent = e.message || "Shared records unavailable";
    }
  }
  refresh();
  const timer = setInterval(() => {
    if (!document.hidden && !mode) refresh();
  }, 30000);
  return {
    frame,
    dispose() {
      stopped = true;
      clearInterval(timer);
    },
    pick(p, hit) {
      if (!mode || !editable) return false;
      if (mode === "area") points.push(p.slice(0, 2).map(Math.round));
      else if (
        hit?.obj?.id &&
        ["Machines", "Generators", "Miners", "Switches"].includes(hit.layer)
      ) {
        const id = hit.obj.id;
        if (ids.has(id)) ids.delete(id);
        else ids.add(id);
      }
      status();
      return true;
    },
    selected: (id) => ids.has(id),
    draw(c, screen) {
      c.save();
      for (const o of [
        ...records.filter((x) => x.kind === "area"),
        { name: "", points },
      ]) {
        if (!o.points.length) continue;
        c.beginPath();
        for (const pt of o.points) c.lineTo(...screen(pt));
        c.closePath();
        c.strokeStyle = o.name ? "#80e6db" : "#ffc477";
        c.lineWidth = 2;
        c.stroke();
        c.fillStyle = "#76ddd122";
        c.fill();
        c.fillStyle = c.strokeStyle;
        c.font = "bold 13px system-ui";
        c.fillText(o.name, ...screen(o.points[0]));
        if (!o.name)
          for (const pt of o.points) {
            c.beginPath();
            c.arc(...screen(pt), 4, 0, Math.PI * 2);
            c.fill();
          }
      }
      c.restore();
    },
  };
}

export function sharedPlans(ctx, saved, load, settings) {
  const container = box("tools"),
    feedback = note("");
  async function write(value, plan) {
    try {
      await ctx.ws("edit_place", {
        settings: { kind: "plan", value, id: plan?.id, version: plan?.version },
      });
      await refresh();
    } catch (e) {
      feedback.textContent = e.message || "Unable to share";
    }
  }
  async function refresh() {
    try {
      const { records, editable } = await ctx.ws("places");
      const plans = records.filter((o) => o.kind === "plan");
      container.replaceChildren(el("strong", {}, "Shared inputs"), feedback);
      if (editable)
        container.append(
          button("Share current inputs", () => {
            const name = prompt("Shared plan name")?.trim();
            if (name) write({ name, settings: settings() });
          }),
          button("Copy a local preset", () => {
            const index =
              Number(
                prompt(
                  saved.map((s, i) => i + 1 + ". " + s.name).join("\n") ||
                    "No private presets saved",
                ),
              ) - 1;
            if (saved[index]) write(saved[index]);
          }),
        );
      for (const p of plans)
        container.append(
          box(
            "row",
            button(p.name, () => load(p.settings)),
            editable
              ? button("Remove", () => {
                  if (confirm("Remove shared plan?")) write(null, p);
                })
              : null,
          ),
        );
    } catch (e) {
      container.replaceChildren(note(e.message || "Shared plans unavailable"));
    }
  }
  refresh();
  return container;
}
