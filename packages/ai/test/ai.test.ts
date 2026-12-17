import { describe, expect, it } from "vitest";
import { buildFacts, builtinExplanation, checkClaim, explainWithModel, parseModelJson, verifyClaims, type FactLine, type ModelProvider } from "../src";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const line = (pv: string[], cp: number, depth = 18): FactLine => ({ pv, depth, scoreWhite: { kind: "cp", value: cp }, wdlWhite: { win: 100, draw: 850, loss: 50 } });

describe("buildFacts", () => {
  it("reports engine lines in SAN with the engine's own numbers", () => {
    const s = buildFacts({ fen: START, engineName: "SF", lines: [line(["e2e4", "e7e5", "g1f3"], 32), line(["d2d4", "d7d5"], 25)] });
    const pv1 = s.facts.find((f) => f.id === "pv:1")!;
    expect(pv1.text).toContain("1. e4 e5 2. Nf3");
    expect(pv1.text).toContain("+0.32");
    expect(pv1.text).toContain("depth 18");
    expect(pv1.text).toContain("expected score 53%");
    expect(s.moves.has("Nf3")).toBe(true);
    expect(s.facts.find((f) => f.id === "pos:material")!.text).toContain("equal material");
  });

  it("finds pins, loose pieces and mate threats from the rules", () => {
    const all = (fen: string) => buildFacts({ fen, engineName: "SF", lines: [] }).facts.map((f) => f.text).join("\n");
    // After 3...d6 the knight on c6 is pinned by Bb5.
    expect(all("r1bqkbnr/ppp2ppp/2np4/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4")).toMatch(/black knight on c6 is pinned to its king by the white bishop on b5/);
    // Scholar's pattern: Qh5 + Bc4 threaten Qxf7#; Black to move.
    expect(all("r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3")).toMatch(/If it were White's turn, Qxf7# would be checkmate/);
    // 1.e4 e5 2.Qh5: the e5 pawn is attacked and undefended.
    expect(all("rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2")).toMatch(/black pawn on e5 is attacked by 1 White piece and not defended/);
  });

  it("describes the move under discussion, its rank and its cost", () => {
    const fen = "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2";
    const s = buildFacts({
      fen,
      engineName: "SF",
      lines: [line(["b8c6", "f1b5"], 30)],
      move: "d8h4",
      afterLines: [{ pv: ["f3h4", "g8f6"], depth: 16, scoreWhite: { kind: "cp", value: 900 } }],
    });
    const t = Object.fromEntries(s.facts.map((f) => [f.id, f.text]));
    expect(t["move:played"]).toContain("2... Qh4, played by Black");
    expect(t["move:rank"]).toContain("first choice was Nc6");
    expect(t["move:cost"]).toMatch(/lowers Black's expected score/);
    expect(t["after:1"]).toContain("3. Nxh4");
    expect(t["after:1:first"]).toContain("captures a queen");
    expect(t["after:1:material"]).toContain("White is ahead by 9 points");
  });

  it("spots a double attack", () => {
    const fen = "r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1";
    const s = buildFacts({ fen, engineName: "SF", lines: [line(["b5c7"], 500)] });
    expect(s.facts.find((f) => f.id === "pv:1:first")!.text).toMatch(/gives check, after it the knight on c7 attacks the rook on a8 and the king on e8 at the same time/);
  });
});

describe("material along a line", () => {
  it("does not stop in the middle of an exchange", () => {
    // 2...Nc6 3.d4 exd4 4.Nxd4 Nf6 5.Nc3 Bb4 6.Nxc6 bxc6: ply 8 is a capture, ply 9 recaptures.
    const fen = "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2";
    const s = buildFacts({ fen, engineName: "SF", lines: [line(["b8c6", "d2d4", "e5d4", "f3d4", "g8f6", "b1c3", "f8b4", "d4c6", "b7c6", "f1d3"], 20)] });
    expect(s.facts.find((f) => f.id === "pv:1:material")).toBeUndefined();
  });
});

describe("verification", () => {
  const s = buildFacts({ fen: START, engineName: "SF", lines: [line(["e2e4", "e7e5", "g1f3"], 32), line(["d2d4", "d7d5"], 25)] });
  it("keeps grounded claims", () => {
    expect(checkClaim({ text: "The engine prefers e4, planning Nf3 to develop a knight.", evidence: ["pv:1"] }, s).ok).toBe(true);
    expect(checkClaim({ text: "At +0.32 White is slightly better after 1.e4.", evidence: ["pv:1"] }, s).ok).toBe(true);
  });
  it("rejects invented moves, numbers, uncited judgements and unknown ids", () => {
    const r = verifyClaims(
      [
        { text: "Nf3 develops a piece.", evidence: ["pv:1"] },
        { text: "Bc4 is also strong.", evidence: ["pv:1"] },
        { text: "White is better by 1.50.", evidence: ["pv:1"] },
        { text: "White has the advantage.", evidence: ["pos:material"] },
        { text: "Something.", evidence: ["pv:9"] },
        { text: "No evidence at all.", evidence: [] },
        { text: "Mate is coming.", evidence: ["pv:1"] },
      ],
      s,
    );
    expect(r.kept.map((k) => k.text)).toEqual(["Nf3 develops a piece."]);
    expect(r.rejected.map((x) => x.reason)).toEqual([
      "move Bc4 is not in the cited facts",
      "number 1.50 is not in the cited facts",
      "judges the position without citing the engine",
      'cites unknown fact "pv:9"',
      "cites no facts",
      "mentions mate but no cited fact does",
    ]);
  });
});

describe("model pipeline", () => {
  it("parses JSON with think blocks and fences", () => {
    const j = parseModelJson('<think>hmm</think>\n```json\n{"summary":"Hi","claims":[{"text":"a","evidence":["pv:1"]}]}\n```');
    expect(j.summary).toBe("Hi");
    expect(j.claims).toHaveLength(1);
  });

  it("keeps verified claims, counts the rest, and replaces an ungrounded summary", async () => {
    const s = buildFacts({ fen: START, engineName: "SF", lines: [line(["e2e4", "e7e5", "g1f3"], 32)] });
    const fake: ModelProvider = {
      id: "fake",
      label: "Fake",
      locality: "local",
      model: "m",
      complete: async () => JSON.stringify({ summary: "Play Qh5 and win.", claims: [{ text: "1.e4 frees the bishop and queen.", evidence: ["pv:1"] }, { text: "Qh5 wins at once.", evidence: ["pv:1"] }] }),
    };
    const e = await explainWithModel(fake, { sheet: s, audience: "club", language: "en", focus: "position" });
    expect(e.claims).toHaveLength(1);
    expect(e.rejected).toHaveLength(1);
    expect(e.summaryReplaced).toBe(true);
    expect(e.summary).toContain("1. e4 e5 2. Nf3");
  });

  it("the built-in explainer only repeats facts", () => {
    const s = buildFacts({ fen: START, engineName: "SF", lines: [line(["e2e4", "e7e5"], 32), line(["d2d4"], 20)] });
    const e = builtinExplanation({ sheet: s, audience: "club", language: "en", focus: "position" });
    expect(e.claims.length).toBeGreaterThan(0);
    for (const c of e.claims) expect(checkClaim(c, s).ok).toBe(true);
  });
});
