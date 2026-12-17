export type Color = "w" | "b";
export type PieceSymbol = "p" | "n" | "b" | "r" | "q" | "k";
export type PromotionPiece = "q" | "r" | "b" | "n";
/** Algebraic square name, e.g. "e4". */
export type Square = string;

export interface Piece {
  color: Color;
  type: PieceSymbol;
}

/** A move request coming from the UI or an engine. */
export interface MoveInput {
  from: Square;
  to: Square;
  promotion?: PromotionPiece;
}

/** A move that has been validated and played by chess.js. */
export interface PlayedMove {
  san: string;
  uci: string;
  from: Square;
  to: Square;
  promotion?: PromotionPiece;
  color: Color;
  piece: PieceSymbol;
  captured?: PieceSymbol;
  /** FEN before the move. */
  fenBefore: string;
  /** FEN after the move. */
  fenAfter: string;
}

export type GameResult = "1-0" | "0-1" | "1/2-1/2" | "*";

export interface GameStatus {
  turn: Color;
  inCheck: boolean;
  isCheckmate: boolean;
  isStalemate: boolean;
  isInsufficientMaterial: boolean;
  isThreefoldRepetition: boolean;
  isFiftyMoveRule: boolean;
  isDraw: boolean;
  isGameOver: boolean;
  result: GameResult;
}
