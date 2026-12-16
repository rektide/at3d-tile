import { Effect } from "effect";

export const DEFAULT_STUDIO_URL = "https://at3dtile.wisp.place";

export const BAKED_PRESET_ID = "at3d-gallery";

export const SHOWCASE_THEME_CSS = `:host {
  --tile-bg: #08141c;
  --tile-surface: #0f2230;
  --tile-border: #1e4259;
  --tile-ink: #e4f4ff;
  --tile-accent: #38bdf8;
  --tile-radius: 14px;
}`;

export const AMETHYST_THEME_CSS = `:host {
  --tile-bg: #140c1f;
  --tile-surface: #211433;
  --tile-border: #3d275c;
  --tile-ink: #f3e8ff;
  --tile-accent: #c084fc;
  --tile-radius: 16px;
}`;

export const MOCK_ATPROTO_HANDLE = "alice.at3d.example";
export const MOCK_ATPROTO_DID = "did:plc:aliceat3d";
export const MOCK_ATPROTO_PDS = "https://pds.alice.example";
export const MOCK_SCENE_RKEY = "sunlit-gallery";
export const MOCK_MODEL_RKEY = "golden-prism";
export const MOCK_SCENE_URI = `at://${MOCK_ATPROTO_DID}/app.at3d.scene/${MOCK_SCENE_RKEY}`;
export const MOCK_MODEL_URI = `at://${MOCK_ATPROTO_DID}/app.at3d.model/${MOCK_MODEL_RKEY}`;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function buildMockAtProtoFixture() {
  const { loadCatalogPreset } = await import("../src/domain/catalog.ts");
  const gallery = await Effect.runPromise(loadCatalogPreset("at3d-gallery"));
  const baseScene = gallery.scene;
  const firstModel = gallery.models ? Object.values(gallery.models)[0] : undefined;
  if (!baseScene || !firstModel || !firstModel.glb) {
    throw new Error("Expected at3d-gallery preset to provide scene and GLB model fixture.");
  }

  const blobCid =
    "model" in firstModel.record.data && firstModel.record.data.model?.ref?.$link
      ? firstModel.record.data.model.ref.$link
      : "bafkreifakegoldenprism";

  const sceneRecord = {
    ...baseScene,
    name: "Alice's Sunlit Gallery",
    description: "Mocked ATProto PDS app.at3d.scene referencing Alice's Golden Prism model.",
    objects: (baseScene.objects ?? []).map((obj) =>
      obj.modelRef ? { ...obj, modelRef: MOCK_MODEL_URI } : obj,
    ),
  };

  const glbBytes = new Uint8Array(new ArrayBuffer(firstModel.glb.byteLength));
  glbBytes.set(firstModel.glb);

  return {
    sceneRecord,
    modelRecord: firstModel.record,
    blobCid,
    glbBytes,
  };
}

let cachedFixture: ReturnType<typeof buildMockAtProtoFixture> | null = null;

function getMockAtProtoFixture() {
  if (!cachedFixture) {
    cachedFixture = buildMockAtProtoFixture();
  }
  return cachedFixture;
}

/**
 * Intercepts ATProto handle/DID/PDS requests at `window.fetch` while passing
 * local asset fetches (such as `./viewer.js`) through to the original fetch.
 */
export function installMockAtProtoFetch(): () => void {
  const originalFetch = globalThis.fetch.bind(globalThis);

  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const reqUrl =
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url;

    let url: URL;
    try {
      url = new URL(reqUrl, globalThis.location?.href ?? "http://localhost/");
    } catch {
      return originalFetch(input, init);
    }

    if (
      url.hostname === "public.api.bsky.app" &&
      url.pathname === "/xrpc/com.atproto.identity.resolveHandle"
    ) {
      if (url.searchParams.get("handle") === MOCK_ATPROTO_HANDLE) {
        return jsonResponse({ did: MOCK_ATPROTO_DID });
      }
      return jsonResponse({ error: "HandleNotFound" }, 404);
    }

    if (url.hostname === "plc.directory") {
      if (decodeURIComponent(url.pathname.slice(1)) === MOCK_ATPROTO_DID) {
        return jsonResponse({
          id: MOCK_ATPROTO_DID,
          service: [
            {
              id: "#atproto_pds",
              type: "AtprotoPersonalDataServer",
              serviceEndpoint: MOCK_ATPROTO_PDS,
            },
          ],
        });
      }
      return new Response(null, { status: 404 });
    }

    if (url.origin === MOCK_ATPROTO_PDS) {
      const fixture = await getMockAtProtoFixture();

      if (url.pathname === "/xrpc/com.atproto.repo.listRecords") {
        const repo = url.searchParams.get("repo");
        const collection = url.searchParams.get("collection");
        if (repo !== MOCK_ATPROTO_DID) {
          return jsonResponse({ records: [] });
        }
        if (collection === "app.at3d.scene") {
          return jsonResponse({
            records: [
              {
                uri: MOCK_SCENE_URI,
                cid: "bafyreiscenefixture1",
                value: fixture.sceneRecord,
              },
            ],
          });
        }
        if (collection === "app.at3d.model") {
          return jsonResponse({
            records: [
              {
                uri: MOCK_MODEL_URI,
                cid: "bafyreimodelfixture1",
                value: fixture.modelRecord,
              },
            ],
          });
        }
        return jsonResponse({ records: [] });
      }

      if (url.pathname === "/xrpc/com.atproto.repo.getRecord") {
        const repo = url.searchParams.get("repo");
        const collection = url.searchParams.get("collection");
        const rkey = url.searchParams.get("rkey");
        if (
          repo === MOCK_ATPROTO_DID &&
          collection === "app.at3d.scene" &&
          rkey === MOCK_SCENE_RKEY
        ) {
          return jsonResponse({
            uri: MOCK_SCENE_URI,
            cid: "bafyreiscenefixture1",
            value: fixture.sceneRecord,
          });
        }
        if (
          repo === MOCK_ATPROTO_DID &&
          collection === "app.at3d.model" &&
          rkey === MOCK_MODEL_RKEY
        ) {
          return jsonResponse({
            uri: MOCK_MODEL_URI,
            cid: "bafyreimodelfixture1",
            value: fixture.modelRecord,
          });
        }
        return new Response(null, { status: 404 });
      }

      if (url.pathname === "/xrpc/com.atproto.sync.getBlob") {
        const did = url.searchParams.get("did");
        const cid = url.searchParams.get("cid");
        if (did === MOCK_ATPROTO_DID && cid === fixture.blobCid) {
          return new Response(fixture.glbBytes, {
            status: 200,
            headers: { "content-type": "model/gltf-binary" },
          });
        }
        return new Response(null, { status: 404 });
      }

      return new Response(null, { status: 404 });
    }

    return originalFetch(input, init);
  };

  return () => {
    globalThis.fetch = originalFetch;
  };
}
