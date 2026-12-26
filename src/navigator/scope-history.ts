import { type Axes, type NavigatorMoment, ZERO } from "./types.ts";

export const TRACE_MS = 15_000;
export const GHOST_MS = 60_000;

type Point = Pick<NavigatorMoment, "axes" | "time">;
type Echo = Point & { charge: number };

export function distance(a: Axes, b: Axes): number {
  let max = 0;
  for (let i = 0; i < 6; i++) max = Math.max(max, Math.abs(a[i] - b[i]));
  return max;
}

export function neutral(axes: Axes): boolean {
  return distance(axes, ZERO) < 0.015;
}

/** Events are level changes. Time, including a completely silent hold, belongs to the old pose. */
export class ScopeHistory {
  current: Point = { axes: ZERO, time: -Infinity };
  anchor = this.current;
  trace: Point[] = [this.current];
  ghosts: Echo[] = [];

  charge(now: number): number {
    if (neutral(this.current.axes)) return 0;
    return 1 - Math.exp(-Math.max(0, now - this.anchor.time) / 1_600);
  }

  record({ axes, time }: NavigatorMoment): boolean {
    const previous = this.current.axes;
    if (distance(axes, previous) === 0) return false;

    const point = { axes, time };
    // Keep the anchor fixed through sensor jitter. Slow travel eventually leaves it too.
    if (neutral(axes) !== neutral(previous) || distance(axes, this.anchor.axes) > 0.055) {
      if (!neutral(previous)) {
        const echo = { axes: previous, time, charge: this.charge(time) };
        const last = this.ghosts.at(-1);
        // At most ten silhouettes per second. Prefer a released hold to passing movement.
        if (!last || Math.floor(last.time / 100) !== Math.floor(time / 100)) {
          this.ghosts.push(echo);
        } else if (last.charge < 0.2 || echo.charge > last.charge) {
          this.ghosts[this.ghosts.length - 1] = echo;
        }
      }
      this.anchor = point;
    }

    // Bound input rate independently of paint rate, including while off screen.
    if (Math.floor(this.current.time / 10) === Math.floor(time / 10)) {
      this.trace[this.trace.length - 1] = point;
    } else {
      this.trace.push(point);
    }
    this.current = point;
    this.expire(time);
    return true;
  }

  expire(now: number): void {
    // Keep the level crossing the left edge of the chart, even if its event was hours ago.
    while (this.trace.length > 1 && this.trace[1].time <= now - TRACE_MS) this.trace.shift();
    while (this.ghosts.length && this.ghosts[0].time <= now - GHOST_MS) this.ghosts.shift();
  }

  /** Resume on demand when the last moving edge, charging field and fading echo are gone. */
  delay(now: number): number {
    if (this.trace.length > 1 || (!neutral(this.current.axes) && now - this.anchor.time < 8_000)) {
      return 50;
    }
    return this.ghosts.length ? 500 : Infinity;
  }
}
