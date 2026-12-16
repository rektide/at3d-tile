import { render, unmount, use, type LiveFiber } from "@use-gpu/live";
import { Effect, Queue, Schema, Stream } from "effect";
import { Mount, UiSchema } from "effect/ui";
import { ExhibitPayloadSchema, ExhibitPlayback, type ExhibitPayload } from "../domain/schema.ts";
import { At3dViewportRoot, type ViewportCallbacks } from "./viewport-scene.ts";

export const ViewportEvent = UiSchema.TaggedEnum({
  Ready: {},
  Fallback: { reason: Schema.String },
  SceneNormalized: {
    sceneName: Schema.String,
    entityCount: Schema.Finite,
    lightCount: Schema.Finite,
    issueCount: Schema.Finite,
  },
  AnimatedLoaded: {
    clipNames: Schema.Array(Schema.String),
    activeClipIndex: Schema.Finite,
    nodeCount: Schema.Finite,
    primitiveCount: Schema.Finite,
    reversedTsx: Schema.String,
  },
  RenderError: { message: Schema.String },
});
export type ViewportEvent = typeof ViewportEvent.Type;

export const UseGpuViewportMount = Mount.makeStream(
  "UseGpuViewport",
  {
    args: {
      payload: ExhibitPayloadSchema,
      playback: ExhibitPlayback,
    },
  },
  (canvas: HTMLCanvasElement, _initialArgs, changes) =>
    Stream.callback<ViewportEvent>((queue) =>
      Effect.gen(function* () {
        if (typeof navigator === "undefined" || !("gpu" in navigator) || !navigator.gpu) {
          Queue.offerUnsafe(
            queue,
            ViewportEvent.Fallback({
              reason:
                "WebGPU is not available in this browser context. Open in a WebGPU-enabled browser (Chrome/Edge/Firefox Nightly) to view live 3D rendering.",
            }),
          );
          return;
        }

        const callbacks: ViewportCallbacks = {
          onReady: () => {
            Queue.offerUnsafe(queue, ViewportEvent.Ready());
          },
          onFallback: (reason) => {
            Queue.offerUnsafe(queue, ViewportEvent.Fallback({ reason }));
          },
          onSceneNormalized: (info) => {
            Queue.offerUnsafe(queue, ViewportEvent.SceneNormalized(info));
          },
          onAnimatedLoaded: (info) => {
            Queue.offerUnsafe(queue, ViewportEvent.AnimatedLoaded(info));
          },
          onError: (message) => {
            Queue.offerUnsafe(queue, ViewportEvent.RenderError({ message }));
          },
        };

        let fiber: LiveFiber<typeof At3dViewportRoot> | null = null;

        const mountOrUpdate = (payload: ExhibitPayload, playback: ExhibitPlayback) => {
          try {
            fiber = render(use(At3dViewportRoot, { canvas, payload, playback, callbacks }), fiber);
          } catch (err) {
            Queue.offerUnsafe(
              queue,
              ViewportEvent.RenderError({
                message: err instanceof Error ? err.message : String(err),
              }),
            );
          }
        };

        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            if (fiber) {
              try {
                unmount(fiber);
              } finally {
                fiber = null;
              }
            }
          }),
        );

        yield* Stream.runForEach(changes, ({ payload, playback }) =>
          Effect.sync(() => {
            mountOrUpdate(payload, playback);
          }),
        ).pipe(Effect.forkScoped);
      }),
    ),
);
