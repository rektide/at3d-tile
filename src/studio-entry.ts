import { Effect, Layer } from "effect";
import { BrowserHost } from "effect/ui/html";
import { defineAt3dExhibit } from "./components/at3d-exhibit.ts";

const params = new URLSearchParams(location.search);
const exhibit = customElements.get("at3d-exhibit") ? Layer.empty : defineAt3dExhibit;

if (params.has("navigator")) {
  const [{ NavigatorLab, labProps }, { defineSpaceNavigator }] = await Promise.all([
    import("./navigator/lab.ts"),
    import("./navigator/element.ts"),
  ]);
  defineSpaceNavigator();
  document.title = "SpaceNavigator · AT3D";
  const container = document.createElement("div");
  document.querySelector("at3d-studio")!.replaceWith(container);
  const lab = BrowserHost.mount(NavigatorLab, labProps(params), container, { head: false });
  const tools =
    import.meta.env.DEV && params.has("devtools")
      ? (await import("./navigator/devtools.ts")).navigatorDevTools
      : Layer.empty;
  Effect.runFork(Layer.launch(lab.pipe(Layer.provide(tools), Layer.provide(exhibit))));
} else {
  const [{ defineAt3dStudio }] = await Promise.all([
    import("./components/at3d-studio.ts"),
    import("./components/studio.css"),
  ]);
  const studio = customElements.get("at3d-studio") ? Layer.empty : defineAt3dStudio;
  Effect.runFork(Layer.launch(Layer.merge(exhibit, studio)));
}
