import { Effect, Layer } from "effect";
import "./components/studio.css";
import { defineAt3dExhibit } from "./components/at3d-exhibit.ts";
import { defineAt3dStudio } from "./components/at3d-studio.ts";

const main = Layer.merge(
  customElements.get("at3d-exhibit") ? Layer.empty : defineAt3dExhibit,
  customElements.get("at3d-studio") ? Layer.empty : defineAt3dStudio,
);

Effect.runFork(Layer.launch(main));
