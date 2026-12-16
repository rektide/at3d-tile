import type { At3dSceneRecord, AtUri, ResolvedModelAsset } from "@use-gpu/at3d";
import { Data, Schema } from "effect";

export const ExhibitKind = Schema.Literals(["scene", "animated-glb", "model"]);
export type ExhibitKind = typeof ExhibitKind.Type;

export const ExhibitPlayback = Schema.Struct({
  paused: Schema.Boolean,
  speed: Schema.Finite,
  clipIndex: Schema.Finite,
  orbitLight: Schema.Boolean,
});
export type ExhibitPlayback = typeof ExhibitPlayback.Type;

export const DEFAULT_PLAYBACK: ExhibitPlayback = {
  paused: false,
  speed: 1,
  clipIndex: 0,
  orbitLight: true,
};

export const ExhibitModelEntry = Schema.Struct({
  uri: Schema.String,
  name: Schema.optional(Schema.String),
  recordPath: Schema.optional(Schema.String),
  glbPath: Schema.optional(Schema.String),
  externalUrl: Schema.optional(Schema.String),
});
export type ExhibitModelEntry = typeof ExhibitModelEntry.Type;

export const ExhibitManifest = Schema.Struct({
  version: Schema.Literal(1),
  kind: ExhibitKind,
  title: Schema.String,
  description: Schema.String,
  author: Schema.optional(Schema.String),
  license: Schema.optional(Schema.String),
  atUri: Schema.optional(Schema.String),
  studioUrl: Schema.optional(Schema.String),
  themeCss: Schema.String,
  playback: ExhibitPlayback,
  scenePath: Schema.optional(Schema.String),
  glbPath: Schema.optional(Schema.String),
  models: Schema.Array(ExhibitModelEntry),
});
export type ExhibitManifest = typeof ExhibitManifest.Type;

export const AtProtoRecordSummary = Schema.Struct({
  uri: Schema.String,
  cid: Schema.String,
  collection: Schema.Literals(["app.at3d.scene", "app.at3d.model"]),
  rkey: Schema.String,
  name: Schema.String,
  description: Schema.String,
  createdAt: Schema.optional(Schema.String),
  objectCount: Schema.optional(Schema.Finite),
  format: Schema.optional(Schema.String),
});
export type AtProtoRecordSummary = typeof AtProtoRecordSummary.Type;

export interface ExhibitPayload {
  readonly id: string;
  readonly kind: ExhibitKind;
  readonly title: string;
  readonly description: string;
  readonly sourceLabel: string;
  readonly author?: string;
  readonly license?: string;
  readonly atUri?: AtUri;
  readonly playback: ExhibitPlayback;
  readonly scene?: At3dSceneRecord;
  readonly models?: Readonly<Record<AtUri, ResolvedModelAsset>>;
  readonly glb?: Uint8Array<ArrayBuffer>;
}

/** Opaque Schema for passing rich binary payloads cleanly through Effect UI props/mounts. */
export const ExhibitPayloadSchema = Schema.declare<ExhibitPayload>(
  (u): u is ExhibitPayload =>
    typeof u === "object" &&
    u !== null &&
    "id" in u &&
    "kind" in u &&
    "title" in u &&
    "playback" in u,
  { identifier: "ExhibitPayload" },
);

export class AtProtoResolveError extends Data.TaggedError("AtProtoResolveError")<{
  readonly message: string;
  readonly target?: string;
  readonly cause?: unknown;
}> {}

export class ExhibitLoadError extends Data.TaggedError("ExhibitLoadError")<{
  readonly message: string;
  readonly path?: string;
  readonly cause?: unknown;
}> {}

export class TileBakeError extends Data.TaggedError("TileBakeError")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export class LocalImportError extends Data.TaggedError("LocalImportError")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export function toStrictUint8Array(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  out.set(bytes);
  return out;
}
