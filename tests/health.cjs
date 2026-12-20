// Exercise the actual module URL used by HA, including a live picker change.
const assert = require("node:assert/strict");
const path = require("node:path");

module.exports = async (page, out) => {
  await page.setViewportSize({ width: 360, height: 885 });
  const { version } = require("../custom_components/satisfactory/manifest.json");
  const picked = await page.evaluate(async (version) => {
    const dashboard = "/dashboard.js?v=" + version;
    document.body.replaceChildren();
    document.body.style.cssText =
      "margin:12px;background:#f0f2f5;--card-background-color:#fff;--primary-text-color:#142635;--secondary-text-color:#506472;--divider-color:#d7e0e6;--primary-color:#006899;--warning-color:#985601;--ha-card-border-radius:16px";
    window.customCards.push({ type: "unrelated-card" });
    const list = () =>
      window.customCards
        .filter((c) => c.type.startsWith("satisfactory-"))
        .map((c) => c.type)
        .sort();
    await import(dashboard + "&cards=alerts,server,metric,trend,alert-counter");
    const minimal = list();
    const hidden = document.createElement("satisfactory-power");
    hidden.setConfig({ hours: 0 });
    hidden.hass = window.full;
    document.body.append(hidden);
    const power = !!hidden.shadowRoot.querySelector(".page");
    hidden.remove();
    await import(dashboard + "&cards=server,player");
    const custom = list();
    await import(dashboard + "&cards=");
    const empty = list();
    await import(dashboard);
    return {
      minimal,
      custom,
      empty,
      power,
      count: list().length,
      foreign: window.customCards.some((c) => c.type === "unrelated-card"),
    };
  }, version);
  assert.deepEqual(picked, {
    minimal: [
      "satisfactory-alert-counter",
      "satisfactory-alerts",
      "satisfactory-metric",
      "satisfactory-server",
      "satisfactory-trend",
    ],
    custom: ["satisfactory-player", "satisfactory-server"],
    empty: [],
    power: true,
    count: 24,
    foreign: true,
  });
  await page.evaluate(() => {
    const states = { ...window.full.states };
    const server = Object.values(states).find((s) => s.attributes.sf_metric === "online");
    states[server.entity_id] = {
      ...server,
      attributes: { ...server.attributes, health_supported: true },
    };
    window.healthCalls = 0;
    window.healthy = false;
    const ok = { status: "ok", age: 7, latency_ms: 24, failures: 0, interval: 15, scheduled: true };
    window.healthHass = {
      ...window.full,
      connection: {},
      connected: true,
      states,
      callWS: async (msg) => {
        if (msg.action !== "health") throw Error("unexpected " + msg.action);
        window.healthCalls++;
        return {
          server: ok,
          getSessionInfo: ok,
          getPower: window.healthy ? ok : { ...ok, status: "stale", age: 95 },
          getFactory: { ...ok, interval: 60, latency_ms: 112 },
          "live:getStorageInv": { ...ok, scheduled: false, age: 90 },
        };
      },
    };
    const make = (kind, options) => {
      const card = document.createElement("satisfactory-" + kind);
      card.setConfig(options);
      card.hass = window.healthHass;
      document.body.append(card);
      return card;
    };
    window.monitor = make("server", { title: "Server status" });
    window.gridTile = make("circuit", { metric: "reserve" });
    window.gridTile.style.marginTop = "12px";
  });
  const health = page.locator("satisfactory-server");
  const grid = page.locator("satisfactory-circuit");
  await health.getByText("1 issue", { exact: true }).waitFor();
  await health.locator("summary").focus();
  await page.keyboard.press("Enter");
  await health.getByText("Delayed", { exact: true }).waitFor();
  await grid.getByText("Power · Delayed", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.healthCalls), 1);
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  await page.screenshot({ path: path.join(out, "health-mobile.png"), fullPage: true });
  await page.evaluate(() => {
    for (const c of [window.monitor, window.gridTile])
      c.hass = { ...window.healthHass, connected: false };
  });
  await grid.getByText(/Waiting to reconnect/).waitFor();
  assert.equal(await grid.locator(".unit").count(), 0);
  await page.evaluate(() => {
    window.healthy = true;
    for (const c of [window.monitor, window.gridTile]) c.hass = window.healthHass;
  });
  await health.getByText(/Last native update/).waitFor();
  assert.equal(await page.evaluate(() => window.healthCalls), 2);
  assert.equal(await grid.getByText(/Delayed/).count(), 0);
  await health.evaluate((c) => c.setConfig({ show_health: false }));
  assert.equal(await health.locator(".health").count(), 0);
  await page.setViewportSize({ width: 820, height: 620 });
  await page.evaluate(() => {
    document.body.replaceChildren();
    const map = document.createElement("satisfactory-map");
    map.setConfig({
      height: 360,
      default_zoom: 100,
      layers: ["machines", "belts", "pipes"],
      continuous_belt_pipe: true,
    });
    const machines = Array.from({ length: 10000 }, (_, i) => ({
      name: "Assembler",
      id: "m" + i,
      p: [100000 + i, 120000, 0],
    }));
    const routes = Array.from({ length: 3000 }, (_, i) => ({
      name: "Route",
      id: "b" + i,
      p: [165000, i],
      path: [
        [165000, i],
        [170000, i],
        [180000, i],
      ],
    }));
    const crossing = {
      name: "Crossing",
      id: "b",
      p: [-100000, 0],
      path: [
        [-100000, 0],
        [200000, 0],
      ],
    };
    window.layerReads = 0;
    map.hass = {
      ...window.full,
      callWS: async ({ layer }) => {
        window.layerReads++;
        return layer === "Machines" ? machines : layer === "Belts" ? [crossing, ...routes] : routes;
      },
    };
    document.body.append(map);
  });
  const map = page.locator("satisfactory-map");
  await map.getByText(/^1 visible/).waitFor();
  const canvas = map.locator("canvas[aria-label]");
  await canvas.focus();
  await page.keyboard.press("Enter");
  await map.getByText("Crossing", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await map.getByText("Crossing", { exact: true }).count(), 0);
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowDown");
  await map.getByText(/^0 visible/).waitFor();
  await page.keyboard.press("Home");
  await map.getByText(/^1 visible/).waitFor();
  await page.keyboard.press("=");
  await map.getByText(/200×/).waitFor();
  assert.equal(await page.evaluate(() => window.layerReads), 3);
  console.log("Picker levels, health UI, reconnect, mobile and 16,001-object keyboard map passed.");
};
