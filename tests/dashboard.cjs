// Offline smoke test. Route every request to this checkout or a local fixture.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const files = path.resolve("custom_components/satisfactory/frontend");
const out = path.resolve(".test-artifacts");
fs.mkdirSync(out, { recursive: true });

async function test() {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 1080, height: 880 },
      reducedMotion: "reduce",
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.setDefaultTimeout(4500);
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<style>body{background:#0c1319}</style><script type="module" src="/dashboard.js"></script><satisfactory-ops></satisfactory-ops>',
        });
      const file = path.join(files, path.basename(url.pathname));
      if (!file.endsWith(".js") || !fs.existsSync(file)) return route.fulfill({ status: 404 });
      return route.fulfill({ contentType: "application/javascript", path: file });
    });
    await page.goto("http://sf.test/");
    await page.evaluate(async () => {
      const c = document.querySelector("satisfactory-ops");
      const strategy = customElements.get("ll-strategy-dashboard-satisfactory-ops");
      const def = await strategy.generate({ title: "Demo Server" });
      c.setConfig(def.views[0].cards[0]);
      const states = {};
      window.calls = [];
      const add = (src, id, label, metric, state, extra = {}, domain = "sensor") => {
        const entity_id = domain + "." + src + id + metric;
        states[entity_id] = {
          entity_id,
          state: String(state),
          attributes: {
            sf_entry: "one",
            sf_source: src,
            sf_save: src.startsWith("get") && src !== "getSessionInfo" ? "a" : "",
            sf_id: id,
            sf_label: label,
            sf_metric: metric,
            friendly_name: label + " " + metric,
            ...extra,
          },
        };
      };
      for (const [name, value] of Object.entries({
        online: "on",
        activeSessionName: "Dune Factory",
        numConnectedPlayers: 3,
        playerLimit: 8,
        averageTickRate: 29.8,
        techTier: 5,
      }))
        add(
          "server",
          "native",
          "Server",
          name,
          value,
          name === "online" ? { recording_profile: "balanced" } : {},
        );
      const hass = {
        states,
        user: { id: "local", is_admin: true },
        callApi: async () => [],
        fetchWithAuth: async () => ({ ok: false }),
        callWS: async (msg) => {
          window.calls.push(msg);
          if (
            msg.type === "call_service" &&
            msg.domain === "satisfactory" &&
            msg.service === "get_recorder_yaml" &&
            msg.return_response
          )
            return {
              response: {
                excluded_count: 1,
                server_count: 2,
                yaml: "recorder:\n  exclude:\n    entities:\n      - sensor.renamed_pump\n",
              },
            };
          if (msg.action === "layer") return [{ name: msg.layer, id: "id", p: [3000, 1000, 0] }];
          if (msg.action === "recipes")
            return {
              names: { iron: "Iron plate", ore: "Ore" },
              recipes: [{ id: "a", name: "Plate", unlocked: true, outputs: { iron: 20 } }],
            };
          if (msg.action === "solve")
            return {
              steps: [
                {
                  id: "a",
                  name: "Plate",
                  unlocked: true,
                  machine: "Constructor",
                  clock: 100,
                  count: 3,
                  mw: 12,
                  inputs: { ore: 90 },
                  outputs: { iron: 60 },
                },
              ],
              inputs: [{ item: "ore", rate: 90, count: 2, machine: "Miner", free: 3 }],
              mw: 22,
              reuse: {},
              excess: {},
              demand: { ore: 90, iron: 60 },
            };
          throw Error("No unexpected controls");
        },
      };
      c.hass = hass;
      window.frm = () => {
        add("getSessionInfo", "session", "Session", "world", "Dune Factory", {
          active_save: "a",
          map_interval: 5,
          factory_interval: 60,
          machines: true,
        });
        add("getSessionInfo", "session", "Session", "clock", "14:26");
        add("getSessionInfo", "session", "Session", "days", 104);
        for (let i = 0; i < 3; i++) {
          for (const [k, v] of Object.entries({
            PowerProduction: 1500 + i * 100,
            PowerCapacity: 1800,
            PowerConsumed: 1250 + i * 150,
            load: 69 + i * 8,
            headroom: 550 - i * 150,
            BatteryPercent: 82,
            BatteryCapacity: 100,
            fuse: "off",
          }))
            add("getPower", String(i), "Grid " + i, k, v);
          for (const [k, v] of Object.entries({
            count: 32,
            producing: 25,
            idle: 4,
            standby: 3,
            unpowered: 0,
          }))
            add(
              ["getFactory", "getExtractor", "getGenerators"][i],
              "summary",
              ["Factory", "Extractors", "Generators"][i],
              k,
              v,
            );
        }
        for (const [k, v] of Object.entries({
          made: 60,
          used: 73,
          net: -13,
          efficiency: 100,
          shortage: "on",
        }))
          add("getProdStats", "iron", "Iron plate", k, v);
        add("getFactory", "id", "Assembler", "status", "Producing", { recipe: "Motor" });
        add("getPipes", "pipe", "Water line", "status", "Monitoring");
        c.hass = { ...hass, states: { ...states } };
      };
    });
    await page.getByText(/Native server monitoring/).waitFor();
    assert.equal(await page.evaluate(() => window.calls.length), 0);
    await page.getByText("Balanced recording profile").waitFor();
    const downloadButton = page.getByRole("button", { name: "Download Recorder YAML" });
    const [download] = await Promise.all([page.waitForEvent("download"), downloadButton.click()]);
    assert.equal(download.suggestedFilename(), "satisfactory-recorder.yaml");
    assert.equal(
      fs.readFileSync(await download.path(), "utf8"),
      "recorder:\n  exclude:\n    entities:\n      - sensor.renamed_pump\n",
    );
    await page.evaluate(() => {
      const c = document.querySelector("satisfactory-ops");
      c.hass = { ...c.hass, user: { is_admin: false } };
    });
    assert.equal(await downloadButton.count(), 0);
    await page.evaluate(() => window.frm());
    await downloadButton.waitFor();
    const nav = (name) => page.locator("nav button").getByText(name, { exact: true }).click();
    await page.getByText("Grid 0", { exact: true }).waitFor();
    await page.screenshot({ path: path.join(out, "overview.png") });
    await nav("Power");
    await page.getByText(/No recorder/).waitFor();
    await nav("Production");
    await page.getByText("Iron plate", { exact: true }).waitFor();
    await nav("Machines");
    await page.getByText("Motor").waitFor();
    await nav("Fluids");
    await page.getByText("Water line").waitFor();
    await nav("Map");
    await page.getByText(/6 visible/).waitFor();
    await page.getByText("Nodes", { exact: true }).click();
    await page.getByText(/7 visible/).waitFor();
    await nav("Planner");
    await page.getByText("Calculate", { exact: true }).click();
    await page.getByText("Recipe flow").waitFor();
    await page.screenshot({ path: path.join(out, "planner.png"), fullPage: true });
    await page.setViewportSize({ width: 390, height: 850 });
    await nav("Overview");
    assert.equal(await page.evaluate(() => document.body.scrollWidth > window.innerWidth), false);
    await page.screenshot({ path: path.join(out, "mobile.png"), fullPage: true });
    assert.deepEqual(errors, []);
    console.log(
      "Dashboard passed: native only, admin Recorder download, all seven tabs, interactive layers, planner, mobile.",
    );
  } catch (err) {
    throw err;
  } finally {
    await browser.close();
  }
}
test().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
