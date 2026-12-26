import assert from "node:assert/strict";
import { Effect } from "effect";
import { chromium } from "playwright-core";
import { build } from "vite";
import { loadCatalogPreset } from "../src/domain/catalog.ts";

// Exercise the standalone tile viewer and real WebGPU loop without a HID device.
const [built, model] = await Promise.all([
  build({ configFile: "vite.viewer.config.ts", build: { write: false }, logLevel: "error" }),
  Effect.runPromise(loadCatalogPreset("triforce-animated")),
]);
const viewer = [built].flat()[0].output.find((file) => file.fileName === "viewer.js").code;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: [
    "--no-sandbox",
    "--enable-unsafe-webgpu",
    "--enable-features=Vulkan",
    "--use-angle=vulkan",
    "--use-vulkan=swiftshader",
    "--enable-unsafe-swiftshader",
  ],
});

try {
  const page = await browser.newPage({ viewport: { width: 640, height: 480 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/*", (route) =>
    route.fulfill(
      route.request().url().endsWith("/viewer.js")
        ? { contentType: "text/javascript", body: viewer }
        : {
            contentType: "text/html",
            body: '<!doctype html><script type="module" src="/viewer.js"></script>',
          },
    ),
  );
  await page.goto("http://127.0.0.1/");
  await page.evaluate(
    async (payload) => {
      await customElements.whenDefined("at3d-exhibit");
      const exhibit = document.createElement("at3d-exhibit");
      window.loads = 0;
      window.poses = [];
      exhibit.addEventListener("exhibitloaded", () => window.loads++);
      exhibit.addEventListener("navigator-pose", ({ detail }) => window.poses.push(detail));
      exhibit.payload = { ...payload, glb: new Uint8Array(payload.glb) };
      document.body.append(exhibit);
    },
    {
      ...model,
      glb: [...model.glb],
      playback: { ...model.playback, paused: true, orbitLight: false },
    },
  );

  const exhibit = page.locator("at3d-exhibit");
  const canvas = exhibit.locator("canvas");
  const frames = (count) =>
    page.evaluate(async (n) => {
      for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame);
    }, count);
  const send = (axes, reset = false) =>
    exhibit.evaluate(
      (el, detail) => el.dispatchEvent(new CustomEvent("navigator-camera", { detail })),
      {
        axes,
        speed: 1,
        reset,
      },
    );
  const zero = [0, 0, 0, 0, 0, 0];
  await page.waitForFunction(
    () =>
      window.loads > 0 ||
      document.querySelector("at3d-exhibit").shadowRoot.querySelector(".notice"),
  );
  await frames(16);
  assert.deepEqual(errors, []);
  assert.equal(await exhibit.locator(".notice").count(), 0, await exhibit.innerText());
  const loads = await page.evaluate(() => window.loads);
  const home = await canvas.screenshot();

  await send([0.5, -0.4, 0, 0, 1, 0]);
  await page.waitForFunction(() => window.poses.length >= 4, null, { timeout: 5000 });
  await send(zero);
  await page.waitForFunction(() => window.poses.at(-1)?.moving === false, null, { timeout: 5000 });
  const stopped = await page.evaluate(() => window.poses);
  assert.ok(stopped[3].roll < stopped[0].roll);
  assert.ok(stopped.at(-1).radius < 4.2);
  assert.ok(stopped.at(-1).target[0] > 0);
  await frames(3);
  assert.equal(await page.evaluate(() => window.poses.length), stopped.length);
  const moved = await canvas.screenshot();
  assert.ok(!moved.equals(home), "motion must change pixels even with animation paused");

  await canvas.hover();
  await page.mouse.wheel(0, 120);
  await frames(5);
  await send([1, 0, 0, 0, 0, 0]);
  await frames(3);
  await send(zero);
  await frames(2);
  const afterWheel = await page.evaluate(() => window.poses.at(-1));
  assert.ok(afterWheel.radius > stopped.at(-1).radius, "mouse zoom must resume after release");
  assert.equal(afterWheel.roll, stopped.at(-1).roll);

  await send(zero, true);
  await frames(3);
  const reset = await page.evaluate(() => window.poses.at(-1));
  assert.equal(reset.roll, 0);
  assert.equal(reset.radius, 4.2);
  assert.deepEqual(reset.target, [0, 0.05, 0]);
  assert.ok((await canvas.screenshot()).equals(home), "reset must restore the original frame");
  assert.equal(
    await page.evaluate(() => window.loads),
    loads,
    "camera motion reloaded the exhibit",
  );
  assert.deepEqual(errors, []);
  console.log(
    "Navigator camera: WebGPU motion, release, mouse handoff, reset and stable payload passed.",
  );
} finally {
  await browser.close();
}
