import { describe, expect, it } from "vitest";
import { evalVerdict, verdictText } from "@chessmind/engine";
import { buildFacts, builtinExplanation, checkClaim, pickHabit, type FactLine } from "../src";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const line = (pv: string[], cp: number, depth = 18): FactLine => ({ pv, depth, scoreWhite: { kind: "cp", value: cp } });

describe("evaluation in plain words", () => {
  it("reads the engine's number into coarse bands, never inventing one", () => {
    expect(verdictText(evalVerdict({ kind: "cp", value: 20 }))).toBe("The position is about equal");
    expect(verdictText(evalVerdict({ kind: "cp", value: 120 }))).toBe("White is slightly better");
    expect(verdictText(evalVerdict({ kind: "cp", value: -300 }))).toBe("Black is clearly better");
    expect(verdictText(evalVerdict({ kind: "cp", value: 900 }))).toBe("White is winning");
    expect(verdictText(evalVerdict({ kind: "mate", value: -3 }))).toBe("Black can force checkmate in 3 moves");
    expect(verdictText(evalVerdict({ kind: "mate", value: 1 }))).toBe("White can force checkmate in 1 move");
  });
  it("prefers the engine's win/draw/loss output when there is one", () => {
    // +2.00 but the engine reports mostly draws: about equal.
    expect(evalVerdict({ kind: "cp", value: 200 }, { win: 80, draw: 900, loss: 20 }).level).toBe("equal");
  });
  it("adds a plain-words fact for the first engine line", () => {
    const s = buildFacts({ fen: START, engineName: "SF", lines: [line(["e2e4", "e7e5"], 30)] });
    expect(s.facts.find((f) => f.id === "pv:1:plain")!.text).toBe("In plain words, engine line 1 means: The position is about equal.");
  });
});

describe("beginner explanations", () => {
  it("explains a position without raw numbers, and every statement passes the verifier", () => {
    const fen = "r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3";
    const s = buildFacts({ fen, engineName: "SF", lines: [line(["g7g6", "h5f3"], -10), line(["d8e7"], 0)] });
    const e = builtinExplanation({ sheet: s, audience: "beginner", language: "en", focus: "position" });
    expect(e.summary).toBe("The position is about equal. The engine's best move is g6.");
    const all = [e.summary, ...e.claims.map((c) => c.text)].join(" ");
    expect(all).not.toMatch(/\d+\.\d\d|%|depth/);
    expect(all).toMatch(/Qxf7# would be checkmate/);
    for (const c of e.claims) expect(checkClaim(c, s).ok).toBe(true);
    expect(e.habit.id).toBe("threat");
  });

  it("explains a mistake: what it allowed and what was better", () => {
    const fen = "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2";
    const s = buildFacts({
      fen,
      engineName: "SF",
      lines: [line(["b8c6", "f1b5"], 30)],
      move: "d8h4",
      afterLines: [line(["f3h4", "g8f6"], 900, 16)],
    });
    const e = builtinExplanation({ sheet: s, audience: "beginner", language: "en", focus: "move" });
    expect(e.summary).toBe("The engine preferred Nc6 to Qh4.");
    const texts = e.claims.map((c) => c.text);
    expect(texts).toContain("After Qh4: White is winning.");
    expect(texts).toContain("The opponent's best answer is Nxh4, which captures a queen.");
    for (const c of e.claims) expect(checkClaim(c, s).ok).toBe(true);
    expect(e.habit.id).toBe("blunder-check");
  });

  it("praises the engine's own move and asks why it works", () => {
    const s = buildFacts({ fen: START, engineName: "SF", lines: [line(["e2e4", "e7e5"], 30)], move: "e2e4", afterLines: [line(["e7e5"], 30)] });
    expect(pickHabit(s, "move").id).toBe("why-it-works");
    expect(builtinExplanation({ sheet: s, audience: "beginner", language: "en", focus: "move" }).summary).toBe("e4 was the engine's top choice.");
  });

  it("suggests a plan when nothing is forcing", () => {
    const s = buildFacts({ fen: START, engineName: "SF", lines: [line(["g1f3"], 20)] });
    expect(pickHabit(s, "position").id).toBe("plan");
  });
});
