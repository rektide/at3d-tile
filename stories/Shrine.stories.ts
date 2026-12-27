import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { At3dGeneratedModel } from "@use-gpu/at3d";
import { render, unmount, use } from "@use-gpu/live";
import { Scene } from "@use-gpu/scene";
import { useEffect, useMemo } from "storybook/preview-api";
import { createStage } from "./shrine-stage.ts";

export default {
  title: "Woodland Shrine",
  parameters: { layout: "fullscreen", controls: { disable: true } },
} satisfies Meta;

export const Construction: StoryObj = {
  name: "Build piece by piece",
  render() {
    const { stage, restart, assemble, fail, viewport } = useMemo(createStage, []);
    useEffect(() => {
      // Only a restart supplies a fresh factory, cancelling the previous iterator.
      const tree = () =>
        viewport(
          use(Scene, {
            children: use(At3dGeneratedModel, {
              source: (signal: AbortSignal) => assemble(signal),
              onError: fail,
            }),
          }),
        );
      let fiber = render(tree());
      restart.onclick = () => {
        fiber = render(tree(), fiber);
      };
      return () => {
        restart.onclick = null;
        unmount(fiber);
      };
    }, [stage]);
    return stage;
  },
};
