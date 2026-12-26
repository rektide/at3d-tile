import { expect, it, vi } from "vitest";
import { watchNavigator } from "../scripts/navigator-linux.ts";
import { ZERO } from "../src/navigator/types.ts";

const fs = vi.hoisted(() => ({
  open: vi.fn(),
  readdir: vi.fn(),
  realpath: vi.fn(),
  readFile: vi.fn(),
}));
vi.mock("node:fs/promises", async (load) => ({
  ...(await load<typeof import("node:fs/promises")>()),
  ...fs,
}));
vi.mock("node:timers/promises", () => ({
  setTimeout: () => new Promise((resolve) => setImmediate(resolve)),
}));

it("rescans on unplug, skips unrelated js nodes and closes both device handles", async () => {
  const handle = () => ({
    read: vi
      .fn()
      .mockImplementationOnce((buffer: Buffer) => {
        // JS_EVENT_INIT | JS_EVENT_BUTTON, first button held.
        buffer.set([0, 0, 0, 0, 1, 0, 0x81, 0]);
        return { bytesRead: 8 };
      })
      .mockRejectedValue({ code: "EAGAIN" }),
    stat: () => ({ isCharacterDevice: () => true }),
    close: vi.fn(),
  });
  const first = handle();
  first.read.mockRejectedValueOnce({ code: "EAGAIN" }).mockRejectedValueOnce({ code: "ENODEV" });
  const second = handle();
  fs.readdir.mockResolvedValueOnce(["js0", "js1"]).mockResolvedValue(["js0", "js2"]);
  fs.realpath.mockImplementation((path) => path);
  fs.readFile.mockImplementation((path: string) =>
    path.includes("/js0/") ? "input:b0003v046DpC628e0110" : "input:b0003v046DpC626e0110",
  );
  fs.open.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
  const controller = new AbortController();
  const reports: unknown[] = [];
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(1000)]);
  await watchNavigator(signal, (frame) => {
    reports.push(frame);
    if (reports.length === 3) controller.abort();
  });
  expect(reports).toEqual([
    expect.objectContaining({ state: "connected", buttons: 1 }),
    expect.objectContaining({ state: "waiting", axes: ZERO, buttons: 0 }),
    expect.objectContaining({ state: "connected", buttons: 1 }),
  ]);
  expect(fs.open.mock.calls.map(([name]) => name)).toEqual(["/dev/input/js1", "/dev/input/js2"]);
  expect(first.close).toHaveBeenCalledOnce();
  expect(second.close).toHaveBeenCalledOnce();
});
