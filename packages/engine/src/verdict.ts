import { expectedScoreWhite } from "./eval-store";
import type { EngineScore, Wdl } from "./types";

/**
 * An engine evaluation in plain words, for beginners. It is only a coarser
 * reading of the engine's own number (or its win/draw/loss output): nothing is
 * added or guessed. Bands are on White's expected score (0..1):
 * within 7 points of 50% "about equal", within 17 "slightly better",
 * within 35 "clearly better", beyond that "winning". A forced mate is always
 * reported as such.
 */
export type VerdictLevel = "equal" | "slight" | "clear" | "winning" | "mate";

export interface Verdict {
  level: VerdictLevel;
  /** The side that is better; null when about equal. */
  side: "w" | "b" | null;
  /** Moves to mate, when level is "mate". */
  mateIn?: number;
}

export const VERDICT_BANDS = { equal: 0.07, slight: 0.17, clear: 0.35 } as const;

export function evalVerdict(scoreWhite: EngineScore, wdlWhite?: Wdl): Verdict {
  if (scoreWhite.kind === "mate" && scoreWhite.value !== 0) {
    return { level: "mate", side: scoreWhite.value > 0 ? "w" : "b", mateIn: Math.abs(scoreWhite.value) };
  }
  const e = expectedScoreWhite(scoreWhite, wdlWhite).value;
  const d = Math.abs(e - 0.5);
  const side = e > 0.5 ? "w" : "b";
  if (d < VERDICT_BANDS.equal) return { level: "equal", side: null };
  if (d < VERDICT_BANDS.slight) return { level: "slight", side };
  if (d < VERDICT_BANDS.clear) return { level: "clear", side };
  return { level: "winning", side };
}

/** English wording of a verdict ("White is slightly better"). */
export function verdictText(v: Verdict): string {
  const who = v.side === "w" ? "White" : "Black";
  switch (v.level) {
    case "equal":
      return "The position is about equal";
    case "slight":
      return `${who} is slightly better`;
    case "clear":
      return `${who} is clearly better`;
    case "winning":
      return `${who} is winning`;
    case "mate":
      return `${who} can force checkmate in ${v.mateIn} move${v.mateIn === 1 ? "" : "s"}`;
  }
}
