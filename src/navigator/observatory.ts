import { buildGlb, createAt3dBundle, type CapturedMaterial, type Vec3 } from "@use-gpu/at3d/core";
import { DEFAULT_PLAYBACK, type ExhibitPayload } from "../domain/schema.ts";

const DEG = Math.PI / 180;

function unit([x, y, z]: Vec3): Vec3 {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

function cross([x, y, z]: Vec3, [a, b, c]: Vec3): Vec3 {
  return [y * c - z * b, z * a - x * c, x * b - y * a];
}

function offset(p: Vec3, v: Vec3, d: number): Vec3 {
  return [p[0] + v[0] * d, p[1] + v[1] * d, p[2] + v[2] * d];
}

// Batch all the separate pieces of each finish into a single indexed primitive.
function finish(name: string, color: Vec3, metal: number, roughness: number, glow?: Vec3) {
  const material: CapturedMaterial = {
    name,
    baseColorFactor: [...color, 1],
    metallicFactor: metal,
    roughnessFactor: roughness,
    emissiveFactor: glow,
  };
  return { material, positions: [] as number[], normals: [] as number[], indices: [] as number[] };
}

type Finish = ReturnType<typeof finish>;
type Section = [radius: number, height: number][];

/** Turn a convex, counterclockwise section about an arbitrary axis. Angles in degrees. */
function lathe(axis: Vec3, origin: Vec3 = [0, 0, 0]) {
  const pole = unit(axis);
  const x = unit(cross(Math.abs(pole[1]) > 0.8 ? [0, 0, -1] : [0, 1, 0], pole));
  const y = cross(pole, x);
  const radial = (a: number) =>
    offset(offset([0, 0, 0], x, Math.cos(a * DEG)), y, Math.sin(a * DEG));

  function turn(batch: Finish, section: Section, start = 0, sweep = 360) {
    const { positions, normals, indices } = batch;
    const radius = Math.max(...section.map(([r]) => r));
    const steps = Math.ceil((sweep / 360) * Math.max(16, 76 * Math.sqrt(radius)));
    const rays = Array.from({ length: steps + 1 }, (_, i) => radial(start + (i / steps) * sweep));
    const point = (ray: Vec3, r: number, h: number) => offset(offset(origin, ray, r), pole, h);

    // Share vertices along the sweep, but keep the profile's machined edges crisp.
    for (let j = 0; j < section.length; j++) {
      const [r, h] = section[j];
      const [s, k] = section[(j + 1) % section.length];
      if (!r && !s) continue;
      for (let i = 0; i <= steps; i++) {
        const normal = offset(offset([0, 0, 0], rays[i], k - h), pole, r - s);
        const a = positions.length / 3;
        positions.push(...point(rays[i], r, h), ...point(rays[i], s, k));
        normals.push(...normal, ...normal);
        if (i < steps) indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    if (sweep === 360) return;
    for (const end of [false, true]) {
      const ray = rays[end ? steps : 0];
      const normal = end ? cross(pole, ray) : cross(ray, pole);
      const base = positions.length / 3;
      for (const [r, h] of section) {
        positions.push(...point(ray, r, h));
        normals.push(...normal);
      }
      for (let j = 2; j < section.length; j++) {
        const b = base + j;
        if (end) indices.push(base, b, b - 1);
        else indices.push(base, b - 1, b);
      }
    }
  }

  function band(
    batch: Finish,
    r: number,
    h: number,
    width: number,
    depth: number,
    start = 0,
    sweep = 360,
  ) {
    const lo = r - width / 2;
    const hi = r + width / 2;
    const a = h - depth / 2;
    const b = h + depth / 2;
    // Chamfer the exposed shoulders, except on the fine wires and index marks.
    const d = Math.min(depth, width) * 0.18;
    const profile: Section = [[lo, a]];
    if (d < 0.012 || sweep < 2) profile.push([hi, a], [hi, b]);
    else profile.push([hi - d, a], [hi, a + d], [hi, b - d], [hi - d, b]);
    profile.push([lo, b]);
    turn(batch, profile, start, sweep);
  }

  const at = (angle: number, radius: number) => offset(origin, radial(angle), radius);
  return { pole, at, turn, band };
}

export async function makeObservatory(): Promise<ExhibitPayload> {
  const graphite = finish("Blued titanium", [0.021, 0.043, 0.085], 0.8, 0.32);
  const steel = finish("Frosted alloy", [0.18, 0.32, 0.45], 0.77, 0.26);
  const ice = finish("Porcelain", [0.7, 0.88, 1], 0.38, 0.24);
  const copper = finish("Rose brass", [1, 0.22, 0.06], 0.68, 0.24, [0.045, 0.008, 0.003]);
  const mint = finish("Phosphor", [0.025, 0.57, 0.35], 0.2, 0.3, [0.035, 1, 0.65]);
  const amber = finish("Tungsten", [1, 0.12, 0.006], 0.32, 0.2, [1, 0.038, 0.004]);

  // Equatorial transit. Leave an open mouth on the near side between two lit terminals.
  const rail = lathe([0.17, 0.95, 0.23]);
  const start = -100;
  const sweep = 314;
  rail.band(graphite, 2.73, 0, 0.21, 0.16, start, sweep);
  rail.band(mint, 2.837, 0, 0.012, 0.032, start, sweep);
  rail.band(steel, 2.55, 0, 0.036, 0.07, start, sweep);
  rail.band(copper, 2.98, 0, 0.019, 0.022, -47, 248);
  for (let i = 0; i < 14; i++) {
    const a = start + 1 + i * 22.4;
    rail.band(i % 4 === 1 ? copper : steel, 2.72, 0, 0.32, 0.22, a, 1.7);
    rail.band(i % 5 === 2 ? steel : ice, 2.72, 0.087, 0.194, 0.038, a + 2, 19.3);
    rail.band(steel, 2.72, -0.087, 0.194, 0.038, a + 2, 19.3);
    rail.band(graphite, 2.72, 0.107, 0.16, 0.01, a + 4, 2.4);
    rail.band(mint, 2.72, 0.115, 0.1, 0.01, a + 4.7, 0.8);
    rail.band(graphite, 2.7, 0.106, 0.017, 0.008, a + 9, 11);
    rail.band(mint, 2.73, -0.106, 0.026, 0.008, a + 3, 6);
  }
  for (const nearStart of [true, false]) {
    const a = nearStart ? start - 0.5 : start + sweep - 3.5;
    rail.band(copper, 2.702, 0, 0.39, 0.29, a, 4);
    rail.band(amber, 2.702, 0, 0.4, 0.3, a + 1.4, 1.2);
    const end = nearStart ? a - 0.6 : a + 4;
    rail.band(graphite, 2.702, 0, 0.326, 0.219, end, 0.6);
    for (const r of [2.615, 2.702, 2.789]) rail.band(mint, r, 0, 0.042, 0.132, end - 0.06, 0.72);
  }

  // The meridian is graduated like a sextant, with a fine detached reading edge.
  const arc = lathe([0.1, -0.15, 0.98]);
  arc.band(graphite, 2.3, 0, 0.18, 0.24);
  arc.band(steel, 2.345, 0.119, 0.067, 0.023);
  arc.band(copper, 2.21, 0, 0.028, 0.254);
  arc.band(mint, 2.407, 0, 0.028, 0.048);
  arc.band(steel, 2.025, 0, 0.018, 0.03, 18, 246);
  for (let i = 0; i < 96; i++) {
    const a = i * 3.75;
    const length = i % 8 === 0 ? 0.168 : i % 4 === 0 ? 0.1 : 0.045;
    arc.band(i % 8 === 0 ? mint : ice, 2.21 - length / 2, 0.107, length, 0.028, a, 0.51);
    arc.band(i % 4 === 0 ? mint : steel, 2.272, 0.125, i % 4 === 0 ? 0.083 : 0.05, 0.011, a, 0.49);
    if (i % 8 === 0) {
      arc.band(ice, 2.31, 0, 0.21, 0.29, a - 1.9, 4);
      arc.band(graphite, 2.31, 0, 0.216, 0.296, a - 0.65, 1.5);
      arc.band(mint, 2.35, -0.121, 0.019, 0.015, a + 3, 20);
    }
  }

  // The long finder and its short counterweight pick out opposite ends of a diameter.
  for (const angle of [45, 225]) {
    const eyepiece = lathe(arc.pole, arc.at(angle, 2.31));
    const extension = angle === 45 ? 0.68 : 0.21;
    eyepiece.band(graphite, 0.152, 0, 0.304, 0.48);
    eyepiece.band(copper, 0.154, -0.184, 0.308, 0.055);
    eyepiece.band(steel, 0.196, -0.242, 0.071, 0.036);
    eyepiece.band(amber, 0.103, -0.24, 0.018, 0.016);
    eyepiece.band(steel, 0.108, 0.2 + extension / 2, 0.216, extension);
    eyepiece.band(mint, 0.12, 0.27, 0.035, 0.033);
    eyepiece.band(ice, 0.13, extension + 0.12, 0.076, 0.264);
    eyepiece.band(graphite, 0.142, extension + 0.26, 0.108, 0.054);
    eyepiece.band(copper, 0.153, extension + 0.284, 0.048, 0.012);
    eyepiece.band(mint, 0.056, extension + 0.24, 0.112, 0.014);
  }

  // A sweep of guide lights in a fourth plane leads to a little double-haloed satellite.
  const orbit = lathe([0.51, 0.76, 0.38]);
  const orbitRadius = 2.78;
  const moon = lathe([0.24, 1, 0.39], orbit.at(116, orbitRadius));
  moon.band(copper, 0.298, 0, 0.019, 0.026);
  moon.band(ice, 0.23, 0, 0.024, 0.038);
  moon.turn(amber, [
    [0, -0.217],
    [0.132, -0.086],
    [0.157, 0],
    [0.132, 0.086],
    [0, 0.217],
  ]);
  moon.band(steel, 0.026, 0, 0.052, 0.55);
  for (const h of [-0.193, 0.193]) moon.band(ice, 0.04, h, 0.08, 0.05);
  for (const a of [70, 203, 289]) {
    orbit.band(steel, orbitRadius, 0, 0.01, 0.01, a, 32);
    for (let i = 0; i < 6; i++) {
      const size = 0.012 + i * 0.004;
      orbit.band(mint, orbitRadius, 0, size, size, a + i * 7, 0.4 + i * 0.14);
    }
  }

  const gimbal = lathe([-0.81, 0.63, 0.19]);
  gimbal.band(copper, 1.4, 0, 0.076, 0.135);
  gimbal.band(amber, 1.4, 0.069, 0.022, 0.014);
  gimbal.band(steel, 1.24, 0, 0.026, 0.04);
  for (let i = 0; i < 6; i++) {
    gimbal.band(graphite, 1.4, 0, 0.118, 0.167, i * 60, 9);
    gimbal.band(ice, 1.4, 0, 0.13, 0.183, i * 60 + 3, 3);
  }

  // A small sun held between mirrored, fluted polar caps.
  const axis: Vec3 = [0.29, 0.96, 0.02];
  const core = lathe(axis);
  const sun: Section = Array.from({ length: 17 }, (_, i) => {
    const a = (i / 16) * Math.PI;
    return [0.57 * Math.sin(a), -0.57 * Math.cos(a)];
  });
  core.turn(amber, sun);
  core.band(copper, 0.779, 0, 0.046, 0.038);
  core.band(amber, 0.808, 0, 0.016, 0.016);
  for (let i = 0; i < 8; i++) {
    core.band(ice, 0.786, 0, 0.089, 0.062, 45 * i, 3);
    core.band(mint, 0.808, 0, 0.023, 0.023, 45 * i + 7, 10);
  }
  for (const sign of [-1, 1]) {
    const cap = lathe(offset([0, 0, 0], axis, sign));
    cap.turn(graphite, [
      [0, 0.275],
      [0.76, 0.275],
      [0.695, 0.44],
      [0.38, 0.73],
      [0, 0.73],
    ]);
    cap.band(copper, 0.735, 0.28, 0.106, 0.06);
    cap.band(mint, 0.731, 0.36, 0.048, 0.025);
    for (let i = 0; i < 12; i++) {
      cap.turn(
        ice,
        [
          [0.65, 0.44],
          [0.73, 0.44],
          [0.59, 0.64],
          [0.39, 0.76],
          [0.33, 0.76],
        ],
        i * 30,
        27,
      );
    }
    cap.band(steel, 0.217, 0.792, 0.434, 0.1);
    cap.band(mint, 0.165, 0.855, 0.33, 0.034);
    cap.turn(copper, [
      [0, 0.87],
      [0.28, 0.87],
      [0.18, 1.01],
      [0.08, 1.1],
      [0, 1.1],
    ]);
    cap.turn(steel, [
      [0, 1.1],
      [0.065, 1.1],
      [0.014, 1.78],
      [0, 1.78],
    ]);
    cap.band(amber, 0.019, 1.8, 0.038, 0.08);
  }

  const primitives = [graphite, steel, ice, copper, mint, amber].map((batch) => ({
    material: batch.material,
    positions: new Float32Array(batch.positions),
    normals: new Float32Array(batch.normals),
    indices: new Uint32Array(batch.indices),
  }));
  const name = "Observatory";
  const { glb, metadata } = await buildGlb([{ name, primitives }], { name, optimize: false });
  const center: Vec3 = [0, 0.65, 0];
  const bundle = await createAt3dBundle({
    name,
    did: "did:plc:at3dtile",
    sceneRkey: "observatory",
    description: "Fly between the graduated rings of a solar observatory.",
    license: "cc0",
    models: [
      { name, rkey: "observatory", glb, metadata, license: "cc0", transform: { position: center } },
    ],
    lights: [
      {
        lightType: "directional",
        color: "#ecfaff",
        intensity: 3,
        transform: { position: [-6, 7, -2] },
      },
      {
        lightType: "directional",
        color: "#46a6ff",
        intensity: 3.7,
        transform: { position: [3, -3, -4] },
      },
      {
        lightType: "point",
        color: "#6ffff1",
        intensity: 22,
        transform: { position: [-3, 1.5, 3.75] },
      },
      { lightType: "point", color: "#92caff", intensity: 22, transform: { position: [2, 1, 4] } },
      { lightType: "point", color: "#ff4811", intensity: 9, transform: { position: center } },
    ],
  });
  const uri = Object.keys(bundle.models)[0];
  return {
    id: "observatory",
    title: name,
    kind: "scene",
    description: bundle.scene.description ?? "",
    sourceLabel: "AT3D",
    author: "at3d-tile",
    license: "cc0",
    playback: { ...DEFAULT_PLAYBACK, orbitLight: false },
    atUri: bundle.sceneUri,
    scene: bundle.scene,
    models: { [uri]: { uri, record: bundle.models[uri], glb } },
  };
}
