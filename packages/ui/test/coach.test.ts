import { describe, expect, it } from "vitest";
import { weaknessReport } from "../../analysis/src";
import { buildPlan } from "../src/views/CoachView";
import { t } from "../src/i18n";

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
    expect(t("es", "train")).toBe("Entrenar");
    expect(t("xx", "train")).toBe("Train");
  });
});
