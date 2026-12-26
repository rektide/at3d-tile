import { constants, open, readFile, readdir, realpath } from "node:fs/promises";
import { endianness } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import type { NavigatorFrame, Sample } from "../src/navigator/input-protocol.ts";
import { ZERO, type Axes } from "../src/navigator/types.ts";

const littleEndian = endianness() === "LE";

// Linux joydev reads whole 8-byte js_event records, including the initial
// snapshot (also replayed by the kernel after queue overflow). Unreported
// axes are still held, even if no further events arrive for minutes.
export function decodeJoystick(bytes: Buffer, previous: Sample): Sample[] {
  const axes: [...Axes] = [...previous.axes];
  let buttons = previous.buttons;
  const samples: Sample[] = [];
  let pending = false;
  for (let i = 0; i < bytes.length; i += 8) {
    const value = littleEndian ? bytes.readInt16LE(i + 4) : bytes.readInt16BE(i + 4);
    const type = bytes[i + 6] & ~0x80;
    const index = bytes[i + 7];
    if (type === 2 && index < 6) {
      // joydev already scales the hardware's ±500 into ±32767.
      axes[index] = Math.max(-1, value / 32767);
      pending = true;
    } else if (type === 1 && index < 2) {
      const bit = 1 << index;
      buttons = value ? buttons | bit : buttons & ~bit;
      // Keep both edges of a quick tap even when batching axis changes.
      pending = Boolean(bytes[i + 6] & 0x80);
      if (!pending) samples.push({ axes: [...axes], buttons });
    }
  }
  if (pending) samples.push({ axes, buttons });
  return samples;
}

async function findNavigator() {
  for (const name of await readdir("/sys/class/input")) {
    if (!/^js\d+$/.test(name)) continue;
    const link = `/sys/class/input/${name}`;
    const target = await realpath(link);
    const id = await readFile(`${target}/device/modalias`, "utf8");
    if (/^input:b0003v046DpC626e/i.test(id)) return { name, link, target };
  }
}

type Publish = (frame: NavigatorFrame) => void;

async function readNavigator(signal: AbortSignal, publish: Publish) {
  const device = await findNavigator();
  if (!device || signal.aborted) return;
  // A blocking read can occupy a libuv worker indefinitely, even on close.
  const file = await open(
    `/dev/input/${device.name}`,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    // Reject a hotplug replacement reusing the same js number during open.
    if (
      (await realpath(device.link)) !== device.target ||
      !(await file.stat()).isCharacterDevice()
    ) {
      return;
    }
    const buffer = Buffer.alloc(64 * 8);
    let current: Sample = { axes: ZERO, buttons: 0 };
    let activeUntil = 0;
    while (!signal.aborted) {
      try {
        const { bytesRead } = await file.read(buffer);
        if (!bytesRead || signal.aborted) return;
        activeUntil = performance.now() + 150;
        for (const sample of decodeJoystick(buffer.subarray(0, bytesRead), current)) {
          current = sample;
          publish({
            ...sample,
            state: "connected",
            message: `SpaceNavigator · Linux ${device.name}`,
          });
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EAGAIN") throw error;
      }
      // Back off at rest without timing out a held value.
      await delay(performance.now() < activeUntil ? 8 : 20, undefined, { signal });
    }
  } finally {
    await file.close();
  }
}

export async function watchNavigator(signal: AbortSignal, publish: Publish) {
  while (!signal.aborted) {
    let failure: string | undefined;
    try {
      await readNavigator(signal, publish);
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      if (code !== "ENOENT" && code !== "ENODEV" && code !== "ENXIO") {
        failure = `Cannot read SpaceNavigator (${code ?? "Linux input error"}); retrying`;
      }
    }
    if (signal.aborted) return;
    publish({
      state: failure ? "error" : "waiting",
      message: failure ?? "Waiting for SpaceNavigator · Linux",
      axes: ZERO,
      buttons: 0,
    });
    await delay(1500, undefined, { signal });
  }
}
