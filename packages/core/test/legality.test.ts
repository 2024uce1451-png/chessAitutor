import { describe, expect, it } from "vitest";
import {
  START_FEN,
  applyMove,
  applySan,
  formatSanLine,
  gameStatus,
  isPromotionMove,
  legalDestinations,
  legalMovesUci,
  parseUciMove,
  pvToSan,
  validateFen,
} from "../src";

const KIWIPETE = "r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1";

function perft(fen: string, depth: number): number {
  if (depth === 0) return 1;
  let n = 0;
  for (const m of legalMovesUci(fen)) n += perft(applyMove(fen, m)!.fenAfter, depth - 1);
  return n;
}

describe("move generation", () => {
  it("matches known perft counts (start position)", () => {
    expect(perft(START_FEN, 1)).toBe(20);
    expect(perft(START_FEN, 2)).toBe(400);
    expect(perft(START_FEN, 3)).toBe(8902);
  });

  it("matches known perft counts (Kiwipete: castling, en passant, promotions, pins)", () => {
    expect(perft(KIWIPETE, 1)).toBe(48);
    expect(perft(KIWIPETE, 2)).toBe(2039);
  });

  it("lists legal destinations only for the side to move", () => {
    expect(legalDestinations(START_FEN, "e2").sort()).toEqual(["e3", "e4"]);
    expect(legalDestinations(START_FEN, "g1").sort()).toEqual(["f3", "h3"]);
    expect(legalDestinations(START_FEN, "e7")).toEqual([]);
    expect(legalDestinations(START_FEN, "e4")).toEqual([]);
  });
});

describe("move legality", () => {
  it("plays legal moves and reports SAN/UCI/FEN", () => {
    const m = applyMove(START_FEN, "e2e4")!;
    expect(m.san).toBe("e4");
    expect(m.uci).toBe("e2e4");
    expect(m.fenAfter).toBe("rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1");
  });

  it("rejects illegal and malformed moves without throwing", () => {
    expect(applyMove(START_FEN, "e2e5")).toBeNull();
    expect(applyMove(START_FEN, "e7e5")).toBeNull(); // wrong side
    expect(applyMove(START_FEN, "zz99")).toBeNull();
    expect(applyMove(START_FEN, "")).toBeNull();
    expect(applySan(START_FEN, "Ke2")).toBeNull();
  });

  it("does not allow moving a pinned piece", () => {
    // White knight on d2 pinned by bishop b4 to king e1.
    const fen = "4k3/8/8/8/1b6/8/3N4/4K3 w - - 0 1";
    expect(legalDestinations(fen, "d2")).toEqual([]);
  });

  it("requires escaping check", () => {
    const fen = "4k3/8/8/8/8/8/4r3/4K3 w - - 0 1"; // rook gives check on e-file adjacent
    const legal = legalMovesUci(fen).sort();
    expect(legal).toEqual(["e1d1", "e1e2", "e1f1"].sort());
  });

  it("handles castling rights and castling through check", () => {
    const fen = "r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1";
    expect(applyMove(fen, "e1g1")?.san).toBe("O-O");
    expect(applyMove(fen, "e1c1")?.san).toBe("O-O-O");
    const noRights = "r3k2r/8/8/8/8/8/8/R3K2R w - - 0 1";
    expect(applyMove(noRights, "e1g1")).toBeNull();
    const throughCheck = "r3k2r/8/8/8/8/8/5r2/R3K2R w KQ - 0 1"; // f-file attacked? rook on f2 attacks f1
    expect(applyMove(throughCheck, "e1g1")).toBeNull();
  });

  it("handles en passant only immediately", () => {
    const fen = "4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1";
    expect(applyMove(fen, "e5d6")?.san).toBe("exd6");
    const expired = "4k3/8/8/3pP3/8/8/8/4K3 w - - 0 1";
    expect(applyMove(expired, "e5d6")).toBeNull();
  });

  it("requires an explicit promotion piece and supports underpromotion", () => {
    const fen = "8/4P3/8/8/8/8/k7/4K3 w - - 0 1";
    expect(isPromotionMove(fen, { from: "e7", to: "e8" })).toBe(true);
    expect(applyMove(fen, { from: "e7", to: "e8" })).toBeNull();
    expect(applyMove(fen, "e7e8q")?.san).toBe("e8=Q");
    expect(applyMove(fen, "e7e8n")?.san).toBe("e8=N");
    expect(isPromotionMove(START_FEN, { from: "e2", to: "e4" })).toBe(false);
  });

  it("parses UCI move strings", () => {
    expect(parseUciMove("e7e8q")).toEqual({ from: "e7", to: "e8", promotion: "q" });
    expect(parseUciMove("e2e4")).toEqual({ from: "e2", to: "e4" });
    expect(parseUciMove("e2e4k")).toBeNull();
    expect(parseUciMove("0000")).toBeNull();
  });
});

describe("game status", () => {
  it("detects checkmate", () => {
    const fool = "rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3";
    const s = gameStatus(fool);
    expect(s.isCheckmate).toBe(true);
    expect(s.result).toBe("0-1");
    expect(legalMovesUci(fool)).toEqual([]);
  });

  it("detects stalemate and insufficient material", () => {
    expect(gameStatus("7k/5Q2/6K1/8/8/8/8/8 b - - 0 1").isStalemate).toBe(true);
    expect(gameStatus("8/8/8/4k3/8/8/8/4K3 w - - 0 1").isInsufficientMaterial).toBe(true);
  });

  it("detects threefold repetition from history", () => {
    let fen = START_FEN;
    const hist = [fen];
    for (const m of ["g1f3", "g8f6", "f3g1", "f6g8", "g1f3", "g8f6", "f3g1", "f6g8"]) {
      fen = applyMove(fen, m)!.fenAfter;
      hist.push(fen);
    }
    expect(gameStatus(fen, hist).isThreefoldRepetition).toBe(true);
    expect(gameStatus(fen).isThreefoldRepetition).toBe(false);
  });
});

describe("FEN validation", () => {
  it("accepts valid and rejects invalid FENs", () => {
    expect(validateFen(START_FEN).ok).toBe(true);
    expect(validateFen("not a fen").ok).toBe(false);
    expect(validateFen("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR x KQkq - 0 1").ok).toBe(false);
    expect(validateFen("8/8/8/8/8/8/8/8 w - - 0 1").ok).toBe(false); // no kings
  });
});

describe("engine PV conversion", () => {
  it("converts a legal PV to SAN", () => {
    const r = pvToSan(START_FEN, ["e2e4", "e7e5", "g1f3"]);
    expect(r.san).toEqual(["e4", "e5", "Nf3"]);
    expect(r.invalidAt).toBeUndefined();
    expect(formatSanLine(START_FEN, r.san)).toBe("1. e4 e5 2. Nf3");
  });

  it("stops at the first illegal PV move instead of guessing", () => {
    const r = pvToSan(START_FEN, ["e2e4", "e2e4", "g1f3"]);
    expect(r.san).toEqual(["e4"]);
    expect(r.convertedCount).toBe(1);
    expect(r.invalidAt).toBe(1);
  });

  it("formats lines starting with black to move", () => {
    const fen = applyMove(START_FEN, "e2e4")!.fenAfter;
    expect(formatSanLine(fen, ["c5", "Nf3"])).toBe("1... c5 2. Nf3");
  });
});
