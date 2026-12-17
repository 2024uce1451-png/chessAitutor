import type { AnalysisSnapshot, EngineScore, Wdl } from "./types";

/**
 * A stored engine evaluation of one position: exactly what the engine reported
 * for its best line, plus where it came from. Nothing here is estimated,
 * interpolated or adjusted; positions the engine has not analysed simply have
 * no entry.
 */
export interface StoredEval {
  /** The FEN that was analysed. */
  fen: string;
  engineName: string;
  depth: number;
  /** Best line's score from White's point of view. */
  scoreWhite: EngineScore;
  /** Best line's WDL from White's point of view, if the engine reported it. */
  wdlWhite?: Wdl;
  /** First move of the best line (UCI). */
  bestMove?: string;
  nodes?: number;
}

/** Evaluations keyed by `evalKey(fen)`. Immutable: updates return a new object. */
export type EvalStore = Readonly<Record<string, StoredEval>>;

/**
 * Store key: piece placement, side to move, castling and en passant. Move
 * counters are ignored so transpositions share an evaluation.
 */
export function evalKey(fen: string): string {
  return fen.trim().split(/\s+/).slice(0, 4).join(" ");
}

/**
 * Turns an engine snapshot into a storable evaluation. Returns null when the
 * snapshot has no line yet, or the best line's score is only a bound
 * (lowerbound/upperbound: the engine has not settled on a value).
 */
export function evalFromSnapshot(s: AnalysisSnapshot): StoredEval | null {
  const top = s.lines.find((l) => l.multipv === 1) ?? s.lines[0];
  if (!top || top.scoreWhite.bound) return null;
  // "mate 0" means the side to move is already mated: that is a game result, not an evaluation.
  if (top.scoreWhite.kind === "mate" && top.scoreWhite.value === 0) return null;
  return {
    fen: s.fen,
    engineName: s.engineName,
    depth: top.depth,
    scoreWhite: { kind: top.scoreWhite.kind, value: top.scoreWhite.value } as EngineScore,
    ...(top.wdlWhite ? { wdlWhite: { ...top.wdlWhite } } : {}),
    ...(top.pv[0] ? { bestMove: top.pv[0] } : {}),
    ...(top.nodes !== undefined ? { nodes: top.nodes } : {}),
  };
}

/**
 * Adds an evaluation unless the store already holds one for the position at a
 * greater depth. Equal depth replaces (the newer search saw more nodes).
 */
export function recordEval(store: EvalStore, ev: StoredEval): EvalStore {
  const key = evalKey(ev.fen);
  const old = store[key];
  if (old && old.depth > ev.depth) return store;
  return { ...store, [key]: ev };
}

export function lookupEval(store: EvalStore, fen: string): StoredEval | undefined {
  return store[evalKey(fen)];
}

/**
 * White's expected score (0..1) for display. With WDL it is exactly
 * (win + draw / 2) / total as reported by the engine. Without WDL, centipawns
 * go through a fixed logistic display curve, 1 / (1 + e^(-cp / 250)), and
 * mate scores map to 1 or 0. The curve is a presentation choice, not a
 * probability claim, and is shown as such in the UI.
 */
export function expectedScoreWhite(scoreWhite: EngineScore, wdlWhite?: Wdl): { value: number; fromWdl: boolean } {
  if (wdlWhite) {
    const total = wdlWhite.win + wdlWhite.draw + wdlWhite.loss;
    if (total > 0) return { value: (wdlWhite.win + wdlWhite.draw / 2) / total, fromWdl: true };
  }
  if (scoreWhite.kind === "mate") return { value: scoreWhite.value > 0 ? 1 : scoreWhite.value < 0 ? 0 : 0.5, fromWdl: false };
  return { value: 1 / (1 + Math.exp(-scoreWhite.value / 250)), fromWdl: false };
}
