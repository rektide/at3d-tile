import type { CapturedMaterial, CapturedMesh, Vec3 } from "@use-gpu/at3d/core";

export function finish(
  name: string,
  color: Vec3,
  metallicFactor = 0,
  roughnessFactor = 0.82,
  emissiveFactor?: Vec3,
): CapturedMaterial {
  return { name, baseColorFactor: [...color, 1], metallicFactor, roughnessFactor, emissiveFactor };
}

export const bronze = finish("Brushed honey bronze", [0.84, 0.43, 0.117], 0.66, 0.33);

/** A clipped rectangle, counterclockwise from above. Dimensions are half-extents. */
export function octagon(x: number, z: number, clip: number, y: number): Vec3[] {
  return [
    [clip - x, y, z],
    [x - clip, y, z],
    [x, y, z - clip],
    [x, y, clip - z],
    [x - clip, y, -z],
    [clip - x, y, -z],
    [-x, y, clip - z],
    [-x, y, z - clip],
  ];
}

type Batch = { positions: number[]; normals: number[]; indices: number[] };

/** One kit piece. Keep hard arrises between faces, sharing vertices within a face
 * and a single indexed primitive across all the cuts in the same finish. */
export class Cut {
  batches = new Map<CapturedMaterial, Batch>();

  /** Convex face, counterclockwise from the outside. */
  face(material: CapturedMaterial, points: Vec3[]) {
    let batch = this.batches.get(material);
    if (!batch) {
      batch = { positions: [], normals: [], indices: [] };
      this.batches.set(material, batch);
    }
    const { positions, normals, indices } = batch;
    const base = positions.length / 3;
    const [a, b, c] = points;
    const u = b.map((v, i) => v - a[i]);
    const v = c.map((v, i) => v - a[i]);
    const x = u[1] * v[2] - u[2] * v[1];
    const y = u[2] * v[0] - u[0] * v[2];
    const z = u[0] * v[1] - u[1] * v[0];
    const length = Math.hypot(x, y, z);
    for (const point of points) {
      positions.push(...point);
      normals.push(x / length, y / length, z / length);
    }
    for (let i = 2; i < points.length; i++) indices.push(base, base + i - 1, base + i);
  }

  /** Successive sections, all wound like the last face. A palette repeats
   * around each section. Leave both ends free for recesses or other finishes. */
  join(material: CapturedMaterial | CapturedMaterial[], ...sections: Vec3[][]) {
    const palette = Array.isArray(material) ? material : [material];
    for (let j = 1; j < sections.length; j++) {
      const a = sections[j - 1];
      const b = sections[j];
      for (let i = 0; i < a.length; i++) {
        const k = (i + 1) % a.length;
        this.face(palette[i % palette.length], [a[i], a[k], b[k], b[i]]);
      }
    }
  }

  solid(material: CapturedMaterial, ...sections: Vec3[][]) {
    this.face(material, sections[0].toReversed());
    this.join(material, ...sections);
    this.face(material, sections[sections.length - 1]);
  }

  mesh(name: string, translation: Vec3, quarterTurns = 0): CapturedMesh {
    const half = (quarterTurns * Math.PI) / 4;
    return {
      name,
      translation: [...translation],
      rotation: quarterTurns ? [0, Math.sin(half), 0, Math.cos(half)] : undefined,
      primitives: Array.from(this.batches, ([material, { positions, normals, indices }]) => ({
        material,
        positionStride: 3,
        positions: new Float32Array(positions),
        normals: new Float32Array(normals),
        indices: new Uint16Array(indices),
      })),
    };
  }
}
