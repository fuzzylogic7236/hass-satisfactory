// Exercise the native Grid card's CSS sizing and the Sections sizing contract.
const assert = require("node:assert/strict");
const path = require("node:path");
module.exports = async (page, out) => {
  await page.setViewportSize({ width: 780, height: 780 });
  const sizes = await page.evaluate(() => {
    document.body.replaceChildren();
    document.body.style.cssText =
      "margin:16px;background:#f3f5f8;font:14px system-ui;--ha-card-border-radius:16px;--ha-card-box-shadow:0 2px 6px #0001;--card-background-color:#ffffff;--primary-text-color:#182836;--secondary-text-color:#506376;--primary-color:#236ab0;--error-color:#bf3947;--success-color:#16704e;--warning-color:#9c5a08;--divider-color:#dce1e6";
    const grid = document.createElement("div");
    grid.style.cssText =
      "display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr))";
    document.body.append(grid);
    window.infoEvents = [];
    grid.addEventListener("hass-more-info", (e) => window.infoEvents.push(e.detail.entityId));
    const configs = [
      ["metric", { title: "Players" }],
      ["metric", { metric: "averageTickRate" }],
      ["metric", { metric: "gamePhase" }],
      ["circuit", { circuit: 1 }],
      ["circuit", { title: "Battery", circuit: "0", metric: "BatteryPercent" }],
      ["pipe", { network: "pipe" }],
      ["item", { item: "Iron plate", icons: "symbols" }],
      ["item", { item: "copper", metric: "made", icons: "symbols" }],
      ["machine", { machine: "id" }],
      [
        "stock",
        { source: "depot", target: "Desc_IronPlate_C", icons: "symbols", title: "Depot · Plates" },
      ],
      ["stock", { target: "Wire", icons: "symbols" }],
      ["stock", { source: "buffers", target: "Tank_23", icons: "symbols" }],
    ];
    window.tiles = configs.map(([name, opts], i) => {
      const card = document.createElement("satisfactory-" + name);
      card.id = "unit" + i;
      card.hass = window.full;
      card.setConfig(opts);
      grid.append(card);
      return card;
    });
    return window.tiles.map((c) => c.getGridOptions());
  });
  assert.ok(sizes.every((s) => s.columns === 6 && s.min_columns === 3 && s.rows === "auto"));
  const cell = (i) => page.locator("#unit" + i);
  await cell(9).locator(".unit").waitFor();
  await cell(11).locator(".unit").waitFor();
  for (const [i, pattern] of [
    /3 \/ 8/,
    /29.8/,
    /Phase 2/,
    /77/,
    /82/,
    /64/,
    /-13/,
    /75/,
    /Producing/,
    /100/,
    /2,250/,
    /150/,
  ].entries()) {
    assert.match(await cell(i).locator(".unit-value").innerText(), pattern);
    assert.equal(await cell(i).locator("h1,.kicker,nav").count(), 0);
  }
  await cell(6).locator(".unit").click();
  assert.deepEqual(await page.evaluate(() => window.infoEvents), ["sensor.getProdStatsironnet"]);
  await cell(9).locator(".unit").click();
  await cell(9).getByRole("dialog").getByText("Stack size").waitFor();
  await page.keyboard.press("Escape");
  await page.mouse.move(1, 1);
  await cell(9).locator(".unit").blur();
  const screenshot = async (name) => {
    const grid = await page.locator("body > div").first().boundingBox();
    await page.screenshot({
      path: path.join(out, name + ".png"),
      clip: { x: 0, y: 0, width: grid.width + 32, height: grid.height + 32 },
      fullPage: true,
      animations: "disabled",
    });
  };
  const colors = () =>
    cell(0).evaluate((c) => {
      const style = getComputedStyle(c.surface);
      return [style.backgroundColor, style.color, style.borderRadius];
    });
  assert.deepEqual(await colors(), ["rgb(255, 255, 255)", "rgb(24, 40, 54)", "16px"]);
  await screenshot("units-light");
  await page.evaluate(() => {
    for (const [name, value] of Object.entries({
      "card-background-color": "#192630",
      "primary-text-color": "#eff4f9",
      "secondary-text-color": "#b2c5d3",
      "primary-color": "#66baf2",
      "success-color": "#71d7b2",
      "error-color": "#ff8d98",
      "warning-color": "#ffbf62",
      "divider-color": "#344a5b",
    }))
      document.body.style.setProperty("--" + name, value);
    document.body.style.background = "#0e171d";
  });
  assert.deepEqual(await colors(), ["rgb(25, 38, 48)", "rgb(239, 244, 249)", "16px"]);
  await screenshot("units-dark");
  await page.setViewportSize({ width: 375, height: 820 });
  await page.evaluate(
    () => (document.body.firstElementChild.style.gridTemplateColumns = "repeat(2,minmax(0,1fr))"),
  );
  assert.ok(
    await page.evaluate(() => window.tiles.every((c) => c.surface.scrollWidth <= c.clientWidth)),
  );
  await screenshot("units-mobile");
  await cell(0).evaluate((c) =>
    c.setConfig({ theme: "custom", accent_color: "#88ccff", show_icon: false, show_details: false }),
  );
  assert.equal((await colors())[0], "rgb(18, 26, 32)");
  assert.equal(await cell(0).locator(".badge,.unit-detail").count(), 0);
  await cell(0).evaluate((c) => c.setConfig({ metric: "entity", entity: "sensor.getFactoryidstatus" }));
  await cell(0).getByText("Producing", { exact: true }).waitFor();
  await cell(0).evaluate((c) => c.setConfig({ metric: "entity", entity: "sensor.getProdStatsoldnet" }));
  assert.equal(await cell(0).locator(".unit").count(), 0);
  await cell(6).evaluate((c) => c.setConfig({ item: "missing" }));
  assert.equal(await cell(6).locator(".unit").count(), 0);
  await cell(9).evaluate((c) => c.setConfig({ target: "nonexistent" }));
  await cell(9)
    .getByText(/No unique match/)
    .waitFor();
  const isolation = await page.evaluate(async () => {
    const second = {
      entity_id: "binary_sensor.other",
      state: "on",
      attributes: { sf_entry: "two", sf_source: "server", sf_id: "native", sf_metric: "online" },
    };
    const hass = { ...window.full, states: { [second.entity_id]: second, ...window.full.states } };
    const c = window.tiles[0];
    c.hass = hass;
    const specific = { metric: "entity", entity: "sensor.getFactoryidstatus" };
    c.setConfig(specific);
    const owner = c.entry;
    c.setConfig({ ...specific, entry: "two" });
    const leaked = c.surface.textContent.includes("Producing");
    c.setConfig({ metric: "idle" });
    const world = c.entry;
    const { readSnapshot } = await import("/resources.js");
    const calls = [];
    const data = {
      ...hass,
      connection: {},
      callWS: async (msg) => {
        calls.push([msg.entry, msg.save]);
        return msg;
      },
    };
    await Promise.all([
      readSnapshot(data, "one", "a"),
      readSnapshot({ ...data }, "one", "a"),
      readSnapshot(data, "two", "a"),
      readSnapshot(data, "one", "b"),
    ]);
    await readSnapshot(data, "one", "a");
    await Promise.all([
      readSnapshot(data, "one", "a", "players"),
      readSnapshot(data, "one", "a", "layer", "Players"),
      readSnapshot(data, "one", "a", "layer", "Pipes"),
    ]);
    return { owner, leaked, world, calls };
  });
  assert.deepEqual(isolation, {
    owner: "one",
    leaked: false,
    world: "one",
    calls: [
      ["one", "a"],
      ["two", "a"],
      ["one", "b"],
      ["one", "a"],
      ["one", "a"],
      ["one", "a"],
    ],
  });
  const checks = await page.evaluate(() => {
    document.body.replaceChildren();
    const card = document.createElement("satisfactory-server");
    document.body.append(card);
    card.hass = window.full;
    const header = (layout) => {
      card.setConfig({ layout });
      return ["h1", ".kicker"].map((s) => !!card.shadowRoot.querySelector(s));
    };
    const values = [header("standard"), header("compact"), header("full")];
    for (const spec of [{ theme: "invalid" }, { layout: "invalid" }, { accent_color: "url(x)" }]) {
      try {
        card.setConfig(spec);
        values.push(false);
      } catch {
        values.push(true);
      }
    }
    document.body.removeAttribute("style");
    return values;
  });
  assert.deepEqual(checks, [[true, false], [false, false], [true, true], true, true, true]);
};
