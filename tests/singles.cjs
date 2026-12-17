const assert = require("node:assert/strict");
const path = require("node:path");

module.exports = async (page, out) => {
  await page.setViewportSize({ width: 900, height: 850 });
  await page.evaluate(() => {
    document.body.replaceChildren();
    document.body.style.cssText =
      "background:#101a22;--card-background-color:#1c2935;--primary-text-color:#f4f7fc;--secondary-text-color:#b6c8d6;--divider-color:#324553;--primary-color:#73b9ff;--success-color:#68d7ae;--error-color:#ff8b84;--warning-color:#ffbd62;--ha-card-border-radius:16px;margin:16px";
    const grid = document.createElement("div");
    grid.style.cssText = "display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px";
    document.body.append(grid);
    const states = { ...window.full.states };
    states["sensor.host_load"] = {
      entity_id: "sensor.host_load",
      state: "42",
      attributes: { friendly_name: "Game host CPU", unit_of_measurement: "%" },
    };
    const add = (source, id, key, value, attrs = {}, domain = "sensor") => {
      const entity_id = domain + "." + source + id + key;
      states[entity_id] = {
        entity_id,
        state: String(value),
        attributes: {
          sf_entry: "one",
          sf_save: "a",
          sf_source: source,
          sf_id: id,
          sf_label: id,
          sf_metric: key,
          friendly_name: key,
          ...attrs,
        },
      };
    };
    add("getFactory", "summary", "productivity", 87);
    add(
      "getGenerators",
      "summary",
      "generator_warning",
      "on",
      { affected: 3, total: 48 },
      "binary_sensor",
    );
    add("getPower", "0", "BatteryDifferential", -100);
    add("getPower", "0", "BatteryTimeEmpty", 2520);
    add("getFactory", "group:Motor", "run", "on", { members: 6 }, "switch");
    const w = Object.values(states).find((s) => s.attributes.sf_metric === "world");
    states[w.entity_id] = { ...w, attributes: { ...w.attributes, controls: true } };
    window.gameWrites = [];
    window.logs = [];
    window.singleHass = {
      ...window.full,
      states,
      callService: async (...args) => window.gameWrites.push(args),
      callApi: async (method, url) => {
        window.logs.push(url);
        const entity_id = url.split("filter_entity_id=")[1];
        return [
          [30, 28, 29, 27, 28, 30, 29, 30].map((state, i) => ({
            entity_id,
            state: String(state),
            last_changed: new Date(Date.now() - (8 - i) * 900000).toISOString(),
          })),
        ];
      },
      callWS: async (msg) => {
        if (msg.layer === "Players")
          return [
            { id: "p1", name: "Aster", Online: true, p: [139200, -88500, 4700] },
            { id: "p2", name: "Rook", Online: false, p: [139200, -76500, 3700] },
          ];
        if (msg.layer === "Machines")
          return [
            [3000, 7000],
            [8000, 10000],
            [-16000, -6500],
            [7000, -7500],
            [-6200, 5000],
          ].map(([x, y]) => ({ name: "Assembler", p: [139200 + x, -88500 + y, 0] }));
        return window.full.callWS(msg);
      },
    };
    const configs = [
      [
        "production-target",
        {
          item: "iron",
          target_rate: 80,
          icons: "symbols",
          warning: 80,
          threshold_direction: "below",
          warning_color: "#ffc76b",
        },
      ],
      ["bottleneck", { icons: "symbols" }],
      ["trend", {}],
      ["player", { player: "Aster" }],
      ["production-line", { recipe: "Motor" }],
      ["storage-depletion", { icons: "symbols" }],
      ["circuit", { circuit: "0", metric: "runtime" }],
      ["circuit", { circuit: "0", metric: "reserve", display: "statistic" }],
      ["metric", { metric: "generator_health" }],
      ["metric", { metric: "factory_efficiency", display: "gauge" }],
      ["mini-map", { player: "p1", layers: ["players", "machines"], height: 145 }],
      ["alert-counter", { severity: "all", display: "statistic" }],
    ];
    window.singles = configs.map(([kind, config], index) => {
      const c = document.createElement("satisfactory-" + kind);
      c.id = "s" + index;
      c.setConfig(config);
      c.hass = window.singleHass;
      grid.append(c);
      return c;
    });
  });
  const cell = (i) => page.locator("#s" + i);
  const change = (i, config) => cell(i).evaluate((c, cfg) => c.setConfig(cfg), config);
  await cell(2).locator(".spark path").waitFor();
  await cell(3).getByText("Online", { exact: true }).waitFor();
  await cell(4).locator(".unit").waitFor();
  await cell(5).locator(".unit").waitFor();
  await cell(10)
    .getByText(/visible/)
    .waitFor({ state: "attached" });
  const values = [/75%/, /-13/, /29.8/, /Online/, /20/, /20 min/, /42/, /550/, /3 \/ 48/, /87/];
  for (const [i, pattern] of values.entries())
    assert.match(await cell(i).locator(".unit-value").innerText(), pattern);
  assert.match(await cell(3).locator(".unit-detail").innerText(), /Z 47 m/);
  assert.equal(await cell(9).locator(".dial").count(), 1);
  assert.equal(
    await cell(0)
      .locator(".meter div")
      .evaluate((e) => e.style.width),
    "75%",
  );
  assert.equal(
    await cell(0)
      .locator(".unit-value")
      .evaluate((e) => getComputedStyle(e).color),
    "rgb(255, 199, 107)",
  );
  assert.equal(await cell(10).locator(".tools").count(), 0);
  assert.match(await page.evaluate(() => window.logs[0]), /averageTickRate/);
  await page.mouse.move(1, 1);
  const picture = async (name) => {
    const b = await page.locator("body > div").first().boundingBox();
    await page.screenshot({
      path: path.join(out, name + ".png"),
      clip: { x: 0, y: 0, width: b.width + 32, height: b.height + 32 },
      fullPage: true,
      animations: "disabled",
    });
  };
  await picture("single-cards");
  await cell(11).locator(".unit").click();
  await cell(11).getByRole("dialog").getByText("Fuse tripped").waitFor();
  await cell(11).evaluate((c) => {
    const states = { ...window.singleHass.states };
    const fuse = Object.values(states).find(
      (s) => s.attributes.sf_metric === "fuse" && s.state === "on",
    );
    states[fuse.entity_id] = { ...fuse, state: "off" };
    c.hass = { ...window.singleHass, states };
  });
  assert.equal(await cell(11).getByRole("dialog").getByText("Fuse tripped").count(), 0);
  await cell(11).evaluate((c) => {
    c.hass = window.singleHass;
  });
  await page.keyboard.press("Escape");
  await change(11, { severity: "critical" });
  assert.equal(await cell(11).locator(".unit-value").innerText(), "1");
  await cell(10).getByRole("button", { name: "Open map" }).click();
  await cell(10).getByRole("dialog").locator("canvas").waitFor();
  await cell(10).getByRole("dialog").getByRole("button", { name: "Browse markers" }).waitFor();
  assert.equal(await cell(10).getByRole("dialog").locator(".mini").count(), 0);
  await page.keyboard.press("Escape");
  await cell(3).locator(".unit").click();
  await cell(3).getByRole("dialog").locator("canvas").waitFor();
  await page.keyboard.press("Escape");
  await change(3, { player: "p2", metric: "altitude" });
  await cell(3)
    .getByText(/Offline/)
    .waitFor();
  await change(4, { recipe: "Motor", product: "extra", tap_action: "toggle" });
  await cell(4).locator(".unit").click();
  assert.deepEqual(await page.evaluate(() => window.gameWrites), []);
  await change(4, { recipe: "Motor", product: "extra", tap_action: "toggle", show_controls: true });
  await cell(4).locator(".unit").waitFor();
  assert.match(await cell(4).locator(".unit-value").innerText(), /^2\s*\/min/);
  page.once("dialog", (d) => d.dismiss());
  await cell(4).locator(".unit").click();
  assert.deepEqual(await page.evaluate(() => window.gameWrites), []);
  page.once("dialog", (d) => d.accept());
  await cell(4).locator(".unit").click();
  assert.deepEqual(await page.evaluate(() => window.gameWrites), [
    ["switch", "turn_off", { entity_id: "switch.getFactorygroup:Motorrun" }],
  ]);
  await change(4, { recipe: "Motor", metric: "running" });
  await cell(4).locator(".unit").click();
  await cell(4).getByRole("dialog").getByText("Byproduct").waitFor();
  await page.keyboard.press("Escape");
  await change(0, {
    item: "iron",
    target_rate: 160,
    display: "gauge",
    orientation: "vertical",
    icon_position: "right",
    threshold_direction: "below",
    critical: 50,
    warning: 80,
    critical_color: "#ee5566",
    background: "transparent",
    show_details: false,
  });
  assert.equal(
    await cell(0)
      .locator(".unit-value")
      .evaluate((e) => getComputedStyle(e).color),
    "rgb(238, 85, 102)",
  );
  assert.equal(await cell(0).locator(".unit-detail").count(), 0);
  assert.equal(
    await cell(0)
      .locator("ha-card")
      .evaluate((e) => getComputedStyle(e).backgroundColor),
    "rgba(0, 0, 0, 0)",
  );
  await change(1, {
    show_name: false,
    show_icon: false,
    display: "statistic",
    tap_action: "none",
    background: "custom",
    background_color: "#abcdef",
  });
  assert.equal(await cell(1).locator("button,.unit-name,.badge").count(), 0);
  assert.equal(
    await cell(1)
      .locator("ha-card")
      .evaluate((e) => getComputedStyle(e).backgroundColor),
    "rgb(171, 205, 239)",
  );
  await change(5, { target: "Computer", source: "depot" });
  await cell(5).getByText("Stable", { exact: true }).waitFor();
  await change(2, { metric: "entity", entity: "sensor.getProdStatsironmade", hours: 3 });
  await cell(2).locator(".spark path").waitFor();
  await change(2, { metric: "entity", entity: "sensor.getProdStatsoldnet" });
  assert.equal(await cell(2).locator(".spark").count(), 0);
  await change(2, { entity: "sensor.host_load" });
  await cell(2).locator(".spark path").waitFor();
  assert.match(await cell(2).locator(".unit-name").innerText(), /Game host CPU/);
  assert.match(await page.evaluate(() => window.logs.at(-1)), /sensor.host_load/);
  await cell(2).evaluate((c) => {
    c.hass = { ...window.singleHass, callApi: async () => [] };
    c.setConfig({ hours: 6 });
  });
  await cell(2).getByText("No recorded history").waitFor();
  await change(9, {
    metric: "factory_efficiency",
    tap_action: "navigate",
    navigation_path: "/lovelace/plant",
  });
  await cell(9).locator(".unit").click();
  assert.equal(new URL(page.url()).pathname, "/lovelace/plant");
  await page.evaluate(() => history.replaceState(null, "", "/"));
  await page.setViewportSize({ width: 390, height: 890 });
  await page.evaluate(
    () => (document.body.firstElementChild.style.gridTemplateColumns = "repeat(2,minmax(0,1fr))"),
  );
  assert.ok(
    await page.evaluate(() => window.singles.every((c) => c.surface.scrollWidth <= c.clientWidth)),
  );
  const invalid = await page.evaluate(() => {
    let rejected = 0;
    for (const cfg of [
      { navigation_path: "//external.invalid" },
      { navigation_path: "javascript:alert(1)" },
      { min: 5, max: 3 },
      { warning: "0" },
      { warning_color: "url(x)" },
      { display: "any" },
      { target_rate: 0 },
    ]) {
      try {
        window.singles[0].setConfig(cfg);
      } catch {
        rejected++;
      }
    }
    document.body.removeAttribute("style");
    return rejected;
  });
  assert.equal(invalid, 7);
};
