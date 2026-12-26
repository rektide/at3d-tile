---
type: DeveloperGuide
title: SpaceNavigator — reproduce a signal and inspect the lab
description: Drive the custom element with Storybook Controls, inspect Effect UI model changes, and replay the lab without hardware.
resource: /docs/navigator-dx.md
status: current
author: GPT-6.3 Astra
date: 2026-12-26
sources:
  - resource: "opencode://ses_d4b8bd804ffeUg0ZNXsvT0lwPf"
    title: Navigator stories, inspector metadata codecs and standalone WebGPU replay verification
  - resource: /src/navigator/devtools.ts
    title: Dev-only inspector scope and bounded replay
  - resource: /src/navigator/lab.ts
    title: Lab messages, scene loading and controls
  - resource: /src/navigator/camera-link.ts
    title: Direct sensor-to-camera path
  - resource: /stories/Navigator.stories.ts
    title: Hardware-free signal fixtures
  - resource: /stories/NavigatorLab.stories.ts
    title: BrowserCase mount and teardown
  - resource: https://github.com/Effect-TS/effect/blob/c50ac43b7994c7c7377bba2cca26fb8e3535cae6/packages/ui/devtools/README.md
    title: Inspector Layer, controls and time-travel semantics
---

# SpaceNavigator DX

Run `pnpm storybook` and open **Space Navigator** at <http://localhost:6006>.
All five stories start without hardware.

| Story | What to try |
| --- | --- |
| [Held Offset](http://localhost:6006/?path=/story/space-navigator-instrument--held-offset) | Let the aura build. Move one of six axes in Controls; the same canvas keeps its ghost history. **Reverse** negates the control values, **Center** releases both buttons and all axes, **Apply controls** restores your pose. |
| [Neutral](http://localhost:6006/?path=/story/space-navigator-instrument--neutral) | Start at zero with a fresh history. Compare the center glow with a return to zero after motion. |
| [Headless](http://localhost:6006/?path=/story/space-navigator-instrument--headless) | The surrounding page prints the last bubbling `moment` event. Toggle `headless` to see the same inputs on the instrument. Buttons are a bitmask: 0 neither, 1 left, 2 right, 3 both. |
| [Demo](http://localhost:6006/?path=/story/space-navigator-instrument--demo) | Watch the 26-second sweep, dwell, reversal and rest. Reload the story to restart. |
| [Camera lab](http://localhost:6006/?path=/story/space-navigator-lab--camera) | The real `NavigatorLab` starts with the camera locked by an Effect UI `Case`. Click **Lock camera** to fly; toggle **Scope** to keep flying headless. |

## Inspect and replay

Open the [development story iframe](http://localhost:6006/iframe.html?viewMode=story&id=space-navigator-lab--camera&devtools)
directly, or run `pnpm dev` and open the [standalone lab](http://127.0.0.1:5173/?navigator&source=demo&devtools).
Click **Scope**, adjust gain, then open the **Effect UI inspector** in the corner.
Select `ToggleScope` or `SetSpeed` to see the model diff; follow `SelectScene`
through its command to `Loaded` or `Failed`.

After **Observatory** loads, toggle **Scope**. The Model tab should show
one `headless` change. Expand `payload` for the scene ID, title, kind,
model count and total GLB byte length. The [lab's JSON codecs](../src/navigator/lab.ts)
send only that summary and picked files' names and sizes to the inspector.
Use in-memory replay for the original objects: exported JSON frames cannot
reconstruct scene bytes or local files.

In the page's browser console:

```js
const { replayNavigator } = await import("/src/navigator/devtools.ts");
const { replayed, divergence, model } = await replayNavigator();
console.log({ replayed, divergence, camera: model.camera });
```

`Story.fromLog` reruns `update` over the last **300 log entries** in memory.
`divergence === undefined` means the replayed transitions matched. The oldest
surviving state is the starting point. This buffer is independent of inspector
filters and **Clear**; reloading or unmounting starts a fresh capture.

Use the instrument to study raw motion. [CameraLink](../src/navigator/camera-link.ts)
passes velocities straight to the viewport; only discrete controls and status
enter the UI log. Neither model replay nor inspector time travel reconstructs
the native canvas or a flight trajectory.

The [devtools layer](../src/navigator/devtools.ts) loads `@effect/ui-devtools`
only with `&devtools` in development. It shares the lab's Effect scope and
needs no server, WebMCP registration or extra runtime. Keep its version aligned
with `effect` (4.2.1 here). The separate `effect/devtools` client streams
runtime spans and metrics, which do not show these UI model changes.

## Checks

```sh
pnpm exec vitest run tests/navigator-lab.story.test.ts
pnpm build-storybook
pnpm test:navigator-stories

# With pnpm storybook running in another terminal, also check the inspector and replay:
STORYBOOK_URL=http://localhost:6006/ pnpm test:navigator-stories
```

The [model-only Story](../tests/navigator-lab.story.test.ts) exercises lock,
gain, source and headless transitions without rendering WebGPU. The
[Chromium check](../tests/navigator-stories.mjs) drives real Controls and DOM
events; static mode blocks external requests and checks that `&devtools`
stays inert. Set `CHROMIUM` to override `/usr/bin/chromium`.
