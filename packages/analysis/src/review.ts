import { gameStatus, mainline, pathTo, fenAtNode, pvToSan, ROOT_ID, setComment, toggleNag, type GameTree, type PlayedMove } from "@chessmind/core";
import { expectedScoreWhite, searchToDepth, type AnalysisLine, type EngineProvider, type EngineScore, type Wdl } from "@chessmind/engine";

/**
 * Game review: every position of the main line is analysed at a fixed budget,
 * then each move is classified by how much of the mover's expected score it
 * gave away. All inputs are the engine's own numbers; the thresholds below
 * are ChessMind's documented choices and are shown to the user.
 */

/** Classification thresholds, as loss of the mover's expected score (0..1). */
export const THRESHOLDS = {
  excellent: 0.02,
  good: 0.05,
  inaccuracy: 0.1,
  mistake: 0.2,
} as const;

/** A best move counts as an "only move" if the second-best line is at least this much worse. */
export const ONLY_MOVE_GAP = 0.2;

export type MoveClass = "best" | "only" | "excellent" | "good" | "inaccuracy" | "mistake" | "blunder";

export const CLASS_INFO: Record<MoveClass, { label: string; symbol: string; nag?: number; rule: string }> = {
  only: { label: "Only move", symbol: "□", nag: 7, rule: `Engine's best move, and every other move loses at least ${ONLY_MOVE_GAP * 100} points of expected score` },
  best: { label: "Best", symbol: "★", rule: "The engine's first choice" },
  excellent: { label: "Excellent", symbol: "", rule: `Loses under ${THRESHOLDS.excellent * 100} points` },
  good: { label: "Good", symbol: "", rule: `Loses ${THRESHOLDS.excellent * 100}–${THRESHOLDS.good * 100} points` },
  inaccuracy: { label: "Inaccuracy", symbol: "?!", nag: 6, rule: `Loses ${THRESHOLDS.good * 100}–${THRESHOLDS.inaccuracy * 100} points` },
  mistake: { label: "Mistake", symbol: "?", nag: 2, rule: `Loses ${THRESHOLDS.inaccuracy * 100}–${THRESHOLDS.mistake * 100} points` },
  blunder: { label: "Blunder", symbol: "??", nag: 4, rule: `Loses ${THRESHOLDS.mistake * 100} points or more` },
};

/** What the engine said about one position. */
export interface PositionEval {
  fen: string;
  depth: number;
  /** Best line first, then the second best when MultiPV 2 found one. */
  lines: { pv: string[]; scoreWhite: EngineScore; wdlWhite?: Wdl }[];
  /** Set for finished games: the result from the rules, not the engine. */
  terminal?: "1-0" | "0-1" | "1/2-1/2";
}

export interface ReviewedMove {
  ply: number;
  nodeId: string;
  san: string;
  uci: string;
  color: "w" | "b";
  fenBefore: string;
  /** Mover's expected score before the move (best play) and after it. */
  before: number;
  after: number;
  loss: number;
  cls: MoveClass;
  /** Engine's best move in the position before (UCI) and its SAN, if different from the move played. */
  bestUci: string | null;
  /** 0..100, from the loss with the formula below. */
  accuracy: number;
}

export interface GameReview {
  engine: string;
  depth: number;
  createdAt: string;
  positions: PositionEval[];
  moves: ReviewedMove[];
  accuracy: { w: number | null; b: number | null };
  counts: { w: Record<MoveClass, number>; b: Record<MoveClass, number> };
  /** Plies (1-based index into moves) of the biggest swings, largest first. */
  critical: number[];
}

/** White's expected score in a position: the result if the game is over, else the engine's best line. */
export function positionExpectation(p: PositionEval): number {
  if (p.terminal) return p.terminal === "1-0" ? 1 : p.terminal === "0-1" ? 0 : 0.5;
  const top = p.lines[0];
  if (!top) return 0.5;
  return expectedScoreWhite(top.scoreWhite, top.wdlWhite).value;
}

/**
 * Per-move accuracy from the loss of expected score, using the curve Lichess
 * publishes for its accuracy metric (applied here to the engine's expected
 * score in percentage points): 103.1668 · e^(−0.04354 · loss) − 3.1669, clamped to 0..100.
 */
export function moveAccuracy(loss: number): number {
  const pts = Math.max(0, loss) * 100;
  const a = 103.1668100711649 * Math.exp(-0.04354415386753951 * pts) - 3.166924740191411;
  return Math.max(0, Math.min(100, a));
}

export function classify(loss: number, isBest: boolean, onlyMove: boolean): MoveClass {
  if (isBest) return onlyMove ? "only" : "best";
  if (loss < THRESHOLDS.excellent) return "excellent";
  if (loss < THRESHOLDS.good) return "good";
  if (loss < THRESHOLDS.inaccuracy) return "inaccuracy";
  if (loss < THRESHOLDS.mistake) return "mistake";
  return "blunder";
}

const emptyCounts = (): Record<MoveClass, number> => ({ best: 0, only: 0, excellent: 0, good: 0, inaccuracy: 0, mistake: 0, blunder: 0 });

/** Builds the review from per-position engine results (one per main-line position, start included). */
export function buildReview(tree: GameTree, positions: PositionEval[], engine: string, depth: number): GameReview {
  const ids = mainline(tree);
  const moves: ReviewedMove[] = [];
  const counts = { w: emptyCounts(), b: emptyCounts() };
  for (let i = 0; i < ids.length; i++) {
    const before = positions[i];
    const after = positions[i + 1];
    if (!before || !after) break;
    const node = tree.nodes[ids[i]!]!;
    const m = node.move as PlayedMove;
    const sign = m.color === "w" ? 1 : -1;
    const eb = positionExpectation(before);
    const ea = positionExpectation(after);
    const moverBefore = sign === 1 ? eb : 1 - eb;
    const moverAfter = sign === 1 ? ea : 1 - ea;
    const loss = Math.max(0, moverBefore - moverAfter);
    const bestUci = before.lines[0]?.pv[0] ?? null;
    const isBest = bestUci === m.uci;
    let onlyMove = false;
    if (isBest && before.lines[1]) {
      const second = expectedScoreWhite(before.lines[1].scoreWhite, before.lines[1].wdlWhite).value;
      const moverSecond = sign === 1 ? second : 1 - second;
      onlyMove = moverBefore - moverSecond >= ONLY_MOVE_GAP;
    }
    const cls = classify(loss, isBest, onlyMove);
    counts[m.color][cls]++;
    moves.push({
      ply: i + 1,
      nodeId: node.id,
      san: m.san,
      uci: m.uci,
      color: m.color,
      fenBefore: m.fenBefore,
      before: moverBefore,
      after: moverAfter,
      loss,
      cls,
      bestUci: isBest ? null : bestUci,
      accuracy: moveAccuracy(loss),
    });
  }
  const mean = (c: "w" | "b") => {
    const xs = moves.filter((m) => m.color === c).map((m) => m.accuracy);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  };
  const critical = [...moves]
    .filter((m) => m.loss >= THRESHOLDS.inaccuracy)
    .sort((a, b) => b.loss - a.loss)
    .slice(0, 5)
    .map((m) => m.ply);
  return { engine, depth, createdAt: new Date().toISOString(), positions, moves, accuracy: { w: mean("w"), b: mean("b") }, counts, critical };
}

export interface ReviewRunOptions {
  depth: number;
  onProgress?: (done: number, total: number) => void;
  signal?: { cancelled: boolean };
  /** Reuse results already known (e.g. the position cache), keyed by FEN, if at least this deep. */
  known?: (fen: string) => PositionEval | undefined;
  /** Called for every fresh engine result, e.g. to store it in the position cache. */
  onPosition?: (p: PositionEval, line: AnalysisLine | undefined, engineName: string) => void;
}

/** Analyses every main-line position (MultiPV 2, fixed depth) and builds the review. */
export async function reviewGame(engine: EngineProvider, tree: GameTree, o: ReviewRunOptions): Promise<GameReview | null> {
  const id = await engine.init();
  const ids = mainline(tree);
  const all = [ROOT_ID, ...ids];
  const positions: PositionEval[] = [];
  for (let k = 0; k < all.length; k++) {
    if (o.signal?.cancelled) return null;
    o.onProgress?.(k, all.length);
    const nodeId = all[k]!;
    const fen = fenAtNode(tree, nodeId);
    const path = pathTo(tree, nodeId);
    const history = [tree.initialFen, ...path.map((p) => tree.nodes[p]!.move!.fenAfter)];
    const st = gameStatus(fen, history);
    if (st.isGameOver) {
      positions.push({ fen, depth: 0, lines: [], terminal: st.result === "*" ? "1/2-1/2" : st.result });
      continue;
    }
    const cached = o.known?.(fen);
    if (cached && cached.depth >= o.depth && cached.lines.length >= 2) {
      positions.push(cached);
      continue;
    }
    const snap = await searchToDepth(
      engine,
      { fen, history: { startFen: tree.initialFen, moves: path.map((p) => tree.nodes[p]!.move!.uci) }, multiPv: 2, limits: { depth: o.depth } },
      () => !!o.signal?.cancelled,
    );
    if (o.signal?.cancelled) return null;
    const lines = snap.lines
      .filter((l) => !l.scoreWhite.bound)
      .slice(0, 2)
      .map((l) => ({ pv: l.pv.slice(0, 12), scoreWhite: { kind: l.scoreWhite.kind, value: l.scoreWhite.value } as EngineScore, ...(l.wdlWhite ? { wdlWhite: l.wdlWhite } : {}) }));
    const p: PositionEval = { fen, depth: snap.depth, lines };
    positions.push(p);
    o.onPosition?.(p, snap.lines[0], id.name);
  }
  o.onProgress?.(all.length, all.length);
  return buildReview(tree, positions, id.name, o.depth);
}

/** SAN of a UCI move in a position, or the UCI string if it does not convert. */
function sanOf(fen: string, uci: string): string {
  return pvToSan(fen, [uci]).san[0] ?? uci;
}

/** The engine's preferred move in SAN, for display. */
export function bestSan(m: ReviewedMove): string | null {
  return m.bestUci ? sanOf(m.fenBefore, m.bestUci) : null;
}

/**
 * Copies the review into the game as standard PGN annotations: ?!, ? and ??
 * on inaccuracies, mistakes and blunders, □ on only moves, and a comment
 * naming the engine's preferred move and the depth. Existing annotations on
 * other moves are kept; on reviewed moves the move-assessment NAG is replaced.
 */
export function annotateTree(tree: GameTree, review: GameReview): GameTree {
  const ids = mainline(tree);
  let t = tree;
  for (const m of review.moves) {
    const id = ids[m.ply - 1];
    if (!id || t.nodes[id]?.move?.uci !== m.uci) continue;
    const nag = CLASS_INFO[m.cls].nag;
    if (nag !== undefined && !t.nodes[id]!.nags.includes(nag)) t = toggleNag(t, id, nag);
    if (m.cls === "inaccuracy" || m.cls === "mistake" || m.cls === "blunder") {
      const best = bestSan(m);
      const note = `${CLASS_INFO[m.cls].label}: loses ${Math.round(m.loss * 100)} points of expected score.${best ? ` Best was ${best}` : ""} (${review.engine}, depth ${review.depth})`;
      const old = t.nodes[id]!.comment;
      t = setComment(t, id, old ? `${old} ${note}` : note);
    }
  }
  return t;
}
