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

export function importRemoteUrl(
  rawUrl: string,
  fetchFn: (input: string) => Promise<Response> = (input) => globalThis.fetch(input),
): Effect.Effect<ExhibitPayload, LocalImportError> {
  return Effect.tryPromise({
    try: async () => {
      const url = new URL(rawUrl.trim());
      if (url.protocol !== "https:" && url.protocol !== "http:") {
        throw new Error("Enter an https:// or http:// URL to a .glb or app.at3d.scene .json file.");
      }

      const res = await fetchFn(url.href);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText} fetching ${url.href}`);
      }

      const name = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() ?? "asset");
      const contentType = res.headers.get("content-type") ?? "";
      const looksJson =
        url.pathname.toLowerCase().endsWith(".json") || contentType.includes("application/json");

      if (looksJson) {
        const parsed: unknown = await res.json();
        if (!isSceneRecordJson(parsed)) {
          throw new Error("URL returned JSON, but it does not look like an app.at3d.scene record.");
        }
        return {
          id: `url:scene:${url.href}`,
          kind: "scene",
          title: parsed.name || name.replace(/\.json$/i, ""),
          description: parsed.description ?? `Loaded from ${url.hostname}.`,
          sourceLabel: `URL · ${url.hostname}`,
          ...(parsed.license ? { license: parsed.license } : {}),
          playback: DEFAULT_PLAYBACK,
          scene: parsed,
          models: {},
        } satisfies ExhibitPayload;
      }

      const bytes = toStrictUint8Array(new Uint8Array(await res.arrayBuffer()));
      return {
        id: `url:glb:${url.href}`,
        kind: "animated-glb",
        title: name.replace(/\.glb$/i, ""),
        description: `Binary glTF loaded from ${url.hostname}.`,
        sourceLabel: `URL · ${url.hostname}`,
        playback: DEFAULT_PLAYBACK,
        glb: bytes,
      } satisfies ExhibitPayload;
    },
    catch: (cause) =>
      new LocalImportError({
        message: cause instanceof Error ? cause.message : String(cause),
        cause,
      }),
  });
}
