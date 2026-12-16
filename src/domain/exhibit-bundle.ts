import type { At3dModelRecord, At3dSceneRecord, AtUri, ResolvedModelAsset } from "@use-gpu/at3d";
import { Effect, Schema } from "effect";
import {
  ExhibitLoadError,
  ExhibitManifest,
  toStrictUint8Array,
  type ExhibitModelEntry,
  type ExhibitPayload,
} from "./schema.ts";

export const VIEWER_PATH = "/viewer.js";
export const EXHIBIT_MANIFEST_PATH = "/exhibit.json";
export const JSON_CONTENT_TYPE = "application/json; charset=utf-8";
export const GLB_CONTENT_TYPE = "model/gltf-binary";
export const HTML_CONTENT_TYPE = "text/html; charset=utf-8";
export const JS_CONTENT_TYPE = "text/javascript; charset=utf-8";

export interface TileResource {
  readonly type: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

export interface BundledExhibit {
  readonly manifestPath: string;
  readonly manifest: ExhibitManifest;
  readonly resources: Map<string, TileResource>;
}

const utf8Encoder = new TextEncoder();

function canonicalJsonBytes(value: unknown): Uint8Array<ArrayBuffer> {
  const serialized = JSON.stringify(value, (_key, item: unknown) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((k) => [k, (item as Record<string, unknown>)[k]]),
        )
      : item,
  );
  return toStrictUint8Array(utf8Encoder.encode(serialized));
}

function slugifySegment(raw: string, fallback: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return cleaned || fallback;
}

/**
 * Bundle an `ExhibitPayload` into exact-path MASL resources (before adding `/` and `/viewer.js`).
 */
export function bundleExhibit(
  payload: ExhibitPayload,
  themeCss = "",
  studioUrl?: string,
): BundledExhibit {
  const resources = new Map<string, TileResource>();
  const modelEntries: ExhibitModelEntry[] = [];
  let scenePath: string | undefined;
  let glbPath: string | undefined;

  if (payload.kind === "scene" && payload.scene) {
    scenePath = "/scene.json";
    resources.set(scenePath, {
      type: JSON_CONTENT_TYPE,
      bytes: canonicalJsonBytes(payload.scene),
    });

    const usedSlugs = new Set<string>();
    const modelUris = Object.keys(payload.models ?? {}).sort();
    for (let i = 0; i < modelUris.length; i++) {
      const uri = modelUris[i];
      const asset = payload.models?.[uri];
      if (!asset) continue;

      const tail = uri.split("/").pop() ?? `model-${i + 1}`;
      let slug = slugifySegment(tail, `model-${i + 1}`);
      let suffix = 2;
      while (usedSlugs.has(slug)) {
        slug = `${slugifySegment(tail, "model")}-${suffix++}`;
      }
      usedSlugs.add(slug);

      const recordPath = `/models/${slug}.json`;
      resources.set(recordPath, {
        type: JSON_CONTENT_TYPE,
        bytes: canonicalJsonBytes(asset.record),
      });

      let assetGlbPath: string | undefined;
      if (asset.glb && asset.glb.byteLength > 0) {
        assetGlbPath = `/blobs/${slug}.glb`;
        resources.set(assetGlbPath, {
          type: GLB_CONTENT_TYPE,
          bytes: toStrictUint8Array(asset.glb),
        });
      }

      modelEntries.push({
        uri,
        ...(asset.record.name ? { name: asset.record.name } : {}),
        recordPath,
        ...(assetGlbPath ? { glbPath: assetGlbPath } : {}),
        ...(asset.externalUrl ? { externalUrl: asset.externalUrl } : {}),
      });
    }
  } else if (payload.glb && payload.glb.byteLength > 0) {
    glbPath = "/blobs/model.glb";
    resources.set(glbPath, {
      type: GLB_CONTENT_TYPE,
      bytes: toStrictUint8Array(payload.glb),
    });
  }

  const manifest: ExhibitManifest = {
    version: 1,
    kind: payload.kind,
    title: payload.title.trim() || "AT3D Exhibit",
    description: payload.description,
    ...(payload.author ? { author: payload.author } : {}),
    ...(payload.license ? { license: payload.license } : {}),
    ...(payload.atUri ? { atUri: payload.atUri } : {}),
    ...(studioUrl ? { studioUrl } : {}),
    themeCss,
    playback: payload.playback,
    ...(scenePath ? { scenePath } : {}),
    ...(glbPath ? { glbPath } : {}),
    models: modelEntries,
  };

  resources.set(EXHIBIT_MANIFEST_PATH, {
    type: JSON_CONTENT_TYPE,
    bytes: canonicalJsonBytes(manifest),
  });

  return {
    manifestPath: EXHIBIT_MANIFEST_PATH,
    manifest,
    resources,
  };
}

export type TileFetch = (path: string) => Promise<Response>;

function assertLocalTilePath(path: string): Effect.Effect<string, ExhibitLoadError> {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("..")) {
    return Effect.fail(
      new ExhibitLoadError({
        message: `Refused non-local tile resource path: "${path}"`,
        path,
      }),
    );
  }
  return Effect.succeed(path);
}

function fetchTileJson<T>(path: string, fetcher: TileFetch): Effect.Effect<T, ExhibitLoadError> {
  return Effect.gen(function* () {
    const safePath = yield* assertLocalTilePath(path);
    const res = yield* Effect.tryPromise({
      try: () => fetcher(safePath),
      catch: (cause) =>
        new ExhibitLoadError({
          message: `Failed to fetch tile resource "${safePath}".`,
          path: safePath,
          cause,
        }),
    });
    if (!res.ok) {
      return yield* new ExhibitLoadError({
        message: `Tile resource "${safePath}" returned HTTP ${res.status}.`,
        path: safePath,
      });
    }
    return yield* Effect.tryPromise({
      try: () => res.json() as Promise<T>,
      catch: (cause) =>
        new ExhibitLoadError({
          message: `Invalid JSON in tile resource "${safePath}".`,
          path: safePath,
          cause,
        }),
    });
  });
}

function fetchTileBytes(
  path: string,
  fetcher: TileFetch,
): Effect.Effect<Uint8Array<ArrayBuffer>, ExhibitLoadError> {
  return Effect.gen(function* () {
    const safePath = yield* assertLocalTilePath(path);
    const res = yield* Effect.tryPromise({
      try: () => fetcher(safePath),
      catch: (cause) =>
        new ExhibitLoadError({
          message: `Failed to fetch tile binary "${safePath}".`,
          path: safePath,
          cause,
        }),
    });
    if (!res.ok) {
      return yield* new ExhibitLoadError({
        message: `Tile binary "${safePath}" returned HTTP ${res.status}.`,
        path: safePath,
      });
    }
    const buf = yield* Effect.tryPromise({
      try: () => res.arrayBuffer(),
      catch: (cause) =>
        new ExhibitLoadError({
          message: `Failed to read binary "${safePath}".`,
          path: safePath,
          cause,
        }),
    });
    return toStrictUint8Array(new Uint8Array(buf));
  });
}

/**
 * Load an offline baked exhibit from a Web Tile's manifest-locked resources.
 */
export function loadExhibitFromTile(
  manifestPath: string,
  fetcher: TileFetch = (path) => globalThis.fetch(path),
): Effect.Effect<
  { readonly payload: ExhibitPayload; readonly manifest: ExhibitManifest },
  ExhibitLoadError
> {
  return Effect.gen(function* () {
    const rawManifest = yield* fetchTileJson<unknown>(manifestPath, fetcher);
    const manifest = yield* Schema.decodeUnknownEffect(ExhibitManifest)(rawManifest).pipe(
      Effect.mapError(
        (cause) =>
          new ExhibitLoadError({
            message: `Invalid AT3D exhibit manifest at "${manifestPath}".`,
            path: manifestPath,
            cause,
          }),
      ),
    );

    if (manifest.kind === "scene" && manifest.scenePath) {
      const scene = yield* fetchTileJson<At3dSceneRecord>(manifest.scenePath, fetcher);
      const models: Record<AtUri, ResolvedModelAsset> = {};

      for (const entry of manifest.models) {
        const record: At3dModelRecord = entry.recordPath
          ? yield* fetchTileJson<At3dModelRecord>(entry.recordPath, fetcher)
          : {
              $type: "app.at3d.model",
              name: entry.name ?? entry.uri,
              format: "gltf",
              data: {
                $type: "app.at3d.model#gltfData",
                model: {
                  $type: "blob",
                  ref: { $link: entry.uri },
                  mimeType: GLB_CONTENT_TYPE,
                  size: 0,
                },
              },
              createdAt: new Date(0).toISOString(),
              updatedAt: new Date(0).toISOString(),
            };

        const glb = entry.glbPath ? yield* fetchTileBytes(entry.glbPath, fetcher) : undefined;
        models[entry.uri] = {
          uri: entry.uri,
          record,
          ...(glb ? { glb } : {}),
          ...(entry.externalUrl ? { externalUrl: entry.externalUrl } : {}),
        };
      }

      const payload: ExhibitPayload = {
        id: `tile:${manifestPath}`,
        kind: "scene",
        title: manifest.title,
        description: manifest.description,
        sourceLabel: "Baked Web Tile",
        ...(manifest.author ? { author: manifest.author } : {}),
        ...(manifest.license ? { license: manifest.license } : {}),
        ...(manifest.atUri ? { atUri: manifest.atUri } : {}),
        playback: manifest.playback,
        scene,
        models,
      };
      return { payload, manifest };
    }

    const glb = manifest.glbPath ? yield* fetchTileBytes(manifest.glbPath, fetcher) : undefined;
    if (!glb) {
      return yield* new ExhibitLoadError({
        message: "Baked tile manifest did not reference a GLB asset or scene.",
        path: manifestPath,
      });
    }

    const payload: ExhibitPayload = {
      id: `tile:${manifestPath}`,
      kind: manifest.kind,
      title: manifest.title,
      description: manifest.description,
      sourceLabel: "Baked Web Tile",
      ...(manifest.author ? { author: manifest.author } : {}),
      ...(manifest.license ? { license: manifest.license } : {}),
      ...(manifest.atUri ? { atUri: manifest.atUri } : {}),
      playback: manifest.playback,
      glb,
    };
    return { payload, manifest };
  });
}
