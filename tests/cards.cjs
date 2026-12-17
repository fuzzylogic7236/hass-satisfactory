// Called by dashboard.cjs with its isolated Home Assistant and FRM fixtures.
const assert = require("node:assert/strict");
const path = require("node:path");

module.exports = async (page, out) => {
  const names = [
    "server",
    "alerts",
    "map",
    "power",
    "production",
    "factory",
    "fluids",
    "planner",
    "resources",
    "storage",
    "metric",
    "item",
    "circuit",
    "pipe",
    "machine",
    "stock",
    "production-target",
    "bottleneck",
    "trend",
    "mini-map",
    "player",
    "production-line",
    "alert-counter",
    "storage-depletion",
  ];
  const card = (name) => page.locator("satisfactory-" + name);
  const first = await page.evaluate((names) => {
    const original = document.querySelector("satisfactory-ops");
    window.full = original.hass;
    original.remove();
    window.calls.length = 0;
    window.items = {};
    window.setAll = (hass) => Object.values(window.items).forEach((c) => (c.hass = hass));
    for (const name of names) {
      const type = "satisfactory-" + name;
      const cls = customElements.get(type);
      const c = (window.items[name] = document.createElement(type));
      c.setConfig({ type: "custom:" + type, ...cls.getStubConfig(window.nativeHass, [], []) });
      c.hass = window.nativeHass;
      document.body.append(c);
    }
    return {
      picker: window.customCards.map((c) => c.type).sort(),
      calls: window.calls,
      native: names.map((n) =>
        window.items[n].shadowRoot.textContent.includes("Enable Ficsit Remote Monitoring"),
      ),
    };
  }, names);
  assert.deepEqual(first.picker, names.map((n) => "satisfactory-" + n).sort());
  assert.deepEqual(first.calls, []);
  assert.deepEqual(
    first.native,
    names.map((n) => !["server", "alerts", "metric", "trend", "alert-counter"].includes(n)),
  );
  await card("server").getByText("3 / 8").waitFor();
  await card("metric").getByText("3 / 8").waitFor();
  await card("server").getByText("Phase 2").waitFor();
  await card("server").getByText("6-7").waitFor();
  await card("alerts").getByText("No active alerts").waitFor();

  await page.evaluate(() => {
    const states = { ...window.full.states };
    const add = (source, id, label, metric, value, domain = "sensor", extra = {}) => {
      const entity_id = domain + "." + source + id + metric;
      states[entity_id] = {
        entity_id,
        state: value,
        attributes: {
          sf_entry: "one",
          sf_source: source,
          sf_metric: metric,
          sf_label: label,
          sf_id: id,
          sf_save: "a",
          friendly_name: label + " " + metric,
          ...extra,
        },
      };
    };
    add("getProdStats", "copper", "Copper wire", "made", "75");
    add("getProdStats", "copper", "Copper wire", "net", "32");
    add("getProdStats", "copper", "Copper wire", "efficiency", "86");
    add("getProdStats", "copper", "Copper wire", "coverage", "50", "sensor", {
      potential_shortfall: 150,
    });
    add("getProdStats", "old", "Inactive save", "net", "-700", "sensor", { sf_save: "old" });
    add("getPower", "0", "Grid 0", "fuse", "on", "binary_sensor");
    add("getPipes", "pipe", "Water line", "fill", "64");
    add("getPipes", "pipe", "Water line", "load", "25");
    add("getPipes", "pipe", "Water line", "flow", "75");
    add("getPipes", "other", "Oil line", "status", "Low tank");
    add("getPipes", "other", "Oil line", "problem", "on", "binary_sensor");
    add("getFactory", "id", "Assembler", "run", "on", "switch");
    add("getSwitches", "east", "East grid", "state", "on", "switch");
    window.full = {
      ...window.full,
      states,
      callApi: async (method, url) => {
        window.historyUrl = url;
        return url
          .split("filter_entity_id=")[1]
          .split(",")
          .map((entity_id, i) =>
            [1, 2, 3].map((j) => ({
              entity_id,
              state: String(40 + i * 35 + j * 5),
              last_changed: new Date(Date.now() - (4 - j) * 900000).toISOString(),
            })),
          );
      },
    };
    window.items.map.setConfig({
      title: "Freight map",
      layers: ["players", "trains"],
      height: 320,
      default_zoom: 2,
      show_search: false,
    });
    window.items.power.setConfig({ circuit: 0, hours: 6, show_switches: true, show_controls: true });
    window.items.planner.setConfig({
      rate: 125,
      objective: "power",
      miner: 3,
      surplus: true,
      item: "Iron plate",
    });
    window.setAll(window.full);
  });
  await card("map").scrollIntoViewIfNeeded();
  await card("map")
    .getByText(/2 visible/)
    .waitFor();
  assert.equal(await card("map").getByRole("searchbox").count(), 0);
  assert.equal(
    await card("map")
      .locator("canvas")
      .evaluate((n) => n.clientHeight),
    320,
  );
  await card("map").getByText("Map layers and resources").click();
  await card("map").getByText("Nodes", { exact: true }).click();
  await card("map")
    .getByText(/3 visible/)
    .waitFor();
  await card("map").getByText("Map layers and resources").click();
  await card("power").locator(".plot").waitFor();
  assert.equal(await card("power").getByText("Grid 1", { exact: true }).count(), 0);
  assert.match(await page.evaluate(() => window.historyUrl), /getPower0PowerProduction/);
  assert.equal(await card("power").getByText("Turn off").count(), 0);
  await card("production").getByText("Copper wire").waitFor();
  await card("production").getByLabel("Production filter").selectOption("gap");
  await card("production").getByText("50%").waitFor();
  assert.equal(await card("production").getByText("Iron plate").count(), 0);
  assert.equal(await card("production").getByText("Inactive save").count(), 0);
  await card("production").getByLabel("Production filter").selectOption("short");
  assert.equal(await card("production").getByText("Copper wire").count(), 0);
  await card("factory").getByText("Motor").waitFor();
  await card("fluids").getByText("Water line").waitFor();
  await card("alerts").getByText("Fuse tripped").waitFor();
  await card("alerts").getByText("Demand coverage · 50%").waitFor();
  await card("alerts").getByText("Low fuel reserves · 3").waitFor();
  await card("alerts")
    .getByText(/Shortfall/)
    .waitFor();
  await card("planner").getByRole("button", { name: "Calculate" }).click();
  await card("planner").getByText("Recipe flow").waitFor();
  await card("resources").scrollIntoViewIfNeeded();
  await card("resources").locator(".tile").first().waitFor();
  assert.equal(await card("resources").locator(".tile").count(), 18);
  await card("resources").getByLabel("Order within each level").selectOption("made");
  assert.match(await card("resources").locator(".tile").first().innerText(), /Iron Ore/);
  await card("resources").getByLabel("Resource activity").selectOption("idle");
  assert.equal(await card("resources").locator(".tile").count(), 1);
  assert.equal(
    await card("resources")
      .locator(".catalog")
      .evaluate((n) => n.scrollWidth > n.clientWidth),
    false,
  );
  await page.evaluate(() => {
    window.iconRequests = [];
    const resource = window.items.resources;
    resource.hass = {
      ...window.full,
      fetchWithAuth: async (url) => {
        window.iconRequests.push(url);
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 2;
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
        return new Response(blob, { status: 200 });
      },
    };
    resource.setConfig({ filter: "idle", icons: "frm" });
  });
  await card("resources").scrollIntoViewIfNeeded();
  await card("resources").locator(".icon").first().scrollIntoViewIfNeeded();
  await card("resources").locator("img").first().waitFor();
  assert.deepEqual(await page.evaluate(() => window.iconRequests), [
    "/api/satisfactory/one/icons/Desc_SteelPipe_C",
  ]);
  await card("resources").evaluate((c) => c.setConfig({ filter: "idle", icons: "local" }));
  await card("resources").scrollIntoViewIfNeeded();
  await card("resources").locator(".icon").first().scrollIntoViewIfNeeded();
  await card("resources").locator("img").first().waitFor();
  assert.equal(
    await page.evaluate(() => window.iconRequests.at(-1)),
    "/local/satisfactory-icons/Desc_SteelPipe_C.png",
  );
  const plan = await page.evaluate(() => window.calls.find((c) => c.action === "solve").settings);
  assert.deepEqual([plan.rate, plan.miner, plan.objective, plan.surplus], [125, 3, "power", true]);
  assert.equal(await page.evaluate(() => document.body.scrollWidth > innerWidth), false);

  await page.setViewportSize({ width: 1250, height: 910 });
  await page.evaluate(() => {
    document.body.style.cssText =
      "background:#090f13;display:grid;gap:12px;grid-template-columns:repeat(3,minmax(0,1fr));align-items:start";
  });
  await page.screenshot({ path: path.join(out, "cards.png"), fullPage: true });
  await page.evaluate(() => {
    document.body.style.cssText =
      "background:#fcfcfc;font:15px system-ui;max-width:440px;margin:18px;--secondary-text-color:#435464";
    Object.values(window.items).forEach((c) => c.remove());
    window.edits = {};
  });
  for (const name of names) {
    const editor = page.locator("satisfactory-card-editor");
    await page.evaluate((name) => {
      const type = "custom:satisfactory-" + name;
      const c = window.items[name];
      const editor = c.constructor.getConfigElement();
      editor.hass = window.full;
      editor.setConfig(Object.freeze({ type, grid_options: { columns: 12 } }));
      editor.addEventListener("config-changed", (e) => {
        if (!e.bubbles || !e.composed) throw Error("Editor event not visible to Home Assistant");
        window.edits[name] = e.detail.config;
        c.setConfig(e.detail.config);
        editor.setConfig(e.detail.config);
      });
      document.body.append(editor);
    }, name);
    await editor.getByLabel("Title", { exact: true }).fill("Custom " + name);
    await editor.getByLabel("Title", { exact: true }).blur();
    await editor.getByLabel("Server", { exact: true }).selectOption("one");
    assert.equal(await editor.getByLabel("Theme", { exact: true }).inputValue(), "inherit");
    if (name === "production-target") {
      await editor.getByLabel("Tracked item").selectOption("iron");
      await editor.getByLabel("Display style").selectOption("gauge");
      await editor.getByLabel("Orientation").selectOption("vertical");
      await editor.getByLabel("Icon position").selectOption("top");
      await editor.getByLabel("Background", { exact: true }).selectOption("custom");
      await editor.getByLabel("Background color").fill("#004488");
      await editor.getByLabel("Threshold direction").selectOption("below");
      await editor.getByLabel("Warning threshold").fill("80");
      await editor.getByLabel("Warning threshold").blur();
      await editor.getByLabel("Warning color").fill("#ffeedd");
      await editor.getByLabel("Tap action").selectOption("navigate");
      await editor.getByLabel("Dashboard path").fill("/dashboard/factory");
      await editor.getByLabel("Dashboard path").blur();
    }
    if (name === "trend") {
      await editor.getByLabel("Reading").selectOption("numConnectedPlayers");
      await editor.getByLabel("Compare average").check();
    }
    if (name === "bottleneck") await editor.getByLabel("Only sustained shortfalls").check();
    if (name === "item") await editor.getByLabel("Compare output").check();
    if (name === "production") await editor.getByLabel("Compare output").uncheck();
    if (name === "production-line")
      await editor.getByLabel("Recipe", { exact: true }).selectOption("Motor");
    if (name === "mini-map") await editor.getByLabel("Follow player").selectOption("id");
    if (name === "player") await editor.getByLabel("Player", { exact: true }).selectOption("id");
    if (name === "alert-counter") await editor.getByLabel("Severity").selectOption("warning");
    if (name === "storage-depletion")
      await editor.getByLabel("Item or building").selectOption("Desc_IronPlate_C");
    if (name === "item") {
      await editor.getByLabel("Tracked item").selectOption("iron");
      await editor.getByLabel("Theme").selectOption("custom");
      await editor.getByLabel("Accent color").fill("#55bbcc");
    }
    if (name === "metric") await editor.getByLabel("Reading").selectOption("averageTickRate");
    if (name === "stock") {
      await editor.getByLabel("Inventory", { exact: true }).selectOption("depot");
      await editor.getByLabel("Item or building").selectOption("Desc_IronPlate_C");
    }
    if (name === "machine") await editor.getByLabel("Machine", { exact: true }).selectOption("id");
    if (name === "pipe") await editor.getByLabel("Pipe network").selectOption("pipe");
    if (name === "circuit") await editor.getByLabel("Circuit", { exact: true }).selectOption("0");
    if (name === "server") await editor.getByLabel("Layout").selectOption("compact");
    if (name === "map") {
      assert.equal(await editor.getByLabel("Animate flow direction").isChecked(), false);
      assert.equal(await editor.getByLabel("Continuous Belt/Pipe").isChecked(), false);
      await editor.getByLabel("Animate flow direction").check();
      await editor.getByLabel("Continuous Belt/Pipe").check();
      await editor.getByLabel("Belts", { exact: true }).check();
      await editor.getByLabel("Pipes", { exact: true }).check();
      await editor.getByLabel("Trains", { exact: true }).check();
      await editor.getByLabel("Map height (px)").fill("510");
      await editor.getByLabel("Map height (px)").blur();
      await page.screenshot({ path: path.join(out, "map-editor.png"), fullPage: true });
    }
    if (name === "alerts") await editor.getByLabel("Severity").selectOption("critical");
    if (name === "production") await editor.getByLabel("Initial filter").selectOption("extra");
    if (name === "factory") await editor.getByLabel("Show game controls").check();
    if (name === "power") await editor.getByLabel("Circuit", { exact: true }).selectOption("1");
    if (name === "fluids") await editor.getByLabel("Only show networks").check();
    if (name === "server") await editor.getByLabel("Show Recorder").check();
    if (name === "planner") await editor.getByLabel("Optimize for").selectOption("power");
    if (name === "resources") await editor.getByLabel("Item images").selectOption("symbols");
    if (name === "storage") {
      await editor.getByLabel("Initial inventory").selectOption("depot");
      await editor.getByLabel("Low fill threshold").fill("25");
      await editor.getByLabel("Low fill threshold").blur();
    }
    const saved = await page.evaluate((name) => window.edits[name], name);
    assert.equal(saved.type, "custom:satisfactory-" + name);
    assert.equal(saved.title, "Custom " + name);
    assert.equal(saved.entry, "one");
    assert.equal(saved.grid_options.columns, 12);
    if (name === "trend") assert.equal(saved.compare_previous, true);
    if (name === "bottleneck") assert.equal(saved.sustained_only, true);
    if (name === "item" || name === "production") assert.equal(saved.show_comparison, name === "item");
    if (name === "production-target")
      assert.deepEqual(
        [
          saved.item,
          saved.display,
          saved.orientation,
          saved.icon_position,
          saved.background_color,
          saved.warning,
          saved.warning_color,
          saved.navigation_path,
        ],
        ["iron", "gauge", "vertical", "top", "#004488", 80, "#ffeedd", "/dashboard/factory"],
      );
    if (name === "item")
      assert.deepEqual([saved.theme, saved.accent_color, saved.item], ["custom", "#55bbcc", "iron"]);
    if (name === "stock") assert.deepEqual([saved.source, saved.target], ["depot", "Desc_IronPlate_C"]);
    if (name === "server") assert.equal(saved.layout, "compact");
    if (name === "storage") {
      assert.equal(saved.source, "depot");
      assert.equal(saved.low_threshold, 25);
    }
    if (name === "map") {
      assert.equal(saved.animate_flow_direction, true);
      assert.equal(saved.continuous_belt_pipe, true);
    }
    await editor.evaluate((e) => e.remove());
  }
  await page.evaluate(() => {
    document.body.style.cssText = "background:#0c1319;max-width:430px";
    window.items.map.setConfig({ ...window.edits.map, show_layer_controls: false });
    document.body.append(...Object.values(window.items));
  });
  await card("alerts").getByText("Critical", { exact: true }).waitFor();
  assert.equal(await card("alerts").getByText("Warning", { exact: true }).count(), 0);
  assert.equal(await card("fluids").getByText("Water line").count(), 0);
  assert.equal(await card("production").getByText("Iron plate").count(), 0);
  await card("server").getByText("Download Recorder YAML").waitFor();
  assert.equal(
    await card("map")
      .locator("canvas")
      .evaluate((n) => n.clientHeight),
    510,
  );
  assert.equal(await card("map").locator("details").count(), 0);
  assert.equal(await card("factory").getByText("Turn off").count(), 0);
  assert.equal(await card("planner").getByLabel("Optimize for").inputValue(), "power");
  const revision = await page.evaluate(() => {
    const { map, factory } = window.items;
    const live = map.live;
    const flip = (save, controls) => {
      const states = { ...window.full.states };
      const w = Object.values(states).find((s) => s.attributes.sf_metric === "world");
      states[w.entity_id] = { ...w, attributes: { ...w.attributes, active_save: save, controls } };
      window.setAll({ ...window.full, states });
    };
    flip("a", false);
    const same = map.live === live;
    flip("a", true);
    const writable = factory.shadowRoot.textContent.includes("Turn off");
    flip("b", true);
    const switched = map.live !== live && map.live.save === "b";
    const stale = factory.shadowRoot.textContent.includes("Motor");
    flip("", false);
    return {
      same,
      writable,
      switched,
      stale,
      stopped: !map.live && !map.dispose && !window.items.planner.live && !window.items.storage.live,
    };
  });
  assert.deepEqual(revision, {
    same: true,
    writable: true,
    switched: true,
    stale: false,
    stopped: true,
  });
  const isolation = await page.evaluate(async () => {
    // Load the entry point twice as a cache refresh would, without duplicating picker entries.
    await import("/dashboard.js?second-load");
    const { power, alerts, map } = window.items;
    const second = {
      entity_id: "binary_sensor.second",
      state: "off",
      attributes: {
        sf_entry: "two",
        sf_metric: "online",
        sf_id: "native",
        sf_source: "server",
        friendly_name: "Offline server",
      },
    };
    const mixed = { ...window.full, states: { [second.entity_id]: second, ...window.full.states } };
    power.hass = mixed;
    power.setConfig({ entry: "two" });
    const noLeak =
      !power.shadowRoot.querySelector("table") &&
      power.shadowRoot.textContent.includes("Enable Ficsit");
    power.setConfig({ hours: 0 });
    const selected = power.entry;
    alerts.hass = mixed;
    alerts.setConfig({ entry: "two" });
    const offline =
      alerts.shadowRoot.textContent.includes("Server offline") &&
      !alerts.shadowRoot.textContent.includes("Shortfall");
    map.hass = mixed;
    map.setConfig({ entry: "removed" });
    const pinnedMissing =
      !map.live && map.shadowRoot.textContent.includes("Selected Satisfactory server unavailable");
    let invalid = 0;
    for (const config of [
      { height: -1 },
      { layers: ["unknown"] },
      { default_zoom: 0 },
      { show_controls: "false" },
      { animate_flow_direction: "true" },
      { continuous_belt_pipe: 1 },
    ]) {
      try {
        map.setConfig(config);
      } catch {
        invalid++;
      }
    }
    return { noLeak, selected, offline, pinnedMissing, invalid, count: window.customCards.length };
  });
  assert.deepEqual(isolation, {
    noLeak: true,
    selected: "one",
    offline: true,
    pinnedMissing: true,
    invalid: 6,
    count: 24,
  });
  await require("./map.cjs")(page, out);
  console.log(
    "All 24 standalone cards, picker entries, editors, native mode, FRM and save isolation passed.",
  );
};
