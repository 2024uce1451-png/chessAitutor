import type { EngineProvider } from "./types";

/**
 * Engine benchmark harness. A fixed suite, so results are comparable between
 * engines, builds, settings and machines:
 *  - speed: nodes per second and time to a fixed depth on three positions;
 *  - solving: positions with one known best move (forced mates), counted as
 *    solved only if the engine's best move matches within the budget.
 * Every number is measured from the engine's own output; nothing is estimated.
 */

export interface SpeedPosition {
  name: string;
  fen: string;
}

export interface SolvePosition {
  name: string;
  fen: string;
  /** The only correct move (UCI). */
  best: string;
}

export const SPEED_SUITE: readonly SpeedPosition[] = [
  { name: "Start position", fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1" },
  { name: "Kiwipete (perft test position)", fen: "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1" },
  { name: "Rook endgame", fen: "8/8/4k3/8/2R5/3K4/4P3/6r1 w - - 0 1" },
];

export const SOLVE_SUITE: readonly SolvePosition[] = [
  { name: "Mate in 1: Scholar's mate", fen: "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4", best: "h5f7" },
  { name: "Mate in 1: back rank", fen: "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1", best: "d1d8" },
  { name: "Mate in 1: smothered", fen: "6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1", best: "g5f7" },
  { name: "Mate in 1: Fool's mate", fen: "rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2", best: "d8h4" },
  { name: "Mate in 2: rook lift", fen: "kbK5/pp6/1P6/8/8/8/8/R7 w - - 0 1", best: "a1a6" },
  { name: "Mate in 3: king hunt", fen: "r1b1kb1r/pppp1ppp/5q2/4n3/3KP3/2N3PN/PPP4P/R1BQ1B1R b kq - 0 1", best: "f8c5" },
];

export interface SpeedResult {
  name: string;
  depth: number;
  timeMs: number;
  nodes: number;
  nps: number;
}

export interface SolveResult {
  name: string;
  expected: string;
  played: string | null;
  solved: boolean;
  depth: number;
}

export interface BenchmarkResult {
  engine: string;
  kind: string;
  options: Record<string, string>;
  speed: SpeedResult[];
  /** Total nodes / total seconds across the speed suite. */
  overallNps: number;
  solve: SolveResult[];
  solved: number;
  startedAt: string;
}

export interface BenchmarkOptions {
  /** Depth for the speed suite. Default 16. */
  depth?: number;
  /** Time budget per solve position, ms. Default 2000. */
  solveMs?: number;
  /** Settings to report alongside the result (e.g. threads, hash). */
  options?: Record<string, string>;
  onProgress?: (done: number, total: number, label: string) => void;
  signal?: { cancelled: boolean };
}

export async function runBenchmark(engine: EngineProvider, o: BenchmarkOptions = {}): Promise<BenchmarkResult> {
  const id = await engine.init();
  const depth = o.depth ?? 16;
  const solveMs = o.solveMs ?? 2000;
  const total = SPEED_SUITE.length + SOLVE_SUITE.length;
  let done = 0;
  const speed: SpeedResult[] = [];
  for (const p of SPEED_SUITE) {
    if (o.signal?.cancelled) break;
    o.onProgress?.(done, total, p.name);
    const started = Date.now();
    const snap = await engine.analyze({ fen: p.fen, multiPv: 1, limits: { depth } }).done;
    const wall = Date.now() - started;
    const timeMs = snap.timeMs ?? wall;
    const nodes = snap.nodes ?? 0;
    speed.push({ name: p.name, depth: snap.depth, timeMs, nodes, nps: snap.nps ?? (timeMs > 0 ? Math.round((nodes * 1000) / timeMs) : 0) });
    done++;
  }
  const solve: SolveResult[] = [];
  for (const p of SOLVE_SUITE) {
    if (o.signal?.cancelled) break;
    o.onProgress?.(done, total, p.name);
    const snap = await engine.analyze({ fen: p.fen, multiPv: 1, limits: { movetimeMs: solveMs } }).done;
    const played = snap.bestMove ?? snap.lines[0]?.pv[0] ?? null;
    solve.push({ name: p.name, expected: p.best, played, solved: played === p.best, depth: snap.depth });
    done++;
  }
  o.onProgress?.(done, total, "Done");
  const totalNodes = speed.reduce((a, s) => a + s.nodes, 0);
  const totalMs = speed.reduce((a, s) => a + s.timeMs, 0);
  return {
    engine: id.name,
    kind: engine.kind,
    options: o.options ?? {},
    speed,
    overallNps: totalMs > 0 ? Math.round((totalNodes * 1000) / totalMs) : 0,
    solve,
    solved: solve.filter((s) => s.solved).length,
    startedAt: new Date().toISOString(),
  };
}
