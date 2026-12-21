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
        isGameRunning: "on",
        isGamePaused: "off",
        totalGameDuration: 7500,
        gamePhase: "Project Assembly Phase 2",
        activeSchematic: "Schematic 6-7",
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
          if (msg.action === "archive") {
            const {op, metric}=msg.settings;
            const rows = {
              player_history:[{name:"Aster",player:"id",seconds:4500,sessions:1,last_seen:18000}],
              player_sessions:[{name:"Aster",started:13500,seen:18000,seconds:4500,reason:"offline"}],
              player_activity:[{x:0,y:0,n:5}],
              world_timeline:[{t:18000,kind:"research",subject:"Steel",detail:{}}],
            }[op] || (metric?[{t:10000,value:10,low:8,high:11,samples:4},{t:10180,value:20,samples:3}]:["server/native/numConnectedPlayers"]);
            return {rows,areas:[],pending:0,average:15,previous:12,last_write:18000};
          }
          if (msg.action === "storage") {
            const stock = [
              "Iron Plate",
              "Copper Sheet",
              "Wire",
              "Rotor",
              "Steel Pipe",
              "Concrete",
              "Computer",
              "Iron Ore",
            ].map((name, i) => ({
              id: "Desc_" + name.replaceAll(" ", "") + "_C",
              name,
              amount: [600, 1800, 2250, 48, 380, 6500, 125, 410][i],
              stack: 200,
              locations: 1,
              rate: [-30, 12, 5, -1, 0, 100, 0, 0][i],
              smoothed_rate: i === 0 ? -30 : null,
              rate_samples: i === 0 ? 3 : null,
              minutes: i === 0 ? 20 : i === 3 ? 48 : null,
            }));
            return {
              stock,
              unavailable: [],
              paused: false,
              containers: stock.map((item, i) => ({
                id: "Container_" + i,
                name: "Storage Container",
                location: [123, 456, 789],
                amount: i === 1 ? 24 : 4,
                capacity: 24,
                items: [item],
              })),
              depot: stock.map((item, i) => ({
                ...item,
                amount: 100 * (i + 1),
                capacity: 1000,
                minutes: null,
                rate: 0,
              })),
              buffers: [
                {
                  id: "Tank_23",
                  name: "Water",
                  building: "Fluid buffer",
                  fluid: "Desc_Water_C",
                  amount: 150,
                  capacity: 400,
                  inflow: 40,
                  outflow: 50,
                  flow_limit: 300,
                  minutes: 15,
                  rate: -10,
                },
              ],
            };
          }
          if (msg.action === "resources") {
            const data = [
              ["Iron Ore", 0, 720, 645, 780],
              ["Copper Ore", 0, 360, 360, 480],
              ["Coal", 0, 480, 446, 600],
              ["Caterium Ore", 0, 210, 225, 240],
              ["Limestone", 0, 180, 120, 240],
              ["Water", 0, 600, 570, 600],
              ["Iron Ingot", 1, 525, 540, 600],
              ["Copper Ingot", 1, 360, 315, 360],
              ["Steel Ingot", 1, 320, 280, 360],
              ["Concrete", 1, 40, 36, 60],
              ["Caterium Ingot", 1, 70, 65, 75],
              ["Fuel", 1, 160, 144, 200],
              ["Iron Plate", 2, 180, 196, 240],
              ["Wire", 2, 180, 100, 240],
              ["Steel Pipe", 2, 0, 0, 60],
              ["Rotor", 3, 24, 18, 30],
              ["Circuit Board", 3, 12, 15, 15],
              ["Unlisted", null, null, null, null],
            ];
            return {
              has_recipes: true,
              has_production: true,
              items: data.map(([name, level, made, used, capacity]) => ({
                name,
                id: "Desc_" + name.replaceAll(" ", "") + "_C",
                level,
                made,
                used,
                capacity,
                demand: name === "Wire" ? 480 : capacity,
                coverage: name === "Wire" ? 50 : capacity ? 100 : null,
                gap: name === "Wire" ? 240 : 0,
                net: made == null ? null : made - used,
                efficiency: capacity ? (100 * made) / capacity : null,
                recipe:
                  name === "Iron Plate"
                    ? { machine: "Constructor", name, inputs: ["Iron Ingot"], output: 20 }
                    : null,
              })),
            };
          }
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
          if (msg.action === "lines")
            return [
              {
                name: "Motor",
                id: "Motor",
                total: 6,
                running: 4,
                standby: 1,
                products: [
                  { name: "Motor", id: "motor", rate: 20, capacity: 30 },
                  { name: "Byproduct", id: "extra", rate: 2, capacity: 3 },
                ],
              },
            ];
          if (msg.action === "markers") return { markers: [], revision: 0, editable: true };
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
      window.nativeHass = { ...hass, states: { ...states } };
      window.frm = () => {
        add("getSessionInfo", "session", "Session", "world", "Dune Factory", {
          active_save: "a",
          archive: true,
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
            peak_headroom: 120 - i * 100,
            PowerMaxConsumed: 1680 + i * 100,
            peak_risk: i === 2 ? "on" : "off",
            BatteryTimeFull: 900,
            BatteryDifferential: 12,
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
            shards: 12 + i,
            somersloops: i,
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
        add("getFactory", "id", "Assembler", "status", "Producing", { recipe: "Motor", circuit: 0 });
        add("getFactory", "id", "Assembler", "draw", 35);
        add("getFactory", "small", "Smelter", "status", "Idle", {
          circuit: 0,
          diagnostics: ["Low input · Ore"],
        });
        add("getFactory", "small", "Smelter", "draw", 1);
        add("getGenerators", "summary", "Generators", "low_fuel", 3, {
          examples: ["Coal · 18 · Low fuel reserve"],
        });
        add("getPipes", "pipe", "Water line", "status", "Monitoring");
        c.hass = { ...hass, states: { ...states } };
      };
    });
    await page.getByText(/Native server monitoring/).waitFor();
    await page.getByText("2 h 5 min").waitFor();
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
    await page.getByRole("button", { name: "Grid 0", exact: true }).waitFor();
    await page.screenshot({ path: path.join(out, "overview.png") });
    await nav("History");
    await page.getByText("15 average").waitFor();
    const historyView = page.locator(".archive select").first();
    await historyView.selectOption("player_history");
    await page.getByText("offline",{exact:true}).waitFor();
    await page.screenshot({path:path.join(out,"archive.png")});
    await historyView.selectOption("player_activity");
    await page.locator(".archive canvas").waitFor();
    await historyView.selectOption("world_timeline");
    await page.getByText("Steel",{exact:true}).waitFor();
    await nav("Power");
    await page.getByText("-80", { exact: true }).waitFor();
    assert.equal(await page.getByText("15 min", { exact: true }).count(), 3);
    await page.getByText(/No recorder/).waitFor();
    await nav("Production");
    await page.getByText("Iron plate", { exact: true }).waitFor();
    await nav("Resources");
    await page.getByText("18 of 18 items", { exact: false }).waitFor();
    await page.getByText("Iron Ore", { exact: true }).waitFor();
    await page.setViewportSize({ width: 1080, height: 1160 });
    await page.screenshot({ path: path.join(out, "resources.png"), fullPage: true });
    await page.setViewportSize({ width: 390, height: 850 });
    await page.screenshot({ path: path.join(out, "resources-mobile.png"), fullPage: true });
    assert.equal(await page.evaluate(() => document.body.scrollWidth > innerWidth), false);
    await page.setViewportSize({ width: 1080, height: 880 });
    await page.getByLabel("Make level").selectOption("2");
    const tiles = page.locator(".tile");
    assert.equal(await tiles.count(), 3);
    await page.getByLabel("Resource activity").selectOption("gap");
    assert.equal(await tiles.count(), 1);
    assert.match(await tiles.first().innerText(), /Wire/);
    assert.match(await tiles.first().innerText(), /50%/);
    await page.getByLabel("Resource activity").selectOption("short");
    assert.equal(await tiles.count(), 1);
    await tiles.first().click();
    await page.getByRole("dialog").getByText("Example route · Constructor").waitFor();
    await page
      .getByRole("dialog")
      .getByText(/Inputs · Iron Ingot/)
      .waitFor();
    await page.getByRole("dialog").getByText("Close").click();
    await page.getByLabel("Resource activity").selectOption("all");
    await page.getByLabel("Make level").selectOption("all");
    await page.getByLabel("Search resources").fill("steel pipe");
    assert.equal(await page.locator("dialog").evaluate((e) => e.open), false);
    assert.equal(await tiles.count(), 1);
    await page.getByLabel("Search resources").fill("unlisted");
    assert.match(await tiles.first().innerText(), /—/);
    assert.equal(
      await page.evaluate(() => window.calls.filter((m) => m.action === "storage").length),
      0,
    );
    await nav("Storage");
    await page.getByText("8 of 8 shown", { exact: false }).waitFor();
    await page.screenshot({ path: path.join(out, "storage.png") });
    await page.getByLabel("Inventory filter").selectOption("falling");
    assert.equal(await tiles.count(), 2);
    await tiles.first().click();
    await page.getByRole("dialog").getByText("Storage Container · 0").waitFor();
    await page.getByRole("dialog").getByText("20 min").waitFor();
    await page
      .getByRole("dialog")
      .getByText(/3 intervals/)
      .waitFor();
    await page.getByRole("dialog").getByText("Close").click();
    await page.getByRole("button", { name: "Containers", exact: true }).click();
    await page.getByLabel("Inventory filter").selectOption("full");
    assert.equal(await tiles.count(), 1);
    await tiles.first().click();
    await page.getByRole("dialog").getByText("Copper Sheet").waitFor();
    await page.getByRole("dialog").getByText("Close").click();
    await page.getByRole("button", { name: "Dimensional Depot" }).click();
    await page.setViewportSize({ width: 390, height: 850 });
    await page.screenshot({ path: path.join(out, "storage-mobile.png") });
    assert.equal(await page.evaluate(() => document.body.scrollWidth > innerWidth), false);
    await page.getByLabel("Inventory filter").selectOption("low");
    assert.equal(await tiles.count(), 2);
    await page.getByLabel("Search inventory").fill("copper");
    assert.equal(await tiles.count(), 1);
    await page.getByRole("button", { name: "Buffers", exact: true }).click();
    await tiles.first().click();
    await page.getByRole("dialog").getByText("Inflow · m³/min").waitFor();
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1080, height: 880 });
    await nav("Machines");
    await page.getByText("Coal · 18 · Low fuel reserve").waitFor();
    await page.getByLabel("Machine view").selectOption("issues");
    await page.getByText("Low input · Ore").waitFor();
    await page.getByLabel("Machine view").selectOption("draw");
    assert.equal(await page.getByText("Smelter").count(), 0);
    await page.getByText("Motor").waitFor();
    await nav("Fluids");
    await page.getByText("Water line").waitFor();
    await nav("Map");
    await page.getByText(/6 visible/).waitFor();
    await page.getByLabel("Animate flow direction").check();
    await page.getByLabel("Continuous Belt/Pipe").check();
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
    await require("./cards.cjs")(page, out);
    await require("./units.cjs")(page, out);
    await require("./singles.cjs")(page, out);
    await require("./insights.cjs")(page, out);
    await require("./markers.cjs")(page, out);
    await require("./health.cjs")(page, out);
    assert.deepEqual(errors, []);
    console.log(
      "Dashboard passed: native only, admin Recorder download, all nine tabs, resources, storage, interactive layers, planner, mobile.",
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
