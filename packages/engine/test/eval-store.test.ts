import { describe, expect, it } from "vitest";
import { evalFromSnapshot, evalKey, expectedScoreWhite, lookupEval, recordEval, type AnalysisSnapshot, type EvalStore } from "../src";

const FEN = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";

function snap(over: Partial<AnalysisSnapshot["lines"][number]> = {}, fen = FEN): AnalysisSnapshot {
  return {
    fen,
    engineName: "Stockfish 19",
    depth: 18,
    finished: true,
    lines: [
      {
        multipv: 1,
        depth: 18,
        score: { kind: "cp", value: -30 },
        scoreWhite: { kind: "cp", value: 30 },
        wdlWhite: { win: 60, draw: 900, loss: 40 },
        pv: ["c7c5", "g1f3"],
        nodes: 1000,
        ...over,
      },
    ],
  };
}

describe("eval store", () => {
  it("stores exactly what the engine reported for the best line", () => {
    const ev = evalFromSnapshot(snap())!;
    expect(ev).toEqual({
      fen: FEN,
      engineName: "Stockfish 19",
      depth: 18,
      scoreWhite: { kind: "cp", value: 30 },
      wdlWhite: { win: 60, draw: 900, loss: 40 },
      bestMove: "c7c5",
      nodes: 1000,
    });
  });

  it("refuses bounds, empty snapshots and mate 0", () => {
    expect(evalFromSnapshot(snap({ scoreWhite: { kind: "cp", value: 30, bound: "lower" } }))).toBeNull();
    expect(evalFromSnapshot({ ...snap(), lines: [] })).toBeNull();
    expect(evalFromSnapshot(snap({ scoreWhite: { kind: "mate", value: 0 } }))).toBeNull();
  });

  it("keeps the deepest result and shares it across move counters", () => {
    let store: EvalStore = {};
    store = recordEval(store, evalFromSnapshot(snap())!);
    const shallow = evalFromSnapshot(snap({ depth: 10, scoreWhite: { kind: "cp", value: 99 } }))!;
    expect(recordEval(store, shallow)).toBe(store);
    const deeper = evalFromSnapshot(snap({ depth: 22, scoreWhite: { kind: "cp", value: 25 } }))!;
    store = recordEval(store, deeper);
    const transposed = FEN.replace(/0 1$/, "4 9");
    expect(evalKey(transposed)).toBe(evalKey(FEN));
    expect(lookupEval(store, transposed)!.depth).toBe(22);
    expect(lookupEval(store, "8/8/8/8/8/8/8/K6k w - - 0 1")).toBeUndefined();
  });

  it("maps scores to White's expected score", () => {
    expect(expectedScoreWhite({ kind: "cp", value: 0 }, { win: 200, draw: 600, loss: 200 })).toEqual({ value: 0.5, fromWdl: true });
    expect(expectedScoreWhite({ kind: "cp", value: 0 }, { win: 1000, draw: 0, loss: 0 }).value).toBe(1);
    expect(expectedScoreWhite({ kind: "cp", value: 0 }).value).toBe(0.5);
    expect(expectedScoreWhite({ kind: "cp", value: 250 }).value).toBeCloseTo(1 / (1 + Math.exp(-1)));
    expect(expectedScoreWhite({ kind: "mate", value: 3 }).value).toBe(1);
    expect(expectedScoreWhite({ kind: "mate", value: -2 }).value).toBe(0);
  });
});
