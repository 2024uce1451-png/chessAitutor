import { Chess, validateFen as cjsValidateFen, DEFAULT_POSITION } from "chess.js";
import type {
  GameStatus,
  MoveInput,
  Piece,
  PlayedMove,
  PromotionPiece,
  Square,
} from "./types";

export const START_FEN = DEFAULT_POSITION;

const UCI_RE = /^([a-h][1-8])([a-h][1-8])([qrbn])?$/;

export interface FenValidation {
  ok: boolean;
  error?: string;
}

/** Validates a FEN string using chess.js rules (structure, kings, side to move, etc.). */
export function validateFen(fen: string): FenValidation {
  const r = cjsValidateFen(fen.trim());
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}

function load(fen: string): Chess {
  const v = validateFen(fen);
  if (!v.ok) throw new Error(`Invalid FEN: ${v.error}`);
  return new Chess(fen.trim());
}

/** Parses a UCI move string ("e2e4", "e7e8q"). Returns null for malformed strings. */
export function parseUciMove(uci: string): MoveInput | null {
  const m = UCI_RE.exec(uci.trim());
  if (!m) return null;
  const [, from, to, promo] = m;
  return { from: from!, to: to!, ...(promo ? { promotion: promo as PromotionPiece } : {}) };
}

export function moveToUci(m: MoveInput): string {
  return `${m.from}${m.to}${m.promotion ?? ""}`;
}

/**
 * Plays a move on a position if, and only if, it is legal.
 * Returns null for illegal moves; never throws for illegal input.
 */
export function applyMove(fen: string, input: MoveInput | string): PlayedMove | null {
  const chess = load(fen);
  const move = typeof input === "string" ? parseUciMove(input) : input;
  if (!move) return null;
  // chess.js accepts a missing promotion for pawn-to-last-rank and defaults it;
  // we require it to be explicit so the UI must ask the user.
  if (isPromotionMove(fen, move) && !move.promotion) return null;
  let result;
  try {
    result = chess.move({ from: move.from, to: move.to, promotion: move.promotion });
  } catch {
    return null;
  }
  return {
    san: result.san,
    uci: moveToUci({ from: result.from, to: result.to, promotion: result.promotion as PromotionPiece | undefined }),
    from: result.from,
    to: result.to,
    ...(result.promotion ? { promotion: result.promotion as PromotionPiece } : {}),
    color: result.color,
    piece: result.piece,
    ...(result.captured ? { captured: result.captured } : {}),
    fenBefore: result.before,
    fenAfter: result.after,
  };
}

/** Plays a SAN move ("Nf3", "exd5", "O-O") if legal. */
export function applySan(fen: string, san: string): PlayedMove | null {
  const chess = load(fen);
  try {
    const r = chess.move(san);
    return applyMove(fen, { from: r.from, to: r.to, promotion: r.promotion as PromotionPiece | undefined });
  } catch {
    return null;
  }
}

/** Legal destination squares for the piece on `from`. Empty if none / wrong side to move. */
export function legalDestinations(fen: string, from: Square): Square[] {
  const chess = load(fen);
  const moves = chess.moves({ square: from as never, verbose: true });
  return [...new Set(moves.map((m) => m.to))];
}

/** All legal moves in UCI notation. */
export function legalMovesUci(fen: string): string[] {
  const chess = load(fen);
  return chess
    .moves({ verbose: true })
    .map((m) => moveToUci({ from: m.from, to: m.to, promotion: m.promotion as PromotionPiece | undefined }));
}

/** True if moving from→to is a (pseudo-)legal pawn promotion in this position. */
export function isPromotionMove(fen: string, m: Pick<MoveInput, "from" | "to">): boolean {
  const chess = load(fen);
  return chess
    .moves({ square: m.from as never, verbose: true })
    .some((x) => x.to === m.to && !!x.promotion);
}

/** 8x8 board, rank 8 first (index 0) to rank 1, file a..h. */
export function boardFromFen(fen: string): (Piece | null)[][] {
  const chess = load(fen);
  return chess.board().map((row) => row.map((sq) => (sq ? { color: sq.color, type: sq.type } : null)));
}

export function sideToMove(fen: string): "w" | "b" {
  return fen.trim().split(/\s+/)[1] === "b" ? "b" : "w";
}

/**
 * Game status for `fen`. Pass the FENs of earlier positions in the game as
 * `history` to enable threefold-repetition detection.
 */
export function gameStatus(fen: string, history: string[] = []): GameStatus {
  const chess = load(fen);
  const isThreefold = countRepetitions(fen, history) >= 3;
  const isCheckmate = chess.isCheckmate();
  const isStalemate = chess.isStalemate();
  const isInsufficientMaterial = chess.isInsufficientMaterial();
  const halfmove = Number(fen.trim().split(/\s+/)[4] ?? 0);
  const isFiftyMoveRule = halfmove >= 100 && !isCheckmate;
  const isDraw = isStalemate || isInsufficientMaterial || isFiftyMoveRule || isThreefold;
  const turn = chess.turn();
  return {
    turn,
    inCheck: chess.inCheck(),
    isCheckmate,
    isStalemate,
    isInsufficientMaterial,
    isThreefoldRepetition: isThreefold,
    isFiftyMoveRule,
    isDraw,
    isGameOver: isCheckmate || isDraw,
    result: isCheckmate ? (turn === "w" ? "0-1" : "1-0") : isDraw ? "1/2-1/2" : "*",
  };
}

/** Position identity for repetition: placement, side, castling, en passant. */
export function positionKey(fen: string): string {
  return fen.trim().split(/\s+/).slice(0, 4).join(" ");
}

function countRepetitions(fen: string, history: string[]): number {
  const key = positionKey(fen);
  const all = history.includes(fen) ? history : [...history, fen];
  return all.filter((f) => positionKey(f) === key).length;
}

export interface PvConversion {
  /** SAN moves for the legal prefix of the PV. */
  san: string[];
  /** Number of PV moves that were legal and converted. */
  convertedCount: number;
  /** Index of the first illegal/malformed PV move, if any. */
  invalidAt?: number;
}

/**
 * Converts an engine PV (UCI moves) into SAN, validating each move with chess.js.
 * Stops at the first illegal move instead of guessing, so the UI never shows a
 * line the engine did not (legally) produce.
 */
export function pvToSan(fen: string, pv: readonly string[]): PvConversion {
  const san: string[] = [];
  let cur = fen;
  for (let i = 0; i < pv.length; i++) {
    const played = applyMove(cur, pv[i]!);
    if (!played) return { san, convertedCount: i, invalidAt: i };
    san.push(played.san);
    cur = played.fenAfter;
  }
  return { san, convertedCount: pv.length };
}

/** Formats SAN moves with move numbers, e.g. "12. Nf3 Nc6 13. d4" or "12... Nc6 13. d4". */
export function formatSanLine(fen: string, san: readonly string[]): string {
  const parts = fen.trim().split(/\s+/);
  let moveNo = Number(parts[5] ?? 1) || 1;
  let white = parts[1] !== "b";
  const out: string[] = [];
  san.forEach((m, i) => {
    if (white) out.push(`${moveNo}. ${m}`);
    else out.push(i === 0 ? `${moveNo}... ${m}` : m);
    if (!white) moveNo++;
    white = !white;
  });
  return out.join(" ");
}
