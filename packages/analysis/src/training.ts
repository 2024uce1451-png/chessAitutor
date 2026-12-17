import { Chess } from "chess.js";
import { pvToSan } from "@chessmind/core";
import { expectedScoreWhite } from "@chessmind/engine";
import { ONLY_MOVE_GAP, THRESHOLDS, type GameReview, type MoveClass, type ReviewedMove } from "./review";

/** A puzzle found in a reviewed game: the position before a mistake, with one clearly best move. */
export interface PuzzleCandidate {
  fen: string;
  /** UCI; the first move is the one that must be found. The rest is the engine's continuation, shown afterwards. */
  solution: string[];
  data: {
    bestSan: string;
    playedSan: string;
    lineSan: string[];
    themes: string[];
    /** Expected score the mover gave away in the game (0..1). */
    loss: number;
    /** How much better the best move is than the second best (0..1). */
    gap: number;
    color: "w" | "b";
    engine: string;
    depth: number;
  };
  ply: number;
}

function themesOf(fen: string, uci: string): string[] {
  const c = new Chess(fen);
  const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci[4] ? { promotion: uci[4] } : {}) });
  const t: string[] = [];
  if (m.san.includes("#")) t.push("mate");
  else if (m.san.includes("+")) t.push("check");
  if (m.captured) t.push("capture");
  if (m.promotion) t.push("promotion");
  if (!t.length) t.push("quiet move");
  return t;
}

/**
 * Puzzles from a review: every inaccuracy or worse (by `color`, if given)
 * where the engine's best move was at least ONLY_MOVE_GAP better than its
 * second choice, so the puzzle has one clear answer at the review's depth.
 */
export function puzzlesFromReview(review: GameReview, color?: "w" | "b"): PuzzleCandidate[] {
  const out: PuzzleCandidate[] = [];
  for (const m of review.moves) {
    if (color && m.color !== color) continue;
    if (m.loss < THRESHOLDS.good) continue;
    const pos = review.positions[m.ply - 1];
    if (!pos || pos.lines.length < 2 || !m.bestUci) continue;
    const [a, b] = pos.lines;
    const ea = expectedScoreWhite(a!.scoreWhite, a!.wdlWhite).value;
    const eb = expectedScoreWhite(b!.scoreWhite, b!.wdlWhite).value;
    const gap = m.color === "w" ? ea - eb : eb - ea;
    if (gap < ONLY_MOVE_GAP) continue;
    const line = pvToSan(pos.fen, a!.pv.slice(0, 8));
    if (!line.san.length) continue;
    out.push({
      fen: pos.fen,
      solution: a!.pv.slice(0, line.convertedCount),
      ply: m.ply,
      data: { bestSan: line.san[0]!, playedSan: m.san, lineSan: line.san, themes: themesOf(pos.fen, a!.pv[0]!), loss: m.loss, gap, color: m.color, engine: review.engine, depth: review.depth },
    });
  }
  return out;
}

/** Checks a puzzle answer: the engine's move, or any move that also mates when the answer is mate in one. */
export function isPuzzleAnswer(fen: string, solutionFirst: string, uci: string): boolean {
  if (uci === solutionFirst) return true;
  const c = new Chess(fen);
  try {
    c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), ...(uci[4] ? { promotion: uci[4] } : {}) });
  } catch {
    return false;
  }
  if (!c.isCheckmate()) return false;
  const d = new Chess(fen);
  d.move({ from: solutionFirst.slice(0, 2), to: solutionFirst.slice(2, 4), ...(solutionFirst[4] ? { promotion: solutionFirst[4] } : {}) });
  return d.isCheckmate();
}

// ------------------------------------------------------------------ weaknesses

export type Phase = "opening" | "middlegame" | "endgame";

/** Opening = first 12 moves each; endgame = queens off and at most 2 other pieces each, or 13 or fewer points of pieces in total. */
export function phaseOf(fen: string, ply: number): Phase {
  if (ply <= 24) return "opening";
  const board = fen.split(" ")[0]!;
  const val: Record<string, number> = { q: 9, r: 5, b: 3, n: 3 };
  let total = 0;
  let queens = 0;
  for (const ch of board.toLowerCase()) {
    total += val[ch] ?? 0;
    if (ch === "q") queens++;
  }
  return total <= 13 || (queens === 0 && total <= 20) ? "endgame" : "middlegame";
}

export interface ReviewedGame {
  gameId: number;
  date: string;
  myColor: "w" | "b" | null;
  opening: string;
  review: GameReview;
}

export interface PhaseStat {
  phase: Phase;
  moves: number;
  accuracy: number | null;
  errors: number;
}

export interface Weakness {
  id: string;
  title: string;
  /** Plain statement with the numbers it is based on. */
  detail: string;
  /** Higher = more important. */
  score: number;
  /** Suggested training: "puzzles", "endgames", "openings", "review". */
  train: "puzzles" | "endgames" | "openings" | "review";
  /** The numbers behind `title` and `detail`, so the interface can word them in any language. */
  params: Record<string, string | number>;
}

export interface WeaknessReport {
  games: number;
  moves: number;
  /** True when no game says which side was yours, so both sides were counted. */
  bothSides: boolean;
  accuracy: number | null;
  counts: Record<MoveClass, number>;
  phases: PhaseStat[];
  missedTactics: number;
  hungPieces: number;
  openings: { name: string; games: number; accuracy: number | null }[];
  weaknesses: Weakness[];
  /** Accuracy per game in date order, for the progress chart. */
  trend: { gameId: number; date: string; accuracy: number }[];
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function isTactical(fen: string, uci: string): boolean {
  const t = themesOf(fen, uci);
  return t.includes("mate") || t.includes("check") || t.includes("capture") || t.includes("promotion");
}

/** After `m`, did the engine's best reply capture something the mover left undefended? */
function leftPieceHanging(m: ReviewedMove, review: GameReview): boolean {
  const after = review.positions[m.ply];
  const reply = after?.lines[0]?.pv[0];
  if (!after || !reply) return false;
  const c = new Chess(after.fen);
  const target = c.get(reply.slice(2, 4) as never);
  if (!target || target.type === "p") return false;
  return c.attackers(reply.slice(2, 4) as never, target.color).length === 0;
}

/**
 * Weakness report over reviewed games, counting only the user's moves when
 * the library knows which side they played. Every number is a count or mean
 * of the stored engine reviews; nothing is estimated.
 */
export function weaknessReport(games: ReviewedGame[]): WeaknessReport {
  const bothSides = !games.some((g) => g.myColor);
  const counts: Record<MoveClass, number> = { best: 0, only: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
  const phaseAcc: Record<Phase, number[]> = { opening: [], middlegame: [], endgame: [] };
  const phaseErr: Record<Phase, number> = { opening: 0, middlegame: 0, endgame: 0 };
  const all: number[] = [];
  let missedTactics = 0;
  let hungPieces = 0;
  let errors = 0;
  const openingMap = new Map<string, number[]>();
  const trend: WeaknessReport["trend"] = [];
  let used = 0;
  for (const g of games) {
    if (!bothSides && !g.myColor) continue;
    used++;
    const mine = g.review.moves.filter((m) => bothSides || m.color === g.myColor);
    const accs: number[] = [];
    for (const m of mine) {
      counts[m.cls]++;
      all.push(m.accuracy);
      accs.push(m.accuracy);
      const ph = phaseOf(m.fenBefore, m.ply);
      phaseAcc[ph].push(m.accuracy);
      const bad = m.cls === "inaccuracy" || m.cls === "mistake" || m.cls === "blunder";
      if (bad) {
        phaseErr[ph]++;
        errors++;
        if (m.bestUci && isTactical(m.fenBefore, m.bestUci) && (m.cls === "mistake" || m.cls === "blunder")) missedTactics++;
        if (leftPieceHanging(m, g.review)) hungPieces++;
      }
    }
    const opening = g.opening || "Unknown opening";
    const openAcc = mine.filter((m) => m.ply <= 24).map((m) => m.accuracy);
    if (openAcc.length) openingMap.set(opening, [...(openingMap.get(opening) ?? []), mean(openAcc)!]);
    const a = mean(accs);
    if (a !== null) trend.push({ gameId: g.gameId, date: g.date, accuracy: a });
  }
  trend.sort((x, y) => x.date.localeCompare(y.date));
  const phases: PhaseStat[] = (["opening", "middlegame", "endgame"] as const).map((p) => ({ phase: p, moves: phaseAcc[p].length, accuracy: mean(phaseAcc[p]), errors: phaseErr[p] }));
  const openings = [...openingMap.entries()].map(([name, xs]) => ({ name, games: xs.length, accuracy: mean(xs) })).sort((a, b) => b.games - a.games);

  const moves = all.length;
  const overall = mean(all);
  const weaknesses: Weakness[] = [];
  if (moves > 0) {
    const big = counts.mistake + counts.blunder;
    if (missedTactics > 0)
      weaknesses.push({ id: "tactics", title: "Missed tactics", detail: `${missedTactics} of your ${big} mistakes and blunders came where the engine's best move was a check, capture or promotion.`, score: missedTactics / Math.max(1, used), train: "puzzles", params: { n: missedTactics, big } });
    if (hungPieces > 0)
      weaknesses.push({ id: "hanging", title: "Leaving pieces undefended", detail: `${hungPieces} time${hungPieces === 1 ? "" : "s"} a move of yours left a piece that the engine's best reply then captured for free.`, score: (hungPieces * 1.2) / Math.max(1, used), train: "puzzles", params: { n: hungPieces } });
    for (const p of phases) {
      if (p.moves < 10 || p.accuracy === null || overall === null) continue;
      if (p.accuracy < overall - 3)
        weaknesses.push({
          id: `phase-${p.phase}`,
          title: `${p.phase[0]!.toUpperCase()}${p.phase.slice(1)} play`,
          detail: `Accuracy ${p.accuracy.toFixed(1)} in the ${p.phase} over ${p.moves} moves, against ${overall.toFixed(1)} overall; ${p.errors} inaccuracies or worse.`,
          score: (overall - p.accuracy) / 10,
          train: p.phase === "endgame" ? "endgames" : p.phase === "opening" ? "openings" : "puzzles",
          params: { phase: p.phase, accuracy: p.accuracy.toFixed(1), moves: p.moves, overall: overall.toFixed(1), errors: p.errors },
        });
    }
    const worst = openings.filter((o) => o.games >= 2 && o.accuracy !== null && overall !== null && o.accuracy < overall - 5).sort((a, b) => a.accuracy! - b.accuracy!)[0];
    if (worst) weaknesses.push({ id: "opening-line", title: `Trouble in ${worst.name}`, detail: `Opening accuracy ${worst.accuracy!.toFixed(1)} over ${worst.games} games, against ${overall!.toFixed(1)} overall.`, score: (overall! - worst.accuracy!) / 15, train: "openings", params: { name: worst.name, accuracy: worst.accuracy!.toFixed(1), games: worst.games, overall: overall!.toFixed(1) } });
    if (counts.blunder > 0) weaknesses.push({ id: "blunders", title: "Blunders", detail: `${counts.blunder} blunders in ${used} game${used === 1 ? "" : "s"} (${(counts.blunder / used).toFixed(1)} per game).`, score: counts.blunder / used / 2, train: "review", params: { n: counts.blunder, games: used, perGame: (counts.blunder / used).toFixed(1) } });
  }
  weaknesses.sort((a, b) => b.score - a.score);
  return { games: used, moves, bothSides, accuracy: overall, counts, phases, missedTactics, hungPieces, openings, weaknesses, trend };
}
