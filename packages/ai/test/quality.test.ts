import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Chess } from "chess.js";
import { describe, expect, it } from "vitest";
import type { ModelProvider } from "../src";
import {
  BENCH_POSITIONS,
  MOTIFS,
  evalVerdicts,
  parseRatings,
  ratingSheet,
  reportMarkdown,
  runCoachBench,
  scoreExplanation,
  summarizeRatings,
  type BenchReport,
  type GroundTruth,
} from "../src/quality";

const dir = join(__dirname, "..", "..", "..", "bench", "coach");
const truth = JSON.parse(readFileSync(join(dir, "ground-truth.json"), "utf8")) as GroundTruth;
const baseline = JSON.parse(readFileSync(join(dir, "baseline-builtin.json"), "utf8")) as BenchReport;
const entry = (id: string) => truth.entries.find((e) => e.id === id)!;
const pos = (id: string) => BENCH_POSITIONS.find((p) => p.id === id)!;

describe("benchmark positions", () => {
  it("has about 50 legal, labelled positions across every category and level", () => {
    expect(BENCH_POSITIONS.length).toBeGreaterThanOrEqual(50);
    expect(new Set(BENCH_POSITIONS.map((p) => p.id)).size).toBe(BENCH_POSITIONS.length);
    for (const cat of ["tactics", "strategy", "endgame", "opening"]) expect(BENCH_POSITIONS.filter((p) => p.category === cat).length).toBeGreaterThanOrEqual(9);
    for (const lvl of ["beginner", "club", "advanced", "strong"]) expect(BENCH_POSITIONS.some((p) => p.level === lvl)).toBe(true);
    for (const p of BENCH_POSITIONS) {
      const c = new Chess(p.fen);
      expect(c.isGameOver(), p.id).toBe(false);
      if (p.focus === "move") expect(() => c.move({ from: p.move!.slice(0, 2), to: p.move!.slice(2, 4) }), p.id).not.toThrow();
      expect(p.motifs.length, p.id).toBeGreaterThan(0);
      for (const m of p.motifs) expect(MOTIFS[m], `${p.id} ${m}`).toBeDefined();
    }
  });

  it("has Stockfish ground truth for every position, matching the curated FEN and move", () => {
    expect(truth.engine).toMatch(/Stockfish/);
    for (const p of BENCH_POSITIONS) {
      const t = entry(p.id);
      expect(t, p.id).toBeDefined();
      expect(t.fen).toBe(p.fen);
      expect(t.move).toBe(p.move);
      expect(t.lines.length, p.id).toBeGreaterThan(0);
      expect(t.bestSan, p.id).toBeTruthy();
      if (p.expectBest) expect(t.bestSan!.replace(/[+#]$/, ""), p.id).toBe(p.expectBest.replace(/[+#]$/, ""));
    }
  });
});

describe("scoring", () => {
  it("reads evaluation statements", () => {
    expect(evalVerdicts("White is clearly better here.")).toEqual([{ side: "White", min: 150 }]);
    expect(evalVerdicts("Black has a slight advantage.")).toEqual([{ side: "Black", min: 30 }]);
    expect(evalVerdicts("White is worse.")).toEqual([{ side: "Black", min: 30 }]);
    expect(evalVerdicts("Black can force mate.")).toEqual([{ mate: "Black" }]);
    expect(evalVerdicts("The position is roughly equal.")).toEqual([{ equal: true, tolerance: 60 }]);
    expect(evalVerdicts("Material is equal: equal material.")).toEqual([]);
  });

  it("flags invented moves, numbers and evaluations in shown text", () => {
    // o03: Sicilian, Stockfish calls it close to equal.
    const s = scoreExplanation(pos("o03"), entry("o03"), {
      summary: "White is winning after Nf3.",
      summaryReplaced: false,
      claims: [
        { text: "Black can play Qxh2 here.", evidence: ["pos:turn"], facts: [] },
        { text: "The evaluation is +3.50.", evidence: ["pv:1"], facts: [] },
        { text: "The centre matters.", evidence: [], facts: [] },
      ],
      rejected: [],
    });
    const issues = s.issues.map((i) => i.issue).join("\n");
    expect(issues).toMatch(/evaluation words disagree/);
    expect(issues).toMatch(/names Qxh2/);
    expect(issues).toMatch(/quotes \+3\.50/);
    expect(issues).toMatch(/cites no facts/);
    expect(s.grounding).toBe(0);
    expect(s.motifsFound).toEqual(["center"]);
    expect(s.keyMove).toBe(true);
  });

  it("gives full marks to an explanation that is correct and complete", () => {
    const s = scoreExplanation(pos("t02"), entry("t02"), {
      summary: "Rd8 is checkmate: Black's king is trapped on the back rank by its own pawns.",
      summaryReplaced: false,
      claims: [{ text: "White can force mate in 1.", evidence: ["pv:1"], facts: [] }],
      rejected: [],
    });
    expect(s.issues).toEqual([]);
    expect(s.score).toBe(100);
  });

  it("counts what the verifier dropped as model hallucination", async () => {
    const liar: ModelProvider = {
      id: "mock",
      label: "Mock",
      locality: "local",
      model: "liar",
      complete: async () =>
        JSON.stringify({
          summary: "White is completely winning, +5.00.",
          claims: [
            { text: "Nf7 is mate.", evidence: ["pv:1"] },
            { text: "Qh7 wins the queen.", evidence: ["pv:1"] },
          ],
        }),
    };
    const r = await runCoachBench({ truth, provider: liar, only: ["t03"] });
    const it0 = r.items[0]!;
    expect(it0.explanation.summaryReplaced).toBe(true);
    expect(it0.explanation.rejected.length).toBe(1);
    expect(it0.score.modelHallucination).toBeCloseTo(2 / 3, 2);
    expect(it0.score.issues).toEqual([]);
  });

  it("an unreachable model scores zero for that position instead of being skipped", async () => {
    const down: ModelProvider = { id: "x", label: "Down", locality: "local", model: "down", complete: async () => { throw new Error("connection refused"); } };
    const r = await runCoachBench({ truth, provider: down, only: ["t01"] });
    expect(r.items[0]!.error).toMatch(/connection refused/);
    expect(r.summary.score).toBeLessThan(40);
  });
});

describe("built-in explainer on the benchmark", () => {
  it("shows no unsupported statements and does not fall below the committed baseline", async () => {
    const r = await runCoachBench({ truth });
    expect(r.summary.positions).toBe(BENCH_POSITIONS.length);
    expect(r.summary.shownIssues).toBe(0);
    expect(r.summary.grounding).toBe(1);
    expect(r.summary.score).toBeGreaterThanOrEqual(baseline.summary.score - 0.5);
    expect(reportMarkdown(r, baseline)).toContain("| **All** | 50 |");
  });
});

describe("human ratings", () => {
  it("round-trips a rating sheet through CSV, including quotes and newlines", async () => {
    const r = await runCoachBench({ truth, only: ["t04", "e01"] });
    const sheet = ratingSheet(r);
    const lines = sheet.split("\n");
    expect(lines[0]).toBe("id,title,level,fen,move,explanation,correct,useful,level_fit,errors,rater");
    // A rater fills in t04 only.
    const filled = sheet.replace(/("t04",(?:"(?:[^"]|"")*",){5})"","","","",""/, '$1"5","4","3","Says ""fork"" but never names the rook, a8",GM A');
    const ratings = parseRatings(filled);
    expect(ratings).toEqual([{ id: "t04", rater: "GM A", scores: { correct: 5, useful: 4, level_fit: 3 }, errors: 'Says "fork" but never names the rook, a8' }]);
    const sum = summarizeRatings(ratings);
    expect(sum.mean).toEqual({ correct: 5, useful: 4, level_fit: 3 });
    expect(reportMarkdown(r, undefined, sum)).toContain("1 ratings from 1 rater(s)");
  });
});
