import { Chess } from "chess.js";
import { START_FEN, applyMove, gameStatus, validateFen } from "./position";
import type { GameStatus, MoveInput, PlayedMove } from "./types";

/**
 * A linear game record (mainline only). The app uses the game tree in
 * `tree.ts` (variations, comments, NAGs); this stays as a simple helper.
 */
export interface GameRecord {
  initialFen: string;
  moves: PlayedMove[];
  headers: Record<string, string>;
}

export function newGame(fen: string = START_FEN): GameRecord {
  const v = validateFen(fen);
  if (!v.ok) throw new Error(`Invalid FEN: ${v.error}`);
  const headers: Record<string, string> = {};
  if (fen.trim() !== START_FEN) {
    headers.SetUp = "1";
    headers.FEN = fen.trim();
  }
  return { initialFen: fen.trim(), moves: [], headers };
}

/** FEN after `ply` half-moves (0 = initial position). */
export function fenAt(game: GameRecord, ply: number): string {
  if (ply <= 0) return game.initialFen;
  const m = game.moves[Math.min(ply, game.moves.length) - 1];
  return m ? m.fenAfter : game.initialFen;
}

/** FENs of all positions from the start up to and including `ply`. */
export function fenHistory(game: GameRecord, ply: number): string[] {
  const out = [game.initialFen];
  for (let i = 0; i < Math.min(ply, game.moves.length); i++) out.push(game.moves[i]!.fenAfter);
  return out;
}

export function statusAt(game: GameRecord, ply: number): GameStatus {
  return gameStatus(fenAt(game, ply), fenHistory(game, ply));
}

/**
 * Plays a move at `ply`. If `ply` is before the end of the game the remainder
 * is discarded (mainline-only MVP behaviour), unless the move equals the next
 * mainline move, in which case the record is unchanged.
 * Returns null if the move is illegal or the game is already over at `ply`.
 */
export function playMove(
  game: GameRecord,
  ply: number,
  input: MoveInput | string,
): { game: GameRecord; ply: number; move: PlayedMove } | null {
  const fen = fenAt(game, ply);
  if (statusAt(game, ply).isGameOver) return null;
  const move = applyMove(fen, input);
  if (!move) return null;
  const next = game.moves[ply];
  if (next && next.uci === move.uci) return { game, ply: ply + 1, move: next };
  return {
    game: { ...game, moves: [...game.moves.slice(0, ply), move] },
    ply: ply + 1,
    move,
  };
}

export type PgnImportResult =
  | { ok: true; game: GameRecord }
  | { ok: false; error: string };

/** Imports the first game of a PGN string. Every move is re-validated. */
export function importPgn(pgn: string): PgnImportResult {
  const chess = new Chess();
  try {
    chess.loadPgn(pgn.trim());
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(chess.getHeaders())) if (v != null) headers[k] = String(v);
  const initialFen = headers.FEN && headers.SetUp !== "0" ? headers.FEN : START_FEN;
  let game = newGame(initialFen);
  game = { ...game, headers: { ...game.headers, ...headers } };
  const history = chess.history({ verbose: true });
  let ply = 0;
  for (const h of history) {
    const r = playMove(game, ply, { from: h.from, to: h.to, promotion: h.promotion as never });
    if (!r) return { ok: false, error: `Illegal move in PGN at ply ${ply + 1}: ${h.san}` };
    game = r.game;
    ply = r.ply;
  }
  return { ok: true, game };
}

export function importFen(fen: string): PgnImportResult {
  const v = validateFen(fen);
  if (!v.ok) return { ok: false, error: v.error ?? "Invalid FEN" };
  return { ok: true, game: newGame(fen) };
}

const SEVEN_TAG_ROSTER = ["Event", "Site", "Date", "Round", "White", "Black", "Result"] as const;

/** Exports the game as PGN (mainline). */
export function exportPgn(game: GameRecord): string {
  const status = statusAt(game, game.moves.length);
  const result = game.headers.Result && game.headers.Result !== "*" ? game.headers.Result : status.result;
  const defaults: Record<string, string> = {
    Event: "ChessMind analysis",
    Site: "ChessMind AI",
    Date: "????.??.??",
    Round: "-",
    White: "?",
    Black: "?",
    Result: result,
  };
  const headers: Record<string, string> = { ...defaults, ...game.headers, Result: result };
  const lines: string[] = [];
  for (const k of SEVEN_TAG_ROSTER) lines.push(`[${k} "${escapeTag(headers[k]!)}"]`);
  for (const [k, v] of Object.entries(headers)) {
    if ((SEVEN_TAG_ROSTER as readonly string[]).includes(k)) continue;
    lines.push(`[${k} "${escapeTag(v)}"]`);
  }
  const parts = game.initialFen.split(/\s+/);
  let moveNo = Number(parts[5] ?? 1) || 1;
  let white = parts[1] !== "b";
  const tokens: string[] = [];
  game.moves.forEach((m, i) => {
    if (white) tokens.push(`${moveNo}.`);
    else if (i === 0) tokens.push(`${moveNo}...`);
    tokens.push(m.san);
    if (!white) moveNo++;
    white = !white;
  });
  tokens.push(result);
  return `${lines.join("\n")}\n\n${wrap(tokens.join(" "), 80)}\n`;
}

function escapeTag(v: string): string {
  return v.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function wrap(text: string, width: number): string {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line && line.length + 1 + word.length > width) {
      out.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out.join("\n");
}
