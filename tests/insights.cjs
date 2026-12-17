// Exercise comparison windows and alert isolation with real card elements.
const assert = require("node:assert/strict");
const path = require("node:path");

module.exports = async (page, out) => {
  await page.setViewportSize({ width: 960, height: 680 });
  await page.evaluate(() => {
    document.body.replaceChildren();
    document.body.style.cssText =
      "display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:16px;background:#ecf1f5;--card-background-color:white;--primary-color:#076176;--secondary-text-color:#496072;--divider-color:#dce5ec;--error-color:#ac352d;--warning-color:#965800;--ha-card-border-radius:14px";
    const states = { ...window.full.states };
    const add = (id, label, metric, state, data = {}, save = "a") => {
      const domain = typeof state === "string" ? "binary_sensor" : "sensor";
      const entity_id = domain + ".getProdStats" + id + metric;
      states[entity_id] = {
        entity_id,
        state: String(state),
        attributes: {
          sf_source: "getProdStats",
          sf_id: id,
          sf_label: label,
          sf_metric: metric,
          sf_entry: "one",
          sf_save: save,
          ...data,
        },
      };
    };
    add("iron", "Iron plate", "made", 60, { previous_average: 80, change_percent: -25 });
    add("iron", "Iron plate", "sustained_shortage", "on", { shortfall_minutes: 7 });
    add("iron", "Iron plate", "production_anomaly", "on", { drop_percent: 40, baseline_rate: 100 });
    add("copper", "Copper wire", "sustained_shortage", "off");
    add("copper", "Copper wire", "net", -80);
    add("old", "Inactive save", "sustained_shortage", "on", { shortfall_minutes: 180 }, "old");
    const hass = { ...window.full, states };
    window.draw = (kind, config, source) => {
      const card = document.createElement("satisfactory-" + kind);
      card.setConfig(config);
      card.hass = source || hass;
      document.body.append(card);
      return card;
    };
    window.showHistory = (gap, hours = 1) => {
      document.querySelector("satisfactory-trend")?.remove();
      window.draw(
        "trend",
        { hours, compare_previous: true },
        {
          ...window.nativeHass,
          callWS: () => {
            throw Error("No FRM expected");
          },
          callApi: async (method, url) => {
            const entity_id = url.split("filter_entity_id=")[1];
            const start = Date.parse(url.split("period/")[1].split("?")[0]);
            const end = new URL(url, location.href).searchParams.get("end_time");
            window.interval = Date.parse(end) - start;
            return [
              [
                [0, 10],
                [15, gap ? "unavailable" : 30],
                [60, 20],
                [90, 40],
              ].map(([m, v]) => ({
                entity_id,
                state: String(v),
                last_changed: new Date(start + m * 60000 * hours).toISOString(),
              })),
            ];
          },
        },
      );
    };
    window.showHistory(false);
    window.draw("bottleneck", { sustained_only: true, icons: "symbols" });
    window.draw("item", { item: "iron", metric: "made", icons: "symbols", show_comparison: true });
    window.draw("production", {}).style.gridColumn = "1 / -1";
    window.draw("alerts", { limit: 10 }).style.gridColumn = "1 / -1";
  });
  const card = (n) => page.locator("satisfactory-" + n);
  await card("trend").getByText("Avg 30 · Previous 25 (+5)").waitFor();
  assert.equal(await page.evaluate(() => window.interval), 7200000);
  const table = card("production");
  await table.getByText("Short for 7 min").waitFor();
  await table.getByText("-25%").waitFor();
  await card("item")
    .getByText(/Prior avg 80/)
    .waitFor();
  await card("bottleneck").getByText("Short for 7 min").waitFor();
  const alerts = card("alerts");
  assert.equal(await alerts.getByText(/Shortfall/).count(), 1);
  await alerts.getByText("Output down 40% from 100/min").waitFor();
  const filter = table.getByLabel("Production filter");
  for (const value of ["sustained", "anomaly"]) {
    await filter.selectOption(value);
    assert.equal(await table.locator("tbody tr").count(), 1);
    await table.getByText("Iron plate", { exact: true }).waitFor();
  }
  await page.screenshot({ path: path.join(out, "insights.png"), fullPage: true });
  await page.evaluate(() => window.showHistory(true));
  await card("trend").scrollIntoViewIfNeeded();
  await card("trend").getByText("Incomplete comparison history").waitFor();
  await page.evaluate(() => window.showHistory(false, 48));
  await card("trend").scrollIntoViewIfNeeded();
  await card("trend").getByText("Avg 30 · Previous 25 (+5)").waitFor();
  assert.equal(await page.evaluate(() => window.interval), 96 * 3600000);
  await card("bottleneck").evaluate((c) => c.setConfig({ sustained_only: false, icons: "symbols" }));
  await card("bottleneck").getByText("Copper wire").waitFor();
  await page.setViewportSize({ width: 360, height: 800 });
  await page.evaluate(() => (document.body.style.gridTemplateColumns = "minmax(0,1fr)"));
  assert.equal(await page.evaluate(() => document.body.scrollWidth > innerWidth), false);
  console.log(
    "Previous periods, missing history, production signals and sustained bottlenecks passed.",
  );
};
