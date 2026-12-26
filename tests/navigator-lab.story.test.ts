import { Effect } from "effect";
import { Story } from "effect/ui/testing";
import { expect, it, vi } from "vitest";
import { NavigatorLab } from "../src/navigator/lab.ts";

// A Story never renders. Leave the WebGPU entry and its browser-only imports to Storybook.
vi.mock("../src/components/at3d-exhibit.ts", () => ({ At3dExhibitElement: vi.fn() }));

it("can hide the instrument, switch inputs and home while keeping the locked camera gain", () => {
  Effect.gen(function* () {
    const story = yield* Story.make(NavigatorLab, {
      source: "demo",
      headless: false,
      preset: "observatory",
    });
    // Start after setup: don't execute or synthesize a scene load in this model-only story.
    story
      .given(story.model)
      .send({ _tag: "SetSpeed", speed: 1.7 })
      .send({ _tag: "ToggleLock" })
      .send({ _tag: "ToggleScope" })
      .send({ _tag: "SetSource", source: "manual" })
      .send({ _tag: "Home" });
    expect(story.model).toMatchObject({
      headless: true,
      source: "manual",
      camera: { speed: 1.7, locked: true, home: 1 },
    });
    story.send({ _tag: "ToggleScope" }).expectNone();
    expect(story.model.headless).toBe(false);
    expect(story.model.camera).toEqual({ speed: 1.7, locked: true, home: 1 });
  }).pipe(Effect.scoped, Effect.runSync);
});
