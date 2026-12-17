import { describe, expect, it } from "vitest";
import { importPgnTree, mainline } from "../../core/src";
import { buildReview, classify, controlMap, controlSummary, mobilityMap, moveAccuracy, positionExpectation, type PositionEval } from "../src";

const pe = (fen: string, cp: number, best: string, second?: number): PositionEval => ({
  fen,
  depth: 12,
  lines: [{ pv: [best], scoreWhite: { kind: "cp", value: cp } }, ...(second !== undefined ? [{ pv: ["a2a3"], scoreWhite: { kind: "cp" as const, value: second } }] : [])],
});

const tree0 = (pgn: string) => {
  const r = importPgnTree(pgn);
  if (!r.ok) throw new Error(r.error);
  return r.tree;
};

describe("classification and accuracy", () => {
  it("accuracy is ~100 for no loss and falls with loss", () => {
    expect(moveAccuracy(0)).toBeCloseTo(100, 0);
    expect(moveAccuracy(0.1)).toBeLessThan(moveAccuracy(0.05));
    expect(moveAccuracy(1)).toBe(0);
  });
  it("classifies by thresholds", () => {
    expect(classify(0, true, false)).toBe("best");
    expect(classify(0, true, true)).toBe("only");
    expect(classify(0.01, false, false)).toBe("excellent");
    expect(classify(0.03, false, false)).toBe("good");
    expect(classify(0.07, false, false)).toBe("inaccuracy");
    expect(classify(0.15, false, false)).toBe("mistake");
    expect(classify(0.3, false, false)).toBe("blunder");
  });
  it("terminal positions use the result, not the engine", () => {
    expect(positionExpectation({ fen: "", depth: 0, lines: [], terminal: "0-1" })).toBe(0);
    expect(positionExpectation({ fen: "", depth: 0, lines: [], terminal: "1/2-1/2" })).toBe(0.5);
  });
});

describe("buildReview", () => {
  it("measures loss from the mover's side and marks best moves", () => {
    const tree = tree0("1. e4 e5 2. Qh5 Ke7 *");
    const ids = mainline(tree);
    const fens = [tree.initialFen, ...ids.map((id) => tree.nodes[id]!.move!.fenAfter)];
    const positions = [
      pe(fens[0]!, 30, "e2e4", 25),
      pe(fens[1]!, 30, "e7e5"),
      pe(fens[2]!, 30, "g1f3"),
      pe(fens[3]!, 0, "b8c6"), // Qh5 is fine-ish for White: 30 -> 0
      pe(fens[4]!, 600, "h5e5"), // Ke7 hangs: Black blunders
    ];
    const r = buildReview(tree, positions, "test", 12);
    expect(r.moves.map((m) => m.cls)).toEqual(["best", "best", expect.any(String), "blunder"]);
    expect(r.moves[2]!.bestUci).toBe("g1f3");
    expect(r.moves[3]!.loss).toBeGreaterThan(0.2);
    expect(r.counts.b.blunder).toBe(1);
    expect(r.critical[0]).toBe(4);
    expect(r.accuracy.w!).toBeGreaterThan(r.accuracy.b!);
  });
  it("a mating move loses nothing", () => {
    const tree = tree0("1. f3 e5 2. g4 Qh4# 0-1");
    const ids = mainline(tree);
    const fens = [tree.initialFen, ...ids.map((id) => tree.nodes[id]!.move!.fenAfter)];
    const positions: PositionEval[] = [pe(fens[0]!, 30, "e2e4"), pe(fens[1]!, -40, "e7e5"), pe(fens[2]!, -50, "b1c3"), { fen: fens[3]!, depth: 12, lines: [{ pv: ["d8h4"], scoreWhite: { kind: "mate", value: -1 } }] }, { fen: fens[4]!, depth: 0, lines: [], terminal: "0-1" }];
    const r = buildReview(tree, positions, "test", 12);
    expect(r.moves[3]!.cls).toBe("best");
    expect(r.moves[3]!.loss).toBeCloseTo(0, 5);
    expect(r.moves[2]!.cls).toBe("blunder");
  });
});

describe("heatmaps", () => {
  it("counts attackers from the rules", () => {
    const start = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
    const m = controlMap(start);
    expect(m).toHaveLength(64);
    const f3 = m.find((s) => s.square === "f3")!;
    expect(f3).toEqual({ square: "f3", white: 3, black: 0 }); // e2, g2, g1
    const s = controlSummary(m);
    expect(s.white).toBe(22);
    expect(s.black).toBe(22);
    const mob = mobilityMap(start);
    expect(mob.find((x) => x.square === "g1")!.moves).toBe(2);
    expect(mob.reduce((a, b) => a + b.moves, 0)).toBe(20);
  });
});

describe("annotateTree", () => {
  it("adds NAGs and a comment with the engine's move", async () => {
    const { annotateTree, bestSan } = await import("../src");
    const { exportPgnTree } = await import("../../core/src");
    const tree = tree0("1. e4 e5 2. Nf3 Qh4 3. Nxh4 *");
    const ids = mainline(tree);
    const fens = [tree.initialFen, ...ids.map((id) => tree.nodes[id]!.move!.fenAfter)];
    const positions = [pe(fens[0]!, 30, "e2e4"), pe(fens[1]!, 30, "e7e5"), pe(fens[2]!, 30, "g1f3"), pe(fens[3]!, 40, "b8c6"), pe(fens[4]!, 900, "f3h4"), pe(fens[5]!, 900, "e8e7")];
    const r = buildReview(tree, positions, "SF", 10);
    expect(bestSan(r.moves[3]!)).toBe("Nc6");
    const pgn = exportPgnTree(annotateTree(tree, r)).replace(/\s+/g, " ");
    expect(pgn).toContain("Qh4 $4");
    expect(pgn).toContain("Best was Nc6 (SF, depth 10)");
  });
});
