import { readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";
import { fileURLToPath } from "node:url";

// `@use-gpu/at3d` ships TypeScript sources with extensionless relative imports
// inside `node_modules/`. Register a scoped Node 26 hook so scripts execute
// directly without an intermediate transpiler.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      context.parentURL?.includes("/@use-gpu/at3d/") &&
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      !/\.[a-z]+$/i.test(specifier)
    ) {
      return nextResolve(`${specifier}.ts`, context);
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.includes("/@use-gpu/at3d/") && url.endsWith(".ts")) {
      const raw = readFileSync(fileURLToPath(url), "utf8");
      const source = stripTypeScriptTypes(raw, { mode: "strip", sourceUrl: url });
      return { format: "module", shortCircuit: true, source };
    }
    return nextLoad(url, context);
  },
});
