import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Effect } from "effect";
import "./register-at3d-hooks.mjs";
import { BAKED_PRESET_ID, DEFAULT_STUDIO_URL, SHOWCASE_THEME_CSS } from "../stories/fixtures.ts";

const [{ loadCatalogPreset }, { loadStaticExhibit }, { bakeTile }] = await Promise.all([
  import("../src/domain/catalog.ts"),
  import("../src/domain/static-import.ts"),
  import("../src/domain/tile-baker.ts"),
]);

const rootDir = fileURLToPath(new URL("..", import.meta.url));
const generatedDir = path.join(rootDir, ".storybook/generated");
const scenesDir = path.join(generatedDir, "scenes");
const bakedDir = path.join(generatedDir, "baked");

// 1. Generate the real static `black-tri` and `tri` fixtures directly from
//    `@use-gpu/at3d`'s own generator script (single source of truth).
const fixtureGenerator = path.join(
  rootDir,
  "node_modules/@use-gpu/at3d/scripts/generate-scene-fixtures.ts",
);
const hookModule = new URL("./register-at3d-hooks.mjs", import.meta.url).href;
execFileSync(process.execPath, ["--import", hookModule, fixtureGenerator, scenesDir], {
  cwd: rootDir,
  stdio: "inherit",
});

// 2. Write static manifests alongside the generated scenes so Studio / Storybook
//    can import them via `loadStaticManifestUrl("./scenes/<name>/manifest.json")`.
await Promise.all([
  writeFile(
    path.join(scenesDir, "black-tri/manifest.json"),
    `${JSON.stringify(
      {
        kind: "scene",
        sceneUrl: "./scene.json",
        sceneUri: "at://did:plc:local/app.at3d.scene/black-triangle",
        sourceLabel: "Static fixture · black-tri",
        models: [
          {
            uri: "at://did:plc:local/app.at3d.model/black-triangle",
            recordUrl: "./model.json",
            glbUrl: "./triangle.glb",
          },
        ],
      },
      null,
      2,
    )}\n`,
  ),
  writeFile(
    path.join(scenesDir, "tri/manifest.json"),
    `${JSON.stringify(
      {
        kind: "scene",
        sceneUrl: "./scene.json",
        sceneUri: "at://did:plc:local/app.at3d.scene/triforce",
        sourceLabel: "Static fixture · tri",
        models: [
          {
            uri: "at://did:plc:local/app.at3d.model/triforce-piece",
            recordUrl: "./model.json",
            glbUrl: "./triforce-piece.glb",
          },
        ],
      },
      null,
      2,
    )}\n`,
  ),
]);

// 3. Bake both the AT3D Sculpture Gallery tile and the static Black Triangle Awakening tile.
const viewerJs = await readFile(path.join(rootDir, "dist/viewer.js"), "utf8");
const studioUrl = (process.env.STUDIO_URL || DEFAULT_STUDIO_URL).replace(/\/+$/, "");

const localFileFetch = async (filePath: string): Promise<Response> => {
  const bytes = await readFile(filePath);
  const contentType = filePath.endsWith(".json")
    ? "application/json; charset=utf-8"
    : "model/gltf-binary";
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: { "content-type": contentType },
  });
};

const [galleryTile, awakeningTile] = await Effect.runPromise(
  Effect.all([
    Effect.gen(function* () {
      const payload = yield* loadCatalogPreset(BAKED_PRESET_ID);
      return yield* bakeTile(payload, SHOWCASE_THEME_CSS, viewerJs, studioUrl);
    }),
    Effect.gen(function* () {
      const payload = yield* loadStaticExhibit(
        {
          kind: "animated-glb",
          glbUrl: path.join(scenesDir, "black-tri/awakening.glb"),
          title: "Black Triangle Awakening",
          description:
            "Reversible glTF animation transitioning dull black -> glossy obsidian -> glowing gold (KHR_animation_pointer, loop + mirror).",
          sourceLabel: "Static fixture · black-tri/awakening.glb",
        },
        localFileFetch,
      );
      return yield* bakeTile(payload, SHOWCASE_THEME_CSS, viewerJs, studioUrl);
    }),
  ]),
);

await mkdir(bakedDir, { recursive: true });
await Promise.all([
  writeFile(path.join(bakedDir, "example.tile"), galleryTile.bytes),
  writeFile(path.join(bakedDir, "awakening.tile"), awakeningTile.bytes),
]);

console.log(
  `Prepared .storybook/generated/baked/example.tile (${galleryTile.bytes.byteLength.toLocaleString()} bytes, ${galleryTile.manifest.uniqueBlocks.length} CID blocks).`,
);
console.log(
  `Prepared .storybook/generated/baked/awakening.tile (${awakeningTile.bytes.byteLength.toLocaleString()} bytes, ${awakeningTile.manifest.uniqueBlocks.length} CID blocks).`,
);
