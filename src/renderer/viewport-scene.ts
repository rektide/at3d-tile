import {
  At3dAnimatedModel,
  At3dScene,
  formatReversedUseGpuTsx,
  type At3dAnimatedModelLoadedInfo,
  type NormalizedScene,
} from "@use-gpu/at3d";
import { Animate } from "@use-gpu/frame";
import { Cursor } from "@use-gpu/interact";
import { memo, use, type LC, type LiveElement } from "@use-gpu/live";
import { AutoCanvas, WebGPU } from "@use-gpu/webgpu";
import {
  AmbientLight,
  DirectionalLight,
  Environment,
  LinearRGB,
  Pass,
  PointLight,
} from "@use-gpu/workbench";
import type { ExhibitPayload, ExhibitPlayback } from "../domain/schema.ts";
import { CameraRig } from "./navigator-camera.ts";

/** A shadow volume sized for the metre-scale exhibit orbit. */
export const exhibitShadowMap = {
  size: [2048, 2048],
  span: [13, 13],
  depth: [0, 24],
  bias: [0, 1 / 1024, 1 / 64],
  blur: 4,
};

const ORBIT_LIGHT_STEPS = 12;
const ORBIT_LIGHT_DURATION = 8;
const ORBIT_LIGHT_KEYFRAMES = Array.from({ length: ORBIT_LIGHT_STEPS + 1 }, (_, i) => {
  const u = i / ORBIT_LIGHT_STEPS;
  const theta = u * Math.PI * 2;
  const radius = 2.6;
  return {
    time: u * ORBIT_LIGHT_DURATION,
    value: [
      Math.cos(theta) * radius,
      0.85 + Math.sin(theta * 2) * 0.45,
      Math.sin(theta) * radius,
    ] as [number, number, number],
  };
});

export interface ViewportCallbacks {
  readonly onReady: () => void;
  readonly onFallback: (reason: string) => void;
  readonly onSceneNormalized: (info: {
    readonly sceneName: string;
    readonly entityCount: number;
    readonly lightCount: number;
    readonly issueCount: number;
  }) => void;
  readonly onAnimatedLoaded: (info: {
    readonly clipNames: ReadonlyArray<string>;
    readonly activeClipIndex: number;
    readonly nodeCount: number;
    readonly primitiveCount: number;
    readonly reversedTsx: string;
  }) => void;
  readonly onError: (message: string) => void;
}

export interface At3dViewportProps {
  readonly canvas: HTMLCanvasElement;
  readonly payload: ExhibitPayload;
  readonly playback: ExhibitPlayback;
  readonly callbacks: ViewportCallbacks;
}

const ExhibitSceneGraph: LC<At3dViewportProps> = memo((props) => {
  const { canvas, payload, playback, callbacks } = props;
  const isScene = payload.kind === "scene" && payload.scene !== undefined;
  const shadows = !!payload.scene?.lights?.some(
    (light) => light.lightType === "directional" && light.castShadow,
  );

  const content: LiveElement = isScene
    ? use(At3dScene, {
        scene: payload.scene,
        directionalShadowMap: shadows ? exhibitShadowMap : undefined,
        models: payload.models ? { ...payload.models } : undefined,
        onNormalized: (normalized: NormalizedScene) => {
          callbacks.onReady();
          callbacks.onSceneNormalized({
            sceneName: normalized.name,
            entityCount: normalized.entities.length,
            lightCount: normalized.lights.length,
            issueCount: normalized.issues.length,
          });
        },
      })
    : [
        use(AmbientLight, { color: "#1e2636", intensity: 0.32 }),
        use(DirectionalLight, { position: [4, 7, 5], color: "#fff2d0", intensity: 1.7 }),
        use(PointLight, { position: [-3.2, -0.6, -2.0], color: "#68c2ff", intensity: 14 }),
        use(At3dAnimatedModel, {
          data: payload.glb,
          clipIndex: playback.clipIndex,
          paused: playback.paused,
          speed: playback.speed,
          onLoaded: (info: At3dAnimatedModelLoadedInfo) => {
            callbacks.onReady();
            callbacks.onAnimatedLoaded({
              clipNames: info.clips.map((c) => c.name),
              activeClipIndex: info.activeClipIndex,
              nodeCount: info.nodeCount,
              primitiveCount: info.primitiveCount,
              reversedTsx: formatReversedUseGpuTsx(info.scene, {
                clipIndex: info.activeClipIndex,
              }),
            });
          },
          onError: (err: Error) => {
            callbacks.onError(err.message);
          },
        }),
      ];

  const passChildren: LiveElement[] = [];
  if (playback.orbitLight) {
    passChildren.push(
      use(Animate, {
        loop: true,
        ease: "linear",
        prop: "position",
        keyframes: ORBIT_LIGHT_KEYFRAMES,
        paused: playback.paused,
        speed: playback.speed,
        children: use(PointLight, {
          position: [2.6, 0.85, 0],
          color: "#ffd466",
          intensity: 26,
        }),
      }),
    );
  }
  passChildren.push(
    use(Environment, {
      preset: "park",
      gain: 0.65,
      children: content,
    }),
  );

  return use(LinearRGB, {
    tonemap: "aces",
    children: [
      use(Cursor, { cursor: "move" }),
      use(CameraRig, {
        canvas,
        payloadId: payload.id,
        isScene,
        children: use(Pass, {
          lights: true,
          shadows,
          children: passChildren,
        }),
      }),
    ],
  });
}, "ExhibitSceneGraph");

export const At3dViewportRoot: LC<At3dViewportProps> = ({ canvas, payload, playback, callbacks }) =>
  use(WebGPU, {
    fallback: (err: Error) => {
      callbacks.onFallback(err.message || "WebGPU is unavailable in this browser.");
      return null;
    },
    onError: (err: Error) => {
      callbacks.onError(err.message || "WebGPU uncaptured device error.");
    },
    children: use(AutoCanvas, {
      canvas,
      backgroundColor: [0.045, 0.062, 0.088, 1],
      samples: 4,
      children: use(ExhibitSceneGraph, { canvas, payload, playback, callbacks }),
    }),
  });
