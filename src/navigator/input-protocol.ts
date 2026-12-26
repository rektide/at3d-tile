import type { Axes, NavigatorStatus } from "./types.ts";

export const NAVIGATOR_EVENTS = "/__navigator/events";
export const LOOPBACK_HOSTS = ["127.0.0.1", "localhost", "[::1]"];

export type Sample = { axes: Axes; buttons: number };
export type NavigatorFrame = Sample & NavigatorStatus;
