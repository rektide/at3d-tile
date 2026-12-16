import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, waitFor } from "storybook/test";
import {
  installMockAtProtoFetch,
  MOCK_ATPROTO_HANDLE,
  MOCK_MODEL_URI,
  MOCK_SCENE_URI,
  SHOWCASE_THEME_CSS,
} from "./fixtures.ts";

function renderStudioFixture(): HTMLElement {
  const wrapper = document.createElement("div");

  const banner = document.createElement("aside");
  banner.style.cssText =
    "font: 13px/1.4 ui-sans-serif, system-ui, sans-serif; padding: 8px 16px; background: #0c131d; color: #93a6be; border-bottom: 1px solid #273549;";
  banner.textContent =
    "Storybook fixture · ATProto PDS responses are simulated where enabled; baked .tile downloads are real DASL Web Tiles.";

  const studio = document.createElement("at3d-studio");
  wrapper.append(banner, studio);
  return wrapper;
}

function findButton(root: ParentNode, pattern: RegExp): HTMLButtonElement {
  const button = Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find((el) =>
    pattern.test(el.textContent?.trim() ?? ""),
  );
  if (!button) {
    throw new Error(`Expected button matching ${String(pattern)}.`);
  }
  return button;
}

const meta = {
  title: "Studio",
  render: () => renderStudioFixture(),
  parameters: { layout: "fullscreen" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  name: "Default studio",
};

export const MockedAtProtoPds: Story = {
  name: "Mocked ATProto PDS browse",
  beforeEach: () => installMockAtProtoFetch(),
  play: async ({ canvasElement }) => {
    const studio = canvasElement.querySelector("at3d-studio");
    if (!studio) throw new Error("Expected <at3d-studio> element.");

    await waitFor(async () => {
      const title = studio.querySelector("at3d-exhibit")?.shadowRoot?.querySelector("h2.title");
      await expect(title?.textContent?.trim()).toBe("Triforce Animated");
    });

    findButton(studio, /^ATProto PDS$/).click();

    await waitFor(async () => {
      await expect(studio.querySelector("#at-actor")).not.toBeNull();
    });

    const actorInput = studio.querySelector<HTMLInputElement>("#at-actor")!;
    actorInput.value = MOCK_ATPROTO_HANDLE;
    actorInput.dispatchEvent(new Event("input", { bubbles: true }));
    actorInput.form!.requestSubmit();

    await waitFor(async () => {
      const uris = Array.from(studio.querySelectorAll<HTMLElement>(".record-item code")).map((el) =>
        el.textContent?.trim(),
      );
      await expect(uris).toContain(MOCK_SCENE_URI);
      await expect(uris).toContain(MOCK_MODEL_URI);
    });

    const sceneCard = Array.from(studio.querySelectorAll<HTMLElement>(".record-item")).find((el) =>
      el.textContent?.includes(MOCK_SCENE_URI),
    );
    if (!sceneCard) throw new Error("Expected mocked scene record item.");
    findButton(sceneCard, /Load into exhibit/).click();

    await waitFor(async () => {
      const title = studio.querySelector("at3d-exhibit")?.shadowRoot?.querySelector("h2.title");
      await expect(title?.textContent?.trim()).toBe("Alice's Sunlit Gallery");
    });

    const status = studio.querySelector('[role="status"]');
    await expect(status?.textContent ?? "").toContain(MOCK_SCENE_URI);
  },
};

export const PreviewPresetsManifestAndTheme: Story = {
  name: "Preview presets, manifest & Theme CSS",
  play: async ({ canvasElement }) => {
    const studio = canvasElement.querySelector("at3d-studio");
    if (!studio) throw new Error("Expected <at3d-studio> element.");
    await expect(studio.shadowRoot).toBeNull();

    await waitFor(async () => {
      const title = studio.querySelector("at3d-exhibit")?.shadowRoot?.querySelector("h2.title");
      await expect(title?.textContent?.trim()).toBe("Triforce Animated");
    });

    findButton(studio, /AT3D Sculpture Gallery/).click();

    await waitFor(async () => {
      const title = studio.querySelector("at3d-exhibit")?.shadowRoot?.querySelector("h2.title");
      await expect(title?.textContent?.trim()).toBe("AT3D Sculpture Gallery");
    });

    findButton(studio, /Theme CSS/).click();

    await waitFor(async () => {
      await expect(studio.querySelector("#theme-css")).not.toBeNull();
    });

    const themeEditor = studio.querySelector<HTMLTextAreaElement>("#theme-css")!;
    themeEditor.value = SHOWCASE_THEME_CSS;
    themeEditor.dispatchEvent(new Event("input", { bubbles: true }));

    await waitFor(async () => {
      const exhibit = studio.querySelector("at3d-exhibit");
      await expect(exhibit).not.toBeNull();
      await expect(getComputedStyle(exhibit!).getPropertyValue("--tile-accent").trim()).toBe(
        "#38bdf8",
      );
    });

    const preview = studio.querySelector<HTMLElement>("section.preview-frame")!;
    const presetGroup = studio.querySelector<HTMLElement>(".preset-group")!;
    for (const [label, maxWidth] of [
      ["Card", "420px"],
      ["Full", "100%"],
      ["Compact", "720px"],
    ] as const) {
      const button = findButton(presetGroup, new RegExp(`^${label}$`));
      button.click();
      await waitFor(async () => {
        await expect(button.getAttribute("aria-pressed")).toBe("true");
        await expect(preview.style.maxWidth).toBe(maxWidth);
      });
    }

    const manifest = studio.querySelector<HTMLDetailsElement>("details.manifest-card")!;
    await expect(manifest.open).toBe(false);
    manifest.querySelector<HTMLElement>("summary")!.click();
    await waitFor(async () => {
      await expect(manifest.open).toBe(true);
    });

    const paths = Array.from(manifest.querySelectorAll<HTMLElement>(".manifest-list code")).map(
      (el) => el.textContent?.trim(),
    );
    await expect(paths).toContain("/exhibit.json");
    await expect(paths).toContain("/scene.json");
    await expect(paths).toContain("/blobs/golden-prism.glb");
  },
};

export const StaticManifestImport: Story = {
  name: "Static manifest URL import",
  play: async ({ canvasElement }) => {
    const studio = canvasElement.querySelector("at3d-studio");
    if (!studio) throw new Error("Expected <at3d-studio> element.");

    await waitFor(async () => {
      const title = studio.querySelector("at3d-exhibit")?.shadowRoot?.querySelector("h2.title");
      await expect(title?.textContent?.trim()).toBe("Triforce Animated");
    });

    findButton(studio, /URL & Local files/).click();

    await waitFor(async () => {
      await expect(studio.querySelector("#remote-url")).not.toBeNull();
    });

    const urlInput = studio.querySelector<HTMLInputElement>("#remote-url")!;
    urlInput.value = "./scenes/tri/manifest.json";
    urlInput.dispatchEvent(new Event("input", { bubbles: true }));
    urlInput.form!.requestSubmit();

    await waitFor(async () => {
      const title = studio.querySelector("at3d-exhibit")?.shadowRoot?.querySelector("h2.title");
      await expect(title?.textContent?.trim()).toBe("Triforce");
    });

    const manifest = studio.querySelector<HTMLDetailsElement>("details.manifest-card")!;
    manifest.querySelector<HTMLElement>("summary")!.click();
    await waitFor(async () => {
      const paths = Array.from(manifest.querySelectorAll<HTMLElement>(".manifest-list code")).map(
        (el) => el.textContent?.trim(),
      );
      await expect(paths).toContain("/scene.json");
      await expect(paths).toContain("/models/triforce-piece.json");
      await expect(paths).toContain("/blobs/triforce-piece.glb");
    });
  },
};
