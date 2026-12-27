import {
  buildGlb,
  createAt3dBundle,
  type BundleLightInput,
  type BundleTransformInput,
  type BuiltGlbResult,
  type CapturedMesh,
  type Vec3,
} from "@use-gpu/at3d/core";
import { DEFAULT_PLAYBACK, type ExhibitPayload } from "../domain/schema.ts";
import { defaults, SHRINE, views, type ShrineKit, type ShrineView } from "./kit.ts";
import { corner, edge, platform, plinth, slab, stairs, stonework } from "./stone.ts";
import { sword } from "./sword.ts";

async function* move(
  parts: AsyncIterable<CapturedMesh>,
  [dx, dy, dz]: Vec3,
): AsyncGenerator<CapturedMesh> {
  for await (const part of parts) {
    const [x, y, z] = part.translation ?? [0, 0, 0];
    yield { ...part, translation: [x + dx, y + dy, z + dz] };
  }
}

/** One named mesh per piece. Consumers can render these directly or bake the same stream. */
export async function* shrinePieces(
  options: Partial<ShrineKit> = {},
): AsyncGenerator<CapturedMesh> {
  const { view, ...stone } = { ...defaults, ...options };
  switch (view) {
    case "woodland":
    case "shrine":
      yield* stonework(stone);
      yield* sword(stone);
      if (view === "woodland") {
        const { glade } = await import("./glade.ts");
        yield* glade();
      }
      return;
    case "exploded":
      // Separate courses vertically, leaving fitted pieces in register in plan.
      yield* slab(stone);
      yield* move(edge(stone), [0, 0.35, 0]);
      yield* move(corner(stone), [0, 0.7, 0]);
      yield* move(stairs(stone), [0, 0, 0.62]);
      yield* move(plinth(stone), [0, 1.05, 0]);
      yield* move(sword(stone), [0, 1.85, 0]);
      return;
    case "platform":
      return yield* platform(stone);
    case "slab":
      return yield* slab(stone);
    case "corner":
      return yield* corner(stone, "front-left");
    case "edge":
      for await (const coping of edge(stone, "front")) {
        yield coping;
        return;
      }
      return;
    case "stairs":
      return yield* stairs(stone);
    case "plinth":
      return yield* plinth(stone);
    case "sword":
      return yield* sword(stone);
  }
}

export function buildShrine(kit: ShrineKit = defaults, signal?: AbortSignal) {
  return buildGlb(shrinePieces(kit), { name: `Woodland Shrine · ${views[kit.view]}`, signal });
}

// Frame the subject, not the surrounding trees. Keep the downloaded part at its real
// size and assembly coordinates; only the AT3D scene's placement changes for close-ups.
function placement(view: ShrineView, { min, max }: BuiltGlbResult["bounds"]): BundleTransformInput {
  if (view === "woodland" || view === "shrine") {
    return {};
  }
  const span = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  const scale = (view === "exploded" ? 3.7 : 3.45) / span;
  const center = (i: number) => ((max[i] + min[i]) * scale) / 2;
  // Tip small pieces toward the viewer so the top cuts are visible at close range.
  const tilt = view === "corner" || view === "edge" ? 0.48 : view === "plinth" ? 0.16 : 0;
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  return {
    position: [-center(0), 0.65 - c * center(1) + s * center(2), -s * center(1) - c * center(2)],
    rotation: [tilt, 0, 0],
    scale: [scale, scale, scale],
  };
}

export const shrineLights: BundleLightInput[] = [
  {
    lightType: "directional",
    castShadow: true,
    color: "#fff0cc",
    intensity: 2.35,
    transform: { position: [-4, 7, 3] },
  },
  {
    lightType: "directional",
    color: "#a4deff",
    intensity: 1.05,
    transform: { position: [4, 3, -5] },
  },
  {
    lightType: "point",
    color: "#ffdfa4",
    intensity: 12,
    transform: { position: [-0.85, 3.35, 1] },
  },
  {
    lightType: "point",
    color: "#9ae6e2",
    intensity: 4.5,
    transform: { position: [1.75, 1.45, -1] },
  },
];

export async function makeShrine(
  kit: ShrineKit = defaults,
  signal?: AbortSignal,
): Promise<ExhibitPayload> {
  const { view, width, depth, steps, rim, height } = kit;
  const { glb, metadata, bounds } = await buildShrine(kit, signal);
  const name = view === "woodland" ? "Woodland Shrine" : `Woodland Shrine · ${views[view]}`;
  const bundle = await createAt3dBundle({
    name,
    did: "did:plc:at3dtile",
    sceneRkey: SHRINE,
    description:
      "A sword set into a carved stone socket, built from fitted courses and rim pieces.",
    models: [{ name, rkey: SHRINE, glb, metadata, transform: placement(view, bounds) }],
    lights: shrineLights,
  });
  const [uri, record] = Object.entries(bundle.models)[0];
  return {
    id: `${SHRINE}:${view}:${width}:${depth}:${steps}:${rim}:${height}`,
    title: name,
    kind: "scene",
    description: bundle.scene.description ?? "",
    sourceLabel: "Procedural stone kit",
    playback: { ...DEFAULT_PLAYBACK, orbitLight: false },
    atUri: bundle.sceneUri,
    scene: bundle.scene,
    models: { [uri]: { uri, record, glb } },
  };
}
