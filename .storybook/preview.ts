import type { Preview } from "@storybook/web-components-vite";
import "../src/studio-entry.ts";

const preview: Preview = {
  parameters: {
    controls: {
      expanded: true,
    },
  },
};

export default preview;
