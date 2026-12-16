import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { Effect } from "effect";
import { loadCatalogPreset } from "../src/domain/catalog.ts";
import type { ExhibitPayload } from "../src/domain/schema.ts";
import { bakeTile } from "../src/domain/tile-baker.ts";
import { At3dBakedStoryElement, readSnapshot, type BakedSnapshot } from "./baked-preview.ts";
import { BAKED_PRESET_ID, DEFAULT_STUDIO_URL, SHOWCASE_THEME_CSS } from "./fixtures.ts";

interface BakedArgs {
  draft: string;
}

const meta = {
  title: "Web Tile",
  parameters: { layout: "fullscreen" },
  args: { draft: SHOWCASE_THEME_CSS },
  argTypes: {
    draft: {
      name: "Draft CSS",
      control: "text",
      description:
        "Shadow-DOM CSS overrides baked into /exhibit.json when you choose Rebake. Editing does not reload the open snapshot.",
    },
  },
  loaders: [
    async () => {
      const [response, payload] = await Promise.all([
        fetch("./baked/example.tile"),
        Effect.runPromise(loadCatalogPreset(BAKED_PRESET_ID)),
      ]);
      if (!response.ok) {
        throw new Error(`Could not open the example tile: HTTP ${response.status}`);
      }
      return {
        snapshot: await readSnapshot(await response.blob()),
        payload,
      };
    },
  ],
  render: ({ draft }, { loaded, canvasElement }) => {
    const existing = canvasElement.firstElementChild;
    if (existing instanceof At3dBakedStoryElement) {
      existing.draft = draft;
      return existing;
    }

    const payload = loaded.payload as ExhibitPayload;
    const snapshot = loaded.snapshot as BakedSnapshot;

    const el = new At3dBakedStoryElement();
    el.snapshot = snapshot;
    el.draft = draft;
    el.downloadName = "at3d-sculpture-gallery.tile";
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

export const Snapshot: StoryObj<typeof meta> = {};
