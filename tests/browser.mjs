import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import CarTileReader from "@dasl/tile-car-reader";
import { chromium } from "playwright-core";

const scratch = ".test-agent/browser";
await mkdir(scratch, { recursive: true });

const MIME_BY_EXT = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
  ".json": "application/json; charset=utf-8",
};

/** @type {CarTileReader | undefined} */
let activeTile;

const server = createServer(async (req, res) => {
  const pathname = new URL(req.url ?? "/", "http://127.0.0.1").pathname;

  if (activeTile) {
    const resource = activeTile.resolvePath(pathname);
    if (resource.ok) {
      res.writeHead(200, {
        ...resource.headers,
        "content-security-policy":
          "default-src 'self' blob: data:; script-src 'self' blob: data: 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; style-src 'self' blob: data: 'unsafe-inline'; connect-src 'self' blob: data:; object-src 'none'; sandbox allow-downloads allow-forms allow-modals allow-same-origin allow-scripts",
      });
      resource.createReadStream().pipe(res);
      return;
    }
    res.writeHead(404).end();
    return;
  }

  if (pathname.startsWith("/studio/")) {
    const rel = pathname.slice("/studio/".length) || "index.html";
    if (rel.includes("..")) {
      res.writeHead(400).end();
      return;
    }
    try {
      const bytes = await readFile(path.resolve("dist", rel));
      const ext = path.extname(rel);
      res.writeHead(200, {
        "content-type": MIME_BY_EXT[ext] ?? "application/octet-stream",
      });
      res.end(bytes);
      return;
    } catch {
      res.writeHead(404).end();
      return;
    }
  }

  res.writeHead(404).end();
});

server.listen(0, "127.0.0.1");
await once(server, "listening");
const address = server.address();
assert.ok(address && typeof address === "object");
const origin = `http://127.0.0.1:${address.port}`;

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
  args: ["--no-sandbox"],
});

try {
  const page = await browser.newPage();
  /** @type {string[]} */
  const pageErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  // 1. Open static studio app under a subpath
  await page.goto(`${origin}/studio/`);
  await page.locator("at3d-studio").waitFor();
  await page.locator("at3d-exhibit").waitFor();

  // Verify Shadow DOM encapsulation of <at3d-exhibit> and Light DOM of <at3d-studio>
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

  // Wait for initial Triforce Animated showcase to load
  await page.locator("at3d-exhibit h2.title").filter({ hasText: "Triforce Animated" }).waitFor();

  // Switch to the AT3D Sculpture Gallery (app.at3d.scene) preset
  await page.getByRole("button", { name: /AT3D Sculpture Gallery/ }).click();
  await page
    .locator("at3d-exhibit h2.title")
    .filter({ hasText: "AT3D Sculpture Gallery" })
    .waitFor();

  // Customize Theme CSS live
  await page.getByRole("button", { name: /Theme CSS/ }).click();
  await page.locator("#theme-css").fill(":host { --tile-accent: #38bdf8; --tile-bg: #07111a; }");

  // Bake real .tile CAR file via the studio UI
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: /Bake \.tile/ }).click();
  const download = await downloadPromise;
  assert.equal(download.suggestedFilename(), "at3d-sculpture-gallery.tile");
  const savedTilePath = path.join(scratch, download.suggestedFilename());
  await download.saveAs(savedTilePath);

  // 2. Reopen the unmodified .tile CAR through @dasl/tile-car-reader with ALL external network blocked
  activeTile = new CarTileReader(savedTilePath);
  await activeTile.open();

  /** @type {string[]} */
  const externalRequests = [];
  await page.route("**/*", (route) => {
    const reqUrl = new URL(route.request().url());
    if (reqUrl.origin === origin || reqUrl.protocol === "data:" || reqUrl.protocol === "blob:") {
      return route.continue();
    }
    externalRequests.push(route.request().url());
    return route.abort();
  });

  await page.goto(`${origin}/`);
  await page
    .locator("at3d-exhibit h2.title")
    .filter({ hasText: "AT3D Sculpture Gallery" })
    .waitFor();

  // Verify baked Theme CSS was applied inside the Shadow Root via adoptedStyleSheets
  const accentColor = await page
    .locator("at3d-exhibit")
    .evaluate((el) => getComputedStyle(el).getPropertyValue("--tile-accent").trim());
  assert.equal(accentColor, "#38bdf8", "Baked --tile-accent CSS override should apply offline");

  // Verify the baked studio link is present
  const studioHref = await page.locator("at3d-exhibit a").getAttribute("href");
  assert.match(studioHref ?? "", /^https:\/\/at3dtile\.wisp\.place$/);

  assert.deepEqual(externalRequests, [], "Baked Web Tile must make zero external network requests");
  assert.deepEqual(pageErrors, [], `Unexpected page errors: ${pageErrors.join("; ")}`);

  console.log(
    `Browser verification passed: studio -> baked ${download.suggestedFilename()} -> offline CAR replay with 0 external requests and 0 page errors.`,
  );
} finally {
  activeTile?.close();
  await browser.close();
  server.close();
}
