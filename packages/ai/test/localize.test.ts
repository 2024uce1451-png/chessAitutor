import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildFacts, builtinExplanation, HABITS, isLocalizable, localizeExplanation, localizeText } from "../src";
import type { GroundTruth } from "../src/quality";

const truth = JSON.parse(readFileSync(join(__dirname, "../../../bench/coach/ground-truth.json"), "utf8")) as GroundTruth;

/** Every English sentence the built-in coach writes for the 50 benchmark positions. */
function allSentences(): string[] {
  const out = new Set<string>();
  for (const t of truth.entries) {
    for (const withMove of [false, true]) {
      if (withMove && !t.move) continue;
      const sheet = buildFacts({ fen: t.fen, engineName: truth.engine, lines: t.lines, ...(withMove ? { move: t.move!, afterLines: t.afterLines ?? [] } : {}) });
      for (const f of sheet.facts) out.add(f.text);
      for (const audience of ["beginner", "club"] as const) {
        const e = builtinExplanation({ sheet, audience, language: "en", focus: withMove ? "move" : "position" });
        out.add(e.summary);
        for (const c of e.claims) out.add(c.text);
      }
    }
  }
  for (const h of Object.values(HABITS)) out.add(h);
  return [...out];
}

/** Tokens that must survive translation unchanged: moves, squares and numbers. */
const keep = (s: string) => (s.match(/[A-Za-z0-9+#=.%-]*\d[A-Za-z0-9+#=%-]*/g) ?? []).map((x) => x.replace(/\.$/, ""));

describe("built-in coach in Hindi", () => {
  const sentences = allSentences();

  it("has a template for every sentence the built-in coach writes", () => {
    expect(sentences.length).toBeGreaterThan(300);
    expect(sentences.filter((s) => !isLocalizable(s))).toEqual([]);
  });

  it("leaves no English words and keeps every move, square and number", () => {
    const bad: string[] = [];
    for (const s of sentences) {
      const hi = localizeText(s, "hi");
      const words = hi.replaceAll(truth.engine, "").match(/\b[A-Za-z]{3,}\b/g) ?? [];
      const lost = keep(s).filter((tok) => !hi.includes(tok));
      if (words.length || lost.length || hi === s) bad.push(`${s}\n  -> ${hi} ${JSON.stringify({ words, lost })}`);
    }
    expect(bad).toEqual([]);
  });

  it("reads naturally on a few known sentences", () => {
    expect(localizeText("White to move.", "hi")).toBe("सफ़ेद की चाल।");
    expect(localizeText("Black has 1 legal move.", "hi")).toBe("काले के पास 1 वैध चाल है।");
    expect(localizeText("The black queen on d8 is pinned to its king by the white bishop on b5.", "hi")).toBe("d8 वाली काली रानी पिन है: सफ़ेद ऊँट (b5) ने उसे उसके राजा के साथ एक लाइन में बाँध रखा है।");
    expect(localizeText("3. Nxe5 (first move of engine line 1) captures a pawn, gives check.", "hi")).toBe("3. Nxe5 (इंजन लाइन 1 की पहली चाल): यह चाल प्यादा मारती है, शह देती है।");
    expect(localizeText("Something new the coach might say.", "hi")).toBe("Something new the coach might say.");
    expect(localizeText("White to move.", "en")).toBe("White to move.");
  });

  it("translates the display copy but keeps the English facts for checking", () => {
    const t = truth.entries[0]!;
    const sheet = buildFacts({ fen: t.fen, engineName: truth.engine, lines: t.lines });
    const e = builtinExplanation({ sheet, audience: "club", language: "hi", focus: "position" });
    const hi = localizeExplanation(e, "hi");
    expect(hi.summary).not.toBe(e.summary);
    expect(hi.sheet.facts[0]!.text).not.toBe(sheet.facts[0]!.text);
    expect(sheet.facts[0]!.text).toMatch(/to move/);
    expect(hi.claims.map((c) => c.evidence)).toEqual(e.claims.map((c) => c.evidence));
  });
});
