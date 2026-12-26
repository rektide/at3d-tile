/** Native SpaceNavigator order: right, toward you, down, rotations around those axes. */
export type Axes = readonly [number, number, number, number, number, number];
export const ZERO: Axes = Object.freeze([0, 0, 0, 0, 0, 0]);

/** A complete, held state. Axes are normalized to [-1,1], time is performance.now() in ms. */
export interface NavigatorMoment {
  readonly axes: Axes;
  readonly buttons: number;
  readonly time: number;
  readonly source: string;
}

export interface NavigatorStatus {
  readonly state: "connecting" | "connected" | "waiting" | "error";
  readonly message: string;
}

export type NavigatorSource = "auto" | "linux" | "gamepad" | "demo" | "manual";
