import { Chess } from "chess.js";

/** Opening statistics for one player from their games (no engine): what they play and how they score. */
export interface LineStat {
  /** SAN moves from the start. */
  moves: string[];
  games: number;
  /** The player's score in these games, 0..1 (win 1, draw 0.5). */
  score: number;
}

export interface OpponentProfile {
  player: string;
  games: number;
  asWhite: { games: number; score: number; lines: LineStat[] };
  asBlack: { games: number; score: number; lines: LineStat[] };
}

function headers(pgn: string): Record<string, string> {
  const h: Record<string, string> = {};
  for (const m of pgn.matchAll(/^\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]/gm)) h[m[1]!] = m[2]!;
  return h;
}

/**
 * Aggregates the first `plies` half-moves of each game in which `player`
 * took part, separately for their games as White and as Black. Lines are
 * listed at every length (1..plies) so the UI can show a tree.
 */
export function opponentProfile(player: string, pgns: string[], plies = 6): OpponentProfile {
  const me = player.trim().toLowerCase();
  const sides = { w: new Map<string, { games: number; pts: number }>(), b: new Map<string, { games: number; pts: number }>() };
  const tot = { w: { games: 0, pts: 0 }, b: { games: 0, pts: 0 } };
  for (const pgn of pgns) {
    const h = headers(pgn);
    const color = h.White?.toLowerCase() === me ? "w" : h.Black?.toLowerCase() === me ? "b" : null;
    if (!color || h.SetUp === "1" || (h.Variant && h.Variant !== "Standard")) continue;
    const c = new Chess();
    try {
      c.loadPgn(pgn);
    } catch {
      continue;
    }
    const sans = c.history().slice(0, plies);
    const res = h.Result;
    const pts = res === "1/2-1/2" ? 0.5 : (res === "1-0" && color === "w") || (res === "0-1" && color === "b") ? 1 : res === "*" ? 0.5 : 0;
    tot[color].games++;
    tot[color].pts += pts;
    for (let k = 1; k <= sans.length; k++) {
      const key = sans.slice(0, k).join(" ");
      const s = sides[color].get(key) ?? { games: 0, pts: 0 };
      s.games++;
      s.pts += pts;
      sides[color].set(key, s);
    }
  }
  const lines = (m: Map<string, { games: number; pts: number }>) =>
    [...m.entries()].map(([k, v]) => ({ moves: k.split(" "), games: v.games, score: v.pts / v.games })).sort((a, b) => b.games - a.games || a.moves.length - b.moves.length);
  return {
    player,
    games: tot.w.games + tot.b.games,
    asWhite: { games: tot.w.games, score: tot.w.games ? tot.w.pts / tot.w.games : 0, lines: lines(sides.w) },
    asBlack: { games: tot.b.games, score: tot.b.games ? tot.b.pts / tot.b.games : 0, lines: lines(sides.b) },
  };
}

/** Children of a line in a profile: the next moves seen after `prefix`, most frequent first. */
export function nextMoves(lines: LineStat[], prefix: string[]): LineStat[] {
  return lines.filter((l) => l.moves.length === prefix.length + 1 && prefix.every((m, i) => l.moves[i] === m)).sort((a, b) => b.games - a.games);
}
