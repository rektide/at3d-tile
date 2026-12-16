import { encode as encodeDrisl } from "@atcute/cbor";
import {
  CODEC_RAW,
  create as createCid,
  toCidLink,
  toString as cidToString,
  type Cid,
  type CidLink,
} from "@atcute/cid";
import { encode as encodeVarint, encodingLength } from "@atcute/varint";
import { Effect } from "effect";
import {
  bundleExhibit,
  HTML_CONTENT_TYPE,
  JS_CONTENT_TYPE,
  VIEWER_PATH,
} from "./exhibit-bundle.ts";
import { TileBakeError, toStrictUint8Array, type ExhibitPayload } from "./schema.ts";

export interface ManifestBlock {
  readonly path: string;
  readonly type: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly cid: Cid;
  readonly cidString: string;
}

export interface MaslResourceEntry {
  readonly src: CidLink;
  readonly "content-type": string;
  readonly "x-content-type-options": "nosniff";
}

export interface TileManifest {
  readonly name: string;
  readonly manifestPath: string;
  readonly blocks: ReadonlyArray<ManifestBlock>;
  readonly uniqueBlocks: ReadonlyArray<ManifestBlock>;
  readonly maslResources: Record<string, MaslResourceEntry>;
}

export interface BakedTile {
  readonly filename: string;
  readonly name: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly blob: Blob;
  readonly manifest: TileManifest;
}

const utf8 = new TextEncoder();

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function exhibitHtml(manifestPath: string, title: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      background: #0b0f14;
    }
    at3d-exhibit {
      display: block;
      width: 100%;
      height: 100%;
    }
  </style>
</head>
<body>
  <at3d-exhibit manifest-path="${escapeHtml(manifestPath)}"></at3d-exhibit>
  <script type="module" src="${VIEWER_PATH}"></script>
</body>
</html>`;
}

function lengthPrefix(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(encodingLength(length)));
  encodeVarint(length, bytes);
  return bytes;
}

function tileFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "at3d-exhibit"}.tile`;
}

export function buildTileManifest(
  payload: ExhibitPayload,
  themeCss: string,
  viewerJS: string,
  studioUrl?: string,
): Effect.Effect<TileManifest, TileBakeError> {
  return Effect.gen(function* () {
    const name = payload.title.trim() || "AT3D Exhibit";
    const { manifestPath, resources } = bundleExhibit(payload, themeCss, studioUrl);

    resources.set("/", {
      type: HTML_CONTENT_TYPE,
      bytes: toStrictUint8Array(utf8.encode(exhibitHtml(manifestPath, name))),
    });
    resources.set(VIEWER_PATH, {
      type: JS_CONTENT_TYPE,
      bytes: toStrictUint8Array(utf8.encode(viewerJS)),
    });

    const sortedPaths = [...resources.keys()].sort();
    const blocks: ManifestBlock[] = yield* Effect.forEach(
      sortedPaths,
      (path) =>
        Effect.tryPromise({
          try: async () => {
            const { type, bytes } = resources.get(path)!;
            const cid = await createCid(CODEC_RAW, bytes);
            return { path, type, bytes, cid, cidString: cidToString(cid) };
          },
          catch: (cause) =>
            new TileBakeError({ message: `Failed to compute CID for "${path}".`, cause }),
        }),
      { concurrency: "unbounded" },
    );

    const seen = new Set<string>();
    const uniqueBlocks: ManifestBlock[] = [];
    for (const block of blocks) {
      if (seen.has(block.cidString)) continue;
      seen.add(block.cidString);
      uniqueBlocks.push(block);
    }

    const maslResources: Record<string, MaslResourceEntry> = Object.fromEntries(
      blocks.map(({ path, type, cid }) => [
        path,
        {
          src: toCidLink(cid),
          "content-type": type,
          "x-content-type-options": "nosniff" as const,
        },
      ]),
    );

    return {
      name,
      manifestPath,
      blocks,
      uniqueBlocks,
      maslResources,
    };
  });
}

/**
 * Bake a portable DASL Web Tile `.tile` CAR archive containing the viewer shell,
 * self-contained Use.GPU + Effect UI `/viewer.js`, manifest, and binary GLB blobs.
 */
export function bakeTile(
  payload: ExhibitPayload,
  themeCss: string,
  viewerJS: string,
  studioUrl?: string,
): Effect.Effect<BakedTile, TileBakeError> {
  return Effect.gen(function* () {
    const manifest = yield* buildTileManifest(payload, themeCss, viewerJS, studioUrl);

    const header = yield* Effect.try({
      try: () =>
        encodeDrisl({
          version: 1,
          roots: [],
          name: manifest.name,
          resources: manifest.maslResources,
        }),
      catch: (cause) =>
        new TileBakeError({ message: "Failed to encode MASL DRISL header.", cause }),
    });

    const chunks: Uint8Array[] = [lengthPrefix(header.length), header];
    for (const { bytes, cid } of manifest.uniqueBlocks) {
      chunks.push(lengthPrefix(cid.bytes.length + bytes.length), cid.bytes, bytes);
    }

    const totalLength = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
    const merged = new Uint8Array(new ArrayBuffer(totalLength));
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }

    return {
      filename: tileFilename(manifest.name),
      name: manifest.name,
      bytes: merged,
      blob: new Blob([merged], { type: "application/vnd.ipld.car" }),
      manifest,
    };
  });
}
