import type { IncomingMessage } from "node:http";
import { endianness } from "node:os";
import { afterEach, expect, it, vi } from "vitest";
import { decodeJoystick } from "../scripts/navigator-linux.ts";
import { isLocalRequest } from "../scripts/navigator.ts";
import { openNavigatorInput } from "../src/navigator/input.ts";
import { ZERO } from "../src/navigator/types.ts";

function event(type: number, index: number, value: number) {
  const bytes = Buffer.alloc(8);
  new DataView(bytes.buffer, bytes.byteOffset).setInt16(4, value, endianness() === "LE");
  bytes[6] = type;
  bytes[7] = index;
  return bytes;
}

it("reads joydev init and subsequent absolute changes without losing held axes or short taps", () => {
  const initial = Buffer.concat([
    event(0x81, 0, 0),
    event(0x81, 1, 1),
    ...[32767, -32767, 100, -200, 300, -400].map((value, index) => event(0x82, index, value)),
  ]);
  const [first] = decodeJoystick(initial, { axes: ZERO, buttons: 0 });
  expect(first).toEqual({
    axes: [1, -1, 100 / 32767, -200 / 32767, 300 / 32767, -400 / 32767],
    buttons: 2,
  });
  const changes = Buffer.concat([event(2, 4, 0), event(1, 0, 1), event(1, 0, 0), event(1, 1, 0)]);
  const samples = decodeJoystick(changes, first);
  expect(samples.map((s) => s.buttons)).toEqual([3, 2, 0]);
  expect(samples[2].axes).toEqual(first.axes.with(4, 0));
  expect(first.axes[4]).toBe(300 / 32767);
  expect(decodeJoystick(Buffer.alloc(0), first)).toEqual([]);
});

it("requires a loopback peer and host, and rejects cross-origin or forwarded requests", () => {
  const local = (headers: Record<string, string>, remoteAddress = "127.0.0.1") =>
    isLocalRequest({
      headers: { host: "localhost:5173", ...headers },
      socket: { remoteAddress, localPort: 5173 },
    } as IncomingMessage);
  expect(local({ origin: "http://localhost:5173", "sec-fetch-site": "same-origin" })).toBe(true);
  expect(local({ host: "[::1]:5173" }, "::1")).toBe(true);
  expect(local({}, "192.0.2.5")).toBe(false);
  expect(local({ host: "localhost.invalid:5173" })).toBe(false);
  expect(local({ origin: "http://localhost:5174" })).toBe(false);
  expect(local({ origin: "null" })).toBe(false);
  expect(local({ "sec-fetch-site": "cross-site" })).toBe(false);
  expect(local({ "x-forwarded-for": "192.0.2.1" })).toBe(false);
});

function browser() {
  const target = new EventTarget();
  const pad = {
    id: "046d-c626-3Dconnexion SpaceNavigator",
    mapping: "",
    connected: true,
    axes: [0.25, -0.5, 0, 0, 0, 1],
    buttons: [{ pressed: false }, { pressed: true }],
  };
  const unrelated = { ...pad, id: "046d-c628-SpaceNavigator for Notebooks" };
  const getGamepads = vi.fn(() => [null, unrelated, pad]);
  const close = vi.fn();
  const stream = { close, onmessage: (_message: { data: string }) => {}, onerror: () => {} };
  const eventSource = vi.fn(function () {
    return stream;
  });
  let draw: (() => void) | undefined;
  vi.stubGlobal("window", target);
  vi.stubGlobal("navigator", { getGamepads });
  vi.stubGlobal("location", new URL("http://localhost:5173/"));
  vi.stubGlobal("EventSource", eventSource);
  vi.stubGlobal("requestAnimationFrame", (callback: () => void) => {
    draw = callback;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => (draw = undefined));
  return { getGamepads, pad, eventSource, stream, draw: () => draw?.() };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("stays offline on static hosts, matching only native SpaceNavigator pads and clearing on loss", () => {
  vi.stubEnv("DEV", false);
  const { pad, eventSource, draw } = browser();
  pad.connected = false;
  const moment = vi.fn();
  const status = vi.fn();
  const stop = openNavigatorInput("auto", moment, status);
  expect(eventSource).not.toHaveBeenCalled();
  expect(status).toHaveBeenLastCalledWith(expect.objectContaining({ state: "waiting" }));
  expect(moment).not.toHaveBeenCalled();
  pad.connected = true;
  window.dispatchEvent(new Event("gamepadconnected"));
  draw();
  expect(moment).toHaveBeenCalledExactlyOnceWith(pad.axes, 2, "gamepad");
  pad.axes[0] = -1;
  draw();
  expect(moment.mock.calls[0][0][0]).toBe(0.25);
  expect(moment).toHaveBeenLastCalledWith(pad.axes, 2, "gamepad");
  pad.connected = false;
  window.dispatchEvent(new Event("gamepaddisconnected"));
  expect(moment).toHaveBeenLastCalledWith(ZERO, 0, "gamepad");
  stop();
  pad.connected = true;
  window.dispatchEvent(new Event("gamepadconnected"));
  draw();
  expect(moment).toHaveBeenCalledTimes(3);
});

it("prefers live Linux, releases on stream loss, and hands back from Gamepad on reconnect", () => {
  const { pad, eventSource, getGamepads, stream, draw } = browser();
  pad.id = "3Dconnexion SpaceNavigator (Vendor: 046d Product: c626)";
  const moment = vi.fn();
  const stop = openNavigatorInput("auto", moment, vi.fn());
  expect(eventSource).toHaveBeenCalledWith("/__navigator/events");
  const frame = { state: "connected", message: "Linux", axes: [0, 0, 0, -1, 0, 0], buttons: 1 };
  const connect = () => stream.onmessage({ data: JSON.stringify(frame) });
  connect();
  connect();
  expect(getGamepads).not.toHaveBeenCalled();
  stream.onerror();
  connect();
  draw();
  stop();
  expect(stream.close).toHaveBeenCalledOnce();
  expect(moment.mock.calls).toEqual([
    [frame.axes, 1, "linux"],
    [ZERO, 0, "linux"],
    [pad.axes, 2, "gamepad"],
    [ZERO, 0, "gamepad"],
    [frame.axes, 1, "linux"],
    [ZERO, 0, "linux"],
  ]);
});

it("fails neutral on disconnect or malformed input without switching explicit Linux mode", () => {
  const { stream, getGamepads } = browser();
  const moment = vi.fn();
  const status = vi.fn();
  const stop = openNavigatorInput("linux", moment, status);
  const frame = { state: "connected", message: "Linux", axes: [1, 0, 0, 0, 0, 0], buttons: 0 };
  const send = (data: unknown) => stream.onmessage({ data: JSON.stringify(data) });
  send(frame);
  send({ ...frame, state: "waiting" });
  expect(moment).toHaveBeenLastCalledWith(ZERO, 0, "linux");
  expect(status).toHaveBeenLastCalledWith(expect.objectContaining({ state: "waiting" }));
  send(frame);
  send({ ...frame, axes: [1] });
  expect(moment).toHaveBeenLastCalledWith(ZERO, 0, "linux");
  expect(status).toHaveBeenLastCalledWith(expect.objectContaining({ state: "error" }));
  expect(getGamepads).not.toHaveBeenCalled();
  stop();
});
