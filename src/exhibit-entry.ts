import { Effect, Layer } from "effect";
import { defineAt3dExhibit } from "./components/at3d-exhibit.ts";

if (!customElements.get("at3d-exhibit")) {
  Effect.runFork(Layer.launch(defineAt3dExhibit));
}
