import type { At3dModelRecord, At3dSceneRecord, AtUri, ResolvedModelAsset } from "@use-gpu/at3d";
import { Effect } from "effect";
import {
  DEFAULT_PLAYBACK,
  LocalImportError,
  toStrictUint8Array,
  type ExhibitPayload,
} from "./schema.ts";

function isSceneRecordJson(obj: unknown): obj is At3dSceneRecord {
  if (!obj || typeof obj !== "object") return false;
  const rec = obj as Record<string, unknown>;
  if (rec.$type === "app.at3d.scene") return true;
  if (rec.$type === "app.at3d.model") return false;
  return Array.isArray(rec.objects) || Array.isArray(rec.lights);
}

function isModelRecordJson(obj: unknown): obj is At3dModelRecord {
  if (!obj || typeof obj !== "object") return false;
  const rec = obj as Record<string, unknown>;
  if (rec.$type === "app.at3d.model") return true;
  return typeof rec.format === "string" && typeof rec.data === "object" && rec.data !== null;
}

function makeSyntheticModelRecord(uri: AtUri, name: string, byteLength: number): At3dModelRecord {
  const now = new Date().toISOString();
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
        size: byteLength,
      },
    },
    createdAt: now,
    updatedAt: now,
  };
}

function wireSceneModels(
  scene: At3dSceneRecord,
  modelRecords: ReadonlyArray<At3dModelRecord>,
  glbFiles: ReadonlyArray<{ readonly name: string; readonly bytes: Uint8Array<ArrayBuffer> }>,
): Record<AtUri, ResolvedModelAsset> {
  const uniqueRefs = new Set<AtUri>();
  for (const obj of scene.objects ?? []) {
    if (obj.modelRef) uniqueRefs.add(obj.modelRef);
  }

  const models: Record<AtUri, ResolvedModelAsset> = {};
  for (const ref of uniqueRefs) {
    const rkey = (ref.split("/").pop() ?? "").toLowerCase();
    const matchedGlb =
      glbFiles.find((f) => f.name.replace(/\.glb$/i, "").toLowerCase() === rkey) ??
      glbFiles.find((f) => {
        const stem = f.name.replace(/\.glb$/i, "").toLowerCase();
        return rkey.length > 0 && (stem.includes(rkey) || rkey.includes(stem));
      }) ??
      (glbFiles.length === 1 ? glbFiles[0] : undefined);

    const matchedRecord =
      modelRecords.find((m) => m.name.toLowerCase().replace(/\s+/g, "-") === rkey) ??
      (modelRecords.length === 1 ? modelRecords[0] : undefined);

    if (matchedGlb) {
      models[ref] = {
        uri: ref,
        record:
          matchedRecord ??
          makeSyntheticModelRecord(ref, matchedGlb.name, matchedGlb.bytes.byteLength),
        glb: matchedGlb.bytes,
      };
    } else if (matchedRecord && matchedRecord.data.$type === "app.at3d.model#externalData") {
      models[ref] = {
        uri: ref,
        record: matchedRecord,
        externalUrl: matchedRecord.data.uri,
      };
    }
  }
  return models;
}

export function importLocalFiles(
  files: ReadonlyArray<File>,
): Effect.Effect<ExhibitPayload, LocalImportError> {
  return Effect.tryPromise({
    try: async () => {
      const glbFiles: Array<{ readonly name: string; readonly bytes: Uint8Array<ArrayBuffer> }> =
        [];
      let sceneRecord: At3dSceneRecord | null = null;
      let sceneFileName = "";
      const modelRecords: At3dModelRecord[] = [];

      for (const file of files) {
        const lower = file.name.toLowerCase();
        if (lower.endsWith(".glb")) {
          const buf = await file.arrayBuffer();
          glbFiles.push({ name: file.name, bytes: toStrictUint8Array(new Uint8Array(buf)) });
        } else if (lower.endsWith(".json")) {
          const parsed: unknown = JSON.parse(await file.text());
          if (isSceneRecordJson(parsed)) {
            sceneRecord = parsed;
            sceneFileName = file.name;
          } else if (isModelRecordJson(parsed)) {
            modelRecords.push(parsed);
          }
        }
      }

      if (sceneRecord) {
        const models = wireSceneModels(sceneRecord, modelRecords, glbFiles);
        return {
          id: `local:scene:${sceneFileName}:${Date.now()}`,
          kind: "scene",
          title: sceneRecord.name || sceneFileName.replace(/\.json$/i, ""),
          description: sceneRecord.description ?? "Imported local app.at3d.scene file.",
          sourceLabel:
            files.length > 1
              ? `Local · ${sceneFileName} (+${files.length - 1})`
              : `Local · ${sceneFileName}`,
          ...(sceneRecord.license ? { license: sceneRecord.license } : {}),
          playback: DEFAULT_PLAYBACK,
          scene: sceneRecord,
          models,
        } satisfies ExhibitPayload;
      }

      if (glbFiles.length > 0) {
        const first = glbFiles[0];
        return {
          id: `local:glb:${first.name}:${Date.now()}`,
          kind: "animated-glb",
          title: first.name.replace(/\.glb$/i, ""),
          description: "Imported local binary glTF (.glb) asset.",
          sourceLabel: `Local · ${first.name}`,
          playback: DEFAULT_PLAYBACK,
          glb: first.bytes,
        } satisfies ExhibitPayload;
      }

      throw new Error(
        "Drop or pick a .glb model, or an app.at3d.scene .json file alongside its .glb model files.",
      );
    },
    catch: (cause) =>
      new LocalImportError({
        message: cause instanceof Error ? cause.message : String(cause),
        cause,
      }),
  });
}

import { loadStaticExhibit, loadStaticManifestUrl, type StaticFetchFn } from "./static-import.ts";

export interface RemoteImportOptions {
  readonly modelUrl?: string;
  readonly glbUrl?: string;
}

function isStaticManifestJson(obj: unknown): boolean {
  if (!obj || typeof obj !== "object") return false;
  const rec = obj as Record<string, unknown>;
  return (
    (rec.kind === "scene" && typeof rec.sceneUrl === "string") ||
    ((rec.kind === "model" || rec.kind === "animated-glb") && typeof rec.glbUrl === "string")
  );
}

function normalizeHttpOrRelativeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("/") || trimmed.startsWith("./") || trimmed.startsWith("../")) {
    return trimmed;
  }
  const parsed = new URL(trimmed);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error(
      "Enter an https://, http://, or relative URL to a .glb, app.at3d.scene .json, or static manifest.",
    );
  }
  return parsed.href;
}

export function importRemoteUrl(
  rawUrl: string,
  options: RemoteImportOptions = {},
  fetchFn: StaticFetchFn = (input) => globalThis.fetch(input),
): Effect.Effect<ExhibitPayload, LocalImportError> {
  return Effect.gen(function* () {
    const primaryUrl = yield* Effect.try({
      try: () => normalizeHttpOrRelativeUrl(rawUrl),
      catch: (cause) =>
        new LocalImportError({
          message: cause instanceof Error ? cause.message : String(cause),
          cause,
        }),
    });
    const modelUrl = options.modelUrl?.trim()
      ? yield* Effect.try({
          try: () => normalizeHttpOrRelativeUrl(options.modelUrl!),
          catch: (cause) =>
            new LocalImportError({
              message: cause instanceof Error ? cause.message : String(cause),
              cause,
            }),
        })
      : undefined;
    const glbUrl = options.glbUrl?.trim()
      ? yield* Effect.try({
          try: () => normalizeHttpOrRelativeUrl(options.glbUrl!),
          catch: (cause) =>
            new LocalImportError({
              message: cause instanceof Error ? cause.message : String(cause),
              cause,
            }),
        })
      : undefined;

    const cleanPath = primaryUrl.split(/[?#]/)[0]?.toLowerCase() ?? "";
    if (cleanPath.endsWith(".glb")) {
      return yield* loadStaticExhibit(
        {
          kind: "animated-glb",
          glbUrl: primaryUrl,
          ...(modelUrl ? { recordUrl: modelUrl } : {}),
        },
        fetchFn,
      ).pipe(Effect.mapError((cause) => new LocalImportError({ message: cause.message, cause })));
    }

    if (cleanPath.endsWith(".json")) {
      const probe = yield* Effect.tryPromise({
        try: async () => {
          const res = await fetchFn(primaryUrl);
          if (!res.ok)
            throw new Error(`HTTP ${res.status} ${res.statusText} fetching ${primaryUrl}`);
          return (await res.json()) as unknown;
        },
        catch: (cause) =>
          new LocalImportError({
            message: cause instanceof Error ? cause.message : String(cause),
            cause,
          }),
      });

      if (isStaticManifestJson(probe)) {
        return yield* loadStaticManifestUrl(primaryUrl, fetchFn).pipe(
          Effect.mapError((cause) => new LocalImportError({ message: cause.message, cause })),
        );
      }

      if (isSceneRecordJson(probe)) {
        return yield* loadStaticExhibit(
          {
            kind: "scene",
            sceneUrl: primaryUrl,
            ...(modelUrl || glbUrl
              ? {
                  models: [
                    {
                      ...(modelUrl ? { recordUrl: modelUrl } : {}),
                      ...(glbUrl ? { glbUrl } : {}),
                    },
                  ],
                }
              : {}),
          },
          fetchFn,
        ).pipe(Effect.mapError((cause) => new LocalImportError({ message: cause.message, cause })));
      }

      return yield* new LocalImportError({
        message:
          "URL returned JSON, but it is neither a static AT3D manifest nor an app.at3d.scene record.",
      });
    }

    return yield* loadStaticExhibit(
      {
        kind: "animated-glb",
        glbUrl: primaryUrl,
        ...(modelUrl ? { recordUrl: modelUrl } : {}),
      },
      fetchFn,
    ).pipe(Effect.mapError((cause) => new LocalImportError({ message: cause.message, cause })));
  });
}
