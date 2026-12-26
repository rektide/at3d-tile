import { Effect, Schema } from "effect";
import { Story } from "effect/ui/testing";
import { expect, it, vi } from "vitest";
import { DEFAULT_PLAYBACK } from "../src/domain/schema.ts";
import { NavigatorLab } from "../src/navigator/lab.ts";

// A Story never renders. Leave the WebGPU entry and its browser-only imports to Storybook.
vi.mock("../src/components/at3d-exhibit.ts", () => ({ At3dExhibitElement: vi.fn() }));

it("encodes local loads as inspector metadata while keeping the original GLB in the model", () => {
  const glb = new Uint8Array(128 * 1024);
  const payload = {
    id: "local",
    title: "Probe",
    kind: "animated-glb" as const,
    description: "",
    sourceLabel: "Local",
    playback: DEFAULT_PLAYBACK,
    glb,
  };
  const encode = Schema.encodeSync(Schema.toCodecJson(NavigatorLab.message));
  const files = [new File([glb], "probe.glb")];
  expect(encode({ _tag: "ImportFiles", files })).toEqual({
    _tag: "ImportFiles",
    files: [{ name: "probe.glb", size: glb.byteLength }],
  });
  const loaded = { _tag: "Loaded", payload, id: "local" } as const;
  const summary = {
    id: "local",
    title: "Probe",
    kind: "animated-glb",
    modelCount: 0,
    glbBytes: glb.byteLength,
  };
  expect(encode(loaded)).toEqual({ _tag: "Loaded", payload: summary, id: "local" });
  const story = Story.start(NavigatorLab, {
    source: "demo",
    headless: false,
    preset: "observatory",
  });
  story.given(story.model).send(loaded).send({ _tag: "ToggleScope" });
  expect(story.model.payload?.glb).toBe(glb);
  expect(Schema.encodeSync(Schema.toCodecJson(NavigatorLab.model))(story.model)).toMatchObject({
    payload: summary,
    headless: true,
  });
});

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
