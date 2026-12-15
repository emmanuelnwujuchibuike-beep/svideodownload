import { describe, expect, it } from "vitest";

import { advanceSpring, type SpringState } from "./nav-pill";

/*
  🔴 The bottom-nav pill "froze for about 1 s" on a tap (owner, 2026-12-15): the next page's render held the main thread,
  and the spring — one step per frame, capped at 1/30 s — then replayed its bounce late. The spring must keep real time.
*/
const from: SpringState = { x: 0, vx: 0, w: 52, vw: 0 };
const to = { x: 180, w: 120 };

/** The old step: one Euler step per frame, dt capped at 1/30 s (kept here as the bad fixture). */
function oldStep(s: SpringState, elapsed: number): SpringState {
  const dt = Math.min(elapsed, 1 / 30);
  const vx = s.vx + ((to.x - s.x) * 260 - s.vx * 22) * dt;
  const vw = s.vw + ((to.w - s.w) * 260 - s.vw * 22) * dt;
  return { x: s.x + vx * dt, vx, w: s.w + vw * dt, vw };
}

/** Frames: 3 normal frames, then the main thread is held for 1 s, then one more frame. */
function run(step: (s: SpringState, e: number) => SpringState): SpringState {
  let s = from;
  for (const gap of [0.016, 0.016, 0.016, 1.0, 0.016]) s = step(s, gap);
  return s;
}

const settled = (s: SpringState) => Math.abs(s.x - to.x) < 1 && Math.abs(s.w - to.w) < 1 && Math.abs(s.vx) < 20;

describe("nav pill spring keeps real time", () => {
  it("after a 1 s stall the pill is already settled on its tab (no late bounce)", () => {
    expect(settled(run((s, e) => advanceSpring(s, to, e)))).toBe(true);
  });

  it("teeth: the old capped step is still mid-bounce after the same stall", () => {
    expect(settled(run(oldStep))).toBe(false);
  });

  it("at normal frame rate it still overshoots a little and settles — the same spring look", () => {
    let s = from;
    let peak = 0;
    for (let i = 0; i < 90; i++) {
      s = advanceSpring(s, to, 1 / 60);
      peak = Math.max(peak, s.x);
    }
    expect(peak).toBeGreaterThan(to.x); // the bounce is still there
    expect(peak).toBeLessThan(to.x * 1.15); // a little, not wild
    expect(settled(s)).toBe(true);
  });

  it("stays stable on a long frame gap (no blow-up)", () => {
    const s = advanceSpring(from, to, 2);
    expect(Number.isFinite(s.x) && Math.abs(s.x - to.x) < 1).toBe(true);
  });
});
