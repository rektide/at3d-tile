import { type Axes, ZERO } from "./types.ts";

// Sweep, hold absolutely still off-center, then retrace with inverted velocities.
// This lets both the dwell glow and the null state settle in a short repeatable run.
const path: ReadonlyArray<readonly [number, Axes]> = [
  [0, ZERO],
  [1.1, [0.35, -0.35, -0.15, -0.25, 0.2, 0.45]],
  [2.2, [0.62, 0.16, 0.12, 0.24, -0.24, 0.29]],
  [3.5, [0.12, 0.56, 0.32, 0.5, 0, -0.25]],
  [5, [-0.5, 0.3, -0.1, 0.15, 0.31, -0.45]],
  [6.4, [-0.48, -0.4, -0.35, -0.3, 0.05, -0.32]],
  [10, [-0.48, -0.4, -0.35, -0.3, 0.05, -0.32]],
  [11, ZERO],
];

export function demoAxes(seconds: number): Axes {
  const phase = seconds % 26;
  const reverse = phase > 11;
  const t = reverse ? 22 - phase : phase;
  if (t <= 0) return ZERO;
  for (let i = 1; i < path.length; i++) {
    const [end, b] = path[i];
    if (end < t) continue;
    const [start, a] = path[i - 1];
    const weight = 0.5 - Math.cos((Math.PI * (t - start)) / (end - start)) / 2;
    const axis = (j: number) => (reverse ? -1 : 1) * (a[j] + (b[j] - a[j]) * weight);
    return [axis(0), axis(1), axis(2), axis(3), axis(4), axis(5)];
  }
  return ZERO;
}

export function playDemo(sample: (axes: Axes) => void): () => void {
  const start = performance.now();
  let frame = 0;
  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    sample(demoAxes((now - start) / 1000));
  };
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}
