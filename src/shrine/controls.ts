import type { Html } from "effect/ui/html";
import { defaults, dimensions, type ShrineKit, type ShrineView } from "./kit.ts";

type Dimension = keyof typeof dimensions;
const fields: Partial<Record<ShrineView, Dimension[]>> = {
  platform: ["width", "depth", "steps", "rim"],
  slab: ["width", "depth"],
  edge: ["width", "rim"],
  corner: ["rim"],
  stairs: ["steps"],
  plinth: ["height"],
};

export function kitControls<M>(h: Html.H<M>, kit: ShrineKit, configure: (kit: ShrineKit) => M) {
  const keys = fields[kit.view] ?? (Object.keys(dimensions) as Dimension[]);
  return h.div
    .class("kit-controls")
    .attr("role", "group")
    .attr("aria-label", "Stone dimensions")
    .children(
      ...keys.map((key) => {
        const { label, min, max, step } = dimensions[key];
        const value = kit[key];
        const display =
          key === "steps"
            ? String(value)
            : key === "rim"
              ? `${Math.round(value * 1000)} mm`
              : `${value.toFixed(key === "height" ? 2 : 1)} m`;
        return h.label.children(
          h.span(label),
          h.span(display),
          h.input
            .attrs({
              type: "range",
              "aria-label": label,
              "aria-valuetext": display,
              min: String(min),
              max: String(max),
              step: String(step),
            })
            .value(String(value))
            .on("change", ({ value }) => configure({ ...kit, [key]: Number(value) })),
        );
      }),
      h.button.on("click", configure({ ...defaults, view: kit.view })).children("Defaults"),
    );
}
