import { defineConfig } from "vite";
import wasm from "vite-plugin-wasm";

/**
 * Builds the standalone self-contained `/viewer.js` bundle embedded inside
 * baked DASL Web Tiles (and also served by the studio for live baking).
 */
export default defineConfig({
  plugins: [
    wasm(),
    {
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
    },
  ],
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    minify: true,
    sourcemap: false,
    assetsInlineLimit: 512 * 1024,
    lib: {
      entry: "src/exhibit-entry.ts",
      formats: ["es"],
      fileName: () => "viewer.js",
    },
    rolldownOptions: {
      output: {
        codeSplitting: false,
      },
    },
  },
});
