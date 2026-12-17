/**
 * Play-against-the-engine helpers: chess clock and engine strength. Pure
 * functions so the clock logic is testable without timers.
 */
export interface TimeControl {
  id: string;
  label: string;
  /** Initial time per side in ms; null = no clock. */
  baseMs: number | null;
  incMs: number;
}

export const TIME_CONTROLS: TimeControl[] = [
  { id: "none", label: "No clock", baseMs: null, incMs: 0 },
  { id: "1+0", label: "1 min (bullet)", baseMs: 60_000, incMs: 0 },
  { id: "3+2", label: "3 + 2 (blitz)", baseMs: 180_000, incMs: 2_000 },
  { id: "5+0", label: "5 min (blitz)", baseMs: 300_000, incMs: 0 },
  { id: "10+5", label: "10 + 5 (rapid)", baseMs: 600_000, incMs: 5_000 },
  { id: "15+10", label: "15 + 10 (rapid)", baseMs: 900_000, incMs: 10_000 },
  { id: "30+0", label: "30 min (classical)", baseMs: 1_800_000, incMs: 0 },
];

export interface Strength {
  id: string;
  label: string;
  /** UCI_Elo, or null for full strength. */
  elo: number | null;
}

/** Stockfish's own UCI_Elo scale (it accepts 1320–3190). Labels are Stockfish's calibration, not FIDE ratings. */
export const STRENGTHS: Strength[] = [
  { id: "1320", label: "1320 (weakest Stockfish allows)", elo: 1320 },
  { id: "1500", label: "1500", elo: 1500 },
  { id: "1700", label: "1700", elo: 1700 },
  { id: "1900", label: "1900", elo: 1900 },
  { id: "2100", label: "2100", elo: 2100 },
  { id: "2400", label: "2400", elo: 2400 },
  { id: "2700", label: "2700", elo: 2700 },
  { id: "full", label: "Full strength", elo: null },
];

export interface ClockState {
  w: number;
  b: number;
  incMs: number;
  /** Side whose clock is running, or null when stopped. */
  running: "w" | "b" | null;
  /** Timestamp (ms) when the running clock was last updated. */
  since: number;
}

export function newClock(tc: TimeControl): ClockState | null {
  return tc.baseMs === null ? null : { w: tc.baseMs, b: tc.baseMs, incMs: tc.incMs, running: null, since: 0 };
}

/** Time left for `side` at `now`. */
export function timeLeft(c: ClockState, side: "w" | "b", now: number): number {
  return Math.max(0, c[side] - (c.running === side ? now - c.since : 0));
}

/** Starts the clock for `side` (e.g. at the first move). */
export function startClock(c: ClockState, side: "w" | "b", now: number): ClockState {
  return { ...c, running: side, since: now };
}

/**
 * `side` has just moved: charge its elapsed time, add the increment and start
 * the opponent's clock. Does nothing if `side`'s clock was not running.
 */
export function pressClock(c: ClockState, side: "w" | "b", now: number): ClockState {
  if (c.running !== side) return c;
  const left = timeLeft(c, side, now);
  const other = side === "w" ? "b" : "w";
  return { ...c, [side]: left + c.incMs, running: other, since: now };
}

export function stopClock(c: ClockState, now: number): ClockState {
  if (!c.running) return c;
  return { ...c, [c.running]: timeLeft(c, c.running, now), running: null };
}

/** The side that has run out of time, if any. */
export function flagged(c: ClockState, now: number): "w" | "b" | null {
  if (c.running && timeLeft(c, c.running, now) <= 0) return c.running;
  return null;
}

/** How long the engine should think: a share of its remaining time plus most of the increment. */
export function engineThinkMs(left: number | null, incMs: number, ply: number): number {
  if (left === null) return 1500;
  const movesToGo = Math.max(20, 45 - Math.floor(ply / 2));
  return Math.max(50, Math.min(left / movesToGo + incMs * 0.8, left / 4, 30_000));
}

export function formatClock(ms: number): string {
  const s = Math.ceil(ms / 1000);
  if (ms < 10_000) return `0:${(ms / 1000).toFixed(1).padStart(4, "0")}`;
  const m = Math.floor(s / 60);
  const h = Math.floor(m / 60);
  const ss = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m % 60).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Whether a side has any material that could ever mate (used for "lost on time" vs "draw"). */
export function canMate(fen: string, side: "w" | "b"): boolean {
  const board = fen.split(" ")[0]!;
  const pieces = [...board].filter((ch) => (side === "w" ? /[PNBRQ]/.test(ch) : /[pnbrq]/.test(ch)));
  if (pieces.some((p) => /[pPrRqQ]/.test(p))) return true;
  return pieces.length >= 2;
}
