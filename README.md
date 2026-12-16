# AT3D Tile

A static [Effect UI](https://effect.website/) Web Components studio and offline [Use.GPU](https://usegpu.live/) renderer that browses AT Protocol 3D (`app.at3d.*`) scenes and `.glb` models and bakes them into portable [DASL Web Tiles](https://dasl.ing/tiles.html) (`.tile` CAR archives).

## Architecture

Following the same studio/exhibit split as `pr-tile`:

- **`<at3d-exhibit>` (`src/components/at3d-exhibit.ts` → `dist/viewer.js`)**: Standalone Effect UI Web Component (`BrowserHost.defineElement` with open Shadow DOM and `adoptedStyleSheets`) that mounts Use.GPU (`@use-gpu/live`, `@use-gpu/webgpu`, `@use-gpu/at3d`) onto a `<canvas>` via `Mount.makeStream`. Runs 100% offline inside a baked `.tile` CAR archive by reading `/exhibit.json`, `/scene.json`, `/models/*.json`, and `/blobs/*.glb` from the tile's manifest-locked origin.
- **`<at3d-studio>` (`src/components/at3d-studio.ts` → `dist/index.html`)**: Static Light-DOM Effect UI studio that embeds `<at3d-exhibit>` via `Html.customElement`. Supports:
  - **Showcase catalog**: 4 procedurally generated AT3D exhibits (`Triforce Animated`, `AT3D Sculpture Gallery`, `Black Triangle Awakening`, `Triforce Shrine Scene`) built directly with `@use-gpu/at3d/core`.
  - **ATProto PDS browser**: Zero-backend client-side resolution for browsing any handle/DID's `app.at3d.scene` and `app.at3d.model` records (`com.atproto.repo.listRecords`) and resolving `at://.../app.at3d.{scene,model}/<rkey>` URIs including cross-PDS `modelRef` blobs (`com.atproto.sync.getBlob`).
  - **URL & local files**: Direct `.glb` / `scene.json` URL fetch or multi-file local picker (`HtmlFiles.pick`).
  - **Theme CSS & live preview**: Shadow-DOM CSS variable overrides (`--tile-bg`, `--tile-surface`, `--tile-ink`, `--tile-accent`, `--tile-radius`), Card/Compact/Full preview presets, MASL manifest size inspector, and one-click `.tile` CAR baking.

## Toolchain

- **UI & runtime**: `effect` v4.2 (`effect/ui`, `effect/ui/html`, `BrowserHost.defineElement`, `Html.customElement`, `Mount.makeStream`, `HtmlFiles`)
- **3D renderer**: `@use-gpu/*` 0.21 + locally linked `@use-gpu/at3d` (`file:../usegpu-at3d/packages/at3d`)
- **Bundler**: Vite 8 (Rolldown) with separate single-file `/viewer.js` tile bundle (`vite.viewer.config.ts`) and static studio build (`vite.config.ts`, which also builds and serves `/viewer.js` on demand in `pnpm dev`)
- **Typechecking & linting**: `tsrs`, `@effect/tsgo` (`effect-tsgo tsrs --noEmit`, `effect-tsgo oxlint --type-aware`), `oxfmt`, and `vitest`

## Commands

```sh
pnpm install
pnpm dev             # Static studio dev server (serves live /viewer.js for baking)
pnpm build           # Builds dist/viewer.js + static dist/ studio app
pnpm check           # Runs tsrs, effect-tsgo tsrs, effect-tsgo oxlint, and oxfmt --check
pnpm test            # Vitest unit & DASL CAR round-trip tests
pnpm test:browser    # Playwright Chromium test: studio -> bake .tile -> offline CAR replay
```

When editing `../usegpu-at3d/packages/at3d`, run `pnpm install` in this directory to sync the linked package snapshot.
