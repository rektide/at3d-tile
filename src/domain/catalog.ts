import {
  buildGlb,
  createAt3dBundle,
  encodeAnimatedGlb,
  makeAxisSpinKeyframes,
  type CapturedMaterial,
  type CapturedMesh,
  type ReversibleAnimationClip,
  type Vec3,
} from "@use-gpu/at3d/core";
import { Effect } from "effect";
import {
  DEFAULT_PLAYBACK,
  ExhibitLoadError,
  toStrictUint8Array,
  type ExhibitKind,
  type ExhibitPayload,
} from "./schema.ts";

export interface CatalogEntryMeta {
  readonly id: string;
  readonly title: string;
  readonly kind: ExhibitKind;
  readonly badge: string;
  readonly summary: string;
}

export const CATALOG_ENTRIES: ReadonlyArray<CatalogEntryMeta> = [
  {
    id: "triforce-animated",
    title: "Triforce Animated",
    kind: "animated-glb",
    badge: "Animated GLB",
    summary:
      "Three golden prisms with reversible glTF TRS rotation and KHR_animation_pointer emissive pulse.",
  },
  {
    id: "at3d-gallery",
    title: "AT3D Sculpture Gallery",
    kind: "scene",
    badge: "app.at3d.scene",
    summary:
      "Baked Golden Prism GLB centerpiece surrounded by all 7 AT3D inline primitive shapes and studio lights.",
  },
  {
    id: "black-triangle-awakening",
    title: "Black Triangle Awakening",
    kind: "animated-glb",
    badge: "Animated GLB",
    summary:
      "Obsidian prism awakening through animated emissive glow and slow axial spin on Use.GPU.",
  },
  {
    id: "triforce-shrine",
    title: "Triforce Shrine Scene",
    kind: "scene",
    badge: "app.at3d.scene",
    summary:
      "Multi-instance app.at3d.scene placing three modelRef golden prisms over stepped stone plinths.",
  },
  {
    id: "woodland-shrine",
    title: "Woodland Shrine",
    kind: "scene",
    badge: "Construction kit",
    summary: "A forest sword plinth built from a fitted slab, lip, corner stones and stairs.",
  },
];

function makeTrianglePrismMesh(params: {
  readonly name: string;
  readonly sideLength: number;
  readonly depth: number;
  readonly material: CapturedMaterial;
}): CapturedMesh {
  const { name, sideLength: s, depth, material } = params;
  const h = (Math.sqrt(3) / 2) * s;
  const zFront = depth / 2;
  const zBack = -depth / 2;

  const yTop = h / 2;
  const yBot = -h / 2;
  const xHalf = s / 2;

  const fTop: Vec3 = [0, yTop, zFront];
  const fLeft: Vec3 = [-xHalf, yBot, zFront];
  const fRight: Vec3 = [xHalf, yBot, zFront];
  const bTop: Vec3 = [0, yTop, zBack];
  const bLeft: Vec3 = [-xHalf, yBot, zBack];
  const bRight: Vec3 = [xHalf, yBot, zBack];

  const tris: [Vec3, Vec3, Vec3][] = [
    [fLeft, fRight, fTop],
    [bRight, bLeft, bTop],
    [bLeft, bRight, fRight],
    [bLeft, fRight, fLeft],
    [fRight, bRight, bTop],
    [fRight, bTop, fTop],
    [bLeft, fLeft, fTop],
    [bLeft, fTop, bTop],
  ];

  const positions = new Float32Array(tris.length * 9);
  const normals = new Float32Array(tris.length * 9);
  const uvs = new Float32Array(tris.length * 6);

  for (let t = 0; t < tris.length; t++) {
    const [p0, p1, p2] = tris[t];
    const e1x = p1[0] - p0[0];
    const e1y = p1[1] - p0[1];
    const e1z = p1[2] - p0[2];
    const e2x = p2[0] - p0[0];
    const e2y = p2[1] - p0[1];
    const e2z = p2[2] - p0[2];

    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz) || 1;

    const verts = [p0, p1, p2];
    const uvCoords: [number, number][] = [
      [0, 0],
      [1, 0],
      [0.5, 1],
    ];
    const pBase = t * 9;
    const uBase = t * 6;
    for (let v = 0; v < 3; v++) {
      positions[pBase + v * 3] = verts[v][0];
      positions[pBase + v * 3 + 1] = verts[v][1];
      positions[pBase + v * 3 + 2] = verts[v][2];
      normals[pBase + v * 3] = nx / len;
      normals[pBase + v * 3 + 1] = ny / len;
      normals[pBase + v * 3 + 2] = nz / len;
      uvs[uBase + v * 2] = uvCoords[v][0];
      uvs[uBase + v * 2 + 1] = uvCoords[v][1];
    }
  }

  return {
    name,
    primitives: [{ positions, normals, uvs, material }],
  };
}

function makeFacetedPrismMesh(): CapturedMesh {
  const top: Vec3 = [0, 1.15, 0];
  const bottom: Vec3 = [0, -0.55, 0];
  const ring: Vec3[] = [
    [0, 0.25, 0.62],
    [0.62, 0.25, 0],
    [0, 0.25, -0.62],
    [-0.62, 0.25, 0],
  ];

  const faces: [Vec3, Vec3, Vec3][] = [];
  for (let i = 0; i < 4; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % 4];
    faces.push([a, b, top]);
    faces.push([b, a, bottom]);
  }

  const positions = new Float32Array(faces.length * 9);
  const normals = new Float32Array(faces.length * 9);
  for (let f = 0; f < faces.length; f++) {
    const [p0, p1, p2] = faces[f];
    const e1x = p1[0] - p0[0];
    const e1y = p1[1] - p0[1];
    const e1z = p1[2] - p0[2];
    const e2x = p2[0] - p0[0];
    const e2y = p2[1] - p0[1];
    const e2z = p2[2] - p0[2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz) || 1;
    const base = f * 9;
    const tri = [p0, p1, p2];
    for (let v = 0; v < 3; v++) {
      positions[base + v * 3] = tri[v][0];
      positions[base + v * 3 + 1] = tri[v][1];
      positions[base + v * 3 + 2] = tri[v][2];
      normals[base + v * 3] = nx / len;
      normals[base + v * 3 + 1] = ny / len;
      normals[base + v * 3 + 2] = nz / len;
    }
  }

  return {
    name: "GoldenPrism",
    primitives: [
      {
        positions,
        normals,
        material: {
          name: "Gold",
          baseColorFactor: [1.0, 0.82, 0.24, 1.0],
          metallicFactor: 0.92,
          roughnessFactor: 0.22,
        },
      },
    ],
  };
}

async function buildTriforceAnimated(): Promise<ExhibitPayload> {
  const side = 1.05;
  const h = (Math.sqrt(3) / 2) * side;
  const goldMat: CapturedMaterial = {
    name: "TriforceGold",
    baseColorFactor: [1.0, 0.84, 0.22, 1.0],
    metallicFactor: 0.92,
    roughnessFactor: 0.2,
    emissiveFactor: [0.18, 0.12, 0.02],
  };
  const crownMat: CapturedMaterial = {
    name: "PowerGold",
    baseColorFactor: [1.0, 0.88, 0.34, 1.0],
    metallicFactor: 0.95,
    roughnessFactor: 0.16,
    emissiveFactor: [0.3, 0.22, 0.04],
  };

  const basePiece = makeTrianglePrismMesh({
    name: "Piece",
    sideLength: side,
    depth: 0.28,
    material: goldMat,
  });
  const topPiece = makeTrianglePrismMesh({
    name: "CrownPiece",
    sideLength: side,
    depth: 0.28,
    material: crownMat,
  });

  const clip: ReversibleAnimationClip = {
    name: "TriforceResonance",
    loop: true,
    nodeTracks: [
      {
        targetNodeName: "Power",
        prop: "quaternion",
        ease: "linear",
        keyframes: makeAxisSpinKeyframes([0, 1, 0], 6, 1, 8),
      },
      {
        targetNodeName: "Wisdom",
        prop: "quaternion",
        ease: "linear",
        keyframes: makeAxisSpinKeyframes([0, 1, 0], 6, -1, 8),
      },
      {
        targetNodeName: "Courage",
        prop: "quaternion",
        ease: "linear",
        keyframes: makeAxisSpinKeyframes([0, 1, 0], 6, -1, 8),
      },
    ],
    materialTracks: [
      {
        targetMaterialName: "PowerGold",
        prop: "emissive",
        ease: "cosine",
        keyframes: [
          { time: 0, value: [0.22, 0.15, 0.02] },
          { time: 3, value: [0.72, 0.56, 0.12] },
          { time: 6, value: [0.22, 0.15, 0.02] },
        ],
      },
    ],
  };

  const built = await encodeAnimatedGlb(
    [
      { ...topPiece, name: "Power", translation: [0, h * 0.54, 0] },
      { ...basePiece, name: "Wisdom", translation: [-side * 0.54, -h * 0.46, 0] },
      { ...basePiece, name: "Courage", translation: [side * 0.54, -h * 0.46, 0] },
    ],
    [clip],
    { name: "TriforceAnimated" },
  );

  return {
    id: "catalog:triforce-animated",
    kind: "animated-glb",
    title: "Triforce Animated",
    description:
      "Three golden prisms with reversible glTF TRS rotation and KHR_animation_pointer emissive pulse.",
    sourceLabel: "Showcase catalog",
    author: "at3d-tile",
    license: "cc0",
    playback: { ...DEFAULT_PLAYBACK, orbitLight: true },
    glb: toStrictUint8Array(built.glb),
  };
}

async function buildBlackTriangleAwakening(): Promise<ExhibitPayload> {
  const obsidianMat: CapturedMaterial = {
    name: "ObsidianCore",
    baseColorFactor: [0.07, 0.08, 0.11, 1.0],
    metallicFactor: 0.78,
    roughnessFactor: 0.26,
    emissiveFactor: [0.02, 0.04, 0.08],
  };

  const monolith = makeTrianglePrismMesh({
    name: "BlackTriangle",
    sideLength: 1.85,
    depth: 0.34,
    material: obsidianMat,
  });

  const clip: ReversibleAnimationClip = {
    name: "Awakening",
    loop: true,
    nodeTracks: [
      {
        targetNodeName: "Monolith",
        prop: "quaternion",
        ease: "linear",
        keyframes: makeAxisSpinKeyframes([0, 1, 0], 8, 1, 8),
      },
      {
        targetNodeName: "Monolith",
        prop: "position",
        ease: "cosine",
        keyframes: [
          { time: 0, value: [0, -0.08, 0] },
          { time: 4, value: [0, 0.22, 0] },
          { time: 8, value: [0, -0.08, 0] },
        ],
      },
    ],
    materialTracks: [
      {
        targetMaterialName: "ObsidianCore",
        prop: "emissive",
        ease: "cosine",
        keyframes: [
          { time: 0, value: [0.02, 0.05, 0.12] },
          { time: 2.5, value: [0.12, 0.48, 0.62] },
          { time: 5.5, value: [0.85, 0.56, 0.14] },
          { time: 8, value: [0.02, 0.05, 0.12] },
        ],
      },
    ],
  };

  const built = await encodeAnimatedGlb(
    [{ ...monolith, name: "Monolith", translation: [0, 0.1, 0] }],
    [clip],
    { name: "BlackTriangleAwakening" },
  );

  return {
    id: "catalog:black-triangle-awakening",
    kind: "animated-glb",
    title: "Black Triangle Awakening",
    description:
      "Obsidian prism awakening through animated emissive glow and slow axial spin on Use.GPU.",
    sourceLabel: "Showcase catalog",
    author: "at3d-tile",
    license: "cc0",
    playback: { ...DEFAULT_PLAYBACK, orbitLight: true },
    glb: toStrictUint8Array(built.glb),
  };
}

async function buildGalleryScene(): Promise<ExhibitPayload> {
  const built = await buildGlb([makeFacetedPrismMesh()], { name: "GoldenPrismSculpture" });

  const bundle = await createAt3dBundle({
    did: "did:plc:at3dtile",
    sceneRkey: "at3d-gallery",
    name: "AT3D Sculpture Gallery",
    description:
      "app.at3d.scene combining a baked Golden Prism GLB sculpture with all 7 inline AT3D primitive shapes.",
    license: "cc0",
    models: [
      {
        rkey: "golden-prism",
        name: "Golden Prism Sculpture",
        glb: built.glb,
        metadata: built.metadata,
        transform: {
          position: [0, 1.55, 0],
          rotation: [0, Math.PI / 6, 0],
          scale: [1, 1, 1],
        },
        license: "cc0",
      },
    ],
    primitives: [
      {
        name: "Gallery Floor",
        shape: "plane",
        color: "#222936",
        roughness: 0.84,
        metalness: 0.08,
        transform: { position: [0, 0, 0], scale: [10, 1, 10] },
      },
      {
        name: "Center Plinth",
        shape: "box",
        color: "#384354",
        roughness: 0.72,
        metalness: 0.12,
        transform: { position: [0, 0.45, 0], scale: [1.3, 0.9, 1.3] },
      },
      {
        name: "Cobalt Sphere",
        shape: "sphere",
        color: "#3b82f6",
        roughness: 0.24,
        metalness: 0.35,
        transform: { position: [-2.4, 0.65, 0.9], scale: [1.1, 1.1, 1.1] },
      },
      {
        name: "Jade Cylinder",
        shape: "cylinder",
        color: "#10b981",
        roughness: 0.4,
        metalness: 0.25,
        transform: { position: [2.4, 0.65, 0.9], scale: [0.9, 1.3, 0.9] },
      },
      {
        name: "Coral Cone",
        shape: "cone",
        color: "#f97316",
        roughness: 0.38,
        metalness: 0.2,
        transform: { position: [-2.1, 0.75, -1.7], scale: [1.05, 1.5, 1.05] },
      },
      {
        name: "Amber Torus",
        shape: "torus",
        color: "#eab308",
        roughness: 0.22,
        metalness: 0.85,
        transform: {
          position: [0, 0.85, -2.5],
          rotation: [Math.PI / 3, 0.4, 0],
          scale: [1.15, 1.15, 1.15],
        },
      },
      {
        name: "Violet Capsule",
        shape: "capsule",
        color: "#a855f7",
        roughness: 0.32,
        metalness: 0.4,
        transform: {
          position: [2.1, 0.85, -1.7],
          rotation: [0, 0, Math.PI / 10],
          scale: [0.85, 1.3, 0.85],
        },
      },
    ],
    lights: [
      { lightType: "ambient", color: "#a5b8d4", intensity: 0.42 },
      {
        lightType: "directional",
        color: "#fff6e5",
        intensity: 1.65,
        transform: { position: [4, 7, 5] },
      },
      {
        lightType: "point",
        color: "#7dd3fc",
        intensity: 1.1,
        transform: { position: [-3.5, 2.8, 2.2] },
      },
    ],
  });

  const modelUri = Object.keys(bundle.models)[0];
  const modelRec = bundle.models[modelUri];
  const blobLink = "model" in modelRec.data ? modelRec.data.model.ref.$link : undefined;
  const blobBytes = blobLink ? bundle.blobs[blobLink] : built.glb;

  return {
    id: "catalog:at3d-gallery",
    kind: "scene",
    title: bundle.scene.name,
    description: bundle.scene.description ?? "",
    sourceLabel: "Showcase catalog",
    author: "at3d-tile",
    license: "cc0",
    atUri: bundle.sceneUri,
    playback: { ...DEFAULT_PLAYBACK, orbitLight: false },
    scene: bundle.scene,
    models: {
      [modelUri]: {
        uri: modelUri,
        record: modelRec,
        glb: toStrictUint8Array(blobBytes),
      },
    },
  };
}

async function buildTriforceShrineScene(): Promise<ExhibitPayload> {
  const goldMat: CapturedMaterial = {
    name: "ShrineGold",
    baseColorFactor: [1.0, 0.83, 0.24, 1.0],
    metallicFactor: 0.94,
    roughnessFactor: 0.18,
    emissiveFactor: [0.16, 0.11, 0.02],
  };

  const built = await buildGlb(
    [
      makeTrianglePrismMesh({
        name: "TriforcePiece",
        sideLength: 0.95,
        depth: 0.24,
        material: goldMat,
      }),
    ],
    { name: "TriforcePiece" },
  );

  const modelUri = "at://did:plc:at3dtile/app.at3d.model/triforce-piece";
  const h = (Math.sqrt(3) / 2) * 0.95;

  const bundle = await createAt3dBundle({
    did: "did:plc:at3dtile",
    sceneRkey: "triforce-shrine",
    name: "Triforce Shrine Scene",
    description:
      "Multi-instance app.at3d.scene referencing one deduplicated GLB model across three placements.",
    license: "cc0",
    models: [
      {
        rkey: "triforce-piece",
        name: "Triforce Piece",
        glb: built.glb,
        metadata: built.metadata,
        transform: { position: [0, 1.45 + h * 0.55, 0] },
        license: "cc0",
      },
    ],
    primitives: [
      {
        name: "Sanctum Floor",
        shape: "plane",
        color: "#1a202c",
        roughness: 0.88,
        metalness: 0.05,
        transform: { position: [0, 0, 0], scale: [9, 1, 9] },
      },
      {
        name: "Lower Step",
        shape: "cylinder",
        color: "#334155",
        roughness: 0.78,
        metalness: 0.1,
        transform: { position: [0, 0.16, 0], scale: [3.2, 0.32, 3.2] },
      },
      {
        name: "Altar Pedestal",
        shape: "cylinder",
        color: "#475569",
        roughness: 0.68,
        metalness: 0.16,
        transform: { position: [0, 0.48, 0], scale: [1.9, 0.38, 1.9] },
      },
    ],
    lights: [
      { lightType: "ambient", color: "#93a8c6", intensity: 0.4 },
      {
        lightType: "directional",
        color: "#fff2d6",
        intensity: 1.7,
        transform: { position: [3, 6, 4] },
      },
      {
        lightType: "point",
        color: "#facc15",
        intensity: 1.5,
        transform: { position: [0, 2.2, 1.4] },
      },
    ],
  });

  // Add the two lower Triforce instances referencing the same modelRef
  const sceneWithThree = {
    ...bundle.scene,
    objects: [
      ...(bundle.scene.objects ?? []),
      {
        name: "Wisdom Piece",
        modelRef: modelUri,
        transform: { position: [-0.52, 1.45 - h * 0.45, 0] as Vec3 },
        visible: true,
      },
      {
        name: "Courage Piece",
        modelRef: modelUri,
        transform: { position: [0.52, 1.45 - h * 0.45, 0] as Vec3 },
        visible: true,
      },
    ],
  };

  const modelRec = bundle.models[modelUri];
  return {
    id: "catalog:triforce-shrine",
    kind: "scene",
    title: sceneWithThree.name,
    description: sceneWithThree.description ?? "",
    sourceLabel: "Showcase catalog",
    author: "at3d-tile",
    license: "cc0",
    atUri: bundle.sceneUri,
    playback: { ...DEFAULT_PLAYBACK, orbitLight: true },
    scene: sceneWithThree,
    models: {
      [modelUri]: {
        uri: modelUri,
        record: modelRec,
        glb: toStrictUint8Array(built.glb),
      },
    },
  };
}

const cache = new Map<string, Promise<ExhibitPayload>>();

export function loadCatalogPreset(id: string): Effect.Effect<ExhibitPayload, ExhibitLoadError> {
  return Effect.tryPromise({
    try: () => {
      let pending = cache.get(id);
      if (!pending) {
        switch (id) {
          case "triforce-animated":
            pending = buildTriforceAnimated();
            break;
          case "at3d-gallery":
            pending = buildGalleryScene();
            break;
          case "black-triangle-awakening":
            pending = buildBlackTriangleAwakening();
            break;
          case "triforce-shrine":
            pending = buildTriforceShrineScene();
            break;
          case "woodland-shrine":
            pending = import("../shrine/assembly.ts").then(({ makeShrine }) => makeShrine());
            break;
          default:
            return Promise.reject(new Error(`Unknown catalog preset "${id}".`));
        }
        cache.set(id, pending);
      }
      return pending;
    },
    catch: (cause) =>
      new ExhibitLoadError({
        message: `Failed to generate catalog exhibit "${id}".`,
        path: id,
        cause,
      }),
  });
}
