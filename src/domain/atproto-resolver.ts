import type { At3dModelRecord, At3dSceneRecord, AtUri, ResolvedModelAsset } from "@use-gpu/at3d";
import { Effect } from "effect";
import {
  AtProtoResolveError,
  DEFAULT_PLAYBACK,
  toStrictUint8Array,
  type AtProtoRecordSummary,
  type ExhibitPayload,
} from "./schema.ts";

export type FetchFn = (input: string | URL, init?: RequestInit) => Promise<Response>;

const MAX_BLOB_BYTES = 16 * 1024 * 1024; // 16 MiB safety cap per model blob

export interface ParsedAtUri {
  readonly repo: string;
  readonly collection: "app.at3d.scene" | "app.at3d.model";
  readonly rkey: string;
}

export function parseAt3dUri(raw: string): Effect.Effect<ParsedAtUri, AtProtoResolveError> {
  const trimmed = raw.trim();
  const match = /^at:\/\/([^/]+)\/(app\.at3d\.(?:scene|model))\/([^/?#]+)$/.exec(trimmed);
  if (!match) {
    return Effect.fail(
      new AtProtoResolveError({
        message: `Expected an AT URI like at://<handle-or-did>/app.at3d.scene/<rkey> or .../app.at3d.model/<rkey>.`,
        target: trimmed,
      }),
    );
  }
  return Effect.succeed({
    repo: match[1],
    collection: match[2] as "app.at3d.scene" | "app.at3d.model",
    rkey: match[3],
  });
}

function fetchJson<T>(url: string, fetchFn: FetchFn): Effect.Effect<T, AtProtoResolveError> {
  return Effect.gen(function* () {
    const res = yield* Effect.tryPromise({
      try: () => fetchFn(url, { headers: { accept: "application/json" } }),
      catch: (cause) =>
        new AtProtoResolveError({ message: `Network error fetching ${url}.`, target: url, cause }),
    });
    if (!res.ok) {
      return yield* new AtProtoResolveError({
        message: `HTTP ${res.status} ${res.statusText} from ${url}.`,
        target: url,
      });
    }
    return yield* Effect.tryPromise({
      try: () => res.json() as Promise<T>,
      catch: (cause) =>
        new AtProtoResolveError({
          message: `Invalid JSON returned from ${url}.`,
          target: url,
          cause,
        }),
    });
  });
}

export function resolveHandleToDid(
  actor: string,
  fetchFn: FetchFn = (input, init) => globalThis.fetch(input, init),
): Effect.Effect<string, AtProtoResolveError> {
  const cleaned = actor.trim().replace(/^@/, "");
  if (cleaned.startsWith("did:")) {
    return Effect.succeed(cleaned);
  }
  if (!cleaned || !cleaned.includes(".")) {
    return Effect.fail(
      new AtProtoResolveError({
        message: `Invalid ATProto handle or DID: "${actor}".`,
        target: actor,
      }),
    );
  }

  return Effect.gen(function* () {
    const apiUrl = `https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(cleaned)}`;
    const viaApi = yield* fetchJson<{ did?: string }>(apiUrl, fetchFn).pipe(Effect.option);
    if (
      viaApi._tag === "Some" &&
      typeof viaApi.value.did === "string" &&
      viaApi.value.did.startsWith("did:")
    ) {
      return viaApi.value.did;
    }

    const wellKnownUrl = `https://${cleaned}/.well-known/atproto-did`;
    const wellKnown = yield* Effect.tryPromise({
      try: async () => {
        const res = await fetchFn(wellKnownUrl);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.text()).trim();
      },
      catch: (cause) =>
        new AtProtoResolveError({
          message: `Could not resolve ATProto handle "${cleaned}" to a DID.`,
          target: cleaned,
          cause,
        }),
    });

    if (!wellKnown.startsWith("did:")) {
      return yield* new AtProtoResolveError({
        message: `Handle "${cleaned}" did not return a valid DID.`,
        target: cleaned,
      });
    }
    return wellKnown;
  });
}

interface DidDocument {
  readonly id?: string;
  readonly service?: ReadonlyArray<{
    readonly id?: string;
    readonly type?: string;
    readonly serviceEndpoint?: string;
  }>;
}

export function resolveDidToPds(
  did: string,
  fetchFn: FetchFn = (input, init) => globalThis.fetch(input, init),
): Effect.Effect<string, AtProtoResolveError> {
  return Effect.gen(function* () {
    let docUrl: string;
    if (did.startsWith("did:plc:")) {
      docUrl = `https://plc.directory/${encodeURIComponent(did)}`;
    } else if (did.startsWith("did:web:")) {
      const host = decodeURIComponent(did.slice("did:web:".length));
      docUrl = `https://${host}/.well-known/did.json`;
    } else {
      return yield* new AtProtoResolveError({
        message: `Unsupported DID method in "${did}". Expected did:plc or did:web.`,
        target: did,
      });
    }

    const doc = yield* fetchJson<DidDocument>(docUrl, fetchFn);
    const pds = doc.service?.find(
      (svc) => svc.id === "#atproto_pds" || svc.type === "AtprotoPersonalDataServer",
    )?.serviceEndpoint;

    if (!pds) {
      return yield* new AtProtoResolveError({
        message: `DID document for ${did} has no AtprotoPersonalDataServer endpoint.`,
        target: did,
      });
    }
    return pds.replace(/\/+$/, "");
  });
}

interface ListRecordsResponse {
  readonly records?: ReadonlyArray<{
    readonly uri: string;
    readonly cid: string;
    readonly value: Record<string, unknown>;
  }>;
}

/**
 * List `app.at3d.scene` and `app.at3d.model` records for an ATProto handle or DID.
 */
export function listAccountAt3dRecords(
  actor: string,
  fetchFn: FetchFn = (input, init) => globalThis.fetch(input, init),
): Effect.Effect<
  {
    readonly did: string;
    readonly pdsUrl: string;
    readonly records: ReadonlyArray<AtProtoRecordSummary>;
  },
  AtProtoResolveError
> {
  return Effect.gen(function* () {
    const did = yield* resolveHandleToDid(actor, fetchFn);
    const pdsUrl = yield* resolveDidToPds(did, fetchFn);

    const fetchCollection = (collection: "app.at3d.scene" | "app.at3d.model") =>
      fetchJson<ListRecordsResponse>(
        `${pdsUrl}/xrpc/com.atproto.repo.listRecords?repo=${encodeURIComponent(did)}&collection=${encodeURIComponent(collection)}&limit=50`,
        fetchFn,
      ).pipe(
        Effect.map((res): ReadonlyArray<AtProtoRecordSummary> =>
          (res.records ?? []).map((rec) => {
            const val = rec.value ?? {};
            const rkey = rec.uri.split("/").pop() ?? rec.cid;
            const name =
              typeof val.name === "string" && val.name.trim()
                ? val.name.trim()
                : `${collection}/${rkey}`;
            const description = typeof val.description === "string" ? val.description : "";
            const createdAt = typeof val.createdAt === "string" ? val.createdAt : undefined;
            const objectCount = Array.isArray(val.objects) ? val.objects.length : undefined;
            const format = typeof val.format === "string" ? val.format : undefined;
            return {
              uri: rec.uri,
              cid: rec.cid,
              collection,
              rkey,
              name,
              description,
              ...(createdAt ? { createdAt } : {}),
              ...(objectCount !== undefined ? { objectCount } : {}),
              ...(format ? { format } : {}),
            };
          }),
        ),
        Effect.orElseSucceed((): ReadonlyArray<AtProtoRecordSummary> => []),
      );

    const [scenes, models] = yield* Effect.all(
      [fetchCollection("app.at3d.scene"), fetchCollection("app.at3d.model")],
      { concurrency: 2 },
    );

    return {
      did,
      pdsUrl,
      records: [...scenes, ...models],
    };
  });
}

function fetchPdsBlob(
  pdsUrl: string,
  did: string,
  cid: string,
  fetchFn: FetchFn,
): Effect.Effect<Uint8Array<ArrayBuffer>, AtProtoResolveError> {
  const url = `${pdsUrl}/xrpc/com.atproto.sync.getBlob?did=${encodeURIComponent(did)}&cid=${encodeURIComponent(cid)}`;
  return Effect.gen(function* () {
    const res = yield* Effect.tryPromise({
      try: () => fetchFn(url),
      catch: (cause) =>
        new AtProtoResolveError({
          message: `Failed to download blob ${cid} from ${pdsUrl}.`,
          target: url,
          cause,
        }),
    });
    if (!res.ok) {
      return yield* new AtProtoResolveError({
        message: `PDS getBlob returned HTTP ${res.status} for ${cid}.`,
        target: url,
      });
    }
    const buf = yield* Effect.tryPromise({
      try: () => res.arrayBuffer(),
      catch: (cause) =>
        new AtProtoResolveError({
          message: `Failed to read blob bytes for ${cid}.`,
          target: url,
          cause,
        }),
    });
    if (buf.byteLength > MAX_BLOB_BYTES) {
      return yield* new AtProtoResolveError({
        message: `Blob ${cid} exceeds ${(MAX_BLOB_BYTES / 1024 / 1024).toFixed(0)} MiB safety limit.`,
        target: url,
      });
    }
    return toStrictUint8Array(new Uint8Array(buf));
  });
}

function resolveModelRecord(
  atUri: AtUri,
  fetchFn: FetchFn,
): Effect.Effect<ResolvedModelAsset, AtProtoResolveError> {
  return Effect.gen(function* () {
    const parsed = yield* parseAt3dUri(atUri);
    const did = yield* resolveHandleToDid(parsed.repo, fetchFn);
    const pdsUrl = yield* resolveDidToPds(did, fetchFn);

    const recUrl = `${pdsUrl}/xrpc/com.atproto.repo.getRecord?repo=${encodeURIComponent(did)}&collection=${encodeURIComponent(parsed.collection)}&rkey=${encodeURIComponent(parsed.rkey)}`;
    const response = yield* fetchJson<{ uri?: string; cid?: string; value?: At3dModelRecord }>(
      recUrl,
      fetchFn,
    );
    const record = response.value;
    if (!record) {
      return yield* new AtProtoResolveError({
        message: `Model record at ${atUri} was empty.`,
        target: atUri,
      });
    }

    let glb: Uint8Array<ArrayBuffer> | undefined;
    let externalUrl: string | undefined;

    if ("model" in record.data && record.data.model?.ref?.$link) {
      glb = yield* fetchPdsBlob(pdsUrl, did, record.data.model.ref.$link, fetchFn);
    } else if ("uri" in record.data && typeof record.data.uri === "string") {
      externalUrl = record.data.uri;
    }

    return {
      uri: response.uri ?? atUri,
      ...(response.cid ? { cid: response.cid } : {}),
      record,
      ...(glb ? { glb } : {}),
      ...(externalUrl ? { externalUrl } : {}),
    };
  });
}

/**
 * Resolve an `at://.../app.at3d.scene/<rkey>` or `at://.../app.at3d.model/<rkey>` URI
 * directly in the browser from the author's PDS (and any cross-PDS modelRef targets).
 */
export function resolveAt3dUri(
  atUri: string,
  fetchFn: FetchFn = (input, init) => globalThis.fetch(input, init),
): Effect.Effect<ExhibitPayload, AtProtoResolveError> {
  return Effect.gen(function* () {
    const parsed = yield* parseAt3dUri(atUri);
    const did = yield* resolveHandleToDid(parsed.repo, fetchFn);
    const pdsUrl = yield* resolveDidToPds(did, fetchFn);

    if (parsed.collection === "app.at3d.model") {
      const model = yield* resolveModelRecord(atUri, fetchFn);
      if (!model.glb) {
        return yield* new AtProtoResolveError({
          message: `Model "${model.record.name}" does not have an embedded GLB blob on its PDS.`,
          target: atUri,
        });
      }
      return {
        id: `atproto:${model.uri}`,
        kind: "animated-glb",
        title: model.record.name || parsed.rkey,
        description: model.record.description ?? "Loaded from AT Protocol PDS.",
        sourceLabel: `ATProto · ${parsed.repo}`,
        author: parsed.repo,
        ...(model.record.license ? { license: model.record.license } : {}),
        atUri: model.uri,
        playback: DEFAULT_PLAYBACK,
        glb: toStrictUint8Array(model.glb),
      };
    }

    const recUrl = `${pdsUrl}/xrpc/com.atproto.repo.getRecord?repo=${encodeURIComponent(did)}&collection=app.at3d.scene&rkey=${encodeURIComponent(parsed.rkey)}`;
    const response = yield* fetchJson<{ uri?: string; cid?: string; value?: At3dSceneRecord }>(
      recUrl,
      fetchFn,
    );
    const scene = response.value;
    if (!scene) {
      return yield* new AtProtoResolveError({
        message: `Scene record at ${atUri} was empty.`,
        target: atUri,
      });
    }

    const uniqueRefs = [
      ...new Set(
        (scene.objects ?? [])
          .map((obj) => obj.modelRef)
          .filter((ref): ref is string => typeof ref === "string" && ref.startsWith("at://")),
      ),
    ];

    const resolvedModelsList = yield* Effect.forEach(
      uniqueRefs,
      (ref) =>
        resolveModelRecord(ref, fetchFn).pipe(
          Effect.map((asset) => [ref, asset] as const),
          Effect.orElseSucceed(() => null),
        ),
      { concurrency: 4 },
    );

    const models: Record<AtUri, ResolvedModelAsset> = {};
    for (const pair of resolvedModelsList) {
      if (pair) {
        models[pair[0]] = pair[1];
      }
    }

    return {
      id: `atproto:${response.uri ?? atUri}`,
      kind: "scene",
      title: scene.name || parsed.rkey,
      description: scene.description ?? "AT3D scene resolved from AT Protocol PDS.",
      sourceLabel: `ATProto · ${parsed.repo}`,
      author: parsed.repo,
      ...(scene.license ? { license: scene.license } : {}),
      atUri: response.uri ?? atUri,
      playback: DEFAULT_PLAYBACK,
      scene,
      models,
    };
  });
}
