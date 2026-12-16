import { Effect, Schema, Stream } from "effect";
import { Command, Component, Mount, UiSchema } from "effect/ui";
import { BrowserHost, Html } from "effect/ui/html";
import { loadExhibitFromTile } from "../domain/exhibit-bundle.ts";
import {
  DEFAULT_PLAYBACK,
  ExhibitPayloadSchema,
  ExhibitPlayback,
  type ExhibitPayload,
} from "../domain/schema.ts";
import { UseGpuViewportMount, ViewportEvent } from "../renderer/usegpu-mount.ts";
import exhibitCss from "./exhibit.css?inline";

const ExhibitProps = Schema.Struct({
  manifestPath: Schema.String,
  payload: Schema.NullOr(ExhibitPayloadSchema),
  themeCss: Schema.String,
  studioUrl: Schema.String,
});

const ExhibitStatus = Schema.Literals(["idle", "loading", "ready", "fallback", "error"]);

const ExhibitModel = Schema.Struct({
  payload: Schema.NullOr(ExhibitPayloadSchema),
  themeCss: Schema.String,
  studioUrl: Schema.String,
  playback: ExhibitPlayback,
  status: ExhibitStatus,
  statusMessage: Schema.String,
  sceneSummary: Schema.String,
  clipNames: Schema.Array(Schema.String),
  reversedTsx: Schema.String,
  showTsx: Schema.Boolean,
});

const ExhibitMessage = UiSchema.TaggedEnum({
  PropsUpdated: {
    manifestPath: Schema.String,
    payload: Schema.NullOr(ExhibitPayloadSchema),
    themeCss: Schema.String,
    studioUrl: Schema.String,
  },
  TileLoaded: {
    payload: ExhibitPayloadSchema,
    themeCss: Schema.String,
    studioUrl: Schema.String,
  },
  TileLoadFailed: { message: Schema.String },
  ViewportReported: { event: ViewportEvent },
  ToggledPause: {},
  ChangedSpeed: { speed: Schema.Finite },
  ChangedClip: { clipIndex: Schema.Finite },
  ToggledOrbitLight: {},
  ToggledTsxDrawer: {},
});

const ExhibitEvents = UiSchema.TaggedEnum({
  ExhibitLoaded: {
    title: Schema.String,
    kind: Schema.String,
    clipNames: Schema.Array(Schema.String),
    reversedTsx: Schema.String,
  },
});

const LoadTileManifest = Command.make(
  "LoadTileManifest",
  { args: { manifestPath: Schema.String }, mode: "switch" },
  ({ manifestPath }) =>
    loadExhibitFromTile(manifestPath).pipe(
      Effect.match({
        onSuccess: ({ payload, manifest }) =>
          ExhibitMessage.TileLoaded({
            payload,
            themeCss: manifest.themeCss,
            studioUrl: manifest.studioUrl ?? "",
          }),
        onFailure: (err) => ExhibitMessage.TileLoadFailed({ message: err.message }),
      }),
    ),
);

const ShadowThemeMount = Mount.make(
  "ShadowTheme",
  { args: { css: Schema.String } },
  (host: HTMLElement, _initial, changes) =>
    Effect.gen(function* () {
      const root = host.getRootNode();
      if (!(root instanceof ShadowRoot)) {
        return Component.noop;
      }
      const sheet = new CSSStyleSheet();
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          root.adoptedStyleSheets = root.adoptedStyleSheets.filter((s) => s !== sheet);
        }),
      );
      yield* Stream.runForEach(changes, ({ css }) =>
        Effect.sync(() => {
          try {
            sheet.replaceSync(css);
          } catch {
            // Keep prior sheet intact while the user is mid-edit in Theme CSS.
          }
        }),
      );
      return Component.noop;
    }),
);

function describePayloadCounts(payload: ExhibitPayload): string {
  if (payload.kind === "scene" && payload.scene) {
    const objects = payload.scene.objects?.length ?? 0;
    const lights = payload.scene.lights?.length ?? 0;
    const models = Object.keys(payload.models ?? {}).length;
    return `${objects} objects · ${models} models · ${lights} lights`;
  }
  const kb = payload.glb ? (payload.glb.byteLength / 1024).toFixed(1) : "0";
  return `GLB ${kb} KiB`;
}

export const At3dExhibit = Html.component({
  name: "At3dExhibit",
  props: ExhibitProps,
  model: ExhibitModel,
  message: ExhibitMessage,
  events: ExhibitEvents,
}).make({
  init: ($) => {
    const initial = $.props;
    if (initial.payload) {
      return $.set({
        payload: initial.payload,
        themeCss: initial.themeCss,
        studioUrl: initial.studioUrl,
        playback: initial.payload.playback,
        status: "loading",
        statusMessage: "Initializing WebGPU viewport…",
        sceneSummary: describePayloadCounts(initial.payload),
        clipNames: [],
        reversedTsx: "",
        showTsx: false,
      });
    }
    if (initial.manifestPath) {
      return $.set({
        payload: null,
        themeCss: initial.themeCss,
        studioUrl: initial.studioUrl,
        playback: DEFAULT_PLAYBACK,
        status: "loading",
        statusMessage: `Loading ${initial.manifestPath}…`,
        sceneSummary: "",
        clipNames: [],
        reversedTsx: "",
        showTsx: false,
      }).run(LoadTileManifest.make({ manifestPath: initial.manifestPath }));
    }
    return $.set({
      payload: null,
      themeCss: initial.themeCss,
      studioUrl: initial.studioUrl,
      playback: DEFAULT_PLAYBACK,
      status: "idle",
      statusMessage: "Select or load an AT3D scene or GLB model.",
      sceneSummary: "",
      clipNames: [],
      reversedTsx: "",
      showTsx: false,
    });
  },

  onPropsChange: (next, prev) => {
    if (
      next.manifestPath !== prev.manifestPath ||
      next.payload !== prev.payload ||
      next.themeCss !== prev.themeCss ||
      next.studioUrl !== prev.studioUrl
    ) {
      return ExhibitMessage.PropsUpdated({
        manifestPath: next.manifestPath,
        payload: next.payload,
        themeCss: next.themeCss,
        studioUrl: next.studioUrl,
      });
    }
    return undefined;
  },

  update: {
    PropsUpdated: ($, msg) => {
      if (msg.payload && msg.payload.id !== $.model.payload?.id) {
        return $.evolve({
          payload: msg.payload,
          themeCss: msg.themeCss,
          studioUrl: msg.studioUrl,
          playback: msg.payload.playback,
          status: "loading",
          statusMessage: "Rendering scene on WebGPU…",
          sceneSummary: describePayloadCounts(msg.payload),
          clipNames: [],
          reversedTsx: "",
        });
      }
      if (!msg.payload && msg.manifestPath && msg.manifestPath !== $.props.manifestPath) {
        return $.evolve({
          payload: null,
          themeCss: msg.themeCss,
          studioUrl: msg.studioUrl,
          status: "loading",
          statusMessage: `Loading ${msg.manifestPath}…`,
        }).run(LoadTileManifest.make({ manifestPath: msg.manifestPath }));
      }
      return $.evolve({
        themeCss: msg.themeCss,
        studioUrl: msg.studioUrl,
      });
    },

    TileLoaded: ($, { payload, themeCss, studioUrl }) =>
      $.evolve({
        payload,
        themeCss: themeCss || $.model.themeCss,
        studioUrl: studioUrl || $.model.studioUrl,
        playback: payload.playback,
        status: "loading",
        statusMessage: "Initializing WebGPU viewport…",
        sceneSummary: describePayloadCounts(payload),
        clipNames: [],
        reversedTsx: "",
      }),

    TileLoadFailed: ($, { message }) =>
      $.evolve({
        status: "error",
        statusMessage: message,
      }),

    ViewportReported: ($, { event }) =>
      ViewportEvent.match(event, {
        Ready: () =>
          $.evolve({
            status: "ready",
            statusMessage: "",
          }),
        Fallback: ({ reason }) =>
          $.evolve({
            status: "fallback",
            statusMessage: reason,
          }),
        SceneNormalized: ({ entityCount, lightCount, issueCount }) => {
          const summary =
            issueCount > 0
              ? `${entityCount} entities · ${lightCount} lights · ${issueCount} notes`
              : `${entityCount} entities · ${lightCount} lights`;
          const step = $.evolve({
            status: "ready",
            statusMessage: "",
            sceneSummary: summary,
          });
          return $.model.payload
            ? step.emit(
                ExhibitEvents.ExhibitLoaded({
                  title: $.model.payload.title,
                  kind: $.model.payload.kind,
                  clipNames: [],
                  reversedTsx: "",
                }),
              )
            : step;
        },
        AnimatedLoaded: ({
          clipNames,
          activeClipIndex,
          nodeCount,
          primitiveCount,
          reversedTsx,
        }) => {
          const summary = `${nodeCount} nodes · ${primitiveCount} prims · ${clipNames.length} clip${clipNames.length === 1 ? "" : "s"}`;
          const step = $.evolve({
            status: "ready",
            statusMessage: "",
            sceneSummary: summary,
            clipNames,
            reversedTsx,
            playback: {
              ...$.model.playback,
              clipIndex: activeClipIndex >= 0 ? activeClipIndex : 0,
            },
          });
          return $.model.payload
            ? step.emit(
                ExhibitEvents.ExhibitLoaded({
                  title: $.model.payload.title,
                  kind: $.model.payload.kind,
                  clipNames,
                  reversedTsx,
                }),
              )
            : step;
        },
        RenderError: ({ message }) =>
          $.evolve({
            status: "error",
            statusMessage: message,
          }),
      }),

    ToggledPause: ($) =>
      $.evolve({
        playback: {
          ...$.model.playback,
          paused: !$.model.playback.paused,
        },
      }),

    ChangedSpeed: ($, { speed }) =>
      $.evolve({
        playback: {
          ...$.model.playback,
          speed,
        },
      }),

    ChangedClip: ($, { clipIndex }) =>
      $.evolve({
        playback: {
          ...$.model.playback,
          clipIndex,
        },
      }),

    ToggledOrbitLight: ($) =>
      $.evolve({
        playback: {
          ...$.model.playback,
          orbitLight: !$.model.playback.orbitLight,
        },
      }),

    ToggledTsxDrawer: ($) =>
      $.evolve({
        showTsx: !$.model.showTsx,
      }),
  },

  view: (h, model) => {
    const payload = model.payload;
    const badgeLabel =
      payload?.kind === "scene"
        ? "app.at3d.scene"
        : payload?.kind === "animated-glb"
          ? "Animated GLB"
          : payload?.kind === "model"
            ? "Static GLB"
            : "AT3D";

    const showOverlay = !payload || model.status === "fallback" || model.status === "error";

    return h.section
      .class("exhibit")
      .attr("aria-label", payload ? `${payload.title} 3D exhibit` : "AT3D Exhibit")
      .onMount(ShadowThemeMount({ css: model.themeCss }))
      .children(
        h.header.class("topbar").children(
          h.div
            .class("meta")
            .children(
              h.span.class("badge").children(badgeLabel),
              h.h2.class("title").children(payload ? payload.title : "AT3D Exhibit"),
              model.sceneSummary ? h.span.class("stats").children(model.sceneSummary) : null,
            ),
          h.div.class("controls").children(
            model.clipNames.length > 1
              ? h.select
                  .class("select")
                  .attr("aria-label", "Animation clip")
                  .value(String(model.playback.clipIndex))
                  .on("change", ({ value }) =>
                    ExhibitMessage.ChangedClip({ clipIndex: Number(value) || 0 }),
                  )
                  .children(
                    ...model.clipNames.map((name, idx) =>
                      h.option.attr("value", String(idx)).children(name || `Clip ${idx + 1}`),
                    ),
                  )
              : null,
            payload && (payload.kind === "animated-glb" || model.playback.orbitLight)
              ? h.button
                  .class("btn")
                  .attr("type", "button")
                  .attr("aria-pressed", `${model.playback.paused}`)
                  .on("click", ExhibitMessage.ToggledPause())
                  .children(model.playback.paused ? "▶ Play" : "❚❚ Pause")
              : null,
            payload && (payload.kind === "animated-glb" || model.playback.orbitLight)
              ? h.select
                  .class("select")
                  .attr("aria-label", "Playback speed")
                  .value(String(model.playback.speed))
                  .on("change", ({ value }) =>
                    ExhibitMessage.ChangedSpeed({ speed: Number(value) || 1 }),
                  )
                  .children(
                    h.option.attr("value", "0.5").children("0.5×"),
                    h.option.attr("value", "1").children("1×"),
                    h.option.attr("value", "2").children("2×"),
                  )
              : null,
            payload
              ? h.button
                  .class("btn")
                  .attr("type", "button")
                  .attr("aria-pressed", `${model.playback.orbitLight}`)
                  .on("click", ExhibitMessage.ToggledOrbitLight())
                  .children("Orbit light")
              : null,
            model.reversedTsx
              ? h.button
                  .class("btn")
                  .attr("type", "button")
                  .attr("aria-pressed", `${model.showTsx}`)
                  .on("click", ExhibitMessage.ToggledTsxDrawer())
                  .children("Use.GPU TSX")
              : null,
          ),
        ),
        h.div.class("stage").children(
          payload
            ? h.canvas
                .class("viewport")
                .attr("aria-label", `${payload.title} WebGPU canvas`)
                .onMount(
                  UseGpuViewportMount({
                    payload,
                    playback: model.playback,
                  }).pipe(Mount.map((event) => ExhibitMessage.ViewportReported({ event }))),
                )
            : null,
          showOverlay
            ? h.div.class("overlay").children(
                h.div
                  .class("notice")
                  .attr("role", "status")
                  .children(
                    h.h3.children(
                      model.status === "error"
                        ? "Exhibit error"
                        : model.status === "fallback"
                          ? "WebGPU preview unavailable"
                          : "AT3D Exhibit",
                    ),
                    h.p.children(model.statusMessage || "Ready to load a 3D exhibit."),
                    payload
                      ? h.dl.children(
                          h.dt.children("Title"),
                          h.dd.children(payload.title),
                          h.dt.children("Kind"),
                          h.dd.children(payload.kind),
                          h.dt.children("Source"),
                          h.dd.children(payload.sourceLabel),
                          payload.atUri ? h.dt.children("AT URI") : null,
                          payload.atUri ? h.dd.children(payload.atUri) : null,
                          model.sceneSummary ? h.dt.children("Contents") : null,
                          model.sceneSummary ? h.dd.children(model.sceneSummary) : null,
                        )
                      : null,
                  ),
              )
            : null,
        ),
        model.showTsx && model.reversedTsx
          ? h.div.class("drawer").children(h.pre.children(h.code.children(model.reversedTsx)))
          : null,
        h.footer
          .class("footer")
          .children(
            h.span
              .class("hint")
              .children(
                payload?.description || "Drag to orbit · Scroll to zoom · Rendered with Use.GPU",
              ),
            model.studioUrl
              ? h.a
                  .attr("href", model.studioUrl)
                  .attr("target", "_blank")
                  .attr("rel", "noopener noreferrer")
                  .children("Built with AT3D Tile")
              : h.span.children("Use.GPU + Effect UI"),
          ),
      );
  },
});

export const defineAt3dExhibit = BrowserHost.defineElement("at3d-exhibit", At3dExhibit, {
  props: {
    manifestPath: "",
    payload: null,
    themeCss: "",
    studioUrl: "",
  },
  attributes: {
    manifestPath: Schema.String,
    studioUrl: Schema.String,
  },
  shadow: {
    mode: "open",
    styles: [exhibitCss],
  },
});

export const At3dExhibitElement = Html.customElement({
  tag: "at3d-exhibit",
  properties: {
    manifestPath: Schema.String,
    payload: Schema.NullOr(ExhibitPayloadSchema),
    themeCss: Schema.String,
    studioUrl: Schema.String,
  },
  events: {
    exhibitloaded: Schema.TaggedStruct("ExhibitLoaded", {
      title: Schema.String,
      kind: Schema.String,
      clipNames: Schema.Array(Schema.String),
      reversedTsx: Schema.String,
    }),
  },
});
