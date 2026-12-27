import { buildGlb, type CapturedMesh } from "@use-gpu/at3d/core";
import { expect, it } from "vitest";
import { glade } from "../src/shrine/glade.ts";

it("exports the indexed glade without losing any faces to degenerate geometry", async () => {
  const meshes: CapturedMesh[] = [];
  let triangles = 0;
  for await (const mesh of glade()) {
    expect(mesh.name).toMatch(/^glade\/.+/);
    for (const primitive of mesh.primitives) {
      expect(primitive.indices?.length).toBeGreaterThan(0);
      triangles += primitive.indices!.length / 3;
    }
    meshes.push(mesh);
  }
  expect(new Set(meshes.map((m) => m.name)).size).toBe(meshes.length);
  const { metadata } = await buildGlb(meshes);
  expect(metadata.triangleCount).toBe(triangles);
  expect(triangles).toBeGreaterThan(0);
});

it("leaves the largest slab, stairs and home sightline clear", async () => {
  const c = Math.cos(0.38);
  const s = Math.sin(0.38);
  const intrusions: string[] = [];
  for await (const mesh of glade()) {
    for (const { positions, indices } of mesh.primitives) {
      if (!indices) throw new Error(`Expected indexed faces in ${mesh.name}`);
      for (let i = 0; i < indices.length; i += 3) {
        // Bound whole triangles: a branch can cross the opening with both ends outside.
        const [a, b, d] = [indices[i] * 3, indices[i + 1] * 3, indices[i + 2] * 3];
        const x = [positions[a], positions[b], positions[d]];
        const y = [positions[a + 1], positions[b + 1], positions[d + 1]];
        const z = [positions[a + 2], positions[b + 2], positions[d + 2]];
        const spans = (values: number[], lo: number, hi: number) =>
          Math.min(...values) < hi && Math.max(...values) > lo;
        // Allow 4 mm of soil at the foot of the stone.
        if (spans(y, -0.696, 0)) {
          if (spans(x, -2.4, 2.4) && spans(z, -2.25, 1.55)) intrusions.push(`${mesh.name}: slab`);
          if (spans(x, -1.02, 1.02) && spans(z, 1.25, 2.65))
            intrusions.push(`${mesh.name}: stairs`);
        }
        // A clear corridor from the blade to the eye at (-2.17, 2.72, 5.43).
        if (spans(y, 0.1, 2.77)) {
          const across = x.map((u, k) => c * u + s * z[k]);
          const toward = z.map((v, k) => c * v - s * x[k]);
          if (spans(across, -0.55, 0.55) && spans(toward, -0.17, 5.9)) {
            intrusions.push(`${mesh.name}: sword`);
          }
        }
      }
    }
  }
  expect(intrusions).toEqual([]);
});
