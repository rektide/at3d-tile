import type { CapturedMesh } from "@use-gpu/at3d/core";
import { use, type LiveElement } from "@use-gpu/live";
import { AutoCanvas, WebGPU } from "@use-gpu/webgpu";
import { DirectionalLight, Environment, LinearRGB, Pass, PointLight } from "@use-gpu/workbench";
import { CameraRig } from "../src/renderer/navigator-camera.ts";
import { exhibitShadowMap } from "../src/renderer/viewport-scene.ts";
import { shrineLights, shrinePieces } from "../src/shrine/assembly.ts";

// Keep the generator suspended between pieces. This exercises live composition and
// cancellation, rather than loading a collection of pre-baked snapshots.
export function createStage() {
  const stage = document.createElement("div");
  stage.style.cssText =
    "display:flex;flex-direction:column;height:100dvh;background:#0c1117;color:#e2edf4";
  stage.innerHTML = `
    <div style="display:flex;gap:12px;align-items:center;padding:12px;flex-wrap:wrap;color-scheme:dark">
      <button type="button">Next piece</button>
      <button type="button">Finish</button>
      <button type="button">Restart</button>
      <output style="font:14px monospace"></output>
    </div>
    <div style="position:relative;min-height:0;flex:1">
      <canvas aria-label="Live shrine construction"></canvas>
    </div>`;
  const canvas = stage.querySelector("canvas")!;
  const status = stage.querySelector("output")!;
  const [next, finish, restart] = stage.querySelectorAll("button");

  async function* assemble(signal: AbortSignal): AsyncGenerator<CapturedMesh> {
    let count = 0;
    let complete = false;
    let advance: (() => void) | undefined;
    next.onclick = () => advance?.();
    finish.onclick = () => {
      complete = true;
      advance?.();
    };
    signal.addEventListener("abort", () => advance?.(), { once: true });
    next.disabled = finish.disabled = false;
    for await (const piece of shrinePieces()) {
      if (signal.aborted) return;
      if (count && !complete) {
        await new Promise<void>((resolve) => {
          advance = resolve;
        });
        advance = undefined;
        if (signal.aborted) return;
      }
      status.value = `${++count} · ${piece.name}`;
      yield piece;
    }
    if (signal.aborted) return;
    next.disabled = finish.disabled = true;
    status.value = `${count} pieces · complete`;
  }
  const fail = (error: Error) => {
    status.value = error.message;
    next.disabled = finish.disabled = true;
    return null;
  };
  function viewport(content: LiveElement) {
    const lights = shrineLights.map(({ lightType, transform, color, intensity, castShadow }) => {
      const props = { position: transform?.position, color, intensity };
      return lightType === "directional"
        ? use(DirectionalLight, { ...props, shadowMap: castShadow ? exhibitShadowMap : undefined })
        : use(PointLight, props);
    });
    const environment = use(Environment, { preset: "park", gain: 0.65, children: content });
    const pass = use(Pass, { lights: true, shadows: true, children: [...lights, environment] });
    const camera = use(CameraRig, { canvas, payloadId: "live-kit", isScene: true, children: pass });
    return use(WebGPU, {
      fallback: fail,
      onError: fail,
      children: use(AutoCanvas, {
        canvas,
        samples: 4,
        children: use(LinearRGB, { tonemap: "aces", children: camera }),
      }),
    });
  }
  return { stage, restart, assemble, fail, viewport };
}
