import { LOOPBACK_HOSTS, NAVIGATOR_EVENTS, type NavigatorFrame } from "./input-protocol.ts";
import { ZERO, type Axes, type NavigatorStatus } from "./types.ts";

type Input = "linux" | "gamepad";
type Report = (status: NavigatorStatus) => void;
type Moment = (axes: Axes, buttons: number, source: string) => void;

function validAxes(axes: readonly number[]): axes is Axes {
  return (
    Array.isArray(axes) &&
    axes.length === 6 &&
    axes.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)
  );
}

// Firefox prefixes IDs with vendor-product; Chromium appends the pair.
// Only use an unmapped six-axis device: standard gamepads reorder the axes.
function isNavigator(pad: Gamepad | null): pad is Gamepad {
  return Boolean(
    pad?.connected &&
    pad.mapping === "" &&
    /(?:^046d-c626(?:-|$)|\(Vendor: 046d Product: c626\)$)/i.test(pad.id) &&
    validAxes(pad.axes) &&
    pad.buttons.length === 2,
  );
}

function watchGamepad(moment: Moment, report: Report) {
  if (typeof window === "undefined" || !navigator.getGamepads) {
    report({ state: "error", message: "Gamepad API unavailable · use HTTPS or localhost" });
    return () => {};
  }

  let frame: number | undefined;
  function read() {
    frame = undefined;
    let pad: Gamepad | undefined;
    try {
      pad = navigator.getGamepads().find(isNavigator);
    } catch {
      report({ state: "error", message: "Browser blocked Gamepad access" });
      return;
    }
    if (!pad) {
      report({
        state: "waiting",
        message: "Press a SpaceNavigator button to enable Gamepad input",
      });
      return;
    }
    frame = requestAnimationFrame(read);
    const [x, y, z, rx, ry, rz] = pad.axes;
    const buttons = (pad.buttons[0].pressed ? 1 : 0) | (pad.buttons[1].pressed ? 2 : 0);
    report({ state: "connected", message: "SpaceNavigator · Gamepad" });
    moment([x, y, z, rx, ry, rz], buttons, "gamepad");
  }

  function refresh() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    read();
  }
  window.addEventListener("gamepadconnected", refresh);
  window.addEventListener("gamepaddisconnected", refresh);
  read();
  return () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    window.removeEventListener("gamepadconnected", refresh);
    window.removeEventListener("gamepaddisconnected", refresh);
  };
}

function parseFrame(data: string): NavigatorFrame | undefined {
  let frame: NavigatorFrame;
  try {
    frame = JSON.parse(data);
  } catch {
    return;
  }
  if (
    frame &&
    ["connected", "waiting", "error"].includes(frame.state) &&
    typeof frame.message === "string" &&
    validAxes(frame.axes) &&
    Number.isInteger(frame.buttons) &&
    frame.buttons >= 0 &&
    frame.buttons <= 3
  ) {
    return frame;
  }
}

/** Absolute deflections, in native X/Y/Z/RX/RY/RZ order. Hold until changed. */
export function openNavigatorInput(
  source: "auto" | Input,
  onMoment: Moment,
  onStatus: Report,
): () => void {
  let status: NavigatorStatus | undefined;
  let active: string | undefined;
  let axes = ZERO;
  let buttons = 0;
  let stream: EventSource | undefined;
  let stopGamepad: (() => void) | undefined;

  function release() {
    const previous = active;
    active = undefined;
    if (previous) onMoment(ZERO, 0, previous);
  }
  function report({ state, message }: NavigatorStatus) {
    if (state !== "connected") release();
    if (status?.state === state && status.message === message) return;
    status = { state, message };
    onStatus(status);
  }
  const moment: Moment = (next, mask, input) => {
    if (active !== input) release();
    else if (buttons === mask && axes.every((v, i) => v === next[i])) return;
    active = input;
    axes = next;
    buttons = mask;
    onMoment(axes, buttons, input);
  };

  function linuxUnavailable(reason: NavigatorStatus) {
    if (source === "linux") report(reason);
    else if (!stopGamepad) {
      release();
      stopGamepad = watchGamepad(moment, (pad) => {
        report(
          pad.state === "connected"
            ? pad
            : { ...reason, message: `${reason.message} · ${pad.message}` },
        );
      });
    }
  }

  if (
    source !== "gamepad" &&
    import.meta.env.DEV &&
    typeof location !== "undefined" &&
    LOOPBACK_HOSTS.includes(location.hostname) &&
    typeof EventSource !== "undefined"
  ) {
    report({ state: "connecting", message: "Connecting to Linux SpaceNavigator" });
    stream = new EventSource(NAVIGATOR_EVENTS);
    stream.onmessage = ({ data }) => {
      const frame = parseFrame(data);
      if (!frame || frame.state !== "connected") {
        linuxUnavailable(frame ?? { state: "error", message: "Invalid SpaceNavigator data" });
        return;
      }
      stopGamepad?.();
      stopGamepad = undefined;
      report(frame);
      moment(frame.axes, frame.buttons, "linux");
    };
    // EventSource retries a dropped connection. Release immediately, and
    // in auto mode use Gamepad until a new Linux snapshot arrives.
    stream.onerror = () => {
      linuxUnavailable({ state: "error", message: "Linux SpaceNavigator stream unavailable" });
    };
  } else if (source === "linux") {
    report({ state: "error", message: "Linux input requires pnpm dev on localhost" });
  } else {
    stopGamepad = watchGamepad(moment, report);
  }

  return () => {
    if (stream) {
      stream.onmessage = stream.onerror = null;
      stream.close();
      stream = undefined;
    }
    stopGamepad?.();
    release();
  };
}
