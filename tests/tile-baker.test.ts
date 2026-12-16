import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import CarTileReader from "@dasl/tile-car-reader";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { loadCatalogPreset } from "../src/domain/catalog.ts";
import {
  EXHIBIT_MANIFEST_PATH,
  VIEWER_PATH,
  bundleExhibit,
  loadExhibitFromTile,
} from "../src/domain/exhibit-bundle.ts";
import { bakeTile } from "../src/domain/tile-baker.ts";

async function readStreamBytes(stream: NodeJS.ReadableStream): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of stream) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : Uint8Array.from(chunk));
  }
  const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

describe("AT3D Web Tile baking & offline replay", () => {
  it("bakes an animated GLB exhibit into a readable DASL CAR and replays it offline", async () => {
    const payload = await Effect.runPromise(loadCatalogPreset("triforce-animated"));
    expect(payload.kind).toBe("animated-glb");
    expect(payload.glb?.byteLength).toBeGreaterThan(500);

    const themeCss = ":host { --tile-accent: #ff00aa; }";
    const fakeViewerJs = "console.log('at3d-viewer-stub');";
    const baked = await Effect.runPromise(
      bakeTile(payload, themeCss, fakeViewerJs, "https://at3dtile.wisp.place"),
    );

    expect(baked.filename).toBe("triforce-animated.tile");
    expect(baked.manifest.maslResources["/"]).toBeDefined();
    expect(baked.manifest.maslResources[VIEWER_PATH]).toBeDefined();
    expect(baked.manifest.maslResources[EXHIBIT_MANIFEST_PATH]).toBeDefined();
    expect(baked.manifest.maslResources["/blobs/model.glb"]?.["content-type"]).toBe(
      "model/gltf-binary",
    );

    const scratchRoot = path.resolve(".test-agent/vitest");
    await mkdir(scratchRoot, { recursive: true });
    const tmpDir = await mkdtemp(path.join(scratchRoot, "animated-"));
    try {
      const tilePath = path.join(tmpDir, baked.filename);
      await writeFile(tilePath, baked.bytes);

      const reader = new CarTileReader(tilePath);
      await reader.open();
      try {
        const rootRes = reader.resolvePath("/");
        expect(rootRes.ok).toBe(true);
        if (!rootRes.ok) throw new Error("Expected / resource in CAR");
        const rootHtml = new TextDecoder().decode(
          await readStreamBytes(rootRes.createReadStream()),
        );
        expect(rootHtml).toContain('<at3d-exhibit manifest-path="/exhibit.json"></at3d-exhibit>');
        expect(rootHtml).toContain('<script type="module" src="/viewer.js"></script>');

        const replayed = await Effect.runPromise(
          loadExhibitFromTile(EXHIBIT_MANIFEST_PATH, async (resourcePath) => {
            const resolved = reader.resolvePath(resourcePath);
            if (!resolved.ok) return new Response(null, { status: 404 });
            const bytes = await readStreamBytes(resolved.createReadStream());
            return new Response(new Uint8Array(bytes), {
              status: 200,
              headers: resolved.headers as Record<string, string>,
            });
          }),
        );

        expect(replayed.manifest.title).toBe("Triforce Animated");
        expect(replayed.manifest.themeCss).toBe(themeCss);
        expect(replayed.manifest.studioUrl).toBe("https://at3dtile.wisp.place");
        expect(replayed.payload.glb?.byteLength).toBe(payload.glb?.byteLength);
      } finally {
        reader.close();
      }
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("bakes an app.at3d.scene exhibit with model records and GLB blobs into a CAR", async () => {
    const payload = await Effect.runPromise(loadCatalogPreset("at3d-gallery"));
    expect(payload.kind).toBe("scene");
    expect(payload.scene?.objects?.length).toBeGreaterThanOrEqual(8);

    const bundled = bundleExhibit(payload, "", "https://at3dtile.wisp.place");
    expect(bundled.resources.has("/scene.json")).toBe(true);
    expect(bundled.resources.has("/models/golden-prism.json")).toBe(true);
    expect(bundled.resources.has("/blobs/golden-prism.glb")).toBe(true);

    const baked = await Effect.runPromise(
      bakeTile(payload, ":host { --tile-bg: #10151f; }", "export {};"),
    );

    const scratchRoot = path.resolve(".test-agent/vitest");
    await mkdir(scratchRoot, { recursive: true });
    const tmpDir = await mkdtemp(path.join(scratchRoot, "scene-"));
    try {
      const tilePath = path.join(tmpDir, baked.filename);
      await writeFile(tilePath, baked.bytes);

      const reader = new CarTileReader(tilePath);
      await reader.open();
      try {
        const replayed = await Effect.runPromise(
          loadExhibitFromTile(EXHIBIT_MANIFEST_PATH, async (resourcePath) => {
            const resolved = reader.resolvePath(resourcePath);
            if (!resolved.ok) return new Response(null, { status: 404 });
            const bytes = await readStreamBytes(resolved.createReadStream());
            return new Response(new Uint8Array(bytes), {
              status: 200,
              headers: resolved.headers as Record<string, string>,
            });
          }),
        );

        expect(replayed.payload.kind).toBe("scene");
        expect(replayed.payload.scene?.name).toBe("AT3D Sculpture Gallery");
        const modelUris = Object.keys(replayed.payload.models ?? {});
        expect(modelUris).toHaveLength(1);
        expect(replayed.payload.models?.[modelUris[0]]?.glb?.byteLength).toBeGreaterThan(200);
      } finally {
        reader.close();
      }
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});
