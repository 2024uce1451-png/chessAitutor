/**
 * Endgame tablebase lookups via the public Lichess tablebase API
 * (Syzygy + Gaviota, up to 7 pieces). Results are exact game-theoretic
 * values, not engine estimates.
 */
export const TABLEBASE_URL = "https://tablebase.lichess.ovh/standard";

export type TbCategory = "win" | "loss" | "draw" | "cursed-win" | "blessed-loss" | "maybe-win" | "maybe-loss" | "syzygy-win" | "syzygy-loss" | "unknown";

export interface TbMove {
  uci: string;
  san: string;
  /** From the point of view of the side to move AFTER this move. */
  category: TbCategory;
  dtz: number | null;
  dtm: number | null;
}

export interface TbResult {
  /** From the point of view of the side to move. */
  category: TbCategory;
  dtz: number | null;
  dtm: number | null;
  checkmate: boolean;
  stalemate: boolean;
  /** Best first, as the API orders them. */
  moves: TbMove[];
}

export function pieceCount(fen: string): number {
  return (fen.split(" ")[0]!.match(/[pnbrqk]/gi) ?? []).length;
}

export async function probeTablebase(fen: string, o: { fetch?: typeof fetch; signal?: AbortSignal } = {}): Promise<TbResult> {
  if (pieceCount(fen) > 7) throw new Error("Tablebases cover positions with up to 7 pieces.");
  const f = o.fetch ?? fetch;
  let r: Response;
  try {
    r = await f(`${TABLEBASE_URL}?fen=${encodeURIComponent(fen.replace(/ /g, "_"))}`, { signal: o.signal });
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") throw e;
    throw new Error("Could not reach the Lichess tablebase. Check your internet connection; the trainer will use the engine meanwhile.");
  }
  if (r.status === 429) throw new Error("The Lichess tablebase is busy (too many requests). Wait a moment and try again.");
  if (r.status === 400) throw new Error("The tablebase cannot read this position (it may be illegal).");
  if (!r.ok) throw new Error(`The Lichess tablebase answered ${r.status}. Try again in a moment.`);
  const j = (await r.json()) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" ? v : null);
  const cat = (v: unknown): TbCategory => (typeof v === "string" ? (v as TbCategory) : "unknown");
  return {
    category: cat(j.category),
    dtz: num(j.dtz),
    dtm: num(j.dtm),
    checkmate: j.checkmate === true,
    stalemate: j.stalemate === true,
    moves: (Array.isArray(j.moves) ? j.moves : []).map((m: Record<string, unknown>) => ({ uci: String(m.uci), san: String(m.san), category: cat(m.category), dtz: num(m.dtz), dtm: num(m.dtm) })),
  };
}

/** Words for a result, from the point of view of `side` ("White"/"Black") when it is the side to move. */
export function describeTb(r: TbResult, side: string): string {
  if (r.checkmate) return `${side} is checkmated.`;
  if (r.stalemate) return "Stalemate: draw.";
  const dtm = r.dtm !== null ? ` (mate in ${Math.ceil(Math.abs(r.dtm) / 2)} with best play)` : "";
  switch (r.category) {
    case "win":
    case "syzygy-win": return `${side} to move wins${dtm}.`;
    case "loss":
    case "syzygy-loss": return `${side} to move loses${dtm}.`;
    case "maybe-win": return `${side} to move probably wins (the 50-move rule may interfere).`;
    case "maybe-loss": return `${side} to move probably loses (the 50-move rule may interfere).`;
    case "draw": return "Draw with best play.";
    case "cursed-win": return `${side} wins, but only after the 50-move rule would allow a draw.`;
    case "blessed-loss": return `${side} loses, but the 50-move rule saves them.`;
    default: return "The tablebase does not know this position.";
  }
}

export interface EndgameExercise {
  id: string;
  title: string;
  fen: string;
  goal: "win" | "draw";
  /** The side the user plays. */
  user: "w" | "b";
  hint: string;
}

/** Exercises for the stronger side (or the defender for "draw"). All are 7 pieces or fewer. */
export const ENDGAMES: EndgameExercise[] = [
  { id: "kqk", title: "Queen mate", fen: "8/8/8/4k3/8/8/8/3QK3 w - - 0 1", goal: "win", user: "w", hint: "Use the queen to shrink the king's box a knight's move away, then bring your king. Watch for stalemate." },
  { id: "krk", title: "Rook mate", fen: "8/8/8/4k3/8/8/8/R3K3 w - - 0 1", goal: "win", user: "w", hint: "Cut the king off with the rook, use your king to take the opposition, check on the edge." },
  { id: "kbbk", title: "Two bishops mate", fen: "8/8/8/4k3/8/8/8/2B1KB2 w - - 0 1", goal: "win", user: "w", hint: "Bishops side by side make a wall; drive the king to a corner with your king's help." },
  { id: "kpk", title: "King and pawn: king in front", fen: "4k3/8/4K3/4P3/8/8/8/8 w - - 0 1", goal: "win", user: "w", hint: "With your king on the sixth rank in front of the pawn you win whoever moves; keep the opposition." },
  { id: "kpk-opp", title: "King and pawn: defend", fen: "8/8/8/4k3/8/4K3/4P3/8 w - - 0 1", goal: "draw", user: "b", hint: "You are Black. Keep the opposition in front of the pawn and you hold the draw." },
  { id: "lucena", title: "Lucena position", fen: "1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1", goal: "win", user: "w", hint: "Drive the black king away with a check, then build a bridge with your rook on the fourth rank." },
  { id: "kbnk", title: "Bishop and knight mate", fen: "8/8/8/4k3/8/8/8/2B1KN2 w - - 0 1", goal: "win", user: "w", hint: "Hardest basic mate: drive the king to a corner of your bishop's colour (W manoeuvre with the knight)." },
];
