import type { CapturedMaterial, CapturedMesh, Vec3 } from "@use-gpu/at3d/core";
import { bronze, Cut, finish, octagon } from "./cut.ts";

export interface StoneOptions {
  width?: number;
  depth?: number;
  steps?: number;
  rim?: number;
  /** Elevation of the bronze seat above the deck. */
  height?: number;
}

const deckZ = -0.35;
const floor = -0.7;
const border = 0.255;
const returnLength = 0.48;
const gate = 0.835;
export const socketZ = -0.15;

export function seatLift({ height = 0.94 }: Pick<StoneOptions, "height">): number {
  if (!(height >= 0.8 && height <= 1.12)) throw new RangeError("Plinth height must be 0.80–1.12");
  return height - 0.94;
}

function dimensions({ width = 4, depth = 3.2, steps = 4, rim = 0.085 }: StoneOptions) {
  if (!(width >= 3.4 && width <= 4.8)) throw new RangeError("Deck width must be 3.4–4.8");
  if (!(depth >= 2.8 && depth <= 3.8)) throw new RangeError("Deck depth must be 2.8–3.8");
  if (!Number.isInteger(steps) || steps < 3 || steps > 6)
    throw new RangeError("Expected 3–6 whole steps");
  if (!(rim >= 0.03 && rim <= 0.16)) throw new RangeError("Lip height must be 0.03–0.16");
  return { x: width / 2, z: depth / 2, steps, rim };
}

const schist = finish("Blue schist", [0.113, 0.16, 0.165]);
const joint = finish("Deep verdigris", [0.052, 0.086, 0.088]);
const shale = finish("River shale", [0.195, 0.269, 0.25]);
const sage = finish("Sage sandstone", [0.281, 0.349, 0.291]);
const ash = finish("Ash limestone", [0.362, 0.403, 0.342]);
const chalk = finish("Cream limestone", [0.485, 0.508, 0.403]);
const alabaster = finish("Honed alabaster", [0.657, 0.639, 0.49], 0, 0.59);

type Plan = [x: number, z: number][];

function rectangle(left: number, right: number, back: number, front: number): Plan {
  return [
    [left, front],
    [right, front],
    [right, back],
    [left, back],
  ];
}

/** Offset every edge by the same amount, including mitres and clipped corners.
 * A section can therefore change bevel or thickness without moving its joints. */
function section(plan: Plan, y: number, inset = 0): Vec3[] {
  const normals = plan.map(([x, z], i) => {
    const [a, b] = plan[(i + 1) % plan.length];
    const length = Math.hypot(a - x, b - z);
    return [(b - z) / length, (x - a) / length];
  });
  return plan.map(([x, z], i) => {
    const [a, b] = normals[(i + plan.length - 1) % plan.length];
    const [c, d] = normals[i];
    const k = inset / (1 + a * c + b * d);
    return [x + (a + c) * k, y, z + (b + d) * k];
  });
}

function block(
  cut: Cut,
  material: CapturedMaterial,
  plan: Plan,
  ...profile: [y: number, inset?: number][]
) {
  cut.solid(material, ...profile.map(([y, inset]) => section(plan, y, inset)));
}

const sides = ["front", "right", "back", "left"] as const;
const corners = ["front-right", "back-right", "back-left", "front-left"] as const;
type Side = (typeof sides)[number];
type Corner = (typeof corners)[number];

/** Lay out in each wall's local coordinates: positive Z always points out. */
function* walls(options: StoneOptions, side?: Side) {
  const { x, z } = dimensions(options);
  for (const [turn, name] of sides.entries()) {
    if (side && side !== name) continue;
    const span = (turn % 2 ? z : x) - returnLength;
    const at = (u: number): Vec3 => {
      if (turn === 0) return [u, 0, deckZ + z];
      if (turn === 1) return [x, 0, deckZ - u];
      if (turn === 2) return [-u, 0, deckZ - z];
      return [-x, 0, deckZ + u];
    };
    yield { name, turn, at, span };
  }
}

/** Battered foot, dark bedding, staggered ashlar and three courses of flags.
 * The outer four flags are scribed to the inside arrises of the corner stones. */
export async function* slab(options: StoneOptions = {}): AsyncGenerator<CapturedMesh> {
  const { x, z } = dimensions(options);
  const bed = new Cut();
  const course = (inset: number, y: number) => octagon(x - inset, z - inset, 0.3 - inset * 0.58, y);
  bed.solid(schist, course(0.048, floor), course(0.048, -0.592), course(0.096, -0.537));
  bed.solid(
    joint,
    course(0.119, -0.537),
    course(0.119, -0.512),
    course(0.169, -0.485),
    course(0.169, -0.069),
  );
  yield bed.mesh("slab/footing", [0, 0, deckZ]);

  for (const { name, turn, at, span } of walls(options)) {
    const wall = new Cut();
    const bays = turn % 2 ? [-1, -0.41, 0.31, 1] : [-1, -0.58, -0.035, 0.49, 1];
    for (let i = 1; i < bays.length; i++) {
      const plan = rectangle(span * bays[i - 1], span * bays[i], -0.21, -0.098);
      block(
        wall,
        (i + turn) % 3 === 2 ? sage : shale,
        plan,
        [-0.512, 0.018],
        [-0.499, 0.004],
        [-0.167, 0.004],
        [-0.15, 0.02],
      );
    }
    yield wall.mesh(`slab/ashlar-${name}`, at(0), turn);
  }

  const u = x - border;
  const v = z - border;
  const clip = returnLength - border;
  const rows = [-v, -v * 0.36, v * 0.39, v];
  const flags = [ash, sage, ash, sage, ash];
  for (let row = 0; row < 3; row++) {
    const course = new Cut();
    const bays = row === 1 ? [-1, -0.54, 0.055, 0.61, 1] : [-1, -0.405, 0.405, 1];
    for (let i = 1; i < bays.length; i++) {
      const plan = rectangle(u * bays[i - 1], u * bays[i], rows[row], rows[row + 1]);
      if (row === 0) {
        if (i === 1) plan.splice(3, 1, [clip - u, -v], [-u, clip - v]);
        if (i === bays.length - 1) plan.splice(2, 1, [u, clip - v], [u - clip, -v]);
      }
      if (row === 2) {
        if (i === 1) plan.splice(0, 1, [-u, v - clip], [clip - u, v]);
        if (i === bays.length - 1) plan.splice(1, 1, [u - clip, v], [u, v - clip]);
      }
      block(
        course,
        flags[(i + row * 2) % flags.length],
        plan,
        [-0.069, 0.003],
        [-0.012, 0.003],
        [0, 0.014],
      );
    }
    yield course.mesh(`slab/flags-${row + 1}`, [0, 0, deckZ]);
  }
  const sill = new Cut();
  block(
    sill,
    ash,
    rectangle(-gate, gate, -border, 0),
    [-0.15, 0.025],
    [-0.12, 0.003],
    [-0.017, 0.003],
    [0, 0.019],
  );
  yield sill.mesh("slab/threshold", [0, 0, deckZ + z]);
}

/** Raised coping stones. Leave a full-width break for the flush threshold. */
export async function* edge(options: StoneOptions = {}, side?: Side): AsyncGenerator<CapturedMesh> {
  const { rim } = dimensions(options);
  for (const { name, turn, at, span } of walls(options, side)) {
    const runs =
      name === "front"
        ? [
            [-span, -gate],
            [gate, span],
          ]
        : [[-span, span]];
    let index = 0;
    for (const [start, end] of runs) {
      const count = Math.max(1, Math.round((end - start) / 1.05));
      const length = (end - start) / count;
      const plan = rectangle(-length / 2, length / 2, -border, 0);
      const coping = new Cut();
      // Set a narrow drip moulding into the outer face only. Keep the ends
      // square below the chamfer so the shadow runs through every joint.
      const drip = (y: number, setback: number) =>
        section(rectangle(-length / 2, length / 2, -border, -setback), y, 0.003);
      coping.solid(
        chalk,
        drip(-0.15, 0.066),
        drip(-0.117, 0.031),
        drip(-0.104, 0.031),
        drip(-0.092, 0.043),
        drip(-0.078, 0.043),
        drip(-0.058, 0),
        drip(rim - 0.027, 0),
        section(plan, rim, 0.03),
      );
      for (let i = 0; i < count; i++) {
        yield coping.mesh(`edge/${name}-${++index}`, at(start + (i + 0.5) * length), turn);
      }
    }
  }
}

/** A single keyed return bridges the two adjoining runs. Its little lozenge
 * is cut down through the cap, then folded back up about a central vein. */
export async function* corner(
  options: StoneOptions = {},
  at?: Corner,
): AsyncGenerator<CapturedMesh> {
  const { x, z, rim } = dimensions(options);
  const r = returnLength;
  const plan: Plan = [
    [-r, 0],
    [-0.3, 0],
    [0, -0.3],
    [0, -r],
    [-border, -r],
    [-r, -border],
  ];
  const quoin: Plan = [
    [-r, -0.064],
    [-0.275, -0.064],
    [-0.064, -0.275],
    [-0.064, -r],
    [-r, -r],
  ];
  const piece = new Cut();
  block(piece, sage, quoin, [-0.537, 0.033], [-0.503, 0.004], [-0.175, 0.004], [-0.15, 0.029]);
  const base = section(plan, -0.15, 0.032);
  piece.face(ash, base.toReversed());
  const top = section(plan, rim, 0.031);
  piece.join(ash, base, section(plan, -0.119), section(plan, rim - 0.031), top);
  const leaf: Plan = [
    [-0.311, -0.213],
    [-0.181, -0.181],
    [-0.213, -0.311],
    [-0.328, -0.328],
  ];
  const lip = section(leaf, rim);
  const hollow = section(leaf, rim - 0.022, 0.014);
  const [a, b, c, d, e, f] = top;
  const [left, tip, right, root] = lip;
  piece.face(ash, [a, b, tip, left]);
  piece.face(ash, [b, c, tip]);
  piece.face(ash, [c, d, right, tip]);
  piece.face(ash, [d, e, root, right]);
  piece.face(ash, [e, f, root]);
  piece.face(ash, [f, a, left, root]);
  piece.join(schist, lip, hollow);
  for (let i = 0; i < hollow.length; i++) {
    piece.face(sage, [hollow[i], hollow[(i + 1) % hollow.length], [-0.261, rim, -0.261]]);
  }
  for (const [turn, name] of corners.entries()) {
    if (at && at !== name) continue;
    const anchor: Vec3 = [turn < 2 ? x : -x, 0, deckZ + (turn === 1 || turn === 2 ? -z : z)];
    yield piece.mesh(`corner/${name}`, anchor, turn);
  }
}

/** Solid stepped risers and overhanging nosings, numbered from the ground up.
 * Keep the total going fixed and fan the foot of the stair out slightly. */
export async function* stairs(options: StoneOptions = {}): AsyncGenerator<CapturedMesh> {
  const { z, steps } = dimensions(options);
  const run = 1.05 / steps;
  for (let i = 0; i < steps; i++) {
    const step = new Cut();
    const t = (steps - i - 1) / (steps - 1);
    const x = 0.825 + 0.096 * t;
    const top = (floor * (steps - i - 1)) / steps;
    const tread: Plan = [
      [-x + 0.06, run],
      [x - 0.06, run],
      [x, run - 0.06],
      [x, 0],
      [-x, 0],
      [-x, run - 0.06],
    ];
    const riser = rectangle(0.043 - x, x - 0.043, i === steps - 1 ? -0.11 : -0.026, run - 0.026);
    block(step, shale, riser, [floor], [top - 0.083]);
    block(
      step,
      i % 3 === 1 ? ash : chalk,
      tread,
      [top - 0.083, 0.021],
      [top - 0.063, 0.002],
      [top - 0.024, 0.002],
      [top, 0.024],
    );
    yield step.mesh(`stairs/tread-${i + 1}`, [0, 0, deckZ + z + run * (steps - i - 1)]);
  }
}

/** A reeded tablet sunk into each of the four sloping faces of the die.
 * Draw the relief in its own elevation, then carry it onto the stone's rake. */
function tablet(die: Cut, turn: number, bottom: Vec3[], top: Vec3[]) {
  const i = turn * 2;
  const low = bottom[i][1];
  const high = top[i][1];
  const point = (x: number, y: number, depth = 0): Vec3 => {
    const t = (y - low) / (high - low);
    // The first two vertices of each face run left to right as seen from outside.
    const along = turn % 2 ? 2 : 0;
    const out = 2 - along;
    const z = Math.abs(bottom[i][out]) * (1 - t) + Math.abs(top[i][out]) * t + depth;
    const width = Math.abs(bottom[i][along]) * (1 - t) + Math.abs(top[i][along]) * t;
    const u = x * width;
    if (turn === 0) return [u, y, z];
    if (turn === 1) return [z, y, -u];
    if (turn === 2) return [-u, y, -z];
    return [-z, y, u];
  };
  const frame = (x: number, trim: number, d: number) => [
    point(-x, low + trim, d),
    point(x, low + trim, d),
    point(x, high - trim, d),
    point(-x, high - trim, d),
  ];
  const reveal = frame(0.865, 0.035, 0);
  const panel = frame(0.792, 0.058, -0.027);
  die.join(chalk, frame(1, 0, 0), reveal);
  die.join(sage, reveal, panel);
  die.face(shale, panel);

  // A split pair of leaves around a single ripe seed. The anatomy recurs at
  // the two very different scales of the corner keys and the sword's guard.
  function leaf(outline: [number, number][], x: number, y: number, material: CapturedMaterial) {
    const foot = outline.map(([u, v]) => point(u, v, -0.027));
    const lip = outline.map(([u, v]) => point(u, v, -0.013));
    die.join(schist, foot, lip);
    const midrib = point(x, y, 0.027);
    for (let j = 0; j < lip.length; j++) {
      die.face(material, [lip[j], lip[(j + 1) % lip.length], midrib]);
    }
  }
  for (const sign of [-1, 1]) {
    const blade: [number, number][] = [
      [sign * 0.042, 0.332],
      [sign * 0.425, 0.386],
      [sign * 0.584, 0.445],
      [sign * 0.683, 0.547],
      [sign * 0.35, 0.493],
    ];
    leaf(sign === 1 ? blade : blade.reverse(), sign * 0.378, 0.444, chalk);
  }
  leaf(
    [
      [0, 0.396],
      [0.135, 0.475],
      [0.113, 0.534],
      [0, 0.593],
      [-0.113, 0.534],
      [-0.135, 0.475],
    ],
    0,
    0.492,
    turn % 2 ? alabaster : bronze,
  );
}

/** Clipped foot, carved die and overhanging capital. The mortise is open,
 * with a bronze lining and a dark floor below the embedded end of the blade. */
export async function* plinth(
  options: Pick<StoneOptions, "height"> = {},
): AsyncGenerator<CapturedMesh> {
  const lift = seatLift(options);
  const anchor: Vec3 = [0, 0, socketZ];
  const foot = new Cut();
  foot.solid(
    schist,
    octagon(0.758, 0.643, 0.188, 0),
    octagon(0.758, 0.643, 0.188, 0.023),
    octagon(0.719, 0.604, 0.166, 0.047),
  );
  foot.solid(
    chalk,
    octagon(0.707, 0.592, 0.16, 0.047),
    octagon(0.707, 0.592, 0.16, 0.111),
    octagon(0.669, 0.554, 0.141, 0.153),
  );
  foot.solid(shale, octagon(0.618, 0.51, 0.132, 0.153), octagon(0.618, 0.51, 0.132, 0.177));
  const bottom = octagon(0.525, 0.438, 0.14, 0.25);
  foot.solid(ash, octagon(0.617, 0.509, 0.132, 0.177), octagon(0.552, 0.46, 0.135, 0.212), bottom);
  yield foot.mesh("plinth/foot", anchor);

  const die = new Cut();
  const top = octagon(0.467, 0.38, 0.127, 0.674);
  die.face(chalk, bottom.toReversed());
  for (let turn = 0; turn < 4; turn++) {
    tablet(die, turn, bottom, top);
    const i = turn * 2 + 1;
    const k = (i + 1) % top.length;
    die.face(ash, [bottom[i], bottom[k], top[k], top[i]]);
  }
  die.face(chalk, top);
  // Stretch only the middle course about its bottom arris. The foot, overhang,
  // bronze lining and depth of the mortise keep their original profiles.
  const stretch = 1 + lift / (0.674 - 0.25);
  yield {
    ...die.mesh("plinth/seed-carving", [0, 0.25 * (1 - stretch), socketZ]),
    scale: [1, stretch, 1],
  };

  const cap = new Cut();
  cap.solid(schist, top, octagon(0.483, 0.396, 0.138, 0.702));
  const neck = octagon(0.483, 0.396, 0.138, 0.702);
  cap.face(ash, neck.toReversed());
  const spring = octagon(0.569, 0.482, 0.179, 0.774);
  cap.join(ash, neck, octagon(0.512, 0.425, 0.148, 0.741), spring);
  const crown = octagon(0.538, 0.451, 0.149, 0.92);
  cap.join(
    alabaster,
    spring,
    octagon(0.609, 0.522, 0.194, 0.787),
    octagon(0.609, 0.522, 0.194, 0.85),
    crown,
  );
  const seat = octagon(0.235, 0.139, 0.079, 0.94);
  const mouth = octagon(0.147, 0.056, 0.031, 0.94);
  const scribe = octagon(0.48, 0.393, 0.121, 0.921);
  const groove = octagon(0.465, 0.378, 0.115, 0.909);
  cap.join(chalk, crown, scribe);
  cap.join(sage, scribe, groove);
  cap.join(chalk, groove, octagon(0.45, 0.363, 0.109, 0.921), seat);
  cap.join(schist, seat, octagon(0.211, 0.118, 0.068, 0.932));
  cap.join(bronze, octagon(0.211, 0.118, 0.068, 0.932), octagon(0.191, 0.098, 0.057, 0.94), mouth);
  const cavity = octagon(0.142, 0.053, 0.028, 0.754);
  cap.join(joint, mouth, cavity);
  cap.face(joint, cavity);
  yield cap.mesh("plinth/mortised-capital", [0, lift, socketZ]);
}

export async function* platform(options: StoneOptions = {}): AsyncGenerator<CapturedMesh> {
  yield* slab(options);
  yield* edge(options);
  yield* corner(options);
  yield* stairs(options);
}

export async function* stonework(options: StoneOptions = {}): AsyncGenerator<CapturedMesh> {
  yield* platform(options);
  yield* plinth(options);
}
