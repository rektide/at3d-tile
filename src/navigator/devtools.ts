import { Effect, Layer } from "effect";
import { MessageLog } from "effect/ui";

// Keep a short, unfiltered replay window even if the inspector hides noisy messages.
const size = 300;
// Vite's versioned import and an unversioned console import share this module's HMR data.
const session: { log?: MessageLog.Memory } = import.meta.hot?.data ?? {};

async function loadInspector() {
  const { DevTools } = await import("@effect/ui-devtools");
  const capture = Layer.effect(
    MessageLog.MessageLog,
    Effect.gen(function* () {
      const log = MessageLog.makeMemory({ size });
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          if (session.log === log) delete session.log;
        }),
      );
      session.log = log;
      return log;
    }),
  );
  return MessageLog.fanout([
    DevTools.layer({ size, fields: ["source", "state", "speed", "id"], webMcp: false }),
    capture,
  ]);
}

export const navigatorDevTools =
  import.meta.env.DEV &&
  typeof location !== "undefined" &&
  new URLSearchParams(location.search).has("devtools")
    ? Layer.unwrap(Effect.promise(loadInspector))
    : Layer.empty;

/** Run from the Vite console. Replay update only; never reconnect a device or rerun a Command. */
export async function replayNavigator() {
  if (!import.meta.env.DEV || !session.log)
    throw new Error("Open ?navigator&devtools in pnpm dev first.");
  const entries = session.log.entries();
  const [{ Story }, { NavigatorLab }] = await Promise.all([
    import("effect/ui/testing"),
    import("./lab.ts"),
  ]);
  return Story.fromLog(NavigatorLab, entries);
}
