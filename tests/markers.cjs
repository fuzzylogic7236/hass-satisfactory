const assert = require("node:assert/strict");
const path = require("node:path");

module.exports = async (page, out) => {
  await page.setViewportSize({ width: 900, height: 910 });
  const customIcon = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const c = canvas.getContext("2d");
    c.fillStyle = "#091018";
    c.fill(new Path2D("M16 0L21 11L32 12L24 20L26 32L16 26L6 32L8 20L0 12L11 11Z"));
    return canvas.toDataURL().split(",")[1];
  });
  await page.route("**/local/satisfactory-marker-icons/9100.png", (route) =>
    route.fulfill({
      contentType: "image/png",
      body: Buffer.from(customIcon, "base64"),
    }),
  );
  await page.evaluate(() => {
    document.body.replaceChildren();
    document.body.style.cssText = "background:#0c1319;margin:22px auto;max-width:840px";
    localStorage.setItem(
      "sf:map:owner:one:a",
      JSON.stringify({ pins: [{ name: "Private pin", p: [49500, 4900, 30] }] }),
    );
    const states = structuredClone(window.full.states);
    Object.values(states).find((s) => s.attributes.sf_metric === "world").attributes.controls = true;
    const game = [
      ["Coastal power", "Power", 352, "#ffb356", 43800, -5400, 940],
      ["West station", "Rail", 356, "#92dffa", 41300, 2600, 2310],
      ["Main base", "Bases", 350, "#82dbb1", 54100, -1800, -240],
      ["Water pumps", "Power", 337, "#72baff", 57900, 4600, 115],
      ["Remote outpost", "Bases", 9100, "#ffada1", 169000, 48000, 110],
    ].map(([name, category, icon, color, x, y, z], i) => ({
      id: String(i),
      name,
      category,
      icon,
      color,
      p: [x, y, z],
    }));
    const shared = new Map();
    const listeners = (window.markerListeners = new Set());
    window.pings = [];
    let revision = 0;
    window.attachMap = (user, admin, layers = ["markers"]) => {
      const map = document.createElement("satisfactory-map");
      map.id = user;
      map.setConfig({
        layers,
        default_zoom: 24,
        height: 480,
        show_controls: true,
        show_layer_controls: false,
      });
      map.hass = {
        ...window.full,
        states,
        user: { id: user, is_admin: admin },
        connection: {
          subscribeMessage: async (callback, request) => {
            if (request.action !== "watch_markers" || request.save !== "a")
              throw Error("wrong subscription");
            listeners.add(callback);
            return () => listeners.delete(callback);
          },
        },
        callWS: async ({ action, settings, layer }) => {
          if (action === "layer") return layer === "Markers" ? game : [];
          if (action === "ping") {
            window.pings.push(settings);
            return true;
          }
          let id = settings?.id;
          if (action === "save_marker" || action === "delete_marker") {
            if (!admin) throw Error("reader attempted a write");
            revision++;
            id ||= "shared" + revision;
            if (action === "save_marker") shared.set(id, { ...settings, id, version: revision });
            else shared.delete(id);
            for (const cb of listeners) cb();
          }
          return { markers: [...shared.values()], id, revision, editable: admin, icons: ["9100.png"] };
        },
      };
      document.body.append(map);
    };
    window.attachMap("owner", true);
  });
  const owner = page.locator("#owner");
  const btn = (target, name) => target.getByRole("button", { name, exact: true });
  const dialog = owner.getByRole("dialog");
  await owner.getByText(/5 visible/).waitFor();
  const base = owner.locator("canvas[aria-label]");
  const px = await base.evaluate((c) => [...c.getContext("2d").getImageData(469, 212, 1, 1).data]);
  assert.deepEqual(px, [130, 219, 177, 255]);
  await base.click({ position: { x: 460, y: 212 } });
  assert.equal(await owner.getByLabel("Ping altitude (cm)").inputValue(), "-240");
  assert.equal(await btn(owner, "Delete").count(), 0);
  await owner.getByLabel("Ping altitude (cm)").fill("1250");
  await btn(owner, "Ping").click();
  await owner.getByText("Ping sent.").waitFor();
  assert.deepEqual(await page.evaluate(() => window.pings), [{ x: 54100, y: -1800, z: 1250 }]);
  await btn(owner, "Browse markers").click();
  await dialog.getByLabel("Power", { exact: true }).uncheck();
  await dialog.getByText("4 of 6 markers").waitFor();
  await btn(dialog, "Close").click();
  await owner.getByText(/3 visible/).waitFor();
  await btn(owner, "Browse markers").click();
  assert.equal(await dialog.getByLabel("Power", { exact: true }).isChecked(), false);
  await btn(dialog, "Show all").click();
  await dialog.getByLabel("Search markers").fill("outpost");
  await btn(dialog, "Zoom to Remote outpost").click();
  await owner.locator(".map-info").getByText("Remote outpost", { exact: true }).waitFor();
  await page.waitForFunction(() =>
    performance.getEntriesByType("resource").some((r) => r.name.endsWith("9100.png")),
  );
  await base.click({ position: { x: 402, y: 240 } });
  await owner.locator(".map-info").getByText("Remote outpost", { exact: true }).waitFor();
  await btn(owner, "Reset").click();
  await base.click({ position: { x: 185, y: 140 } });
  await btn(owner, "Add marker").click();
  assert.equal(await dialog.getByLabel("Save to").inputValue(), "ha");
  await dialog.getByLabel("Marker name").fill("Steel works");
  await dialog.getByLabel("Description").fill("Expand the eastern foundry line.");
  await dialog.getByLabel("Category").fill("Production");
  await dialog.getByLabel("Icon", { exact: true }).selectOption("349");
  await dialog.getByLabel("Color", { exact: true }).fill("#cbadff");
  await dialog.getByLabel("X (cm)").fill("35290");
  await dialog.getByLabel("Y (cm)").fill("-2650");
  await dialog.getByLabel("Altitude Z (cm)").fill("675");
  await page.screenshot({ path: path.join(out, "marker-editor.png") });
  await btn(dialog, "Save marker").click();
  await owner.getByText("Steel works", { exact: true }).waitFor();
  await btn(owner, "Reset").click();
  await owner.getByText(/6 visible/).waitFor();
  await owner.screenshot({ path: path.join(out, "map-markers.png") });
  await btn(owner, "Browse markers").click();
  await page.screenshot({ path: path.join(out, "marker-directory.png") });
  await dialog.getByLabel("Search markers").fill("foundry");
  await btn(dialog, "Zoom to Steel works").click();
  assert.equal(await owner.getByLabel("Ping altitude (cm)").inputValue(), "675");
  await page.evaluate(() => window.attachMap("reader", false, []));
  const reader = page.locator("#reader");
  await btn(reader, "Browse markers").click();
  await reader.getByText("6 of 6 markers").waitFor();
  assert.equal(await reader.getByText("Private pin").count(), 0);
  await btn(reader, "Zoom to Steel works").click();
  assert.equal(await btn(reader, "Edit").count(), 0);
  assert.equal(await btn(reader, "Ping").count(), 0);
  await btn(owner, "Edit").click();
  await dialog.getByLabel("Marker name").fill("Alloy foundry");
  await dialog.getByLabel("Altitude Z (cm)").fill("-400");
  await btn(dialog, "Save marker").click();
  await reader.getByText("Alloy foundry", { exact: true }).waitFor();
  await reader.getByText(/35290, -2650, -400/).waitFor();
  await btn(owner, "Delete").click();
  await btn(dialog, "Delete marker").click();
  await reader.getByText("Alloy foundry", { exact: true }).waitFor({ state: "detached" });
  await page.evaluate(() => document.querySelector("#reader").remove());
  assert.equal(await page.evaluate(() => window.markerListeners.size), 1);
  await page.setViewportSize({ width: 390, height: 844 });
  await btn(owner, "Browse markers").click();
  await btn(dialog, "Zoom to Private pin").click();
  await btn(owner, "Save a copy").click();
  await dialog.getByLabel("Marker name").fill("Rail expansion");
  assert.equal(await dialog.evaluate((n) => n.scrollWidth > n.clientWidth), false);
  await page.screenshot({ path: path.join(out, "marker-mobile.png") });
  await btn(dialog, "Save marker").click();
  await btn(owner, "Browse markers").click();
  await dialog.getByText("7 of 7 markers").waitFor();
  assert.equal(await dialog.evaluate((n) => n.scrollWidth > n.clientWidth), false);
  await page.evaluate(() => document.querySelector("#owner").remove());
  assert.equal(await page.evaluate(() => window.markerListeners.size), 0);
  console.log(
    "Markers passed: game colors, icons, filters, navigation, altitude, shared edits and private pins.",
  );
};
