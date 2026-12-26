import type { Meta, StoryObj } from "@storybook/web-components-vite";
import { expect, waitFor } from "storybook/test";
import { defineSpaceNavigator } from "../src/navigator/element.ts";
import {
  ZERO,
  type Axes,
  type NavigatorMoment,
  type NavigatorStatus,
} from "../src/navigator/types.ts";
import "./navigator.css";

defineSpaceNavigator();

interface Inputs {
  headless: boolean;
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  buttons: number;
}

const axis = { control: { type: "range", min: -1, max: 1, step: 0.05 } } as const;
const neutral = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, buttons: 0 };
const axesOf = ({ x, y, z, rx, ry, rz }: Inputs): Axes => [x, y, z, rx, ry, rz];

function manualStage(id: string) {
  const stage = document.createElement("section");
  stage.className = "navigator-story";
  stage.dataset.story = id;
  const signal = document.createElement("space-navigator");
  signal.source = "manual";

  const toolbar = document.createElement("div");
  const mode = document.createElement("strong");
  toolbar.append(mode);
  const readout = document.createElement("pre");
  readout.setAttribute("aria-label", "Last moment event");
  const status = document.createElement("small");
  signal.addEventListener("navigator-status", (event) => {
    const { state, message } = (event as CustomEvent<NavigatorStatus>).detail;
    status.textContent = `${state} · ${message}`;
  });
  // Read the actual bubbling event outside the component, including in headless mode.
  stage.addEventListener("moment", (event) => {
    const { detail } = event as CustomEvent<NavigatorMoment>;
    readout.textContent = JSON.stringify(detail, null, signal.headless ? 2 : 0);
  });

  let inputs: Inputs;
  const apply = () => signal.setMoment(axesOf(inputs), inputs.buttons);
  const button = (text: string, send: () => void) => {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = text;
    element.onclick = send;
    toolbar.append(element);
  };
  button("Apply controls", apply);
  button("Reverse", () => {
    const { x, y, z, rx, ry, rz, buttons } = inputs;
    signal.setMoment([-x, -y, -z, -rx, -ry, -rz], buttons);
  });
  button("Center", () => signal.setMoment(ZERO));
  stage.append(toolbar, signal, status, readout);
  return Object.assign(stage, {
    drive(args: Inputs) {
      inputs = args;
      mode.textContent = args.headless ? "Headless · event receiver" : "Headed · manual input";
      signal.headless = args.headless;
      // Storybook attaches the returned node synchronously. Allow the element to connect first.
      queueMicrotask(() => {
        if (signal.isConnected) apply();
      });
    },
  });
}

const meta = {
  title: "Space Navigator/Instrument",
  parameters: { layout: "fullscreen" },
  args: { ...neutral, headless: false },
  argTypes: {
    x: axis,
    y: axis,
    z: axis,
    rx: axis,
    ry: axis,
    rz: axis,
    buttons: { control: { type: "range", min: 0, max: 3, step: 1 }, description: "Button bitmask" },
    headless: { control: "boolean", description: "Remove the instrument; keep emitting moments." },
  },
  render(args, { id, canvasElement }) {
    // A control change must move the same stick: preserve dwell and ghost history.
    const current = canvasElement.firstElementChild as ReturnType<typeof manualStage> | null;
    const stage = current?.dataset.story === id ? current : manualStage(id);
    stage.drive(args);
    return stage;
  },
} satisfies Meta<Inputs>;

export default meta;
type Story = StoryObj<Inputs>;

export const Demo: Story = {
  name: "Demo · motion and dwell",
  parameters: { controls: { disable: true } },
  render() {
    const signal = document.createElement("space-navigator");
    signal.source = "demo";
    return signal;
  },
};

export const HeldOffset: Story = {
  args: { x: 0.75, y: -0.5, z: 0.25, rx: -0.25, ry: 0.5, rz: -0.75, buttons: 1 },
};

export const Neutral: Story = {};

export const Headless: Story = {
  args: { headless: true, y: -0.5, rz: 0.75, buttons: 2 },
  play: async ({ args, canvasElement }) => {
    await waitFor(async () => {
      const text = canvasElement.querySelector("pre")?.textContent;
      await expect(text && JSON.parse(text)).toMatchObject({
        axes: axesOf(args),
        buttons: args.buttons,
        source: "manual",
      });
    });
  },
};
