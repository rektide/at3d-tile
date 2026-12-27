import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readGlbDocument } from "@use-gpu/at3d/core";
import { chromium } from "playwright-core";
import { preview } from "vite";

// Exercise the shipped app without hardware. Override NAVIGATOR_URL to test a live dev server.
const server = process.env.NAVIGATOR_URL
  ? undefined
  : await preview({ preview: { host: "127.0.0.1", port: 0 } });
const base = process.env.NAVIGATOR_URL ?? server.resolvedUrls.local[0];
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--enable-unsafe-webgpu", "--enable-features=Vulkan", "--use-angle=vulkan"],
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  if (process.env.DEBUG_GPU)
    page.on("console", (message) => console.log(message.text().slice(0, 500)));
  page.on("pageerror", (error) => {
    if (errors.includes(error.message)) return;
    errors.push(error.message);
    console.error(error);
  });
  await page.goto(new URL("?navigator&source=manual&headless", base).href);
  const instrument = page.locator("space-navigator");
  const viewport = page.locator("at3d-exhibit");
  await instrument.waitFor({ state: "attached", timeout: 10000 });
  assert.equal(await instrument.evaluate((el) => !!el.shadowRoot?.childElementCount), false);
  await viewport.locator("canvas").waitFor();
  await viewport.evaluate((el) => {
    window.commands = [];
    window.poses = [];
    el.addEventListener("navigator-camera", ({ detail }) => window.commands.push(detail));
    el.addEventListener("navigator-pose", ({ detail }) => window.poses.push(detail));
  });

  // Keep holding a command while the scope is attached; its lifecycle must not restart input.
  await page.keyboard.down("w");
  await page.waitForFunction(() => window.commands.at(-1)?.axes[1] < 0);
  await page.waitForFunction(
    () => window.poses.filter((pose) => pose.moving).length > 2,
    undefined,
    { timeout: 10000 },
  );
  const approach = await page.evaluate(() => window.poses.filter((pose) => pose.moving));
  assert.ok(approach.at(-1).radius < approach[0].radius, "held W must dolly in on the exhibit");
  const scope = page.getByRole("button", { name: "Scope" });
  await scope.click();
  await instrument.locator("canvas").first().waitFor();
  assert.ok(await instrument.evaluate((el) => el.moment.axes[1] < 0));
  await page.keyboard.up("w");
  await page.waitForFunction(() => !window.poses.at(-1).moving);

  // Button actions fire once per rising edge, even with reports continuing during a hold.
  const lock = page.getByRole("button", { name: /Lock camera/ });
  await instrument.evaluate((el) => {
    el.setMoment([0.6, 0, 0, 0.4, 0, 0], 2);
    el.setMoment([0.7, 0, 0, 0.4, 0, 0], 2);
  });
  await page.waitForFunction(() => window.commands.at(-1).axes.every((x) => x === 0));
  assert.equal(await lock.getAttribute("aria-pressed"), "true");
  assert.equal(await instrument.evaluate((el) => el.moment.axes[0]), 0.7);
  await lock.click();
  await page.waitForFunction(() => window.commands.at(-1).axes[0] === 0.7);
  await instrument.evaluate((el) => el.setMoment([0, 0, 0, 0, 0, 0], 1));
  await page.waitForFunction(() => window.commands.some((command) => command.reset));
  await page.waitForFunction(() => window.poses.at(-1).radius === 6.2);

  await page.getByLabel("Input").selectOption("demo");
  await page.waitForFunction(() =>
    document.querySelector("space-navigator").moment.axes.some((value) => Math.abs(value) > 0.1),
  );
  await scope.click();
  assert.equal(await instrument.locator("canvas").count(), 0);
  await page.getByLabel("Input").selectOption("manual");
  await page.keyboard.down("u");
  await page.waitForFunction(() => window.commands.at(-1).axes[4] < 0);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  assert.ok(await page.evaluate(() => window.commands.at(-1).axes.every((x) => x === 0)));
  await page.keyboard.up("u");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));

  await page.getByLabel("Scene", { exact: true }).selectOption("black-triangle-awakening");
  await viewport
    .locator("h2.title")
    .filter({ hasText: "Black Triangle Awakening" })
    .waitFor({ state: "attached" });
  await page.getByLabel("Scene", { exact: true }).selectOption("woodland-shrine");
  await page.getByLabel("Construction view").selectOption("platform");
  await page.getByRole("button", { name: "Dimensions" }).click();
  await page.getByLabel("Width", { exact: true }).press("End");
  await page.getByLabel("Steps", { exact: true }).press("End");
  await page.getByRole("button", { name: "Save GLB" }).waitFor();
  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save GLB" }).click();
  const download = await saved;
  assert.equal(download.suggestedFilename(), "woodland-shrine-platform.glb");
  const glb = await readGlbDocument(await readFile(await download.path()));
  const parts = glb
    .getRoot()
    .listNodes()
    .map((node) => node.getName().split("/")[0]);
  assert.deepEqual(new Set(parts), new Set(["slab", "corner", "edge", "stairs"]));
  assert.equal(await page.getByLabel("Steps", { exact: true }).inputValue(), "6");
  await page.setViewportSize({ width: 360, height: 800 });
  await scope.click();
  await instrument.locator("canvas").first().waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  console.log(
    "SpaceNavigator browser checks passed: held input, scope, button edges, focus, scenes, kit export and mobile layout.",
  );
} finally {
  await browser.close();
  await server?.close();
}
