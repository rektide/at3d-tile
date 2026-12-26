import { Effect, Queue, Schema, Stream } from "effect";
import { Mount } from "effect/ui";
import { ZERO, type NavigatorStatus } from "./types.ts";

export const CameraSettings = Schema.Struct({
  speed: Schema.Finite,
  locked: Schema.Boolean,
  home: Schema.Finite,
});

// Only discrete controls and status belong in the app model. Deliver velocity directly to the
// exhibit: rerendering an Effect UI tree for every USB report would also flood the message log.
export const CameraLink = Mount.makeStream(
  "SpaceNavigatorCamera",
  { args: CameraSettings },
  (host: HTMLElement, initial, changes) =>
    Stream.callback<NavigatorStatus | "reset" | "lock">((queue) =>
      Effect.gen(function* () {
        const puck = host.querySelector("space-navigator")!;
        const exhibit = host.querySelector("at3d-exhibit")!;
        const signal = yield* Effect.abortSignal;
        const keys = new Set<string>();
        let settings = initial;
        let focused = document.hasFocus();
        let buttons = 0;

        const drive = (reset = false) => {
          const live = !settings.locked && focused && !document.hidden;
          const axes = live ? puck.moment.axes : ZERO;
          // The looping demo sustains several axes at once. Keep the sculpture in frame.
          const speed = settings.speed * (puck.source === "demo" ? 0.2 : 1);
          exhibit.dispatchEvent(
            new CustomEvent("navigator-camera", { detail: { axes, speed, reset } }),
          );
        };

        const onStatus = () => {
          keys.clear();
          Queue.offerUnsafe(queue, puck.status);
        };
        onStatus();
        puck.addEventListener("navigator-status", onStatus, { signal });
        puck.addEventListener(
          "moment",
          () => {
            const current = puck.moment.buttons;
            const down = current & ~buttons;
            buttons = current;
            if (focused && down & 1) Queue.offerUnsafe(queue, "reset");
            if (focused && down & 2) Queue.offerUnsafe(queue, "lock");
            drive();
          },
          { signal },
        );
        // The canvas may have mounted after the first (and only) report of a held input.
        exhibit.addEventListener("exhibitloaded", () => drive(), { signal });
        window.addEventListener(
          "blur",
          () => {
            focused = false;
            keys.clear();
            if (puck.source === "manual") puck.setMoment(ZERO);
            drive();
          },
          { signal },
        );
        window.addEventListener(
          "focus",
          () => {
            focused = true;
            drive();
          },
          { signal },
        );

        const keyboard = (event: KeyboardEvent) => {
          if (puck.source !== "manual" || !focused) return;
          if (!/^Key[ADWSEQIKUOJL]$/.test(event.code)) return;
          const key = event.code.slice(3);
          if (event.type === "keydown") {
            if (event.metaKey || event.ctrlKey || event.altKey || event.isComposing) return;
            const target = event.composedPath()[0];
            if (
              target instanceof HTMLElement &&
              (target.isContentEditable || target.matches("input:not([type=range]), textarea"))
            )
              return;
            // Don't let a still-focused source picker interpret flight keys as typeahead.
            event.preventDefault();
            if (event.repeat) return;
            keys.add(key);
          } else if (!keys.delete(key)) return;
          const axis = ([minus, plus]: string) =>
            (Number(keys.has(plus)) - Number(keys.has(minus))) * 0.48;
          puck.setMoment([axis("AD"), axis("WS"), axis("EQ"), axis("IK"), axis("UO"), axis("JL")]);
        };
        window.addEventListener("keydown", keyboard, { signal });
        window.addEventListener("keyup", keyboard, { signal });
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            focused = false;
            drive();
          }),
        );
        yield* Stream.runForEach(changes, (next) =>
          Effect.sync(() => {
            const reset = settings.home !== next.home;
            settings = next;
            drive(reset);
          }),
        ).pipe(Effect.forkScoped);
      }),
    ),
);
