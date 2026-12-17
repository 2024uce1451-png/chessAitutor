import { Chess, type Square as CjsSquare } from "chess.js";

/**
 * Rules-derived heatmaps (no engine, no estimates):
 *  - control: for each square, how many white pieces attack it minus how many
 *    black pieces do (chess.js `attackers`, so pins are not considered);
 *  - mobility: for each piece, how many legal moves it has right now (side to
 *    move only, since only that side has legal moves).
 */
export interface SquareControl {
  square: string;
  white: number;
  black: number;
}

const FILES = "abcdefgh";

export function controlMap(fen: string): SquareControl[] {
  const c = new Chess(fen);
  const out: SquareControl[] = [];
  for (let r = 8; r >= 1; r--)
    for (const f of FILES) {
      const sq = `${f}${r}` as CjsSquare;
      out.push({ square: sq, white: c.attackers(sq, "w").length, black: c.attackers(sq, "b").length });
    }
  return out;
}

export function mobilityMap(fen: string): { square: string; moves: number }[] {
  const c = new Chess(fen);
  const by = new Map<string, number>();
  for (const m of c.moves({ verbose: true })) by.set(m.from, (by.get(m.from) ?? 0) + 1);
  return [...by.entries()].map(([square, moves]) => ({ square, moves }));
}

/** Totals for a one-line summary: squares each side controls more strongly. */
export function controlSummary(map: SquareControl[]): { white: number; black: number; contested: number } {
  let white = 0;
  let black = 0;
  let contested = 0;
  for (const s of map) {
    if (s.white > s.black) white++;
    else if (s.black > s.white) black++;
    else if (s.white > 0) contested++;
  }
  return { white, black, contested };
}
