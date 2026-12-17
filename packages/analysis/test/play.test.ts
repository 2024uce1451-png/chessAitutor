import { describe, expect, it } from "vitest";
import { TIME_CONTROLS, canMate, engineThinkMs, flagged, formatClock, newClock, pressClock, startClock, timeLeft } from "../src";

describe("chess clock", () => {
  it("runs, charges, adds increment and flags", () => {
    let c = newClock(TIME_CONTROLS.find((t) => t.id === "3+2")!)!;
    c = startClock(c, "w", 0);
    expect(timeLeft(c, "w", 10_000)).toBe(170_000);
    expect(timeLeft(c, "b", 10_000)).toBe(180_000);
    c = pressClock(c, "w", 10_000);
    expect(c.w).toBe(172_000);
    expect(c.running).toBe("b");
    expect(pressClock(c, "w", 11_000)).toBe(c); // not white's turn
    expect(flagged(c, 10_000 + 180_000)).toBe("b");
    expect(flagged(c, 10_000 + 179_000)).toBeNull();
    expect(newClock(TIME_CONTROLS[0]!)).toBeNull();
  });
  it("formats and budgets time", () => {
    expect(formatClock(180_000)).toBe("3:00");
    expect(formatClock(9_400)).toBe("0:09.4");
    expect(formatClock(3_725_000)).toBe("1:02:05");
    expect(engineThinkMs(60_000, 0, 0)).toBeCloseTo(60_000 / 45, 0);
    expect(engineThinkMs(1_000, 0, 80)).toBeLessThanOrEqual(250);
    expect(engineThinkMs(null, 0, 0)).toBe(1500);
  });
  it("knows who can still mate", () => {
    expect(canMate("8/8/8/4k3/8/8/8/3QK3 w - - 0 1", "w")).toBe(true);
    expect(canMate("8/8/8/4k3/8/8/8/3QK3 w - - 0 1", "b")).toBe(false);
    expect(canMate("8/8/8/4k3/8/8/8/2N1K3 w - - 0 1", "w")).toBe(false);
  });
});
