import type { CapturedMesh } from "@use-gpu/at3d/core";
import { mat4, vec3 } from "gl-matrix";
import { expect, it } from "vitest";
import { stonework } from "../src/shrine/stone.ts";
import { sword } from "../src/shrine/sword.ts";

/** Probe the assembled surfaces, including rotated returns, rather than the
 * dimensions used to construct them. A missing tread or open seam reads -∞. */
async function survey(source: AsyncIterable<CapturedMesh>) {
  const faces: [vec3, vec3, vec3][] = [];
  for await (const mesh of source) {
    const matrix = mat4.fromRotationTranslationScale(
      mat4.create(),
      mesh.rotation ?? [0, 0, 0, 1],
      mesh.translation ?? [0, 0, 0],
      mesh.scale ?? [1, 1, 1],
    );
    for (const { positions, normals, indices } of mesh.primitives) {
      if (!indices || !normals) throw new Error(`Missing indexed faces: ${mesh.name}`);
      const at = (i: number) => positions.subarray(indices[i] * 3, indices[i] * 3 + 3);
      const world = (v: vec3) => vec3.transformMat4(vec3.create(), v, matrix);
      for (let i = 0; i < indices.length; i += 3) {
        const a = at(i);
        const b = at(i + 1);
        const c = at(i + 2);
        const n = vec3.cross(
          vec3.create(),
          vec3.sub(vec3.create(), b, a),
          vec3.sub(vec3.create(), c, a),
        );
        const normal = normals.subarray(3 * indices[i], 3 * indices[i] + 3);
        if (!(vec3.dot(vec3.normalize(n, n), normal) > 0.98)) {
          throw new Error(`Degenerate or reversed triangle in ${mesh.name} at index ${i}`);
        }
        if (n[1] > 0) faces.push([world(a), world(b), world(c)]);
      }
    }
  }
  return (x: number, z: number) => {
    let y = -Infinity;
    const area = (a: vec3, b: vec3) => (a[2] - z) * (b[0] - x) - (a[0] - x) * (b[2] - z);
    for (const [a, b, c] of faces) {
      const u = area(b, c);
      const v = area(c, a);
      const w = area(a, b);
      if (Math.min(u, v, w) < 0) continue;
      y = Math.max(y, (a[1] * u + b[1] * v + c[1] * w) / (u + v + w));
    }
    return y;
  };
}

it.each([
  { width: 3.4, depth: 2.8, steps: 3, rim: 0.03 },
  { width: 4.8, depth: 3.8, steps: 6, rim: 0.16 },
])("fits a flush route from the stairs through the lip at $width × $depth", async (kit) => {
  const height = await survey(stonework(kit));
  const front = kit.depth / 2 - 0.35;
  for (let i = 0; i < kit.steps; i++) {
    expect(height(0.14, front + ((i + 0.5) * 1.05) / kit.steps)).toBeCloseTo(
      (-0.7 * i) / kit.steps,
    );
  }
  expect(height(0.14, front - 0.13)).toBeCloseTo(0);
  expect(height(0.14, front - 0.36)).toBeCloseTo(0);
  expect(height(1, front - 0.13)).toBeCloseTo(kit.rim);
  expect(height(kit.width / 2 - 0.14, -0.21)).toBeCloseTo(kit.rim);
});

it.each([0.8, 0.94, 1.12])(
  "keeps the sword seated when the stand is %d metres tall",
  async (height) => {
    const stone = await survey(stonework({ height }));
    const weapon = await survey(sword({ height }));
    expect(stone(0.01, -0.145)).toBeCloseTo(height - 0.186);
    expect(stone(0.01, -0.075)).toBeCloseTo(height);
    expect(weapon(0.01, -0.145)).toBeCloseTo(height + 1.76);
  },
);
