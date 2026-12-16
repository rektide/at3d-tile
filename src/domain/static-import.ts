import {
  createStaticAssetSource,
  type At3dModelRecord,
  type At3dSceneRecord,
  type AtUri,
  type FetchLike,
  type ResolvedModelAsset,
  type StaticAssetManifest,
  type StaticModelEntry,
} from "@use-gpu/at3d/core";
import { Effect, Schema } from "effect";
import {
  DEFAULT_PLAYBACK,
  ExhibitLoadError,
  ExhibitPlayback,
  toStrictUint8Array,
  type ExhibitPayload,
} from "./schema.ts";

export type StaticFetchFn = (input: string) => Promise<Response>;

export const StaticModelRefSchema = Schema.Struct({
  uri: Schema.optional(Schema.String),
  recordUrl: Schema.optional(Schema.String),
  glbUrl: Schema.optional(Schema.String),
  externalUrl: Schema.optional(Schema.String),
});
export type StaticModelRefDescriptor = typeof StaticModelRefSchema.Type;

export const StaticSceneDescriptorSchema = Schema.Struct({
  kind: Schema.Literal("scene"),
  sceneUrl: Schema.String,
  sceneUri: Schema.optional(Schema.String),
  models: Schema.optional(Schema.Array(StaticModelRefSchema)),
  title: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
  sourceLabel: Schema.optional(Schema.String),
  playback: Schema.optional(ExhibitPlayback),
});
export type StaticSceneDescriptor = typeof StaticSceneDescriptorSchema.Type;

export const StaticGlbDescriptorSchema = Schema.Struct({
  kind: Schema.Literals(["model", "animated-glb"]),
  glbUrl: Schema.String,
  recordUrl: Schema.optional(Schema.String),
  title: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
  sourceLabel: Schema.optional(Schema.String),
  playback: Schema.optional(ExhibitPlayback),
});
export type StaticGlbDescriptor = typeof StaticGlbDescriptorSchema.Type;

export const StaticExhibitDescriptorSchema = Schema.Union([
  StaticSceneDescriptorSchema,
  StaticGlbDescriptorSchema,
]);
export type StaticExhibitDescriptor = typeof StaticExhibitDescriptorSchema.Type;

function basenameFromUrl(url: string): string {
  const clean = url.split(/[?#]/)[0] ?? url;
  const segments = clean.split("/").filter(Boolean);
  return decodeURIComponent(segments[segments.length - 1] ?? "asset");
}

function stemOf(name: string): string {
  return name.replace(/\.(glb|gltf|json)$/i, "").toLowerCase();
}

function makeSyntheticModelRecord(uri: AtUri, name: string): At3dModelRecord {
  const now = new Date(0).toISOString();
  return {
    $type: "app.at3d.model",
    name,
    format: "gltf",
    data: {
      $type: "app.at3d.model#gltfData",
      model: {
        $type: "blob",
        ref: { $link: uri },
        mimeType: "model/gltf-binary",
        size: 0,
      },
    },
    createdAt: now,
    updatedAt: now,
  };
}

function fetchJson<T>(url: string, fetchFn: StaticFetchFn): Effect.Effect<T, ExhibitLoadError> {
  return Effect.gen(function* () {
    const res = yield* Effect.tryPromise({
      try: () => fetchFn(url),
      catch: (cause) =>
        new ExhibitLoadError({
          message: `Failed to fetch static asset "${url}".`,
          path: url,
          cause,
        }),
    });
    if (!res.ok) {
      return yield* new ExhibitLoadError({
        message: `Static asset "${url}" returned HTTP ${res.status} ${res.statusText}.`,
        path: url,
      });
    }
    return yield* Effect.tryPromise({
      try: () => res.json() as Promise<T>,
      catch: (cause) =>
        new ExhibitLoadError({
          message: `Invalid JSON at static asset "${url}".`,
          path: url,
          cause,
        }),
    });
  });
}

function toFetchLike(fetchFn: StaticFetchFn): FetchLike {
  return (input: string) => fetchFn(input);
}

/**
 * Load a static AT3D scene or GLB model via `@use-gpu/at3d/core`'s `createStaticAssetSource`.
 *
 * Works with relative HTTP URLs (e.g. Storybook `staticDirs`, Vite `?url` imports,
 * or any static HTTPS directory) and produces a self-contained `ExhibitPayload`
 * ready for live `<at3d-exhibit>` rendering and offline `.tile` CAR baking.
 */
export function loadStaticExhibit(
  descriptor: StaticExhibitDescriptor,
  fetchFn: StaticFetchFn = (input) => globalThis.fetch(input),
): Effect.Effect<ExhibitPayload, ExhibitLoadError> {
  if (descriptor.kind === "scene") {
    return Effect.gen(function* () {
      const sceneRecord = yield* fetchJson<At3dSceneRecord>(descriptor.sceneUrl, fetchFn);
      const sceneName =
        descriptor.title?.trim() ||
        sceneRecord.name ||
        stemOf(basenameFromUrl(descriptor.sceneUrl));
      const sceneUri: AtUri =
        descriptor.sceneUri ?? `at://did:plc:static/app.at3d.scene/${stemOf(sceneName) || "scene"}`;

      const modelDescriptors = descriptor.models ?? [];
      const fetchedDescriptors = yield* Effect.forEach(
        modelDescriptors,
        (entry) =>
          Effect.gen(function* () {
            const record = entry.recordUrl
              ? yield* fetchJson<At3dModelRecord>(entry.recordUrl, fetchFn)
              : undefined;
            return { entry, record };
          }),
        { concurrency: 4 },
      );

      const uniqueRefs = [
        ...new Set(
          (sceneRecord.objects ?? [])
            .map((obj) => obj.modelRef)
            .filter((ref): ref is string => typeof ref === "string" && ref.length > 0),
        ),
      ];

      const manifestModels: Record<AtUri, StaticModelEntry> = {};
      for (const ref of uniqueRefs) {
        const rkey = (ref.split("/").pop() ?? "").toLowerCase();
        const matched =
          fetchedDescriptors.find((item) => item.entry.uri === ref) ??
          fetchedDescriptors.find((item) => {
            if (!item.entry.glbUrl) return false;
            const stem = stemOf(basenameFromUrl(item.entry.glbUrl));
            return (
              stem === rkey || (rkey.length > 0 && (stem.includes(rkey) || rkey.includes(stem)))
            );
          }) ??
          fetchedDescriptors.find(
            (item) =>
              item.record?.name && item.record.name.toLowerCase().replace(/\s+/g, "-") === rkey,
          ) ??
          (fetchedDescriptors.length === 1 ? fetchedDescriptors[0] : undefined);

        if (!matched) continue;
        const fallbackName = matched.entry.glbUrl
          ? basenameFromUrl(matched.entry.glbUrl)
          : rkey || "model";
        const record = matched.record ?? makeSyntheticModelRecord(ref, fallbackName);
        manifestModels[ref] = {
          record,
          ...(matched.entry.glbUrl ? { glbUrl: matched.entry.glbUrl } : {}),
          ...(matched.entry.externalUrl ? { externalUrl: matched.entry.externalUrl } : {}),
        };
      }

      const manifest: StaticAssetManifest = {
        scenes: { [sceneUri]: sceneRecord },
        models: manifestModels,
      };
      const source = createStaticAssetSource(manifest, toFetchLike(fetchFn));

      const resolvedScene = yield* Effect.tryPromise({
        try: () => source.getScene(sceneUri),
        catch: (cause) =>
          new ExhibitLoadError({
            message: `Failed to resolve static scene "${descriptor.sceneUrl}".`,
            path: descriptor.sceneUrl,
            cause,
          }),
      });

      const resolvedModels: Record<AtUri, ResolvedModelAsset> = {};
      const modelUris = Object.keys(manifestModels);
      const loadedPairs = yield* Effect.forEach(
        modelUris,
        (uri) =>
          Effect.tryPromise({
            try: async () => [uri, await source.getModel(uri)] as const,
            catch: (cause) =>
              new ExhibitLoadError({
                message: `Failed to resolve static model "${uri}".`,
                path: uri,
                cause,
              }),
          }),
        { concurrency: 4 },
      );

      for (const [uri, asset] of loadedPairs) {
        resolvedModels[uri] = {
          ...asset,
          ...(asset.glb ? { glb: toStrictUint8Array(asset.glb) } : {}),
        };
      }

      const playback = descriptor.playback ?? { ...DEFAULT_PLAYBACK, orbitLight: false };

      return {
        id: `static:scene:${descriptor.sceneUrl}`,
        kind: "scene",
        title: sceneName,
        description:
          descriptor.description ??
          resolvedScene.record.description ??
          "Loaded from static AT3D scene.",
        sourceLabel: descriptor.sourceLabel ?? `Static · ${basenameFromUrl(descriptor.sceneUrl)}`,
        ...(resolvedScene.record.license ? { license: resolvedScene.record.license } : {}),
        atUri: sceneUri,
        playback,
        scene: resolvedScene.record,
        models: resolvedModels,
      };
    });
  }

  return Effect.gen(function* () {
    const filename = basenameFromUrl(descriptor.glbUrl);
    const modelUri: AtUri = `at://did:plc:static/app.at3d.model/${stemOf(filename) || "model"}`;
    const record = descriptor.recordUrl
      ? yield* fetchJson<At3dModelRecord>(descriptor.recordUrl, fetchFn)
      : makeSyntheticModelRecord(modelUri, filename);

    const manifest: StaticAssetManifest = {
      scenes: {},
      models: {
        [modelUri]: {
          record,
          glbUrl: descriptor.glbUrl,
        },
      },
    };
    const source = createStaticAssetSource(manifest, toFetchLike(fetchFn));

    const resolved = yield* Effect.tryPromise({
      try: () => source.getModel(modelUri),
      catch: (cause) =>
        new ExhibitLoadError({
          message: `Failed to fetch static GLB "${descriptor.glbUrl}".`,
          path: descriptor.glbUrl,
          cause,
        }),
    });

    if (!resolved.glb) {
      return yield* new ExhibitLoadError({
        message: `Static model "${descriptor.glbUrl}" did not yield binary GLB bytes.`,
        path: descriptor.glbUrl,
      });
    }

    const playback =
      descriptor.playback ??
      (descriptor.kind === "model"
        ? { ...DEFAULT_PLAYBACK, paused: true, orbitLight: false }
        : { ...DEFAULT_PLAYBACK, orbitLight: true });

    return {
      id: `static:${descriptor.kind}:${descriptor.glbUrl}`,
      kind: descriptor.kind,
      title: descriptor.title?.trim() || record.name || stemOf(filename),
      description:
        descriptor.description ?? record.description ?? `Static GLB loaded from ${filename}.`,
      sourceLabel: descriptor.sourceLabel ?? `Static · ${filename}`,
      ...(record.license ? { license: record.license } : {}),
      playback,
      glb: toStrictUint8Array(resolved.glb),
    };
  });
}

function resolveRelativeUrl(target: string, baseUrl: string): string {
  try {
    return new URL(target, baseUrl).href;
  } catch {
    return target;
  }
}

/**
 * Fetch a static JSON manifest (`StaticExhibitDescriptor`) and resolve all relative
 * `sceneUrl`, `recordUrl`, and `glbUrl` fields against the manifest's URL.
 */
export function loadStaticManifestUrl(
  manifestUrl: string,
  fetchFn: StaticFetchFn = (input) => globalThis.fetch(input),
): Effect.Effect<ExhibitPayload, ExhibitLoadError> {
  return Effect.gen(function* () {
    const raw = yield* fetchJson<unknown>(manifestUrl, fetchFn);
    const parsed = yield* Schema.decodeUnknownEffect(StaticExhibitDescriptorSchema)(raw).pipe(
      Effect.mapError(
        (cause) =>
          new ExhibitLoadError({
            message: `Invalid static AT3D manifest at "${manifestUrl}".`,
            path: manifestUrl,
            cause,
          }),
      ),
    );

    const base =
      typeof window !== "undefined" ? new URL(manifestUrl, window.location.href).href : manifestUrl;

    if (parsed.kind === "scene") {
      return yield* loadStaticExhibit(
        {
          ...parsed,
          sceneUrl: resolveRelativeUrl(parsed.sceneUrl, base),
          models: parsed.models?.map((m) => ({
            ...m,
            ...(m.recordUrl ? { recordUrl: resolveRelativeUrl(m.recordUrl, base) } : {}),
            ...(m.glbUrl ? { glbUrl: resolveRelativeUrl(m.glbUrl, base) } : {}),
          })),
        },
        fetchFn,
      );
    }

    return yield* loadStaticExhibit(
      {
        ...parsed,
        glbUrl: resolveRelativeUrl(parsed.glbUrl, base),
        ...(parsed.recordUrl ? { recordUrl: resolveRelativeUrl(parsed.recordUrl, base) } : {}),
      },
      fetchFn,
    );
  });
}
