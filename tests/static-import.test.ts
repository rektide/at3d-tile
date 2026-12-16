import { readFile } from "node:fs/promises";
import path from "node:path";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { bundleExhibit } from "../src/domain/exhibit-bundle.ts";
import { importRemoteUrl } from "../src/domain/local-import.ts";
import {
  loadStaticExhibit,
  loadStaticManifestUrl,
  type StaticFetchFn,
} from "../src/domain/static-import.ts";
import { bakeTile } from "../src/domain/tile-baker.ts";

function createInMemoryFetch(
  files: Record<string, { type: string; body: string | Uint8Array }>,
): StaticFetchFn {
  return async (input: string) => {
    const normalized = input.replace(/^https?:\/\/static\.example/, "");
    const entry = files[input] ?? files[normalized];
    if (!entry) return new Response(null, { status: 404, statusText: "Not Found" });
    const payload = typeof entry.body === "string" ? entry.body : new Uint8Array(entry.body);
    return new Response(payload, {
      status: 200,
      headers: { "content-type": entry.type },
    });
  };
}

describe("Static AT3D asset import (via createStaticAssetSource)", () => {
  it("resolves a static app.at3d.scene manifest with shared modelRef and bakes into a CAR", async () => {
    const fakeGlb = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0, 1, 2, 3, 4]);
    const modelUri = "at://did:plc:local/app.at3d.model/triforce-piece";

    const mockFetch = createInMemoryFetch({
      "/scenes/tri/manifest.json": {
        type: "application/json",
        body: JSON.stringify({
          kind: "scene",
          sceneUrl: "./scene.json",
          sceneUri: "at://did:plc:local/app.at3d.scene/triforce",
          models: [
            {
              uri: modelUri,
              recordUrl: "./model.json",
              glbUrl: "./triforce-piece.glb",
            },
          ],
        }),
      },
      "/scenes/tri/scene.json": {
        type: "application/json",
        body: JSON.stringify({
          $type: "app.at3d.scene",
          name: "Triforce",
          description: "Three placements sharing one modelRef.",
          objects: [
            { name: "Power", modelRef: modelUri, transform: { position: [0, 0.433, 0] } },
            { name: "Wisdom", modelRef: modelUri, transform: { position: [-0.5, -0.433, 0] } },
            { name: "Courage", modelRef: modelUri, transform: { position: [0.5, -0.433, 0] } },
          ],
          lights: [{ lightType: "ambient", color: "#263322", intensity: 0.35 }],
          createdAt: "2026-12-11T05:00:00Z",
          updatedAt: "2026-12-11T05:00:00Z",
        }),
      },
      "/scenes/tri/model.json": {
        type: "application/json",
        body: JSON.stringify({
          $type: "app.at3d.model",
          name: "Triforce Piece",
          format: "gltf",
          data: {
            $type: "app.at3d.model#gltfData",
            model: {
              $type: "blob",
              ref: { $link: "blob-triforce" },
              mimeType: "model/gltf-binary",
              size: fakeGlb.byteLength,
            },
          },
          createdAt: "2026-12-11T05:00:00Z",
          updatedAt: "2026-12-11T05:00:00Z",
        }),
      },
      "/scenes/tri/triforce-piece.glb": {
        type: "model/gltf-binary",
        body: fakeGlb,
      },
    });

    const exhibit = await Effect.runPromise(
      loadStaticManifestUrl("https://static.example/scenes/tri/manifest.json", mockFetch),
    );
    expect(exhibit.kind).toBe("scene");
    expect(exhibit.title).toBe("Triforce");
    expect(exhibit.scene?.objects).toHaveLength(3);
    expect(Object.keys(exhibit.models ?? {})).toEqual([modelUri]);
    expect(Array.from(exhibit.models?.[modelUri]?.glb ?? [])).toEqual(Array.from(fakeGlb));

    // Verify 3 placements deduplicate to a single /blobs/triforce-piece.glb resource in the tile
    const bundled = bundleExhibit(exhibit, "");
    expect(bundled.resources.has("/scene.json")).toBe(true);
    expect(bundled.resources.has("/models/triforce-piece.json")).toBe(true);
    expect(bundled.resources.has("/blobs/triforce-piece.glb")).toBe(true);

    const baked = await Effect.runPromise(bakeTile(exhibit, "", "export {};"));
    expect(baked.manifest.maslResources["/blobs/triforce-piece.glb"]?.["content-type"]).toBe(
      "model/gltf-binary",
    );
  });

  it("loads a static GLB and companion scene.json + model.json + .glb via importRemoteUrl", async () => {
    const fakeGlb = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]);
    const mockFetch = createInMemoryFetch({
      "/flat-black-triangle.glb": { type: "model/gltf-binary", body: fakeGlb },
      "/scene.json": {
        type: "application/json",
        body: JSON.stringify({
          $type: "app.at3d.scene",
          name: "Black Triangle",
          objects: [
            {
              name: "Triangle",
              modelRef: "at://did:plc:local/app.at3d.model/black-triangle",
              transform: { position: [0, 0, 0] },
            },
          ],
          createdAt: "2026-12-11T05:00:00Z",
          updatedAt: "2026-12-11T05:00:00Z",
        }),
      },
      "/triangle.glb": { type: "model/gltf-binary", body: fakeGlb },
    });

    const staticModel = await Effect.runPromise(
      loadStaticExhibit(
        {
          kind: "model",
          glbUrl: "https://static.example/flat-black-triangle.glb",
          title: "Flat Black Triangle",
        },
        mockFetch,
      ),
    );
    expect(staticModel.kind).toBe("model");
    expect(staticModel.playback.paused).toBe(true);
    expect(staticModel.glb?.byteLength).toBe(fakeGlb.byteLength);

    const sceneViaRemote = await Effect.runPromise(
      importRemoteUrl(
        "https://static.example/scene.json",
        { glbUrl: "https://static.example/triangle.glb" },
        mockFetch,
      ),
    );
    expect(sceneViaRemote.kind).toBe("scene");
    expect(
      sceneViaRemote.models?.["at://did:plc:local/app.at3d.model/black-triangle"]?.glb?.byteLength,
    ).toBe(fakeGlb.byteLength);
  });

  it("loads generated static triangle fixtures on disk cleanly when present", async () => {
    const manifestPath = path.resolve(".storybook/generated/scenes/tri/manifest.json");
    let hasGenerated = false;
    try {
      await readFile(manifestPath);
      hasGenerated = true;
    } catch {
      hasGenerated = false;
    }
    if (!hasGenerated) return;

    const fsFetch: StaticFetchFn = async (url) => {
      const filePath = url.startsWith("file://") ? new URL(url) : url;
      const bytes = await readFile(filePath);
      return new Response(new Uint8Array(bytes), { status: 200 });
    };

    const exhibit = await Effect.runPromise(
      loadStaticManifestUrl(new URL(`file://${manifestPath}`).href, fsFetch),
    );
    expect(exhibit.title).toBe("Triforce");
    expect(exhibit.scene?.objects).toHaveLength(3);
    const glb = exhibit.models?.["at://did:plc:local/app.at3d.model/triforce-piece"]?.glb;
    expect(glb?.byteLength).toBe(1892);
  });
});
