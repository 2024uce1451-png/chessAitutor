import { describe, expect, it } from "vitest";
import { importPgnTree, mainline } from "../../core/src";
import { buildReview, isPuzzleAnswer, phaseOf, puzzlesFromReview, weaknessReport, type PositionEval } from "../src";

const tree0 = (pgn: string) => {
  const r = importPgnTree(pgn);
  if (!r.ok) throw new Error(r.error);
  return r.tree;
};
const pe = (fen: string, cp: number, best: string, second?: number): PositionEval => ({
  fen,
  depth: 12,
  lines: [{ pv: [best], scoreWhite: { kind: "cp", value: cp } }, ...(second !== undefined ? [{ pv: ["a7a6"], scoreWhite: { kind: "cp" as const, value: second } }] : [])],
});

function review() {
  const tree = tree0("1. e4 e5 2. Nf3 Qh4 3. Nxh4 *");
  const ids = mainline(tree);
  const fens = [tree.initialFen, ...ids.map((id) => tree.nodes[id]!.move!.fenAfter)];
  // Before 2...Qh4 the best (Nc6) is clearly better than the second line: a puzzle.
  const positions = [pe(fens[0]!, 30, "e2e4"), pe(fens[1]!, 30, "e7e5"), pe(fens[2]!, 30, "g1f3"), pe(fens[3]!, 30, "b8c6", 400), pe(fens[4]!, 900, "f3h4"), pe(fens[5]!, 900, "e8e7")];
  return buildReview(tree, positions, "SF", 12);
}

describe("puzzles from reviews", () => {
  it("makes a puzzle where the best move is clearly best", () => {
    const ps = puzzlesFromReview(review(), "b");
    expect(ps).toHaveLength(1);
    expect(ps[0]!.solution[0]).toBe("b8c6");
    expect(ps[0]!.data.bestSan).toBe("Nc6");
    expect(ps[0]!.data.playedSan).toBe("Qh4");
    expect(ps[0]!.data.gap).toBeGreaterThan(0.2);
    expect(puzzlesFromReview(review(), "w")).toHaveLength(0);
  });
  it("accepts an alternative mate in one", () => {
    // Two different mates: Qh7# and Qg7#? Use a back-rank position with Ra8# and Re8#.
    const fen = "6k1/5ppp/8/8/8/8/8/R3R1K1 w - - 0 1";
    expect(isPuzzleAnswer(fen, "a1a8", "e1e8")).toBe(true);
    expect(isPuzzleAnswer(fen, "a1a8", "e1e2")).toBe(false);
  });
});

describe("weakness report", () => {
  it("counts only my moves and reports phases", () => {
    const r = weaknessReport([{ gameId: 1, date: "2026-01-01", myColor: "b", opening: "King's pawn", review: review() }]);
    expect(r.games).toBe(1);
    expect(r.moves).toBe(2);
    expect(r.counts.blunder).toBe(1);
    expect(r.trend).toHaveLength(1);
    expect(r.weaknesses.map((w) => w.id)).toContain("blunders");
    expect(phaseOf("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", 5)).toBe("opening");
    expect(phaseOf("8/5k2/8/8/8/3R4/5K2/8 w - - 0 50", 80)).toBe("endgame");
  });
  it("detects a piece left hanging", () => {
    const r = weaknessReport([{ gameId: 1, date: "2026-01-01", myColor: "b", opening: "x", review: review() }]);
    expect(r.hungPieces).toBe(1); // 2...Qh4 left the queen to 3. Nxh4
  });
});
