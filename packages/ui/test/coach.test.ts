import { describe, expect, it } from "vitest";
import { weaknessReport } from "../../analysis/src";
import { buildPlan } from "../src/views/CoachView";
import { translate } from "../src/i18n";

describe("coaching plan", () => {
  it("starts with importing when there is nothing", () => {
    const plan = buildPlan(weaknessReport([]), 0, 0, 0);
    expect(plan.map((p) => p.id)).toEqual(["start"]);
  });
  it("asks for reviews first when games are unreviewed", () => {
    const plan = buildPlan(weaknessReport([]), 12, 0, 0);
    expect(plan[0]!.text).toBe("Review 10 of your unreviewed games");
  });
});

describe("i18n", () => {
  it("translates menus and falls back to English", () => {
    expect(translate("hi", "Train")).toBe("अभ्यास");
    expect(translate("xx", "Train")).toBe("Train");
  });
});

describe("languages not fully translated yet", () => {
  it("keep their translated menu", () => {
    expect(translate("es", "Train")).toBe("Entrenar");
    expect(translate("zh", "Library")).toBe("棋谱库");
  });
});
