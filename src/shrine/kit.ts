import { Schema } from "effect";

export const SHRINE = "woodland-shrine";
export const ShrineView = Schema.Literals([
  "woodland",
  "shrine",
  "exploded",
  "platform",
  "slab",
  "corner",
  "edge",
  "stairs",
  "plinth",
  "sword",
]);
export type ShrineView = typeof ShrineView.Type;
export const views: Record<ShrineView, string> = {
  woodland: "In the woods",
  shrine: "Stone & sword",
  exploded: "Exploded assembly",
  platform: "Fitted platform",
  slab: "Slab",
  corner: "Corner piece",
  edge: "Edge piece",
  stairs: "Stairs",
  plinth: "Carved plinth",
  sword: "Sword",
};

export const ShrineKit = Schema.Struct({
  view: ShrineView,
  width: Schema.Finite,
  depth: Schema.Finite,
  steps: Schema.Int,
  rim: Schema.Finite,
  height: Schema.Finite,
});
export type ShrineKit = typeof ShrineKit.Type;
export const defaults: ShrineKit = {
  view: "woodland",
  width: 4,
  depth: 3.2,
  steps: 4,
  rim: 0.085,
  height: 0.94,
};

export const dimensions = {
  width: { label: "Width", min: 3.4, max: 4.8, step: 0.1 },
  depth: { label: "Depth", min: 2.8, max: 3.8, step: 0.1 },
  steps: { label: "Steps", min: 3, max: 6, step: 1 },
  rim: { label: "Lip height", min: 0.03, max: 0.16, step: 0.005 },
  height: { label: "Stand", min: 0.8, max: 1.12, step: 0.01 },
} as const;

export function readKit(params: URLSearchParams): ShrineKit {
  const view = params.get("part");
  const kit = { ...defaults };
  if (Schema.is(ShrineView)(view)) kit.view = view;
  for (const key of Object.keys(dimensions) as Array<keyof typeof dimensions>) {
    const value = Number(params.get(key));
    const { min, max } = dimensions[key];
    if (value >= min && value <= max && (key !== "steps" || Number.isInteger(value))) {
      kit[key] = value;
    }
  }
  return kit;
}
