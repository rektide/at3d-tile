---
type: Guide
title: Woodland Shrine construction kit
description: Compose a sword plinth from reusable stone courses and inspect or export the fitted parts.
resource: /docs/woodland-shrine.md
status: active
generated: { by: "model:openai/gpt-6.3-astra", at: 2026-12-26 }
sources:
  - resource: "opencode://ses_d4b8e5df4ffeLWutGgTZhASjjQ"
    title: Integrated the adjustable kit, shadows, progressive construction, and exports in WebGPU
  - resource: "opencode://ses_d4b3c1752ffeJGJmMBu6GUja0o"
    title: Designed the masonry, bronze-lined socket and sword
  - resource: "opencode://ses_d4b3c174bffewXpNbbQ2PdBNhv"
    title: Composed the glade around the stairs and the home sightline
  - resource: "opencode://ses_d4b3c1747ffegc5cSVLTakxe2J"
    title: Implemented progressive Live rendering and iterable GLB export
  - resource: /src/shrine/assembly.ts
    title: Named mesh composition, exploded offsets and inspection framing
  - resource: /src/shrine/kit.ts
    title: Part names and adjustable dimensions
  - resource: /src/navigator/lab.ts
    title: Inspector, construction controls and download commands
  - resource: /stories/Shrine.stories.ts
    title: Direct Use.GPU preview with a restartable generator
---

# Woodland Shrine construction kit

Start `pnpm dev` and open the [woodland](http://127.0.0.1:5173/?navigator&preset=woodland-shrine).
Drag to orbit and scroll to move closer, or fly with the [SpaceNavigator](../README.md#spacenavigator).
**Scope** hides the instrument to give the model the whole viewport.

Use the second selector to remove the forest, inspect the
[exploded assembly](http://127.0.0.1:5173/?navigator&preset=woodland-shrine&part=exploded),
or isolate the platform, bare slab, a corner, an edge, the stairs, the carved
plinth or the sword. **Dimensions** changes the fitted stonework. A slider
rebuilds on release. **Defaults** keeps the selected view.

The [kit settings](../src/shrine/kit.ts) also work as URL parameters.
For example, [a six-step platform](http://127.0.0.1:5173/?navigator&preset=woodland-shrine&part=platform&width=4.6&depth=3.6&steps=6&rim=0.12)
has a 120 mm lip. Width, depth, lip height (`rim`) and stand height (`height`)
are in metres. The stand ranges from 0.80 to 1.12 m. Only the middle course
stretches; the capital and sword travel together, keeping the socket depth fixed.

## Compose the pieces

[`shrinePieces`](../src/shrine/assembly.ts) yields named `CapturedMesh` objects
in assembly coordinates. The deck surface is at Y = 0, the ground at Y = −0.70,
and the stairs approach from +Z. Native `yield*` composes the same streams
that the GLB builder consumes. For example, to leave the socket empty:

```ts
import { buildGlb } from "@use-gpu/at3d/core";
import { shrinePieces } from "./src/shrine/assembly.ts";

async function* emptySanctuary() {
  for await (const mesh of shrinePieces({ width: 4.6, steps: 5 })) {
    if (!mesh.name?.startsWith("sword/")) yield mesh;
  }
}

const { glb } = await buildGlb(emptySanctuary(), { name: "Empty sanctuary" });
```

The [masonry generators](../src/shrine/stone.ts) can also be composed directly:
`slab(options)`, `edge(options, "front")`, `corner(options, "front-left")`,
`stairs(options)` and `plinth({ height })`. `platform` combines all but the
plinth, and `stonework` includes it. The [sword](../src/shrine/sword.ts)
accepts the same height; the [woodland](../src/shrine/glade.ts) uses a seeded
layout. The default build yields 33 fitted pieces and seven woodland meshes.

## Step through the Live tree

In Storybook, open **Woodland Shrine → Build piece by piece**. **Next piece**
advances the generator, **Finish** consumes the remaining pieces, and
**Restart** cancels the old iterator and returns to the footing. The
[Live story](../stories/Shrine.stories.ts) gives `At3dGeneratedModel` a fresh
factory only on restart; the [stage](../stories/shrine-stage.ts) waits for
input between yields. Rendering here goes straight from meshes to WebGPU.
The lab uses the same generator through `buildGlb` to make a portable model.
See [Use.GPU's source contract](file:///home/rektide/src/usegpu-at3d/packages/at3d/README.md#compose-preview-and-export-meshes).

## Export

**Save GLB** saves the current selection. To generate all ten default views,
run `pnpm export:shrine` from the repository root. The [export script](../scripts/export-shrine.ts)
writes `dist/woodland-shrine/*.glb`. Separate pieces retain their original
placement and scale; close-up framing belongs to the AT3D scene. Only the
exploded view deliberately offsets parts. For a portable exhibit with lights
and viewer, choose **Woodland Shrine** in the studio and **Bake .tile**.
