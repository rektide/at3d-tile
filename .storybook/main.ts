import type { StorybookConfig } from "@storybook/web-components-vite";
import type { Plugin } from "vite";
import wasm from "vite-plugin-wasm";

function stubUnusedGlyphPlugin(): Plugin {
  return {
    name: "stub-unused-use-gpu-glyph",
    enforce: "pre",
    resolveId(id) {
      if (id === "@use-gpu/glyph" || id.startsWith("@use-gpu/glyph/")) {
        return "\0virtual:use-gpu-glyph-stub";
      }
      return null;
    },
    load(id) {
      if (id === "\0virtual:use-gpu-glyph-stub") {
        return `
export class RustText { constructor() { throw new Error("@use-gpu/glyph is not bundled in at3d-tile."); } }
export const packStrings = () => { throw new Error("@use-gpu/glyph is not bundled in at3d-tile."); };
export const glyphToSDF = () => { throw new Error("@use-gpu/glyph is not bundled in at3d-tile."); };
export const glyphToRGBA = () => { throw new Error("@use-gpu/glyph is not bundled in at3d-tile."); };
export const rgbaToSDF = () => { throw new Error("@use-gpu/glyph is not bundled in at3d-tile."); };
export const padRectangle = () => { throw new Error("@use-gpu/glyph is not bundled in at3d-tile."); };
export const makeText = () => { throw new Error("@use-gpu/glyph is not bundled in at3d-tile."); };
export const parseFont = () => { throw new Error("@use-gpu/glyph is not bundled in at3d-tile."); };
export default {};
`;
      }
      return null;
    },
  };
}

function fixMikktspaceWasmPlugin(): Plugin {
  return {
    name: "fix-mikktspace-wasm-circular-init",
    enforce: "pre",
    transform(code, id) {
      // Vite appends a dependency version query in development.
      const path = id.split("?", 1)[0];
      if (path.endsWith("/mikktspace/dist/module/mikktspace_module.js")) {
        return {
          code: `export * from "./mikktspace_module_bg.js";`,
          map: null,
        };
      }
      if (path.endsWith("/mikktspace/dist/module/mikktspace_module_bg.js")) {
        const replaced = code.replace(
          /import \* as wasm from ['"]\.\/mikktspace_module_bg\.wasm['"];?/,
          `import __mikktWasmUrl from "./mikktspace_module_bg.wasm?url";\nlet wasm;`,
        );
        return {
          code: `${replaced}\nconst __mikktRes = await fetch(__mikktWasmUrl);\nconst __mikktInst = await WebAssembly.instantiate(await __mikktRes.arrayBuffer(), {\n  "./mikktspace_module_bg.js": { __wbindgen_string_new, __wbindgen_rethrow },\n});\nwasm = __mikktInst.instance.exports;\n`,
          map: null,
        };
      }
      return null;
    },
  };
}

const config: StorybookConfig = {
  framework: "@storybook/web-components-vite",
  stories: ["../stories/**/*.stories.ts"],
  staticDirs: [{ from: "../dist/viewer.js", to: "/viewer.js" }, "generated"],
  viteFinal(viteConfig) {
    const studioUrl = (process.env.STUDIO_URL || "https://at3dtile.wisp.place").replace(/\/+$/, "");
    viteConfig.plugins = [
      ...(viteConfig.plugins ?? []),
      fixMikktspaceWasmPlugin(),
      wasm(),
      stubUnusedGlyphPlugin(),
    ];
    viteConfig.define = {
      ...viteConfig.define,
      __STUDIO_URL__: JSON.stringify(studioUrl),
    };
    viteConfig.optimizeDeps = {
      ...viteConfig.optimizeDeps,
      // Prebundle AT3D, including the CommonJS ndarray dependencies of glTF Transform.
      exclude: [...(viteConfig.optimizeDeps?.exclude ?? []), "@use-gpu/glyph", "mikktspace"],
    };
    viteConfig.build = {
      ...viteConfig.build,
      target: "es2022",
    };
    return viteConfig;
  },
};

export default config;
