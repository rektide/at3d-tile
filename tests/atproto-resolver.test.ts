import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import {
  listAccountAt3dRecords,
  parseAt3dUri,
  resolveAt3dUri,
  type FetchFn,
} from "../src/domain/atproto-resolver.ts";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("ATProto static browser resolver", () => {
  it("parses valid app.at3d.scene and app.at3d.model AT URIs", async () => {
    const scene = await Effect.runPromise(
      parseAt3dUri("at://alice.bsky.social/app.at3d.scene/gallery"),
    );
    expect(scene).toEqual({
      repo: "alice.bsky.social",
      collection: "app.at3d.scene",
      rkey: "gallery",
    });

    const invalid = await Effect.runPromiseExit(
      parseAt3dUri("at://alice.bsky.social/app.bsky.feed.post/123"),
    );
    expect(invalid._tag).toBe("Failure");
  });

  it("lists account scenes and models from a user's PDS", async () => {
    const mockFetch: FetchFn = async (input) => {
      const url = String(input);
      if (url.includes("resolveHandle?handle=alice.example")) {
        return jsonResponse({ did: "did:plc:alice123" });
      }
      if (url === "https://plc.directory/did%3Aplc%3Aalice123") {
        return jsonResponse({
          id: "did:plc:alice123",
          service: [
            {
              id: "#atproto_pds",
              type: "AtprotoPersonalDataServer",
              serviceEndpoint: "https://pds.alice.example",
            },
          ],
        });
      }
      if (url.includes("collection=app.at3d.scene")) {
        return jsonResponse({
          records: [
            {
              uri: "at://did:plc:alice123/app.at3d.scene/plaza",
              cid: "bafyscene1",
              value: { name: "Sunlit Plaza", description: "Open gallery", objects: [{}, {}] },
            },
          ],
        });
      }
      if (url.includes("collection=app.at3d.model")) {
        return jsonResponse({
          records: [
            {
              uri: "at://did:plc:alice123/app.at3d.model/statue",
              cid: "bafymodel1",
              value: { name: "Marble Statue", format: "gltf" },
            },
          ],
        });
      }
      return new Response(null, { status: 404 });
    };

    const result = await Effect.runPromise(listAccountAt3dRecords("alice.example", mockFetch));
    expect(result.did).toBe("did:plc:alice123");
    expect(result.pdsUrl).toBe("https://pds.alice.example");
    expect(result.records).toHaveLength(2);
    expect(result.records[0]?.collection).toBe("app.at3d.scene");
    expect(result.records[0]?.objectCount).toBe(2);
    expect(result.records[1]?.collection).toBe("app.at3d.model");
  });

  it("resolves a scene and cross-PDS referenced model GLB blob", async () => {
    const fakeGlb = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]);
    const mockFetch: FetchFn = async (input) => {
      const url = String(input);
      if (url === "https://plc.directory/did%3Aplc%3Asceneowner") {
        return jsonResponse({
          id: "did:plc:sceneowner",
          service: [{ id: "#atproto_pds", serviceEndpoint: "https://pds-a.example" }],
        });
      }
      if (url === "https://plc.directory/did%3Aplc%3Amodelowner") {
        return jsonResponse({
          id: "did:plc:modelowner",
          service: [{ id: "#atproto_pds", serviceEndpoint: "https://pds-b.example" }],
        });
      }
      if (url.startsWith("https://pds-a.example/xrpc/com.atproto.repo.getRecord")) {
        return jsonResponse({
          uri: "at://did:plc:sceneowner/app.at3d.scene/room",
          cid: "bafyroom",
          value: {
            $type: "app.at3d.scene",
            name: "Cross-PDS Room",
            objects: [
              {
                name: "Sculpture",
                modelRef: "at://did:plc:modelowner/app.at3d.model/prism",
                transform: { position: [0, 1, 0] },
              },
            ],
            createdAt: "2026-12-15T00:00:00.000Z",
          },
        });
      }
      if (url.startsWith("https://pds-b.example/xrpc/com.atproto.repo.getRecord")) {
        return jsonResponse({
          uri: "at://did:plc:modelowner/app.at3d.model/prism",
          cid: "bafyprism",
          value: {
            $type: "app.at3d.model",
            name: "Prism",
            format: "gltf",
            data: {
              $type: "app.at3d.model#gltfData",
              model: {
                $type: "blob",
                ref: { $link: "bafkblob123" },
                mimeType: "model/gltf-binary",
                size: fakeGlb.byteLength,
              },
            },
            createdAt: "2026-12-15T00:00:00.000Z",
          },
        });
      }
      if (
        url ===
        "https://pds-b.example/xrpc/com.atproto.sync.getBlob?did=did%3Aplc%3Amodelowner&cid=bafkblob123"
      ) {
        return new Response(fakeGlb, {
          status: 200,
          headers: { "content-type": "model/gltf-binary" },
        });
      }
      return new Response(null, { status: 404 });
    };

    const exhibit = await Effect.runPromise(
      resolveAt3dUri("at://did:plc:sceneowner/app.at3d.scene/room", mockFetch),
    );
    expect(exhibit.kind).toBe("scene");
    expect(exhibit.title).toBe("Cross-PDS Room");
    const model = exhibit.models?.["at://did:plc:modelowner/app.at3d.model/prism"];
    expect(model?.record.name).toBe("Prism");
    expect(Array.from(model?.glb ?? [])).toEqual(Array.from(fakeGlb));
  });
});
