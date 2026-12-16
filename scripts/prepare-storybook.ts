import { readFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";
import { Effect } from "effect";
import { BAKED_PRESET_ID, DEFAULT_STUDIO_URL, SHOWCASE_THEME_CSS } from "../stories/fixtures.ts";

// `@use-gpu/at3d` ships TypeScript sources with extensionless relative imports
// inside `node_modules/`. Register a scoped Node 26 hook so `node scripts/prepare-storybook.ts`
// runs directly without an intermediate transpiler.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      context.parentURL?.includes("/@use-gpu/at3d/src/") &&
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !/\.[a-z]+$/i.test(specifier)
    ) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.includes("/@use-gpu/at3d/src/") && url.endsWith(".ts")) {
      const raw = readFileSync(fileURLToPath(url), "utf8");
      const source = stripTypeScriptTypes(raw, { mode: "strip", sourceUrl: url });
      return { format: "module", shortCircuit: true, source };
    }
    return nextLoad(url, context);
  },
});

const [{ loadCatalogPreset }, { bakeTile }] = await Promise.all([
  import("../src/domain/catalog.ts"),
  import("../src/domain/tile-baker.ts"),
]);

const directory = new URL("../.storybook/generated/baked/", import.meta.url);
const viewerJs = await readFile(new URL("../dist/viewer.js", import.meta.url), "utf8");
const studioUrl = (process.env.STUDIO_URL || DEFAULT_STUDIO_URL).replace(/\/+$/, "");

const baked = await Effect.runPromise(
  Effect.gen(function* () {
    const payload = yield* loadCatalogPreset(BAKED_PRESET_ID);
    return yield* bakeTile(payload, SHOWCASE_THEME_CSS, viewerJs, studioUrl);
  }),
);

await mkdir(directory, { recursive: true });
await writeFile(new URL("example.tile", directory), baked.bytes);
console.log(
  `Prepared .storybook/generated/baked/example.tile (${baked.bytes.byteLength.toLocaleString()} bytes, ${baked.manifest.uniqueBlocks.length} CID blocks).`,
);
