import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { Effect } from "effect";
import { CATALOG_ENTRIES, loadCatalogPreset } from "../src/domain/catalog.ts";
import type { ExhibitPayload } from "../src/domain/schema.ts";
import { DEFAULT_STUDIO_URL, SHOWCASE_THEME_CSS } from "./fixtures.ts";

type PresetId = (typeof CATALOG_ENTRIES)[number]["id"];

interface At3dExhibitHost extends HTMLElement {
  manifestPath: string;
  payload: ExhibitPayload | null;
  themeCss: string;
  studioUrl: string;
}

interface ExhibitArgs {
  preset: PresetId;
  themeCss: string;
  studioUrl: string;
}

const presetLabels = Object.fromEntries(CATALOG_ENTRIES.map((entry) => [entry.id, entry.title]));

const meta = {
  title: "Exhibit",
  component: "at3d-exhibit",
  parameters: { layout: "fullscreen" },
  args: {
    preset: "triforce-animated",
    themeCss: "",
    studioUrl: DEFAULT_STUDIO_URL,
  },
  argTypes: {
    preset: {
      name: "Showcase preset",
      options: CATALOG_ENTRIES.map((entry) => entry.id),
      control: {
        type: "select",
        labels: presetLabels,
      },
    },
    themeCss: {
      name: "Theme CSS",
      control: "text",
      description: "Shadow-DOM CSS overrides applied live via adoptedStyleSheets.",
    },
    studioUrl: {
      name: "Studio URL",
      control: "text",
      description: "Optional Studio base URL for the exhibit footer link.",
    },
  },
  loaders: [
    async ({ args }) => ({
      payload: await Effect.runPromise(loadCatalogPreset(args.preset)),
    }),
  ],
  render: ({ themeCss, studioUrl }, { loaded, canvasElement }) => {
    const payload = loaded.payload as ExhibitPayload;
    const existing = canvasElement.firstElementChild;
    if (existing instanceof HTMLElement && existing.tagName.toLowerCase() === "at3d-exhibit") {
      const exhibit = existing as At3dExhibitHost;
      exhibit.payload = payload;
      exhibit.themeCss = themeCss;
      exhibit.studioUrl = studioUrl;
      return exhibit;
    }

    const exhibit = document.createElement("at3d-exhibit") as At3dExhibitHost;
    exhibit.style.minHeight = "100vh";
    exhibit.payload = payload;
    exhibit.themeCss = themeCss;
    exhibit.studioUrl = studioUrl;
    return exhibit;
  },
} satisfies Meta<ExhibitArgs>;

export default meta;
type Story = StoryObj<ExhibitArgs>;

export const TriforceAnimated: Story = {
  name: "Triforce Animated",
  args: { preset: "triforce-animated" },
};

export const At3dSculptureGallery: Story = {
  name: "AT3D Sculpture Gallery",
  args: { preset: "at3d-gallery" },
};

export const BlackTriangleAwakening: Story = {
  name: "Black Triangle Awakening",
  args: { preset: "black-triangle-awakening" },
};

export const TriforceShrineScene: Story = {
  name: "Triforce Shrine Scene",
  args: { preset: "triforce-shrine" },
};

export const WoodlandShrine: Story = {
  name: "Woodland Shrine",
  args: { preset: "woodland-shrine" },
};

export const CustomTheme: Story = {
  name: "Custom Theme CSS",
  args: {
    preset: "at3d-gallery",
    themeCss: SHOWCASE_THEME_CSS,
  },
};
