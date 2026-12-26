import { readFile } from "node:fs/promises";
import path from "node:path";
import { build, defineConfig, type Plugin } from "vite";
import wasm from "vite-plugin-wasm";
import { navigatorPlugin } from "./scripts/navigator.ts";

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

/**
 * In `vite dev`, serves `/viewer.js` on demand by compiling `vite.viewer.config.ts`
 * so "Bake tile" works seamlessly during development as well as production builds.
 */
function serveViewerBundleInDev(): Plugin {
  let viewerReady: Promise<string> | null = null;
  const viewerFile = path.resolve(process.cwd(), "dist/viewer.js");

  const ensureViewer = () => {
    if (!viewerReady) {
      viewerReady = build({
        configFile: path.resolve(process.cwd(), "vite.viewer.config.ts"),
        logLevel: "warn",
      })
        .then(() => readFile(viewerFile, "utf8"))
        .catch((error) => {
          viewerReady = null;
          throw error;
        });
    }
    return viewerReady;
  };

  return {
    name: "serve-viewer-bundle-in-dev",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/viewer.js", async (_req, res, next) => {
        try {
          const code = await ensureViewer();
          res.statusCode = 200;
          res.setHeader("content-type", "text/javascript; charset=utf-8");
          res.end(code);
        } catch (error) {
          next(error);
        }
      });
    },
  };
}

const studioUrl = (process.env.STUDIO_URL || "https://at3dtile.wisp.place").replace(/\/+$/, "");

export default defineConfig({
  base: "./",
  plugins: [wasm(), stubUnusedGlyphPlugin(), serveViewerBundleInDev(), navigatorPlugin()],
  define: {
    __STUDIO_URL__: JSON.stringify(studioUrl),
  },
  optimizeDeps: {
    exclude: ["@use-gpu/at3d", "@use-gpu/glyph"],
  },
  server: {
    host: "127.0.0.1",
    port: Number(process.env.PORT || 5173),
  },
  build: {
    outDir: "dist",
    emptyOutDir: false,
    target: "es2022",
    sourcemap: true,
  },
});
