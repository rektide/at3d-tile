import { readGlbDocument } from "@use-gpu/at3d/core";
import { expect, it } from "vitest";
import { buildShrine, makeShrine } from "../src/shrine/assembly.ts";
import { defaults, readKit } from "../src/shrine/kit.ts";

it("exports a fitted and exploded kit with the same named pieces and reusable corners", async () => {
  const kit = readKit(new URLSearchParams("part=shrine&steps=6&width=4.6&depth=3.6&rim=0.12"));
  const [fitted, exploded, corner] = await Promise.all([
    buildShrine(kit),
    buildShrine({ ...kit, view: "exploded" }),
    buildShrine({ ...kit, view: "corner" }),
  ]);
  const nodes = (await readGlbDocument(fitted.glb)).getRoot().listNodes();
  const pieces = new Map(nodes.map((node) => [node.getName(), node]));
  expect(pieces.size).toBe(nodes.length);
  expect(new Set(nodes.map((node) => node.getName().split("/")[0]))).toEqual(
    new Set(["slab", "edge", "corner", "stairs", "plinth", "sword"]),
  );
  const lifted = exploded.document.getRoot().listNodes();
  expect(new Set(lifted.map((node) => node.getName()))).toEqual(new Set(pieces.keys()));
  const stand = lifted.find((node) => node.getName().startsWith("plinth/"))!;
  expect(stand.getTranslation()[1]).toBeGreaterThan(
    pieces.get(stand.getName())!.getTranslation()[1],
  );

  const corners = corner.document.getRoot().listNodes();
  expect(corners).toHaveLength(1);
  const parent = pieces.get(corners[0].getName())!;
  expect(corners[0].getMatrix()).toEqual(parent.getMatrix());
  expect(corners[0].getMesh()!.listPrimitives()[0].getAttribute("POSITION")!.getArray()).toEqual(
    parent.getMesh()!.listPrimitives()[0].getAttribute("POSITION")!.getArray(),
  );
});

it("rebuilds a resized platform and binds its exact GLB to the scene", async () => {
  const small = await makeShrine({ ...defaults, view: "platform", width: 3.4 });
  const large = await makeShrine({ ...defaults, view: "platform", width: 4.8 });
  expect(small.id).not.toBe(large.id);
  for (const [payload, width] of [
    [small, 3.4],
    [large, 4.8],
  ] as const) {
    const uri = payload.scene!.objects![0].modelRef!;
    const asset = payload.models![uri];
    expect(asset.glb?.length).toBeGreaterThan(0);
    expect(asset.record.metadata?.boundingBox?.x).toBeCloseTo(width, 1);
  }
});
