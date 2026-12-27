import type { CapturedMaterial, CapturedMesh, Vec3 } from "@use-gpu/at3d/core";

const TAU = 2 * Math.PI;
const BEARING = 0.38;
const { sin, cos } = Math;

// Separate seed streams keep small changes to the undergrowth from moving the trees.
function sequence(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function offset([x, y, z]: Vec3, angle: number, distance: number, rise = 0): Vec3 {
  return [x + cos(angle) * distance, y + rise, z + sin(angle) * distance];
}

function mix(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])];
}

function pigment(name: string, color: Vec3, glow?: Vec3): CapturedMaterial {
  return {
    name,
    baseColorFactor: [...color, 1],
    roughnessFactor: 0.96,
    metallicFactor: 0,
    doubleSided: true,
    emissiveFactor: glow,
  };
}

// Flat facets share their corner positions. In particular, the static GLTFPrimitive
// path shades faces without normals but does not consume COLOR_0 or alphaMode.
class Layer {
  batches = new Map<CapturedMaterial, { vertices: Map<Vec3, number>; indices: number[] }>();

  face(paint: CapturedMaterial, a: Vec3, b: Vec3, c: Vec3, d?: Vec3) {
    let batch = this.batches.get(paint);
    if (!batch) {
      batch = { vertices: new Map(), indices: [] };
      this.batches.set(paint, batch);
    }
    const { vertices, indices } = batch;
    const index = (p: Vec3) => {
      const found = vertices.get(p);
      if (found !== undefined) return found;
      const i = vertices.size;
      vertices.set(p, i);
      return i;
    };
    const i = index(a);
    const j = index(b);
    const k = index(c);
    indices.push(i, j, k);
    if (d) indices.push(i, k, index(d));
  }

  mesh(name: string): CapturedMesh {
    return {
      name: `glade/${name}`,
      primitives: Array.from(this.batches, ([material, { vertices, indices }]) => ({
        material,
        positions: new Float32Array([...vertices.keys()].flat()),
        positionStride: 3,
        indices: new Uint32Array(indices),
      })),
    };
  }
}

// The darks lean blue. Only the breaks in the canopy pick up yellow-green.
const peat = pigment("Peat", [0.009, 0.012, 0.024], [0.005, 0.008, 0.016]);
const bark = pigment("Yew", [0.035, 0.021, 0.028], [0.006, 0.006, 0.012]);
const grain = pigment("Cinnamon heartwood", [0.08, 0.04, 0.032]);
const pine = pigment("Black pine", [0.003, 0.024, 0.023], [0.001, 0.009, 0.01]);
const jade = pigment("Jade", [0.009, 0.071, 0.036], [0.002, 0.015, 0.008]);
const moss = pigment("Velvet moss", [0.042, 0.132, 0.043], [0.005, 0.018, 0.004]);
const frond = pigment("Fiddlehead", [0.136, 0.265, 0.051]);
const sun = pigment("Sunfleck", [0.42, 0.56, 0.09]);
const sand = pigment("Old trail", [0.187, 0.114, 0.047]);
const fog = pigment("Distant fir", [0.003, 0.014, 0.023], [0.01, 0.05, 0.06]);
const haze = pigment("Morning veil", [0.005, 0.015, 0.019], [0.016, 0.098, 0.103]);
const dawn = pigment("First light", [0.009, 0.017, 0.016], [0.025, 0.144, 0.122]);
const ivory = pigment("Wood anemone", [0.91, 0.82, 0.52], [0.25, 0.19, 0.087]);
const amber = pigment("Golden pollen", [0.93, 0.46, 0.06], [1, 0.56, 0.08]);

// Signed clearance to the union of the largest permitted slab and its stairs.
function clearance(x: number, z: number) {
  return Math.min(
    Math.max(Math.abs(x) - 2.4, Math.abs(z + 0.35) - 1.9),
    Math.max(Math.abs(x) - 1.02, Math.abs(z - 1.95) - 0.7),
  );
}

function ground(x: number, z: number): Vec3 {
  // Keep a whole triangle's width level beyond the stone edges.
  const bank = Math.max(0, Math.min(1, (clearance(x, z) - 0.44) * 1.03));
  const hill =
    0.17 + 0.12 * sin(1.55 * x + z) + 0.08 * sin(2.7 * z - x) + 0.05 * cos(3 * x + 2 * z);
  const rise = Math.max(0, -z - 3.3) * 0.18;
  return [x, -0.698 + bank * (hill + rise), z];
}

function pathCenter(z: number) {
  return -0.46 * sin((z - 2.36) * 1.8);
}

function trail(x: number, z: number) {
  return Math.abs(x - pathCenter(z)) - 0.68 - 0.1 * sin(5 * z);
}

// Branch shadows break up a broad diagonal band of sun across the clearing.
function light(x: number, z: number) {
  const shade = Math.max(0, Math.hypot(x, z) - 2.5) * 0.47;
  return (
    0.98 -
    shade +
    0.4 * sin(3.2 * x + 4.3 * z) +
    0.26 * cos(6 * x - 5 * z) +
    0.2 * sin(12 * x + 9 * z)
  );
}

function forestFloor() {
  const rng = sequence(701);
  const bank = new Layer();
  const facets = 124;
  const center = ground(0, -1.55);
  const bottom: Vec3 = [0, -1.53, -1.55];
  const ring = (f: (angle: number, i: number) => Vec3) =>
    Array.from({ length: facets }, (_, i) => f((TAU * i) / facets, i));
  const patch = (a: Vec3, b: Vec3, c: Vec3) => {
    const x = (a[0] + b[0] + c[0]) / 3;
    const z = (a[2] + b[2] + c[2]) / 3;
    const s = light(x, z);
    const green = s > 1.38 ? frond : s > 0.65 ? moss : s > -0.23 ? jade : pine;
    const worn = z > 2.05 && trail(x, z) < 0;
    const shade = Math.max(Math.abs(x) - 2.07, Math.abs(z + 0.35) - 1.72);
    bank.face(worn ? sand : shade < 0.08 ? pine : green, a, b, c);
  };
  let inner: Vec3[] = [];
  for (let j = 1; j <= 27; j++) {
    const outer = ring((a) => {
      const t = (j + 0.5 * (rng() - 0.5)) / 27;
      const r = t * (1 + t * (0.032 * sin(5 * a) + 0.021 * cos(9 * a)));
      const angle = a + (j % 2 ? 0.022 : 0) + 0.013 * (rng() - 0.5);
      return ground(7.8 * r * cos(angle), center[2] + 6.4 * r * sin(angle));
    });
    for (let i = 0; i < facets; i++) {
      const next = (i + 1) % facets;
      patch(inner[i] ?? center, outer[next], outer[i]);
      if (j > 1) patch(inner[i], inner[next], outer[next]);
    }
    inner = outer;
  }

  // Fold the moss over an irregular bevel, then close the cut earth underneath.
  const lip = inner.map((p) => mix(p, [0, p[1] - 9, center[2]], 0.011 + 0.02 * rng()));
  const foot = inner.map((p) => mix([p[0], bottom[1], p[2]], bottom, 0.075 + 0.09 * rng()));
  for (let i = 0; i < facets; i++) {
    const n = (i + 1) % facets;
    bank.face(pine, inner[i], inner[n], lip[n], lip[i]);
    bank.face(peat, lip[i], lip[n], foot[n], foot[i]);
    bank.face(peat, foot[i], foot[n], bottom);
  }

  // Warm, worn chips on the inside of the bend, with a few fallen gold leaves.
  for (let i = 0; i < 62; i++) {
    const z = 2.74 + rng() * 1.74;
    const x = pathCenter(z) + (rng() - 0.5) * 1.6;
    const root = ground(x, z);
    const angle = TAU * rng();
    const r = 0.027 + rng() ** 2 * 0.081;
    if (i % 4) {
      const top = offset(root, angle, 0, r * 0.32 + 0.008);
      const rim = Array.from({ length: 5 }, (_, k) =>
        offset(root, angle + (k * TAU) / 5, r * (0.54 + rng() * 0.72), -0.011),
      );
      for (let k = 0; k < 5; k++) bank.face(i % 3 ? grain : sand, top, rim[(k + 1) % 5], rim[k]);
    } else {
      const end = offset(root, angle, 1.8 * r, 0.015);
      const mid = mix(root, end, 0.48);
      bank.face(
        sun,
        root,
        offset(mid, angle + 1.57, 0.53 * r, 0.014),
        end,
        offset(mid, angle - 1.57, 0.45 * r),
      );
    }
  }
  return bank.mesh("moss-bank");
}

// Sweep a fluted polygon through a run of knots. A common section plane lets
// the flutes spiral up the bole and continue out over the arch of a root.
function timber(
  layer: Layer,
  knots: Vec3[],
  radii: number[],
  sides: number,
  colors: CapturedMaterial[],
) {
  const a = knots[0];
  const b = knots.at(-1)!;
  const angle = Math.atan2(b[2] - a[2], b[0] - a[0]);
  const tilt = Math.atan2(Math.hypot(b[0] - a[0], b[2] - a[2]), b[1] - a[1]);
  let last: Vec3[] = [];
  for (const [j, p] of knots.entries()) {
    const loop = Array.from({ length: sides }, (_, i) => {
      const turn = (i * TAU) / sides + j * 0.21;
      const r = radii[j] * (i % 2 ? 0.89 : 1.08);
      const q = offset(p, angle, r * cos(turn) * cos(tilt), -r * cos(turn) * sin(tilt));
      return offset(q, angle + Math.PI / 2, r * sin(turn));
    });
    for (let i = 0; i < sides; i++) {
      const n = (i + 1) % sides;
      const mat = colors[i % colors.length];
      if (j) layer.face(mat, last[i], loop[i], loop[n], last[n]);
      if (j === knots.length - 1) layer.face(mat, loop[n], loop[i], p);
    }
    last = loop;
  }
}

// Across and back are distances in the horizontal plane of the home view.
// The sight line through the clearing passes to +X as it recedes.
function stand(across: number, back: number) {
  return ground(
    across * cos(BEARING) + back * sin(BEARING),
    across * sin(BEARING) - back * cos(BEARING),
  );
}

// A ribbon of alternating, heart-shaped leaves on a trailing runner.
function ivy(layer: Layer, path: Vec3[], size: number) {
  for (let i = 1; i < path.length; i++) {
    const p = path[i - 1];
    const q = path[i];
    layer.face(jade, p, offset(p, BEARING, 0.014), offset(q, BEARING, 0.014), q);
    const r = size * (0.87 + 0.24 * sin(i * 2.2)) * (1 - i / (path.length * 2));
    const a = 1.95 + 0.4 * sin(i) + (i % 2 ? 1.21 : -1.21);
    const tip = offset(q, a, 1.04 * r, -1.18 * r);
    const spine = offset(q, a, 0.77 * r, -0.46 * r);
    for (const side of [-1, 1]) {
      const ear = offset(q, a + side * 1.06, 0.84 * r, 0.13 * r);
      const edge = offset(spine, a + side * 1.76, 0.71 * r, -0.032 * r);
      const mat = i % 3 ? moss : jade;
      layer.face(mat, q, ear, edge, spine);
      layer.face(side === 1 && i % 3 ? frond : mat, spine, edge, tip);
    }
  }
}

function* woodland() {
  const rng = sequence(1127);
  const grove = new Layer();
  const canopy = new Layer();
  const distance = new Layer();

  // A low, scalloped spray of leaves with a sunward ridge and a folded skirt.
  function spray(
    p: Vec3,
    size: number,
    top: CapturedMaterial,
    low: CapturedMaterial,
    layer = canopy,
  ) {
    const phase = rng() * TAU;
    const crown = offset(p, phase, size * 0.24, size * 0.46);
    const keel = offset(p, phase, size * 0.12, -size * 0.33);
    const count = layer === distance ? 8 : 10;
    const leaf = Array.from({ length: count }, (_, i) => {
      const t = phase + (i * TAU) / count;
      const r = size * ((i % 2 ? 0.58 : 0.86) + rng() * 0.25);
      const tip = offset(p, t, r, size * (rng() * 0.22 - (i % 2 ? 0.05 : 0.21)));
      const ridge = offset(p, t, 0.64 * r, size * (0.12 + rng() * 0.14));
      return { tip, ridge };
    });
    for (let i = 0; i < leaf.length; i++) {
      const a = leaf[i];
      const b = leaf[(i + 1) % leaf.length];
      layer.face(top, crown, b.ridge, a.ridge);
      layer.face(top, a.ridge, b.ridge, b.tip, a.tip);
      layer.face(low, keel, a.tip, b.tip);
    }
  }

  // Cooler, narrower spires, with separate trunks showing between their crowns.
  for (let i = 0; i < 33; i++) {
    const t = -1.8 + (3.3 * (i + 0.46 * rng())) / 32;
    const r = i % 2 ? 0.886 : 0.74 + 0.07 * rng();
    const base = ground(7.8 * r * sin(t + BEARING), -1.55 - 6.4 * r * cos(t + BEARING));
    const gap = Math.abs(t) < 0.34;
    const angle = rng() * TAU;
    const h = (gap ? 5.54 : 4.1) + rng() * 2.8;
    const root = offset(base, angle, 0, -0.19);
    const mid = offset(base, angle, 0.29, h * (0.31 + 0.28 * rng()));
    const tip = offset(base, angle + 1.7, 0.54, h);
    const color = i % 2 ? (gap ? dawn : haze) : fog;
    const width = 0.12 + 0.25 * rng();
    timber(distance, [root, mid, tip], [width * 1.6, width, width * 0.51], 5, [color]);
    for (const side of [-1, 1]) {
      const elbow = offset(mid, angle, side * 0.79, h * (0.05 + 0.16 * rng()));
      const end = offset(mid, angle + 0.2, side * 1.11, h * (0.2 + 0.2 * rng()));
      timber(distance, [mid, elbow, end], [width * 0.65, 0.085, 0.031], 4, [color]);
      spray(end, 1.53, fog, gap ? fog : pine, distance);
    }
    spray(tip, 1.45, fog, pine, distance);
    spray(offset(base, angle, 0.24, rng() * 0.53), 1.25, color, color, distance);
    if (i % 2) {
      for (let j = 0; j < 3; j++) {
        spray(mix(mid, root, j * 0.21), 1.1 + 0.51 * rng(), color, color, distance);
      }
    }
  }
  yield distance.mesh("far-wood");

  // Two framing elders, then pairs of more distant, irregularly spaced trees.
  for (const [u, depth, radius, height] of [
    [-3.74, -0.55, 0.54, 5.26],
    [3.79, -0.13, 0.61, 5.44],
    [-2.52, 3.22, 0.4, 5.54],
    [2.65, 3.45, 0.34, 5.97],
    [-5.32, 1.29, 0.5, 5.64],
    [5.23, 1.16, 0.43, 5.03],
    [-4.65, 4.26, 0.29, 4.76],
    [4.36, 4.39, 0.36, 5.48],
    [-1.72, 5.28, 0.23, 5.36],
    [1.86, 5.31, 0.24, 5.3],
  ]) {
    const base = stand(u, depth);
    const inward = BEARING + (u < 0 ? 0 : Math.PI);
    const bend = inward + rng() * 1.4 - 0.7;
    const knot = (t: number, shift: number) => offset(base, bend, shift * radius, t * height);
    const lean = rng() - 0.52;
    const fork = knot(0.5 + 0.16 * rng(), 0.92 * lean - 0.3);
    const waist = knot(0.28, 0.38 + lean);
    const knee = knot(0.09, -0.15);
    const shoulder = knot(0.76, 1.24 * lean + 0.04);
    const top = knot(1, 1.6 * lean + 0.81);
    timber(
      grove,
      [knot(-0.04, 0), knee, waist, fork, shoulder, top],
      [1.82, 1.22, 0.91, 0.79, 0.57, 0.24].map((k) => k * radius),
      10,
      [bark, peat, bark, grain, bark],
    );
    if (depth < 4) {
      const winding = Array.from({ length: 25 }, (_, k) => {
        const t = k / 24;
        const p = t < 0.5 ? mix(fork, waist, t * 2) : mix(waist, knee, t * 2 - 1);
        return offset(p, 1.52 + Math.sign(u) * (t * 4.9 - 2.28), radius * (0.76 + 0.31 * t));
      });
      ivy(canopy, winding, radius * 0.34);
    }
    for (let i = 0; i < 7; i++) {
      const t = bend + (i * TAU) / 7 + rng() * 0.36;
      const reach = radius * (2.2 + 1.55 * rng());
      const toe = offset(base, t + 0.21, reach);
      const heel = offset(base, t, reach * 0.48);
      if (clearance(toe[0], toe[2]) < 0.24 || clearance(heel[0], heel[2]) < 0.29) continue;
      const end = ground(toe[0], toe[2]);
      const elbow = ground(heel[0], heel[2]);
      timber(
        grove,
        [
          offset(base, t, radius * 0.51, 1.58 * radius),
          offset(elbow, t, 0, radius * 0.29),
          offset(end, t, 0, -0.08),
        ],
        [0.6 * radius, radius * 0.37, 0.028],
        5,
        [bark, grain, bark, peat, bark],
      );
    }
    spray(top, 1.53, jade, pine);
    for (let i = 0; i < 4; i++) {
      const joint = i % 2 ? shoulder : fork;
      const angle = inward + 1.57 * i + 0.54 * rng() - 0.27;
      const span = (2.8 + 1.6 * rng()) * radius;
      const crook = offset(joint, angle, span * 0.42, i === 0 ? 0.92 : 0.63);
      const wrist = offset(crook, angle + 0.49, span * 0.38, 0.08);
      const end = offset(wrist, angle - 0.25, span * 0.31, 0.46);
      const spur = offset(crook, angle - 0.96, span * 0.65, 0.74);
      timber(
        grove,
        [joint, crook, wrist, end],
        [0.57 * radius, 0.39 * radius, 0.22 * radius, 0.041],
        6,
        [bark, bark, peat],
      );
      timber(grove, [crook, spur], [0.24 * radius, 0.034], 5, [bark]);
      if (i === 0 || i === 2) {
        for (const f of [0.23, 0.81]) {
          const p = mix(crook, wrist, f);
          const n = Math.floor(6 + 6 * sin(u * 3 + f * 4) ** 2);
          const path = Array.from({ length: n }, (_, k) =>
            offset(p, angle, 0.056 * sin(k * 0.89) + k * 0.011, -0.14 * k),
          );
          ivy(canopy, path, 0.14);
        }
      }
      spray(spur, span * 0.72, jade, pine);
      spray(end, 0.32 + span * 0.58, i % 3 ? jade : moss, pine);
      for (let j = 0; j < 3; j++) {
        const bunch = offset(end, angle + j * 2.1, span * 0.46, -0.21 * rng());
        spray(bunch, span * 0.35, j === 1 ? moss : jade, j === 1 ? jade : pine);
      }
    }
  }
  yield grove.mesh("yews");
  yield canopy.mesh("leaf-vault");
}

function* understory() {
  const rng = sequence(640);
  const leaves = new Layer();
  const blooms = new Layer();
  const pollen = new Layer();

  function blade(
    p: Vec3,
    a: number,
    length: number,
    rise: number,
    width: number,
    color: CapturedMaterial,
  ) {
    const middle = offset(p, a, 0.34 * length, 0.64 * rise);
    const tip = offset(p, a, length, rise);
    const left = offset(middle, a + Math.PI / 2, width);
    const right = offset(middle, a - Math.PI / 2, width, width * 0.23);
    leaves.face(color, p, left, tip, right);
  }

  // Short blades give way to bigger folded leaves as the bank falls into shade.
  for (let i = 0; i < 1240; i++) {
    const x = (rng() - 0.5) * 12.8;
    const z = 4.61 - rng() * 10.4;
    if (Math.hypot(x / 7.8, (z + 1.55) / 6.4) > 0.933) continue;
    if (clearance(x, z) < 0.22 || (z > 2.3 && trail(x, z) < -0.08)) continue;
    const s = light(x, z);
    const wide = s < 0.36 && rng() < 0.28 && clearance(x, z) > 0.6;
    const size = wide ? 0.31 + rng() * 0.44 : 0.12 + rng() * 0.19;
    const p = offset(ground(x, z), 0, 0, -0.047);
    const color = s < -0.4 && !wide ? pine : s < 0.36 ? jade : s < 0.91 ? moss : frond;
    const tip = s > 1.09 ? sun : s > 0.46 ? frond : s > -0.41 ? moss : jade;
    for (let j = 0; j < (wide ? 8 : 5); j++) {
      const a = 2.4 * j + rng();
      const reach = size * (0.18 + 0.55 * rng());
      const rise = size * (0.61 + 0.44 * rng());
      blade(p, a, reach, rise, size * (wide ? 0.16 : 0.11), j % 3 ? color : tip);
    }
  }

  // Arching fern fronds. Each opposing pair of pinnae shares the central rib.
  for (const [x, z, size] of [
    [-3.12, 0.25, 0.84],
    [-2.98, -1.57, 0.55],
    [-3.25, 1.37, 0.64],
    [-2.18, 2.18, 0.68],
    [-1.58, 2.82, 0.48],
    [-1.94, 3.72, 0.85],
    [1.48, 2.32, 0.56],
    [2.28, 2.29, 0.71],
    [0.76, 3.56, 0.55],
    [2.98, 0.18, 0.68],
    [3.77, 2.68, 0.92],
    [4.22, 0.64, 0.73],
    [-2.41, -3.42, 0.91],
    [-0.63, -3.32, 0.7],
    [1.76, -3.12, 0.79],
    [3.32, -2.54, 0.76],
  ]) {
    const root = offset(ground(x, z), 0, 0, -0.04);
    for (let j = 0; j < 7; j++) {
      const a = 2.4 * j + rng() * 0.5;
      const span = size * (0.46 + rng() * 0.39);
      const lift = size * (0.24 + rng() * 0.55);
      const rib = (t: number) =>
        offset(root, a, t * span, lift * t + size * 0.38 * sin(Math.PI * t));
      const color = j % 3 ? moss : jade;
      let prev = root;
      for (let k = 1; k <= 7; k++) {
        const t = k / 7;
        const p = rib(t);
        const width = size * (0.014 + 0.152 * sin(2.66 * t + 0.48));
        for (const side of [-1, 1]) {
          const sideAngle = a + (side * Math.PI) / 2;
          const wing = offset(rib(t + 0.075), sideAngle, width, size * 0.023);
          const notch = offset(prev, sideAngle, width * 0.51, size * 0.016);
          leaves.face(k < 5 ? color : j % 3 ? frond : moss, prev, notch, wing, p);
        }
        prev = p;
      }
    }
  }

  // Drifts of tilted five-petalled flowers, with amber centres.
  for (const [x, z, count] of [
    [-2.85, 0.98, 5],
    [-2.38, 1.96, 5],
    [-1.47, 2.06, 7],
    [-1.23, 3.27, 4],
    [1.17, 2.95, 6],
    [1.78, 1.96, 4],
    [2.73, 1.62, 6],
    [2.9, -0.7, 5],
    [-1.33, -2.91, 4],
  ]) {
    for (let i = 0; i < count; i++) {
      const a = 2.4 * i + rng() * 0.4;
      const [u, , v] = offset([x, 0, z], a, 0.31 * Math.sqrt(i / count));
      if (clearance(u, v) < 0.17) continue;
      const p = offset(ground(u, v), 0, 0, -0.042);
      const flower = offset(p, a, rng() * 0.087, 0.22 + rng() * 0.25);
      timber(leaves, [p, flower], [0.009, 0.006], 3, [moss]);
      blade(mix(p, flower, 0.39), a + 1, 0.092, 0.063, 0.027, frond);
      const r = 0.039 + rng() * 0.039;
      for (let j = 0; j < 5; j++) {
        const t = a + (j * TAU) / 5;
        const h = r * (0.34 - 0.46 * sin(t) + 0.21 * cos(t));
        const petal = offset(flower, t, r, h);
        const l = offset(flower, t - 0.46, r * 0.71, h * 0.54);
        const b = offset(flower, t + 0.46, r * 0.71, h * 0.54);
        blooms.face(ivory, flower, b, petal, l);
      }
      timber(blooms, [flower, offset(flower, 0, 0, r * 0.39)], [r * 0.19, r * 0.26], 4, [amber]);
    }
  }
  yield leaves.mesh("ferns-and-sedges");
  yield blooms.mesh("anemones");

  // Sparse, suspended grains of light, kept to either side of the blade.
  for (let i = 0; i < 32; i++) {
    const u = (0.74 + rng() * 2.48) * (i % 2 ? 1 : -1);
    const p = offset(stand(u, rng() * 5 - 1.16), 0, 0, 0.94 + rng() * 2.42);
    const r = 0.008 + 0.014 * rng();
    const high = offset(p, 0, 0, r * 1.91);
    const low = offset(p, 0, 0, -r * 1.91);
    const rim = Array.from({ length: 4 }, (_, j) => offset(p, (j * Math.PI) / 2, r));
    for (let j = 0; j < 4; j++) {
      const n = (j + 1) % 4;
      pollen.face(amber, high, rim[n], rim[j]);
      pollen.face(amber, low, rim[j], rim[n]);
    }
  }
  yield pollen.mesh("pollen");
}

/** A still clearing, in the same world coordinates as the shrine stonework. */
export async function* glade(): AsyncGenerator<CapturedMesh> {
  yield forestFloor();
  yield* woodland();
  yield* understory();
}
