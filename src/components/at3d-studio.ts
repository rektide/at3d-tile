import { Effect, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { BrowserHost, Html, HtmlFiles } from "effect/ui/html";
import { listAccountAt3dRecords, resolveAt3dUri } from "../domain/atproto-resolver.ts";
import { CATALOG_ENTRIES, loadCatalogPreset } from "../domain/catalog.ts";
import { bundleExhibit } from "../domain/exhibit-bundle.ts";
import { importLocalFiles, importRemoteUrl } from "../domain/local-import.ts";
import {
  AtProtoRecordSummary,
  ExhibitPayloadSchema,
  TileBakeError,
  type ExhibitPayload,
} from "../domain/schema.ts";
import { bakeTile } from "../domain/tile-baker.ts";
import { At3dExhibitElement } from "./at3d-exhibit.ts";

const DEFAULT_STUDIO_URL =
  typeof __STUDIO_URL__ !== "undefined" ? __STUDIO_URL__ : "https://at3dtile.wisp.place";

const STARTER_THEME_CSS = `:host {
  --tile-bg: #0b0f14;
  --tile-surface: #121923;
  --tile-ink: #e7eef7;
  --tile-accent: #f5b942;
  --tile-radius: 12px;
}`;

const SourceTab = Schema.Literals(["catalog", "atproto", "files"]);
type SourceTab = typeof SourceTab.Type;

const PreviewWidth = Schema.Literals(["card", "compact", "full"]);
type PreviewWidth = typeof PreviewWidth.Type;

const PREVIEW_PRESETS: ReadonlyArray<{
  readonly id: PreviewWidth;
  readonly label: string;
  readonly maxWidth: string;
}> = [
  { id: "card", label: "Card", maxWidth: "420px" },
  { id: "compact", label: "Compact", maxWidth: "720px" },
  { id: "full", label: "Full", maxWidth: "100%" },
];

const StudioModel = Schema.Struct({
  activeTab: SourceTab,
  activePresetId: Schema.String,
  payload: Schema.NullOr(ExhibitPayloadSchema),
  themeCss: Schema.String,
  themeOpen: Schema.Boolean,
  previewWidth: PreviewWidth,
  atActorInput: Schema.String,
  atUriInput: Schema.String,
  remoteUrlInput: Schema.String,
  remoteModelUrlInput: Schema.String,
  remoteGlbUrlInput: Schema.String,
  browsedActor: Schema.String,
  browsedRecords: Schema.Array(AtProtoRecordSummary),
  busyAction: Schema.String,
  statusMessage: Schema.String,
  statusError: Schema.Boolean,
});

const StudioMessage = UiSchema.TaggedEnum({
  SelectedTab: { tab: SourceTab },
  SelectedPreset: { id: Schema.String },
  LoadedPayload: { payload: ExhibitPayloadSchema, message: Schema.String },
  LoadFailed: { message: Schema.String },
  ChangedAtActor: { value: Schema.String },
  SubmittedBrowseAccount: {},
  ListedAccountRecords: {
    actor: Schema.String,
    records: Schema.Array(AtProtoRecordSummary),
    message: Schema.String,
  },
  ChangedAtUri: { value: Schema.String },
  SubmittedAtUri: {},
  ClickedAtRecord: { uri: Schema.String },
  ChangedRemoteUrl: { value: Schema.String },
  ChangedRemoteModelUrl: { value: Schema.String },
  ChangedRemoteGlbUrl: { value: Schema.String },
  SubmittedRemoteUrl: {},
  ClickedPickFiles: {},
  PickedLocalFiles: { files: Schema.Array(Schema.instanceOf(File)) },
  ToggledThemeEditor: {},
  ChangedThemeCss: { css: Schema.String },
  ResetThemeCss: {},
  SelectedPreviewWidth: { width: PreviewWidth },
  ClickedBakeTile: {},
  BakedTileSucceeded: { message: Schema.String },
  BakedTileFailed: { message: Schema.String },
});

const LoadCatalogCommand = Command.make(
  "LoadCatalog",
  { args: { id: Schema.String }, mode: "switch" },
  ({ id }) =>
    loadCatalogPreset(id).pipe(
      Effect.match({
        onSuccess: (payload) =>
          StudioMessage.LoadedPayload({
            payload,
            message: `Loaded showcase exhibit "${payload.title}".`,
          }),
        onFailure: (err) => StudioMessage.LoadFailed({ message: err.message }),
      }),
    ),
);

const BrowseAccountCommand = Command.make(
  "BrowseAccount",
  { args: { actor: Schema.String }, mode: "switch" },
  ({ actor }) =>
    listAccountAt3dRecords(actor).pipe(
      Effect.match({
        onSuccess: ({ did, records }) =>
          StudioMessage.ListedAccountRecords({
            actor: did,
            records,
            message:
              records.length > 0
                ? `Found ${records.length} app.at3d.* record${records.length === 1 ? "" : "s"} on ${did}.`
                : `No app.at3d.scene or app.at3d.model records found on ${did}.`,
          }),
        onFailure: (err) => StudioMessage.LoadFailed({ message: err.message }),
      }),
    ),
);

const ResolveAtUriCommand = Command.make(
  "ResolveAtUri",
  { args: { uri: Schema.String }, mode: "switch" },
  ({ uri }) =>
    resolveAt3dUri(uri).pipe(
      Effect.match({
        onSuccess: (payload) =>
          StudioMessage.LoadedPayload({
            payload,
            message: `Resolved ${uri} (${payload.title}).`,
          }),
        onFailure: (err) => StudioMessage.LoadFailed({ message: err.message }),
      }),
    ),
);

const ImportUrlCommand = Command.make(
  "ImportUrl",
  {
    args: {
      url: Schema.String,
      modelUrl: Schema.String,
      glbUrl: Schema.String,
    },
    mode: "switch",
  },
  ({ url, modelUrl, glbUrl }) =>
    importRemoteUrl(url, {
      ...(modelUrl ? { modelUrl } : {}),
      ...(glbUrl ? { glbUrl } : {}),
    }).pipe(
      Effect.match({
        onSuccess: (payload) =>
          StudioMessage.LoadedPayload({
            payload,
            message: `Loaded static asset "${payload.title}".`,
          }),
        onFailure: (err) => StudioMessage.LoadFailed({ message: err.message }),
      }),
    ),
);

const ImportFilesCommand = Command.make(
  "ImportFiles",
  { args: { files: Schema.Array(Schema.instanceOf(File)) }, mode: "switch" },
  ({ files }) =>
    importLocalFiles(files).pipe(
      Effect.match({
        onSuccess: (payload) =>
          StudioMessage.LoadedPayload({
            payload,
            message: `Loaded local asset "${payload.title}".`,
          }),
        onFailure: (err) => StudioMessage.LoadFailed({ message: err.message }),
      }),
    ),
);

const BakeTileCommand = Command.make(
  "BakeTile",
  {
    args: {
      payload: ExhibitPayloadSchema,
      themeCss: Schema.String,
      studioUrl: Schema.String,
    },
    mode: "queue",
  },
  ({ payload, themeCss, studioUrl }) =>
    Effect.gen(function* () {
      const viewerRes = yield* Effect.tryPromise({
        try: () => globalThis.fetch("./viewer.js"),
        catch: (cause) =>
          new TileBakeError({
            message: "Could not fetch local ./viewer.js bundle for baking.",
            cause,
          }),
      });
      if (!viewerRes.ok) {
        return yield* new TileBakeError({
          message: `Failed to load ./viewer.js (HTTP ${viewerRes.status}).`,
        });
      }
      const viewerJs = yield* Effect.tryPromise({
        try: () => viewerRes.text(),
        catch: (cause) =>
          new TileBakeError({
            message: "Failed to read ./viewer.js text.",
            cause,
          }),
      });
      const baked = yield* bakeTile(payload, themeCss, viewerJs, studioUrl);
      const file = new File([baked.bytes], baked.filename, {
        type: "application/vnd.ipld.car",
      });
      yield* HtmlFiles.download(file);
      const mib = (baked.bytes.byteLength / 1024 / 1024).toFixed(2);
      return StudioMessage.BakedTileSucceeded({
        message: `Baked ${baked.filename} (${mib} MiB, ${baked.manifest.uniqueBlocks.length} CID blocks). Open it in any DASL Web Tiles host.`,
      });
    }).pipe(
      Effect.catch((err) =>
        Effect.succeed(
          StudioMessage.BakedTileFailed({
            message: err.message,
          }),
        ),
      ),
    ),
);

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MiB`;
}

function resolveStudioUrl(): string {
  if (typeof window !== "undefined" && window.location.protocol === "https:") {
    return window.location.origin;
  }
  return DEFAULT_STUDIO_URL;
}

function summarizeManifest(
  payload: ExhibitPayload | null,
  themeCss: string,
  studioUrl: string,
): {
  readonly entries: ReadonlyArray<{
    readonly path: string;
    readonly type: string;
    readonly bytes: number;
  }>;
  readonly totalBytes: number;
} {
  if (!payload) return { entries: [], totalBytes: 0 };
  const { resources } = bundleExhibit(payload, themeCss, studioUrl);
  const entries: Array<{ readonly path: string; readonly type: string; readonly bytes: number }> =
    [];
  let totalBytes = 0;
  for (const path of [...resources.keys()].sort()) {
    const resource = resources.get(path)!;
    entries.push({ path, type: resource.type, bytes: resource.bytes.byteLength });
    totalBytes += resource.bytes.byteLength;
  }
  return { entries, totalBytes };
}

export const At3dStudio = Html.component({
  name: "At3dStudio",
  model: StudioModel,
  message: StudioMessage,
}).make({
  init: ($) =>
    $.set({
      activeTab: "catalog",
      activePresetId: "triforce-animated",
      payload: null,
      themeCss: STARTER_THEME_CSS,
      themeOpen: false,
      previewWidth: "full",
      atActorInput: "",
      atUriInput: "",
      remoteUrlInput: "",
      remoteModelUrlInput: "",
      remoteGlbUrlInput: "",
      browsedActor: "",
      browsedRecords: [],
      busyAction: "load",
      statusMessage: "Generating initial Triforce Animated showcase…",
      statusError: false,
    }).run(LoadCatalogCommand.make({ id: "triforce-animated" })),

  update: {
    SelectedTab: ($, { tab }) => $.evolve({ activeTab: tab }),

    SelectedPreset: ($, { id }) =>
      $.evolve({
        activePresetId: id,
        busyAction: "load",
        statusMessage: "Generating AT3D showcase…",
        statusError: false,
      }).run(LoadCatalogCommand.make({ id })),

    LoadedPayload: ($, { payload, message }) =>
      $.evolve({
        payload,
        busyAction: "",
        statusMessage: message,
        statusError: false,
      }),

    LoadFailed: ($, { message }) =>
      $.evolve({
        busyAction: "",
        statusMessage: message,
        statusError: true,
      }),

    ChangedAtActor: ($, { value }) => $.evolve({ atActorInput: value }),

    SubmittedBrowseAccount: ($) => {
      const actor = $.model.atActorInput.trim();
      if (!actor) {
        return $.evolve({
          statusMessage: "Enter an ATProto handle or DID to browse app.at3d.* records.",
          statusError: true,
        });
      }
      return $.evolve({
        busyAction: "browse",
        statusMessage: `Listing app.at3d.* records for ${actor}…`,
        statusError: false,
      }).run(BrowseAccountCommand.make({ actor }));
    },

    ListedAccountRecords: ($, { actor, records, message }) =>
      $.evolve({
        browsedActor: actor,
        browsedRecords: records,
        busyAction: "",
        statusMessage: message,
        statusError: false,
      }),

    ChangedAtUri: ($, { value }) => $.evolve({ atUriInput: value }),

    SubmittedAtUri: ($) => {
      const uri = $.model.atUriInput.trim();
      if (!uri) {
        return $.evolve({
          statusMessage: "Enter an at://<did-or-handle>/app.at3d.{scene,model}/<rkey> URI.",
          statusError: true,
        });
      }
      return $.evolve({
        activePresetId: "",
        busyAction: "load",
        statusMessage: `Resolving ${uri}…`,
        statusError: false,
      }).run(ResolveAtUriCommand.make({ uri }));
    },

    ClickedAtRecord: ($, { uri }) =>
      $.evolve({
        activePresetId: "",
        atUriInput: uri,
        busyAction: "load",
        statusMessage: `Resolving ${uri}…`,
        statusError: false,
      }).run(ResolveAtUriCommand.make({ uri })),

    ChangedRemoteUrl: ($, { value }) => $.evolve({ remoteUrlInput: value }),

    ChangedRemoteModelUrl: ($, { value }) => $.evolve({ remoteModelUrlInput: value }),

    ChangedRemoteGlbUrl: ($, { value }) => $.evolve({ remoteGlbUrlInput: value }),

    SubmittedRemoteUrl: ($) => {
      const url = $.model.remoteUrlInput.trim();
      if (!url) {
        return $.evolve({
          statusMessage:
            "Enter a URL to a .glb, an app.at3d.scene .json, or a static AT3D manifest .json.",
          statusError: true,
        });
      }
      return $.evolve({
        activePresetId: "",
        busyAction: "load",
        statusMessage: `Fetching ${url}…`,
        statusError: false,
      }).run(
        ImportUrlCommand.make({
          url,
          modelUrl: $.model.remoteModelUrlInput.trim(),
          glbUrl: $.model.remoteGlbUrlInput.trim(),
        }),
      );
    },

    ClickedPickFiles: ($) =>
      $.run(
        HtmlFiles.pick(({ files }) => StudioMessage.PickedLocalFiles({ files }), {
          accept: [".glb", ".json", "model/gltf-binary", "application/json"],
          multiple: true,
        }),
      ),

    PickedLocalFiles: ($, { files }) => {
      if (files.length === 0) return $.model;
      return $.evolve({
        activePresetId: "",
        busyAction: "load",
        statusMessage: `Importing ${files.length} local file${files.length === 1 ? "" : "s"}…`,
        statusError: false,
      }).run(ImportFilesCommand.make({ files }));
    },

    ToggledThemeEditor: ($) => $.evolve({ themeOpen: !$.model.themeOpen }),

    ChangedThemeCss: ($, { css }) => $.evolve({ themeCss: css }),

    ResetThemeCss: ($) => $.evolve({ themeCss: STARTER_THEME_CSS }),

    SelectedPreviewWidth: ($, { width }) => $.evolve({ previewWidth: width }),

    ClickedBakeTile: ($) => {
      if (!$.model.payload || $.model.busyAction) return $.model;
      return $.evolve({
        busyAction: "bake",
        statusMessage: "Baking self-contained DASL Web Tile (.tile CAR)…",
        statusError: false,
      }).run(
        BakeTileCommand.make({
          payload: $.model.payload,
          themeCss: $.model.themeCss,
          studioUrl: resolveStudioUrl(),
        }),
      );
    },

    BakedTileSucceeded: ($, { message }) =>
      $.evolve({
        busyAction: "",
        statusMessage: message,
        statusError: false,
      }),

    BakedTileFailed: ($, { message }) =>
      $.evolve({
        busyAction: "",
        statusMessage: message,
        statusError: true,
      }),
  },

  view: (h, model) => {
    const studioUrl = resolveStudioUrl();
    const activePreset =
      PREVIEW_PRESETS.find((preset) => preset.id === model.previewWidth) ?? PREVIEW_PRESETS[2];
    const manifest = summarizeManifest(model.payload, model.themeCss, studioUrl);
    const isBusy = model.busyAction !== "";

    return h.div.children(
      h.header.class("mast").children(
        h.span.class("mark").attr("aria-hidden", "true").children(h.i(), h.i(), h.i(), h.i()),
        h.span.class("brand").children("AT3D Tile"),
        h.span.class("section-tag").children("3D Exhibit Studio"),
        h.a
          .class("navigator-link")
          .attr(
            "href",
            model.activePresetId === "woodland-shrine"
              ? "?navigator&preset=woodland-shrine"
              : "?navigator",
          )
          .children(
            model.activePresetId === "woodland-shrine"
              ? "Edit shrine in SpaceNavigator ↗"
              : "SpaceNavigator ↗",
          ),
        h.span.class("fmt").children("USE.GPU · EFFECT UI · DASL WEB TILES"),
      ),
      h.main.class("studio-main").children(
        h.div.class("intro").children(
          h.div.children(
            h.h1.children("AT3D Web Tile Studio"),
            h.p.children(
              "Browse ATProto 3D scenes & GLB models on Use.GPU, customize the exhibit shell, and burn a self-contained offline DASL .tile archive.",
            ),
          ),
          h.button
            .class("btn primary")
            .attr("type", "button")
            .attr("disabled", isBusy || !model.payload ? "" : undefined)
            .on("click", StudioMessage.ClickedBakeTile())
            .children(model.busyAction === "bake" ? "Baking…" : "↓ Bake .tile"),
        ),
        h.section
          .class("card")
          .attr("aria-label", "Asset browser and exhibit settings")
          .children(
            h.div
              .class("tabs")
              .attr("role", "tablist")
              .children(
                h.button
                  .class("btn")
                  .attr("type", "button")
                  .attr("aria-pressed", `${model.activeTab === "catalog"}`)
                  .on("click", StudioMessage.SelectedTab({ tab: "catalog" }))
                  .children("Showcase catalog"),
                h.button
                  .class("btn")
                  .attr("type", "button")
                  .attr("aria-pressed", `${model.activeTab === "atproto"}`)
                  .on("click", StudioMessage.SelectedTab({ tab: "atproto" }))
                  .children("ATProto PDS"),
                h.button
                  .class("btn")
                  .attr("type", "button")
                  .attr("aria-pressed", `${model.activeTab === "files"}`)
                  .on("click", StudioMessage.SelectedTab({ tab: "files" }))
                  .children("URL & Local files"),
                h.span.class("spacer"),
                h.button
                  .class("btn")
                  .attr("type", "button")
                  .attr("aria-expanded", `${model.themeOpen}`)
                  .on("click", StudioMessage.ToggledThemeEditor())
                  .children("{ } Theme CSS"),
              ),

            model.activeTab === "catalog"
              ? h.div.class("catalog-grid").children(
                  ...CATALOG_ENTRIES.map((entry) =>
                    h.button
                      .class("preset-card")
                      .attr("type", "button")
                      .attr("aria-pressed", `${model.activePresetId === entry.id}`)
                      .on("click", StudioMessage.SelectedPreset({ id: entry.id }))
                      .children(
                        h.span.class("preset-badge").children(entry.badge),
                        h.span.class("preset-title").children(entry.title),
                        h.span.class("preset-summary").children(entry.summary),
                      ),
                  ),
                )
              : null,

            model.activeTab === "atproto"
              ? h.div.class("form-stack").children(
                  h.div.children(
                    h.label
                      .class("field-label")
                      .attr("for", "at-actor")
                      .children("Browse account records"),
                    h.form
                      .class("inline-form")
                      .on("submit", StudioMessage.SubmittedBrowseAccount())
                      .children(
                        h.input
                          .class("text-input")
                          .id("at-actor")
                          .attr("placeholder", "handle.bsky.social or did:plc:...")
                          .value(model.atActorInput)
                          .on("input", ({ value }) => StudioMessage.ChangedAtActor({ value })),
                        h.button
                          .class("btn")
                          .attr("type", "submit")
                          .attr("disabled", isBusy ? "" : undefined)
                          .children(model.busyAction === "browse" ? "Browsing…" : "Browse PDS"),
                      ),
                    model.browsedRecords.length > 0
                      ? h.ul.class("record-list").children(
                          ...model.browsedRecords.map((rec) =>
                            h.li.class("record-item").children(
                              h.span.class("preset-badge").children(rec.collection),
                              h.strong.children(rec.name),
                              h.code.children(rec.uri),
                              h.button
                                .class("btn")
                                .attr("type", "button")
                                .on("click", StudioMessage.ClickedAtRecord({ uri: rec.uri }))
                                .children("Load into exhibit"),
                            ),
                          ),
                        )
                      : null,
                  ),
                  h.div.children(
                    h.label.class("field-label").attr("for", "at-uri").children("Direct AT URI"),
                    h.form
                      .class("inline-form")
                      .on("submit", StudioMessage.SubmittedAtUri())
                      .children(
                        h.input
                          .class("text-input")
                          .id("at-uri")
                          .attr("placeholder", "at://did:plc:.../app.at3d.scene/my-scene")
                          .value(model.atUriInput)
                          .on("input", ({ value }) => StudioMessage.ChangedAtUri({ value })),
                        h.button
                          .class("btn")
                          .attr("type", "submit")
                          .attr("disabled", isBusy ? "" : undefined)
                          .children("Load AT URI"),
                      ),
                  ),
                )
              : null,

            model.activeTab === "files"
              ? h.div.class("form-stack").children(
                  h.div.children(
                    h.label
                      .class("field-label")
                      .attr("for", "remote-url")
                      .children("Static .glb, app.at3d.scene .json, or manifest URL"),
                    h.form
                      .class("form-stack")
                      .on("submit", StudioMessage.SubmittedRemoteUrl())
                      .children(
                        h.div.class("inline-form").children(
                          h.input
                            .class("text-input")
                            .id("remote-url")
                            .attr(
                              "placeholder",
                              "./scenes/tri/manifest.json or https://example.com/model.glb",
                            )
                            .value(model.remoteUrlInput)
                            .on("input", ({ value }) => StudioMessage.ChangedRemoteUrl({ value })),
                          h.button
                            .class("btn")
                            .attr("type", "submit")
                            .attr("disabled", isBusy ? "" : undefined)
                            .children("Fetch URL"),
                        ),
                        h.div.class("inline-form").children(
                          h.input
                            .class("text-input")
                            .id("remote-model-url")
                            .attr("aria-label", "Optional model.json URL")
                            .attr("placeholder", "Optional companion model.json URL")
                            .value(model.remoteModelUrlInput)
                            .on("input", ({ value }) =>
                              StudioMessage.ChangedRemoteModelUrl({ value }),
                            ),
                          h.input
                            .class("text-input")
                            .id("remote-glb-url")
                            .attr("aria-label", "Optional model .glb URL")
                            .attr("placeholder", "Optional companion .glb URL")
                            .value(model.remoteGlbUrlInput)
                            .on("input", ({ value }) =>
                              StudioMessage.ChangedRemoteGlbUrl({ value }),
                            ),
                        ),
                      ),
                  ),
                  h.div
                    .class("drop-row")
                    .children(
                      h.button
                        .class("btn")
                        .attr("type", "button")
                        .on("click", StudioMessage.ClickedPickFiles())
                        .children("Choose local .glb / .json files…"),
                      h.p.children(
                        "Pick a single .glb model, or select an app.at3d.scene .json together with its .glb model files.",
                      ),
                    ),
                )
              : null,

            model.themeOpen
              ? h.div.class("theme-panel").children(
                  h.div
                    .class("theme-header")
                    .children(
                      h.label
                        .class("field-label")
                        .attr("for", "theme-css")
                        .children("Exhibit Shadow DOM CSS"),
                      h.button
                        .class("btn")
                        .attr("type", "button")
                        .on("click", StudioMessage.ResetThemeCss())
                        .children("Reset CSS"),
                    ),
                  h.p
                    .class("theme-note")
                    .children(
                      "Overrides apply live inside <at3d-exhibit> via adoptedStyleSheets and are baked into /exhibit.json.",
                    ),
                  h.textarea
                    .class("theme-textarea")
                    .id("theme-css")
                    .attr("rows", "6")
                    .attr("spellcheck", "false")
                    .value(model.themeCss)
                    .on("input", ({ value }) => StudioMessage.ChangedThemeCss({ css: value })),
                )
              : null,

            h.div
              .class(model.statusError ? "status-bar error" : "status-bar")
              .attr("role", "status")
              .children(model.statusMessage),
          ),

        h.div.class("preview-header").children(
          h.span.class("preview-title").children("Live exhibit"),
          h.div.class("preview-controls").children(
            h.span
              .class("preset-group")
              .attr("role", "group")
              .attr("aria-label", "Preview width")
              .children(
                ...PREVIEW_PRESETS.map((preset) =>
                  h.button
                    .class("btn")
                    .attr("type", "button")
                    .attr("aria-pressed", `${model.previewWidth === preset.id}`)
                    .on("click", StudioMessage.SelectedPreviewWidth({ width: preset.id }))
                    .children(preset.label),
                ),
              ),
            h.span.class("preview-origin").children(model.payload?.sourceLabel ?? "Loading…"),
          ),
        ),

        h.div
          .class("preview-stage")
          .children(
            h.section
              .class("preview-frame")
              .style({ maxWidth: activePreset.maxWidth })
              .attr("aria-label", "3D exhibit preview")
              .children(
                At3dExhibitElement(h)
                  .manifestPath("")
                  .payload(model.payload)
                  .themeCss(model.themeCss)
                  .studioUrl(studioUrl),
              ),
          ),

        h.details
          .class("manifest-card")
          .children(
            h.summary.children(
              `Tile manifest & size · ${manifest.entries.length} exhibit resource${manifest.entries.length === 1 ? "" : "s"} (${formatBytes(manifest.totalBytes)} + / shell & /viewer.js)`,
            ),
            h.ul
              .class("manifest-list")
              .children(
                ...manifest.entries.map((entry) =>
                  h.li.children(
                    h.code.children(entry.path),
                    h.span.class("manifest-type").children(entry.type),
                    h.span.class("manifest-size").children(formatBytes(entry.bytes)),
                  ),
                ),
              ),
          ),

        h.p
          .class("foot")
          .children(
            "Rendered with Use.GPU + @use-gpu/at3d · Built with Effect UI Web Components · Baked in your browser to DASL CAR",
          ),
      ),
    );
  },
});

export const defineAt3dStudio = BrowserHost.defineElement("at3d-studio", At3dStudio, {
  props: {},
  shadow: false,
});
