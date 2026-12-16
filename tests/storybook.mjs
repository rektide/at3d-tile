import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fromUint8Array } from "@atcute/car";
import { chromium } from "playwright-core";
import { preview } from "vite";
import { AMETHYST_THEME_CSS, MOCK_SCENE_URI } from "../stories/fixtures.ts";

const indexJson = JSON.parse(await readFile("storybook-static/index.json", "utf8"));
const storyIds = Object.keys(indexJson.entries ?? {});
function findStoryId(prefix, suffix) {
  const match = storyIds.find((id) => id.startsWith(prefix) && id.endsWith(suffix));
  assert.ok(match, `Expected story matching ${prefix}*${suffix} in ${storyIds.join(", ")}`);
  return match;
}

const server = await preview({
  configFile: false,
  base: "/catalog/",
  build: { outDir: "storybook-static" },
  preview: { host: "127.0.0.1", port: 0 },
  logLevel: "error",
});
const address = server.httpServer.address();
assert.ok(address && typeof address === "object");
const origin = `http://127.0.0.1:${address.port}`;
const base = `${origin}/catalog/`;

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});

/** @type {string[]} */
const issues = [];
/** @type {string[]} */
const consoleLogs = [];

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(15000);

  page.on("pageerror", (error) => issues.push(`pageerror: ${error.message.slice(0, 300)}`));
  page.on("console", (msg) => {
    if (msg.type() === "error" || msg.type() === "warning") {
      consoleLogs.push(`[${msg.type()}] ${msg.text().slice(0, 300)}`);
    }
  });
  await page.route(/^https?:/, (route) => {
    if (new URL(route.request().url()).origin === origin) {
      return route.continue();
    }
    issues.push(`Unexpected external request: ${route.request().url()}`);
    return route.abort();
  });

  const openStory = (id) => page.goto(`${base}iframe.html?viewMode=story&id=${id}`);

  // 1. Default studio story
  await openStory(findStoryId("studio--", "default"));
  await page.locator("at3d-studio").waitFor();
  assert.equal(
    await page.locator("at3d-studio").evaluate((el) => el.shadowRoot),
    null,
    "<at3d-studio> should render in Light DOM",
  );
  assert.notEqual(
    await page.locator("at3d-exhibit").evaluate((el) => el.shadowRoot),
    null,
    "<at3d-exhibit> should render in open Shadow DOM",
  );
  await page.locator("at3d-exhibit h2.title").filter({ hasText: "Triforce Animated" }).waitFor();

  // 2. Mocked ATProto PDS browsing story (play function runs automatically)
  await openStory(findStoryId("studio--", "pds"));
  await page
    .locator("at3d-exhibit h2.title")
    .filter({ hasText: "Alice's Sunlit Gallery" })
    .waitFor();
  await page.locator("at3d-studio .status-bar").filter({ hasText: MOCK_SCENE_URI }).waitFor();

  // 3. Preview presets, manifest, Theme CSS, and live CAR baking from studio
  await openStory(findStoryId("studio--", "theme"));
  await page.waitForFunction(() => {
    const previewEl = document.querySelector("section.preview-frame");
    const manifestEl = document.querySelector("details.manifest-card");
    return (
      previewEl instanceof HTMLElement &&
      previewEl.style.maxWidth === "720px" &&
      manifestEl instanceof HTMLDetailsElement &&
      manifestEl.open
    );
  });
  const studioAccent = await page
    .locator("at3d-exhibit")
    .evaluate((el) => getComputedStyle(el).getPropertyValue("--tile-accent").trim());
  assert.equal(studioAccent, "#38bdf8");

  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: /Bake \.tile/ }).click();
  const download = await downloadPromise;
  const downloadedPath = await download.path();
  assert.ok(downloadedPath, "Expected downloaded .tile path");
  const downloadedBytes = await readFile(downloadedPath);
  const downloadedCar = fromUint8Array(new Uint8Array(downloadedBytes));
  const bakedCar = fromUint8Array(
    new Uint8Array(await readFile("storybook-static/baked/example.tile")),
  );
  const downloadedPaths = Object.keys(downloadedCar.header.data.resources ?? {}).sort();
  const fixturePaths = Object.keys(bakedCar.header.data.resources ?? {}).sort();
  assert.deepEqual(downloadedPaths, fixturePaths, "Studio bake and fixture must list same paths");
  assert.equal(
    downloadedCar.header.data.resources["/viewer.js"].src.$link,
    bakedCar.header.data.resources["/viewer.js"].src.$link,
    "Studio bake and fixture must embed the exact same /viewer.js CID",
  );

  // 4. Exhibit preset stories + Custom Theme CSS
  await openStory(findStoryId("exhibit--", "triforce-animated"));
  await page.locator("at3d-exhibit h2.title").filter({ hasText: "Triforce Animated" }).waitFor();
  assert.equal(
    await page.locator("at3d-exhibit a").getAttribute("href"),
    "https://at3dtile.wisp.place",
  );

  await openStory(findStoryId("exhibit--", "gallery"));
  await page
    .locator("at3d-exhibit h2.title")
    .filter({ hasText: "AT3D Sculpture Gallery" })
    .waitFor();

  await openStory(findStoryId("exhibit--", "awakening"));
  await page
    .locator("at3d-exhibit h2.title")
    .filter({ hasText: "Black Triangle Awakening" })
    .waitFor();

  await openStory(findStoryId("exhibit--", "shrine-scene"));
  await page
    .locator("at3d-exhibit h2.title")
    .filter({ hasText: "Triforce Shrine Scene" })
    .waitFor();

  await openStory(findStoryId("exhibit--", "custom-theme"));
  await page
    .locator("at3d-exhibit h2.title")
    .filter({ hasText: "AT3D Sculpture Gallery" })
    .waitFor();
  const customExhibitAccent = await page
    .locator("at3d-exhibit")
    .evaluate((el) => getComputedStyle(el).getPropertyValue("--tile-accent").trim());
  assert.equal(customExhibitAccent, "#38bdf8");

  console.log("Verified Studio (default, mocked ATProto PDS, presets/manifest/bake) and Exhibits.");

  // 4b. Static manifest import in Studio + Static Fixtures stories (real usegpu-at3d triangle assets)
  await openStory(findStoryId("studio--", "static-manifest-import"));
  await page
    .locator("at3d-exhibit h2.title")
    .filter({ hasText: /^Triforce$/ })
    .waitFor();
  await page
    .locator("details.manifest-card code")
    .filter({ hasText: "/blobs/triforce-piece.glb" })
    .waitFor();

  await openStory(findStoryId("static-fixtures--", "flat-black-triangle"));
  await page.locator("at3d-exhibit h2.title").filter({ hasText: "Flat Black Triangle" }).waitFor();
  await page.locator("at3d-exhibit .badge").filter({ hasText: "Static GLB" }).waitFor();

  await openStory(findStoryId("static-fixtures--", "black-triangle-scene"));
  await page
    .locator("at3d-exhibit h2.title")
    .filter({ hasText: "The Infamous Black Triangle" })
    .waitFor();

  await openStory(findStoryId("static-fixtures--", "black-triangle-awakening"));
  await page
    .locator("at3d-exhibit h2.title")
    .filter({ hasText: "Black Triangle Awakening" })
    .waitFor();

  await openStory(findStoryId("static-fixtures--", "triforce-spin-and-breathe"));
  await page
    .locator("at3d-exhibit h2.title")
    .filter({ hasText: "Triforce Spin & Breathe" })
    .waitFor();

  await openStory(findStoryId("static-fixtures--", "triforce-shared-scene"));
  await page
    .locator("at3d-exhibit h2.title")
    .filter({ hasText: /^Triforce$/ })
    .waitFor();

  console.log("Verified Static Fixtures (black-tri & tri via createStaticAssetSource).");

  // 5. Baked Web Tile Snapshots + Storybook Controls + Rebake
  const awakeningSnapshotId = findStoryId("web-tile--", "animated-awakening");
  await openStory(awakeningSnapshotId);
  const awakeningFrame = page.frameLocator('iframe[title="Baked AT3D exhibit"]');
  await awakeningFrame
    .locator("at3d-exhibit h2.title")
    .filter({ hasText: "Black Triangle Awakening" })
    .waitFor();

  const snapshotId = findStoryId("web-tile--", "snapshot");
  await page.goto(`${base}?path=/story/${snapshotId}`);
  const canvas = page.frameLocator("#storybook-preview-iframe");
  const baked = canvas.frameLocator('iframe[title="Baked AT3D exhibit"]');

  await baked
    .locator("at3d-exhibit h2.title")
    .filter({ hasText: "AT3D Sculpture Gallery" })
    .waitFor();
  assert.equal(
    await baked.locator("at3d-exhibit a").getAttribute("href"),
    "https://at3dtile.wisp.place",
  );
  assert.equal(
    await baked
      .locator("at3d-exhibit")
      .evaluate((el) => getComputedStyle(el).getPropertyValue("--tile-accent").trim()),
    "#38bdf8",
  );

  // Verify Manifest details list verified resources
  await canvas.locator("details.manifest-card summary").click();
  await canvas.locator("details.manifest-card code").filter({ hasText: "/exhibit.json" }).waitFor();
  await canvas
    .locator("details.manifest-card code")
    .filter({ hasText: "/blobs/golden-prism.glb" })
    .waitFor();

  // Edit Draft CSS in Storybook Controls: open snapshot must stay unchanged until Rebake
  const controlEditor = page.locator("#control-draft");
  await controlEditor.waitFor();
  await controlEditor.fill(AMETHYST_THEME_CSS);
  await controlEditor.press("Tab");

  const previewFrame = page.frames().find((frame) => frame.url().includes("/iframe.html"));
  assert.ok(previewFrame, "Expected Storybook preview iframe");
  await previewFrame.waitForFunction(
    (css) => document.querySelector("at3d-baked-story")?.draft === css,
    AMETHYST_THEME_CSS,
  );

  assert.equal(
    await baked
      .locator("at3d-exhibit")
      .evaluate((el) => getComputedStyle(el).getPropertyValue("--tile-accent").trim()),
    "#38bdf8",
    "Editing Controls must preserve the open baked snapshot until Rebake",
  );

  // Click Rebake and verify the isolated iframe loads the freshly rebaked CAR with the new CSS
  await canvas.getByRole("button", { name: "Rebake", exact: true }).click();
  await baked
    .locator("at3d-exhibit h2.title")
    .filter({ hasText: "AT3D Sculpture Gallery" })
    .waitFor();

  const targetFrame = page.frames().find((frame) => frame.url() === "about:srcdoc");
  assert.ok(targetFrame, "Expected isolated about:srcdoc iframe");
  await targetFrame.waitForFunction(() => {
    const el = document.querySelector("at3d-exhibit");
    return (
      el !== null && getComputedStyle(el).getPropertyValue("--tile-accent").trim() === "#c084fc"
    );
  });

  assert.deepEqual(issues, [], `Unexpected Storybook issues: ${issues.join("; ")}`);
  console.log(
    "Verified Baked Web Tile snapshot, CID manifest, Controls draft preservation, and Rebake with 0 errors and 0 external requests.",
  );
} catch (error) {
  if (issues.length > 0) console.error("Captured issues:", issues);
  if (consoleLogs.length > 0) console.error("Captured console:", consoleLogs);
  throw error;
} finally {
  await browser.close();
  await server.close();
}
