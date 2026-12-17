import { describe, expect, it } from "vitest";
import { importPgnTree } from "@chessmind/core";
import { buildReview, type PositionEval } from "@chessmind/analysis";
import { evalVerdict } from "@chessmind/engine";
import { moveLesson } from "../src/views/ReviewView";
import { tKey as t, verdictLabel } from "../src/i18n";
import { LEVEL_AUDIENCE, parseLevel, parseTourState } from "../src/level";
import { TOUR_STEPS } from "../src/GuidedTour";

const cp = (v: number) => ({ kind: "cp" as const, value: v });

describe("skill level", () => {
  it("defaults to intermediate and maps to the coach's styles", () => {
    expect(parseLevel("beginner")).toBe("beginner");
    expect(parseLevel("nonsense")).toBe("intermediate");
    expect(LEVEL_AUDIENCE.beginner).toBe("beginner");
    expect(LEVEL_AUDIENCE.advanced).toBe("advanced");
  });
  it("opens the tour only until it is done", () => {
    expect(parseTourState(undefined)).toBe("new");
    expect(parseTourState("done")).toBe("done");
  });
  it("covers importing, reviewing, the coach, training and coach setup", () => {
    expect(TOUR_STEPS.map((s) => s.id)).toEqual(["welcome", "library", "review", "analyse", "train", "coach"]);
  });
});

describe("interface strings", () => {
  it("fills placeholders and falls back to English per key", () => {
    expect(t("en", "tour.step", { n: 2, total: 6 })).toBe("Step 2 of 6");
    expect(t("hi", "tour.step", { n: 2, total: 6 })).toBe("चरण 2 / 6");
    expect(t("es", "tour.next")).toBe("Siguiente");
    expect(t("xx", "tour.next")).toBe("Next");
    expect(t("es", "train")).toBe("Entrenar");
  });
  it("words the engine's verdict in the interface language", () => {
    expect(verdictLabel("en", evalVerdict(cp(-300)))).toBe("Black is clearly better");
    expect(verdictLabel("hi", evalVerdict(cp(900)))).toBe("सफ़ेद जीत की स्थिति में है");
    expect(verdictLabel("en", evalVerdict({ kind: "mate", value: 2 }))).toBe("White can force checkmate (mate in 2)");
  });
});

describe("review lesson", () => {
  it("explains a reviewed blunder from the stored engine results", () => {
    const r = importPgnTree("1. e4 e5 2. Nf3 Qh4");
    if (!r.ok) throw new Error("pgn");
    const positions: PositionEval[] = [
      { fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", depth: 12, lines: [{ pv: ["e2e4"], scoreWhite: cp(30) }] },
      { fen: "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1", depth: 12, lines: [{ pv: ["e7e5"], scoreWhite: cp(30) }] },
      { fen: "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2", depth: 12, lines: [{ pv: ["g1f3"], scoreWhite: cp(30) }] },
      { fen: "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2", depth: 12, lines: [{ pv: ["b8c6", "f1b5"], scoreWhite: cp(30) }] },
      { fen: "rnb1kbnr/pppp1ppp/8/4p3/4P2q/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3", depth: 12, lines: [{ pv: ["f3h4", "g8f6"], scoreWhite: cp(900) }] },
    ];
    const review = buildReview(r.tree, positions, "SF", 12);
    expect(review.moves[3]!.cls).toBe("blunder");
    const lesson = moveLesson(review, 4, "beginner")!;
    expect(lesson.summary).toBe("The engine preferred Nc6 to Qh4.");
    expect(lesson.claims.map((c) => c.text)).toContain("After Qh4: White is winning.");
    expect(lesson.habit.id).toBe("blunder-check");
  });
});
