import type { EngineScore, Wdl } from "./types";

export type Side = "w" | "b";

/** Converts a side-to-move score into White's point of view. */
export function scoreToWhite(score: EngineScore, sideToMove: Side): EngineScore {
  if (sideToMove === "w") return { ...score };
  const flipped: EngineScore = { ...score, value: -score.value };
  if (score.kind === "mate" && score.value === 0) flipped.value = 0;
  if (score.bound) flipped.bound = score.bound === "lower" ? "upper" : "lower";
  return flipped;
}

export function wdlToWhite(wdl: Wdl, sideToMove: Side): Wdl {
  return sideToMove === "w" ? { ...wdl } : { win: wdl.loss, draw: wdl.draw, loss: wdl.win };
}

/**
 * Human formatting of an engine score: "+0.35", "-1.20", "#3", "#-2".
 * `mate 0` means the side to move is checkmated; callers should present the
 * game result instead.
 */
export function formatScore(score: EngineScore): string {
  if (score.kind === "mate") return score.value >= 0 ? `#${score.value}` : `#-${Math.abs(score.value)}`;
  const pawns = score.value / 100;
  const s = `${pawns > 0 ? "+" : pawns < 0 ? "−" : ""}${Math.abs(pawns).toFixed(2)}`;
  return score.bound === "lower" ? `≥${s}` : score.bound === "upper" ? `≤${s}` : s;
}

/** Orders scores from White's view (higher = better for White). Mates outrank any cp. */
export function compareWhiteScores(a: EngineScore, b: EngineScore): number {
  return scoreRank(a) - scoreRank(b);
}

function scoreRank(s: EngineScore): number {
  if (s.kind === "cp") return s.value;
  // mate +n: White mates; sooner mate is better. mate -n: White gets mated.
  if (s.value > 0) return 1e6 - s.value;
  if (s.value < 0) return -1e6 - s.value;
  return 0;
}
