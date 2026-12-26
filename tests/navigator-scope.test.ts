import { describe, expect, it } from "vitest";
import { ScopeHistory } from "../src/navigator/scope-history.ts";
import { type Axes, ZERO } from "../src/navigator/types.ts";

function sample(time: number, axes: Axes = ZERO) {
  return { time, axes, source: "manual", buttons: 0 };
}

describe("SpaceNavigator scope", () => {
  it("charges a silent twist, then starts the minute of afterglow at release", () => {
    const history = new ScopeHistory();
    const twist: Axes = [0, 0, 0, 0, 0, -0.75];
    expect(history.delay(0)).toBe(Infinity);
    history.record(sample(100, twist));
    expect(history.charge(100)).toBe(0);
    expect(history.charge(2_100)).toBeGreaterThan(0.6);
    history.expire(120_000);
    expect(history.trace.map((m) => m.axes)).toEqual([twist]);
    expect(history.delay(120_000)).toBe(Infinity);
    history.record(sample(120_000));
    expect(history.charge(120_000)).toBe(0);
    history.expire(179_999);
    expect(history.ghosts).toEqual([{ time: 120_000, charge: 1, axes: twist }]);
    expect(Number.isFinite(history.delay(179_999))).toBe(true);
    history.expire(180_000);
    expect(history.ghosts).toHaveLength(0);
    expect(history.delay(180_000)).toBe(Infinity);
  });

  it("ignores jitter and repeated samples without mistaking gradual motion for a hold", () => {
    const history = new ScopeHistory();
    const push = (time: number, z: number) => sample(time, [0, 0, z, 0, 0, 0]);
    history.record(push(0, -0.5));
    history.record(push(1_000, -0.51));
    expect(history.record(push(2_000, -0.51))).toBe(false);
    history.record(push(3_000, -0.54));
    expect(history.charge(3_000)).toBeGreaterThan(0.8);
    history.record(push(3_100, -0.56));
    expect(history.charge(3_100)).toBe(0);
    expect(history.ghosts[0].charge).toBeGreaterThan(0.8);
  });

  it("bounds the offscreen history and keeps the level at the left edge of the trace", () => {
    const history = new ScopeHistory();
    for (let t = 0; t < 90_000; t += 2) {
      history.record(sample(t, [(t % 500) / 500, 0, 0, 0, 0, 0]));
    }
    expect(history.trace.length).toBeLessThanOrEqual(1_502);
    expect(history.ghosts.length).toBeLessThanOrEqual(601);
    expect(history.trace[0].time).toBeLessThanOrEqual(74_998);
    expect(history.trace[1].time).toBeGreaterThan(74_998);
    expect(history.ghosts[0].time).toBeGreaterThan(29_998);
  });
});
