// Render the standalone map with known screen coordinates and no game server.
const assert = require("node:assert/strict");
const path = require("node:path");

module.exports = async (page, out) => {
  await page.evaluate(() => {
    document.body.replaceChildren();
    document.body.style.cssText = "background:#090f13;max-width:756px;margin:16px";
    const map = document.createElement("satisfactory-map");
    // 375px tall at 100x gives 20 cm/px. Origin at the map center.
    const p = ([x, y]) => [50301.83203125 + 20 * x, 20 * y, 0];
    const belt = (id, run, rate, ...points) => ({
      id,
      run,
      name: "Conveyor Belt",
      direction: 1,
      ItemsPerMinute: rate,
      Length: 3200,
      p: p(points[0]),
      path: points.map(p),
    });
    const pipe = (run, direction, Flow, ...points) => ({
      id: "p" + run,
      run,
      name: "Pipeline Mk.1",
      direction,
      Fluid: "Water",
      PipeNetworkID: 0,
      Flow,
      MaxFlow: 300,
      p: p(points[0]),
      path: points.map(p),
    });
    const snapshot = {
      Belts: [
        belt("a", 0, 270, [-285, -115], [-125, -115]),
        belt("b", 0, 120, [-125, -115], [25, -115], [65, -75], [285, -75]),
        belt("c", 1, 270, [285, -120], [98, -120], [85, -133], [85, -160]),
        belt("d", 2, 120, [-285, -20], [-178, -20], [-135, -63], [-10, -63], [42, -11], [285, -11]),
      ],
      Pipes: [
        pipe(0, -1, 180, [-285, 55], [285, 55]),
        pipe(1, 0, 42, [-285, 115], [-72, 115], [-57, 100], [40, 100]),
        pipe(2, 1, 0, [118, 116], [285, 116]),
      ],
      Machines: [
        { name: "Smelter", p: p([-285, -115]) },
        { name: "Assembler", p: p([285, -11]) },
        { name: "Refinery", p: p([-285, 55]) },
      ],
    };
    window.mapCalls = 0;
    map.hass = {
      ...window.full,
      callWS: async ({ layer }) => {
        window.mapCalls++;
        return snapshot[layer];
      },
    };
    map.setConfig({
      title: "Factory logistics",
      theme: "custom",
      layout: "full",
      layers: Object.keys(snapshot),
      height: 375,
      default_zoom: 100,
      animate_flow_direction: true,
      continuous_belt_pipe: true,
    });
    document.body.append(map);
  });
  const map = page.locator("satisfactory-map");
  const base = map.locator("canvas[aria-label]");
  const overlay = map.locator(".map-flow");
  await map.getByText(/10 visible/).waitFor();
  await overlay.waitFor();
  const samples = await base.evaluate((canvas) => {
    const c = canvas.getContext("2d");
    const sample = (x, y) => Array.from(c.getImageData(360 + x, 187 + y, 1, 1).data);
    return {
      first: sample(-205, -115),
      second: sample(-99, -115),
      other: sample(-205, -20),
      hidden: sample(-125, -112),
      background: sample(-120, -112),
    };
  });
  assert.deepEqual(samples.first, samples.second);
  assert.notDeepEqual(samples.first, samples.other);
  assert.deepEqual(samples.hidden, samples.background);
  const frame = () => overlay.evaluate((c) => c.toDataURL());
  const still = await frame();
  await page.waitForTimeout(100);
  assert.equal(await frame(), still, "reduced motion renders static arrows");
  const lanes = await overlay.evaluate((canvas) => {
    const c = canvas.getContext("2d");
    return [-115, 55, 115, 116].map((y, i) =>
      c.getImageData(i === 3 ? 500 : 80, 187 + y - 4, 125, 9).data.some((v) => v > 0),
    );
  });
  assert.deepEqual(lanes, [true, true, false, false]);
  await map.screenshot({ path: path.join(out, "map-routes.png") });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const pulse = () =>
    overlay.evaluate((canvas) => {
      const c = canvas.getContext("2d");
      return [c.getImageData(120, 302, 1, 1).data[3], c.getImageData(550, 303, 1, 1).data[3]];
    });
  await page.waitForFunction(() => {
    const canvas = document.querySelector("satisfactory-map").shadowRoot.querySelector(".map-flow");
    return canvas.getContext("2d").getImageData(120, 302, 1, 1).data[3] > 0;
  });
  const moving = await frame();
  const positions = () =>
    overlay.evaluate((canvas) => {
      const c = canvas.getContext("2d");
      return [72, 242].map((y) => {
        const line = c.getImageData(120, y, 110, 1).data;
        for (let i = 0; i < line.length; i += 4) if (line[i] > 160 && line[i + 3] > 128) return i / 4;
        return -1;
      });
    });
  const [beltX, pipeX] = await positions();
  await page.waitForTimeout(180);
  const [nextBeltX, nextPipeX] = await positions();
  assert.ok([beltX, pipeX, nextBeltX, nextPipeX].every((x) => x >= 0));
  // The next arrow takes the first one's place when it crosses the sample boundary.
  assert.ok(nextBeltX > beltX || nextBeltX < beltX - 20);
  assert.ok(nextPipeX < pipeX || nextPipeX > pipeX + 20);
  assert.notEqual(await frame(), moving);
  const [unknown, idle] = await pulse();
  assert.ok(unknown > 0);
  assert.equal(idle, 0);
  assert.equal(await page.evaluate(() => window.mapCalls), 3);
  await base.click({ position: { x: 160, y: 72 } });
  await map.getByText(/2 segments.*64 m.*120 items\/min/).waitFor();
  await base.click({ position: { x: 200, y: 242 } });
  await map.getByText(/Water.*Network 0.*180 \/ 300 m³\/min/).waitFor();
  await map.getByRole("searchbox").fill("Water");
  await map.getByText(/3 visible/).waitFor();
  await map.getByText("Map layers and resources").click();
  await map.getByLabel("Pipes", { exact: true }).uncheck();
  await overlay.waitFor({ state: "detached" });
  await map.getByText(/0 visible/).waitFor();
  assert.equal(await map.locator(".map-info").innerText(), "");
  // Keep the canvas stationary while sending touches in viewport coordinates.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await map.evaluate((c) =>
    c.setConfig({ theme: "custom", layout: "full", layers: ["belts"], height: 375, default_zoom: 100 }),
  );
  await map.getByText(/4 visible/).waitFor();
  assert.equal(await overlay.count(), 0);
  const marker = await base.evaluate((canvas) =>
    Array.from(canvas.getContext("2d").getImageData(235, 75, 1, 1).data),
  );
  assert.notDeepEqual(marker, samples.hidden);
  await testGestures(page, base, map.locator(".map-info"));
  await page.setViewportSize({ width: 390, height: 850 });
  assert.equal(await page.evaluate(() => document.body.scrollWidth > innerWidth), false);
};

async function testGestures(page, canvas, info) {
  // Chromium dispatches real pointer capture, move and release events for these contacts.
  const session = await page.context().newCDPSession(page);
  const bounds = await canvas.boundingBox();
  assert.equal(bounds.width, 720, "pinch fixtures use a 720 px canvas");
  const touch = (type, ...points) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: points.map(([id, x, y]) => ({ id, x: bounds.x + x, y: bounds.y + y })),
    });
  const tap = async (x, y) => {
    await touch("touchStart", [0, x, y]);
    await touch("touchEnd");
    return info.locator("small").first().innerText();
  };
  try {
    await touch("touchStart", [0, 190, 220], [1, 290, 220]);
    await touch("touchEnd");
    assert.equal(await info.innerText(), "", "two fingers must never count as a tap");

    // Spread 2× off-center, moving the midpoint from (240, 220) to (280, 250).
    await touch("touchStart", [0, 190, 220], [1, 290, 220]);
    await touch("touchMove", [0, 180, 250], [1, 380, 250]);
    await touch("touchEnd", [1, 380, 250]);
    await touch("touchMove", [0, 210, 260]);
    await touch("touchEnd");
    assert.equal(await info.innerText(), "", "lifting fingers must not inspect the map");
    // The remaining finger panned another (30, 10). The scale is now 10 cm/px.
    assert.equal(await tap(310, 260), "47902, 650, 0");
    assert.equal(await tap(390, 280), "48702, 850, 0");

    // Pinch back to 100× with one finger stationary, then cancel both contacts.
    await touch("touchStart", [0, 210, 260], [1, 410, 260]);
    await touch("touchMove", [0, 310, 260], [1, 410, 260]);
    await touch("touchCancel");
    assert.equal(await tap(440, 280), "49502, 1050, 0");
  } finally {
    await session.detach();
  }

  // Wheel zoom at the last tap gives 16 cm/px. Drag right 40 px, then click 50 px farther.
  await page.mouse.move(bounds.x + 440, bounds.y + 280);
  await page.mouse.wheel(0, -120);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 480, bounds.y + 280, { steps: 5 });
  await page.mouse.up();
  await canvas.click({ position: { x: 530, y: 280 } });
  assert.equal(await info.locator("small").first().innerText(), "50302, 1050, 0");
}
