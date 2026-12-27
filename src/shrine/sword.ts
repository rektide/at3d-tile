import type { CapturedMesh, Vec3 } from "@use-gpu/at3d/core";
import { bronze, Cut, finish } from "./cut.ts";
import { seatLift, socketZ, type StoneOptions } from "./stone.ts";

const silver = finish("Moon silver", [0.72, 0.877, 0.977], 0.52, 0.29, [0.163, 0.219, 0.268]);
const edge = finish("Burnished edge", [0.955, 0.99, 1], 0.44, 0.19, [0.38, 0.44, 0.48]);
const blue = finish("Watered steel", [0.205, 0.392, 0.603], 0.64, 0.33);
const damson = finish("Damson leather", [0.045, 0.019, 0.1], 0.06, 0.59);
const iris = finish("Iris enamel", [0.153, 0.066, 0.48], 0.33, 0.31, [0.017, 0.006, 0.055]);
const violet = finish("Iridescent violet", [0.303, 0.178, 0.749], 0.39, 0.28);
const indigo = finish("Midnight blue", [0.037, 0.03, 0.171], 0.42, 0.35);
const amber = finish("Sunlit amber", [0.96, 0.33, 0.046], 0.23, 0.18, [0.334, 0.07, 0.005]);

function blade(anchor: Vec3): CapturedMesh {
  const steel = new Cut();
  // The fuller is hollow ground on both faces. Separate bevels down each edge
  // catch the light even when the viewer looks squarely down a flat.
  const section = (y: number, w: number, groove: number): Vec3[] => [
    [-w, y, 0],
    [0.038 - w, y, 0.028],
    [-groove, y, 0.043],
    [0, y, 0.043 - groove * 0.45],
    [groove, y, 0.043],
    [w - 0.038, y, 0.028],
    [w, y, 0],
    [w - 0.038, y, -0.028],
    [groove, y, -0.043],
    [0, y, groove * 0.45 - 0.043],
    [-groove, y, -0.043],
    [0.038 - w, y, -0.028],
  ];
  const profiles = [
    section(1.015, 0.111, 0.007),
    section(1.813, 0.137, 0.017),
    section(1.88, 0.15, 0.019),
    section(1.925, 0.119, 0.015),
    section(2.09, 0.119, 0.015),
  ];
  const bevels = [edge, silver, blue, blue, silver, edge];
  steel.join(bevels, ...profiles);
  // Carry each facet to a common point inside the mortise, visible when lifted out.
  const base = profiles[0];
  const top = profiles[profiles.length - 1];
  for (let i = 0; i < base.length; i++) {
    const j = (i + 1) % base.length;
    steel.face(bevels[i % bevels.length], [base[j], base[i], [0, 0.77, 0]]);
    steel.face(silver, [top[i], top[j], [0, top[i][1], 0]]);
  }
  return steel.mesh("sword/blade", anchor);
}

function guard(anchor: Vec3): CapturedMesh {
  const bow = new Cut();
  // Carry a lozenge section along two outward-turning shoots. The crown facet,
  // belly and underside have distinct tempers instead of applied trim.
  const stations = [
    [0, 2.095, 0.105],
    [0.158, 2.081, 0.077],
    [0.274, 2.03, 0.061],
    [0.385, 2.009, 0.074],
    [0.489, 2.027, 0.084],
    [0.575, 2.084, 0.065],
    [0.658, 2.213, 0.007],
  ];
  const sections = [
    ...stations
      .slice(1)
      .reverse()
      .map(([x, y, r]) => [-x, y, r]),
    ...stations,
  ].map(([x, y, r]): Vec3[] => [
    [x, y - r, 0],
    [x, y - r * 0.49, -r * 0.74],
    [x, y + r * 0.47, -r * 0.8],
    [x, y + r, 0],
    [x, y + r * 0.47, r * 0.8],
    [x, y - r * 0.49, r * 0.74],
  ]);
  bow.join([indigo, iris, violet, violet, iris, indigo], ...sections);
  bow.face(violet, sections[0].toReversed());
  bow.face(violet, sections[sections.length - 1]);
  return bow.mesh("sword/swept-guard", anchor);
}

/** A double-faced amber seed in a narrow folded bezel. */
function heart(anchor: Vec3): CapturedMesh {
  const mount = new Cut();
  function seed(width: number, height: number, z: number): Vec3[] {
    const y = 2.091;
    return [
      [0, y - height, z],
      [width * 0.85, y - height * 0.35, z],
      [width, y + height * 0.156, z],
      [width * 0.631, y + height * 0.635, z],
      [0, y + height, z],
      [-width * 0.631, y + height * 0.635, z],
      [-width, y + height * 0.156, z],
      [-width * 0.85, y - height * 0.35, z],
    ];
  }
  const outline = seed(0.159, 0.198, 0.048);
  mount.join(indigo, seed(0.159, 0.198, -0.048), outline);
  for (const side of [-1, 1]) {
    const loop = (w: number, h: number, z: number) => {
      const ring = seed(w, h, z * side);
      return side === 1 ? ring : ring.reverse();
    };
    const seat = loop(0.1, 0.142, 0.093);
    mount.join(iris, loop(0.159, 0.198, 0.048), seat);
    const setting = loop(0.067, 0.099, 0.112);
    mount.join(bronze, seat, loop(0.086, 0.125, 0.113), setting);
    for (let i = 0; i < setting.length; i++) {
      mount.face(amber, [setting[i], setting[(i + 1) % setting.length], [0, 2.107, 0.161 * side]]);
    }
  }
  return mount.mesh("sword/amber-seed", anchor);
}

function hilt(anchor: Vec3): CapturedMesh {
  const grip = new Cut();
  const ring = (r: number, y: number, slant = 0): Vec3[] =>
    Array.from({ length: 10 }, (_, i) => {
      const a = (i * Math.PI) / 5;
      return [r * Math.cos(a), y + slant * Math.cos(a), -r * Math.sin(a)];
    });
  grip.solid(damson, ring(0.063, 2.182), ring(0.054, 2.376), ring(0.06, 2.557));
  grip.solid(bronze, ring(0.077, 2.174), ring(0.077, 2.221), ring(0.064, 2.244));
  for (let i = 0; i < 6; i++) {
    const y = 2.264 + i * 0.047;
    const r = 0.057 + Math.abs(y - 2.38) * 0.05;
    grip.solid(
      iris,
      ring(r, y - 0.017, -0.016),
      ring(r + 0.004, y - 0.009, -0.016),
      ring(r + 0.004, y + 0.015, -0.016),
      ring(r, y + 0.019, -0.016),
    );
  }
  grip.solid(bronze, ring(0.061, 2.518), ring(0.079, 2.539), ring(0.079, 2.555));
  const bud = ring(0.106, 2.603);
  grip.join(indigo, ring(0.075, 2.555), bud);
  grip.join(iris, bud, ring(0.087, 2.652));
  grip.join(violet, ring(0.087, 2.652), ring(0.041, 2.686));
  grip.solid(bronze, ring(0.041, 2.686), ring(0.017, 2.701));
  return grip.mesh("sword/wrapped-hilt", anchor);
}

export async function* sword(
  options: Pick<StoneOptions, "height"> = {},
): AsyncGenerator<CapturedMesh> {
  const anchor: Vec3 = [0, seatLift(options), socketZ];
  yield blade(anchor);
  yield guard(anchor);
  yield heart(anchor);
  yield hilt(anchor);
}
