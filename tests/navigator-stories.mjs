import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { preview } from "vite";

// Use the built catalog by default. A running `pnpm storybook` also exercises the dev-only layer.
const dev = process.env.STORYBOOK_URL;
const server = dev
  ? undefined
  : await preview({
      configFile: false,
      base: "/catalog/",
      build: { outDir: process.env.STORYBOOK_DIR ?? "storybook-static" },
      preview: { host: "127.0.0.1", port: 0 },
      logLevel: "error",
    });
const base = new URL(dev || server.resolvedUrls.local[0]);
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(15000);
  const issues = [];
  page.on("pageerror", (error) => issues.push(error.message));
  if (!dev) {
    await page.route(/^https?:/, (route) => {
      const url = new URL(route.request().url());
      if (url.origin === base.origin) return route.continue();
      issues.push(`External request: ${url}`);
      return route.abort();
    });
  }
  const open = (story) =>
    page.goto(new URL(`iframe.html?viewMode=story&id=space-navigator-${story}`, base).href);
  const signal = page.locator("space-navigator");
  const readout = page.locator(".navigator-story pre");
  const read = async () => JSON.parse(await readout.textContent());
  const zero = [0, 0, 0, 0, 0, 0];

  await open("instrument--neutral");
  await signal.locator("canvas").first().waitFor();
  assert.deepEqual((await read()).axes, zero);
  await open("instrument--headless");
  await readout.filter({ hasText: "0.75" }).waitFor();
  const first = await read();
  assert.deepEqual(first.axes, [0, -0.5, 0, 0, 0, 0.75]);
  assert.equal(first.buttons, 2);
  assert.equal(first.source, "manual");
  assert.equal(await signal.evaluate((el) => el.shadowRoot?.childElementCount ?? 0), 0);
  await page.getByRole("button", { name: "Reverse" }).click();
  assert.deepEqual((await read()).axes, [0, 0.5, 0, 0, 0, -0.75]);
  await page.getByRole("button", { name: "Center" }).click();
  const center = await read();
  assert.deepEqual(center.axes, zero);
  assert.equal(center.buttons, 0);
  assert.ok(center.time > first.time);
  await page.getByRole("button", { name: "Apply controls" }).click();
  assert.deepEqual((await read()).axes, first.axes);

  await open("instrument--demo");
  await page.waitForFunction(() => {
    const event = document.querySelector("space-navigator")?.moment;
    return event?.source === "demo" && event.axes.some((axis) => Math.abs(axis) > 0.01);
  });

  // Exercise real manager Controls and check that an axis edit preserves the live instrument.
  await page.goto(new URL("?path=/story/space-navigator-instrument--held-offset", base).href);
  const frame = page.frameLocator("#storybook-preview-iframe");
  const instrument = frame.locator("space-navigator");
  const canvas = await instrument.locator("canvas").first().elementHandle();
  await page.locator("#control-x").press("End");
  const receiver = frame.locator(".navigator-story pre");
  await receiver.filter({ hasText: /\[\s*1,/ }).waitFor();
  assert.deepEqual(
    JSON.parse(await receiver.textContent()).axes,
    [1, -0.5, 0.25, -0.25, 0.5, -0.75],
  );
  assert.ok(await canvas.evaluate((el) => el.isConnected));
  await page.locator("#control-headless").press("Space");
  await frame.locator("space-navigator[headless]").waitFor({ state: "attached" });
  assert.equal(await instrument.locator("canvas").count(), 0);

  const inspector = page.locator('iframe[title="Effect UI inspector"]');
  await open("lab--camera");
  const lock = page.getByRole("button", { name: "Lock camera" });
  await lock.waitFor();
  assert.equal(await lock.getAttribute("aria-pressed"), "true");
  assert.equal(await inspector.count(), 0, "Inspector must be opt-in");
  await open("lab--camera&devtools");
  // Before a scene loads, even a broken payload codec can show the null model.
  await page.waitForFunction(
    () => document.querySelector("at3d-exhibit")?.payload?.id === "observatory",
  );
  await lock.click();
  await page.getByRole("button", { name: "Scope", exact: true }).click();
  await page.locator("space-navigator[headless]").waitFor({ state: "attached" });
  if (dev) {
    const panel = inspector.contentFrame();
    await panel.getByRole("button", { name: "Open the Effect UI inspector" }).click();
    await panel.getByText("Loaded", { exact: true }).first().waitFor();
    await panel.getByText("ToggleScope", { exact: true }).first().waitFor();
    await panel.getByText("headless", { exact: true }).waitFor();
    await panel.getByText("1 change", { exact: true }).waitFor();
    await panel.getByRole("button", { name: "payload", exact: true }).click();
    await panel.getByText("glbBytes", { exact: true }).waitFor();
    const replay = await page.evaluate(async () => {
      const { replayNavigator } = await import("/src/navigator/devtools.ts");
      const { replayed, divergence, model } = await replayNavigator();
      const glb = Object.values(model.payload.models)[0].glb;
      const live = document.querySelector("at3d-exhibit").payload;
      return {
        replayed,
        diverged: !!divergence,
        headless: model.headless,
        locked: model.camera.locked,
        retainsScene: glb instanceof Uint8Array && glb === Object.values(live.models)[0].glb,
      };
    });
    assert.ok(replay.replayed >= 3);
    assert.equal(replay.diverged, false);
    assert.equal(replay.headless, true);
    assert.equal(replay.locked, false);
    assert.equal(replay.retainsScene, true);
  } else {
    assert.equal(await inspector.count(), 0, "Inspector must be absent from production");
  }
  assert.deepEqual(issues, []);
  console.log(
    `Navigator stories, Controls and camera case passed (${dev ? "dev + Effect replay" : "static"}).`,
  );
} finally {
  await browser.close();
  await server?.close();
}
