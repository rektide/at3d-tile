import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { Effect } from "effect";
import { BrowserCase } from "effect/ui/html/testing";
import { Case } from "effect/ui/testing";
import { useEffect, useMemo } from "storybook/preview-api";
import { navigatorDevTools } from "../src/navigator/devtools.ts";
import { defineSpaceNavigator } from "../src/navigator/element.ts";
import { NavigatorLab } from "../src/navigator/lab.ts";

defineSpaceNavigator();

const locked = {
  props: { source: "demo", headless: false, preset: "observatory" },
  messages: [{ _tag: "ToggleLock" }],
} satisfies Case.Input<typeof NavigatorLab>;
const cases = Case.make(NavigatorLab, { locked });

const meta = {
  title: "Space Navigator/Lab",
  parameters: { layout: "fullscreen", controls: { disable: true } },
} satisfies Meta;

export default meta;

export const Camera: StoryObj = {
  name: "Camera lab · start locked",
  render() {
    const container = useMemo(() => document.createElement("div"), []);
    useEffect(() => {
      // Storybook's teardown interrupts the scope, including the device and inspector.
      const mounted = BrowserCase.mount(cases.locked, container).pipe(
        Effect.andThen(Effect.never),
        Effect.scoped,
        Effect.provide(navigatorDevTools),
      );
      return Effect.runCallback(mounted);
    }, [container]);
    return container;
  },
};
