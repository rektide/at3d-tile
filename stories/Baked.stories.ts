import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { Effect } from "effect";
import { loadCatalogPreset } from "../src/domain/catalog.ts";
import type { ExhibitPayload } from "../src/domain/schema.ts";
import { loadStaticExhibit } from "../src/domain/static-import.ts";
import { bakeTile } from "../src/domain/tile-baker.ts";
import { At3dBakedStoryElement, readSnapshot, type BakedSnapshot } from "./baked-preview.ts";
import { BAKED_PRESET_ID, DEFAULT_STUDIO_URL, SHOWCASE_THEME_CSS } from "./fixtures.ts";

interface BakedArgs {
  draft: string;
  tileUrl: string;
  downloadName: string;
  sourceKind: "gallery" | "awakening";
}

async function loadRebakePayload(sourceKind: BakedArgs["sourceKind"]): Promise<ExhibitPayload> {
  if (sourceKind === "awakening") {
    return Effect.runPromise(
      loadStaticExhibit({
        kind: "animated-glb",
        glbUrl: "./scenes/black-tri/awakening.glb",
        title: "Black Triangle Awakening",
        description:
          "Reversible glTF animation transitioning dull black -> glossy obsidian -> glowing gold (KHR_animation_pointer, loop + mirror).",
        sourceLabel: "Static fixture · black-tri/awakening.glb",
      }),
    );
  }
  return Effect.runPromise(loadCatalogPreset(BAKED_PRESET_ID));
}

const meta = {
  title: "Web Tile",
  parameters: { layout: "fullscreen" },
  args: {
    draft: SHOWCASE_THEME_CSS,
    tileUrl: "./baked/example.tile",
    downloadName: "at3d-sculpture-gallery.tile",
    sourceKind: "gallery",
  },
  argTypes: {
    draft: {
      name: "Draft CSS",
      control: "text",
      description:
        "Shadow-DOM CSS overrides baked into /exhibit.json when you choose Rebake. Editing does not reload the open snapshot.",
    },
    tileUrl: { table: { disable: true } },
    downloadName: { table: { disable: true } },
    sourceKind: { table: { disable: true } },
  },
  loaders: [
    async ({ args }) => {
      const [response, payload] = await Promise.all([
        fetch(args.tileUrl),
        loadRebakePayload(args.sourceKind),
      ]);
      if (!response.ok) {
        throw new Error(`Could not open ${args.tileUrl}: HTTP ${response.status}`);
      }
      return {
        snapshot: await readSnapshot(await response.blob()),
        payload,
      };
    },
  ],
  render: ({ draft, downloadName }, { loaded, canvasElement }) => {
    const existing = canvasElement.firstElementChild;
    if (existing instanceof At3dBakedStoryElement && existing.downloadName === downloadName) {
      existing.draft = draft;
      return existing;
    }

    const payload = loaded.payload as ExhibitPayload;
    const snapshot = loaded.snapshot as BakedSnapshot;

    const el = new At3dBakedStoryElement();
    el.snapshot = snapshot;
    el.draft = draft;
    el.downloadName = downloadName;
    el.rebakeHandler = async (draftCss, viewerJS) => {
      const baked = await Effect.runPromise(
        bakeTile(payload, draftCss, viewerJS, DEFAULT_STUDIO_URL),
      );
      return baked.blob;
    };
    return el;
  },
} satisfies Meta<BakedArgs>;

export default meta;
type Story = StoryObj<BakedArgs>;

export const Snapshot: Story = {
  name: "Snapshot (Scene)",
};

export const AnimatedAwakening: Story = {
  name: "Snapshot (Static Awakening GLB)",
  args: {
    tileUrl: "./baked/awakening.tile",
    downloadName: "black-triangle-awakening.tile",
    sourceKind: "awakening",
  },
};
