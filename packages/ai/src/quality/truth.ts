import { Chess } from "chess.js";
import type { EngineScore } from "@chessmind/engine";
import type { FactLine } from "../facts";

/**
 * Stockfish's view of every benchmark position, written by
 * `pnpm coach:bench --refresh-truth` and committed, so scoring runs offline and
 * gives the same numbers on every machine. Nothing in here is typed by hand.
 */
export interface TruthEntry {
  id: string;
  fen: string;
  /** Lines in `fen` (scores from White's view), best first. */
  lines: FactLine[];
  /** For move-focus positions: the move (UCI) and the engine lines after it. */
  move?: string;
  afterLines?: FactLine[];
  /** The engine's first choice in `fen`, in SAN. */
  bestSan: string | null;
}

export interface GroundTruth {
  engine: string;
  depth: number;
  multiPv: number;
  generatedAt: string;
  entries: TruthEntry[];
}

/** Engine score as centipawns from White's view; mates become ±(100000 - distance). */
export function cpWhite(s: EngineScore): number {
  if (s.kind === "mate") return s.value > 0 ? 100000 - s.value : -100000 - s.value;
  return s.value;
}

/** The position after a UCI move, and whether the game is over there (no engine lines to get). */
export function positionAfter(fen: string, move: string): { fen: string; gameOver: boolean } {
  const c = new Chess(fen);
  c.move({ from: move.slice(0, 2), to: move.slice(2, 4), ...(move.length > 4 ? { promotion: move[4] } : {}) });
  return { fen: c.fen(), gameOver: c.isGameOver() };
}
