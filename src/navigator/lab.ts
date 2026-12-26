import { Effect, Schema, SchemaGetter } from "effect";
import { Command, Mount, UiSchema } from "effect/ui";
import { Html, HtmlFiles } from "effect/ui/html";
import { At3dExhibitElement } from "../components/at3d-exhibit.ts";
import { CATALOG_ENTRIES, loadCatalogPreset } from "../domain/catalog.ts";
import { importLocalFiles } from "../domain/local-import.ts";
import {
  ExhibitKind,
  ExhibitLoadError,
  ExhibitPayloadSchema,
  type ExhibitPayload,
  type LocalImportError,
} from "../domain/schema.ts";
import { CameraLink, CameraSettings } from "./camera-link.ts";
import { makeObservatory } from "./observatory.ts";
import "./lab.css";

const Source = Schema.Literals(["auto", "linux", "gamepad", "manual", "demo"]);
const sources: Record<typeof Source.Type, string> = {
  auto: "Auto detect",
  linux: "Linux joystick",
  gamepad: "Browser gamepad",
  manual: "Keyboard",
  demo: "Demo loop",
};
const Instrument = Html.customElement({
  tag: "space-navigator",
  properties: { source: Source, headless: Schema.Boolean },
});

const Status = Schema.Struct({
  state: Schema.Literals(["connecting", "connected", "waiting", "error"]),
  message: Schema.String,
});

// Only the inspector's JSON wire needs summaries. The view and Story.fromLog retain
// the original payload and File references, including their bytes.
const SceneSummary = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  kind: ExhibitKind,
  modelCount: Schema.Int,
  glbBytes: Schema.Int,
});
const LabPayload = Schema.declare(Schema.is(ExhibitPayloadSchema), {
  toCodecJson: () =>
    Schema.link<ExhibitPayload>()(SceneSummary, {
      decode: SchemaGetter.forbidden(() => "Scene metadata cannot restore an exhibit"),
      encode: SchemaGetter.transform(({ id, title, kind, glb, models }) => {
        const assets = Object.values(models ?? {});
        const glbBytes = assets.reduce(
          (n, asset) => n + (asset.glb?.byteLength ?? 0),
          glb?.byteLength ?? 0,
        );
        return { id, title, kind, modelCount: assets.length, glbBytes };
      }),
    }),
});
const Files = Schema.Array(
  Schema.instanceOf(File, {
    toCodecJson: () =>
      Schema.link<File>()(Schema.Struct({ name: Schema.String, size: Schema.Int }), {
        decode: SchemaGetter.forbidden(() => "File metadata cannot restore a file"),
        encode: SchemaGetter.transform(({ name, size }) => ({ name, size })),
      }),
  }),
);

const Model = Schema.Struct({
  source: Source,
  headless: Schema.Boolean,
  camera: CameraSettings,
  status: Status,
  payload: Schema.NullOr(LabPayload),
  selected: Schema.String,
  error: Schema.String,
});
const Message = UiSchema.TaggedEnum({
  SelectScene: { id: Schema.String },
  PickFiles: {},
  ImportFiles: { files: Files },
  Loaded: { payload: LabPayload, id: Schema.String },
  Failed: { message: Schema.String },
  SetSource: { source: Source },
  Status: Status.fields,
  ToggleScope: {},
  ToggleLock: {},
  SetSpeed: { speed: Schema.Finite },
  Home: {},
});

const LoadScene = Command.make(
  "NavigatorScene",
  { args: { id: Schema.String, files: Files }, mode: "switch" },
  ({ id, files }) => {
    const load: Effect.Effect<ExhibitPayload, ExhibitLoadError | LocalImportError> = files.length
      ? importLocalFiles(files)
      : id === "observatory"
        ? Effect.tryPromise({
            try: makeObservatory,
            catch: (cause) =>
              new ExhibitLoadError({ message: `Observatory: ${String(cause)}`, cause }),
          })
        : loadCatalogPreset(id);
    return load.pipe(
      Effect.match({
        onSuccess: (payload) => Message.Loaded({ payload, id }),
        onFailure: ({ message }) => Message.Failed({ message }),
      }),
    );
  },
);

const exhibitTheme = `
  :host { --tile-border: #28343f; --tile-accent: #6bedd0; --tile-radius: 0; }
  .exhibit { min-height: 0; border: 0; }
  .stage, .viewport { min-height: 0; }
  .meta, .footer { display: none; }
  .topbar { position: absolute; z-index: 1; inset: auto 0 0; background: none; border: 0; pointer-events: none; }
  .controls { pointer-events: auto; }
  .drawer { position: absolute; inset: auto 0 52px; }
  .notice { min-width: 0; }
`;

export const NavigatorLab = Html.component({
  name: "NavigatorLab",
  props: Schema.Struct({ source: Source, headless: Schema.Boolean, preset: Schema.String }),
  model: Model,
  message: Message,
}).make({
  init: ($) =>
    $.set({
      source: $.props.source,
      headless: $.props.headless,
      camera: { speed: 1, locked: false, home: 0 },
      status: { state: "connecting", message: "Connecting…" },
      payload: null,
      selected: $.props.preset,
      error: "",
    }).run(LoadScene.make({ id: $.props.preset, files: [] })),
  update: {
    SelectScene: ($, { id }) => $.evolve({ error: "" }).run(LoadScene.make({ id, files: [] })),
    PickFiles: ($) =>
      $.run(
        HtmlFiles.pick(({ files }) => Message.ImportFiles({ files }), {
          accept: [".glb", ".json", "model/gltf-binary", "application/json"],
          multiple: true,
        }),
      ),
    ImportFiles: ($, { files }) =>
      files.length ? $.evolve({ error: "" }).run(LoadScene.make({ id: "local", files })) : $.model,
    Loaded: ($, { payload, id }) =>
      $.evolve({
        payload,
        selected: id,
        error: "",
        camera: { ...$.model.camera, home: $.model.camera.home + 1 },
      }),
    Failed: ($, { message }) => $.evolve({ error: message }),
    SetSource: ($, { source }) => $.evolve({ source }),
    Status: ($, { state, message }) => $.evolve({ status: { state, message } }),
    ToggleScope: ($) => $.evolve({ headless: !$.model.headless }),
    ToggleLock: ($) => $.evolve({ camera: { ...$.model.camera, locked: !$.model.camera.locked } }),
    SetSpeed: ($, { speed }) => $.evolve({ camera: { ...$.model.camera, speed } }),
    Home: ($) => $.evolve({ camera: { ...$.model.camera, home: $.model.camera.home + 1 } }),
  },
  view: (h, model) => {
    const { source, headless, status, camera } = model;
    const keyboard = source === "manual";
    const hardware = !keyboard && source !== "demo";
    return h.main
      .class("navigator-lab")
      .onMount(
        CameraLink(model.camera).pipe(
          Mount.map((event) =>
            event === "reset"
              ? Message.Home()
              : event === "lock"
                ? Message.ToggleLock()
                : Message.Status(event),
          ),
        ),
      )
      .children(
        h.header.class("lab-header").children(
          h.a
            .class("lab-back")
            .attr("href", "?")
            .attr("aria-label", "Back to AT3D studio")
            .children("‹ AT3D"),
          h.h1("SpaceNavigator"),
          h.label.class("source").children(
            h.span("Input"),
            h.select
              .value(source)
              .on("change", ({ value }) =>
                Message.SetSource({ source: Schema.decodeUnknownSync(Source)(value) }),
              )
              .children(
                ...Object.entries(sources).map(([id, name]) =>
                  h.option.attr("value", id).children(name),
                ),
              ),
          ),
          h.div
            .class(`signal ${status.state}`)
            .attr("role", "status")
            .children(keyboard ? "Keyboard active" : status.message),
          h.button
            .class("toggle-scope")
            .attr("aria-pressed", `${!headless}`)
            .on("click", Message.ToggleScope())
            .children(
              h.svg
                .attrs({
                  viewBox: "0 0 24 20",
                  fill: "none",
                  stroke: "currentColor",
                  "stroke-width": "1.6",
                  "aria-hidden": "true",
                })
                .children(h.path.attr("d", "M1 11h5l3-8 5 14 3-8 2 2h4")),
              "Scope",
            ),
        ),
        h.div.class(headless ? "lab-grid full" : "lab-grid").children(
          h.div.class("flight").children(
            h.div.class("scene-bar").children(
              h.select
                .attr("aria-label", "Scene")
                .value(model.selected)
                .on("change", ({ value }) => Message.SelectScene({ id: value }))
                .children(
                  h.option.attr("value", "observatory").children("Observatory"),
                  ...CATALOG_ENTRIES.map(({ id, title }) =>
                    h.option.attr("value", id).children(title),
                  ),
                  model.selected === "local"
                    ? h.option.attr("value", "local").children(model.payload?.title ?? "Local")
                    : null,
                ),
              h.button.on("click", Message.PickFiles()).children("Open GLB / scene"),
            ),
            model.error ? h.p.class("lab-error").attr("role", "alert").children(model.error) : null,
            At3dExhibitElement(h)
              .manifestPath("")
              .payload(model.payload)
              .studioUrl("")
              .themeCss(exhibitTheme),
            h.div.class("flight-bar").children(
              h.label.class("speed").children(
                h.span("Gain"),
                h.input
                  .attrs({ type: "range", min: "0.1", max: "4", step: "0.1" })
                  .value(String(camera.speed))
                  .on("input", ({ value }) => Message.SetSpeed({ speed: Number(value) })),
                h.span.class("gain").children(`${camera.speed.toFixed(1)}×`),
              ),
              h.button
                .on("click", Message.Home())
                .children("Reset view", hardware ? h.kbd("B1") : null),
              h.button
                .attr("aria-pressed", `${camera.locked}`)
                .on("click", Message.ToggleLock())
                .children("Lock camera", hardware ? h.kbd("B2") : null),
            ),
            h.p
              .class("flight-guide")
              .children(
                camera.locked
                  ? "Camera locked · Move the controller to study the signal without flying."
                  : keyboard
                    ? "A/D strafe · W/S fly · E/Q lift · I/K pitch · J/L yaw · U/O roll"
                    : source === "demo"
                      ? "Simulated motion at ⅕ gain · Switch input to take control."
                      : status.state !== "connected"
                        ? "Press a controller button, or choose Keyboard or Demo loop under Input."
                        : "Push to fly · Lift to rise · Tilt and twist to turn · Left button resets, right locks",
              ),
          ),
          h.aside
            .class("instrument")
            .attr("hidden", headless ? "" : undefined)
            .children(
              Instrument(h).headless(headless).source(source),
              h.p.class("scope-guide").children("Hold to build the glow · 60 s afterimages"),
            ),
        ),
      );
  },
});

export function labProps(params: URLSearchParams) {
  const input = params.get("source");
  const preset = params.get("preset");
  return {
    source: Schema.is(Source)(input) ? input : ("auto" as const),
    headless: params.has("headless"),
    preset: preset && CATALOG_ENTRIES.some((entry) => entry.id === preset) ? preset : "observatory",
  };
}
