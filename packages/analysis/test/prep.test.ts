import { describe, expect, it } from "vitest";
import { addMove, newTree, ROOT_ID } from "../../core/src";
import { describeTb, drillStep, matchRepertoireMove, nextMoves, opponentProfile, pickReply, probeTablebase, repertoireSize } from "../src";

describe("tablebase client", () => {
  it("parses the Lichess answer", async () => {
    const fake = (async (url: string) => {
      expect(decodeURIComponent(url)).toContain("fen=8/8/8/4k3/8/8/8/3QK3_w_-_-_0_1");
      return new Response(JSON.stringify({ category: "win", dtz: 19, dtm: 19, checkmate: false, stalemate: false, moves: [{ uci: "d1d4", san: "Qd4+", category: "loss", dtz: -18, dtm: -18 }] }));
    }) as unknown as typeof fetch;
    const r = await probeTablebase("8/8/8/4k3/8/8/8/3QK3 w - - 0 1", { fetch: fake });
    expect(r.category).toBe("win");
    expect(r.moves[0]!.san).toBe("Qd4+");
    expect(describeTb(r, "White")).toBe("White to move wins (mate in 10 with best play).");
  });
  it("reads the live API's full answer for the rook mate (captured 2026-12-17)", async () => {
    // Trimmed copy of https://tablebase.lichess.ovh/standard?fen=8/8/8/4k3/8/8/8/R3K3_w_-_-_0_1
    const live = {
      checkmate: false, stalemate: false, variant_win: false, variant_loss: false, insufficient_material: false,
      dtz: 27, precise_dtz: 27, dtm: 27, dtw: null, dtc: null, category: "win",
      moves: [
        { uci: "a1a5", san: "Ra5+", zeroing: false, conversion: false, checkmate: false, stalemate: false, dtz: -26, precise_dtz: -26, dtm: -26, dtw: null, dtc: null, category: "loss" },
        { uci: "a1c1", san: "Rc1", zeroing: false, conversion: false, checkmate: false, stalemate: false, dtz: -30, precise_dtz: -30, dtm: -30, dtw: null, dtc: null, category: "loss" },
      ],
    };
    const r = await probeTablebase("8/8/8/4k3/8/8/8/R3K3 w - - 0 1", { fetch: (async () => new Response(JSON.stringify(live))) as unknown as typeof fetch });
    expect(r.moves[0]).toEqual({ uci: "a1a5", san: "Ra5+", category: "loss", dtz: -26, dtm: -26 });
    expect(describeTb(r, "White")).toBe("White to move wins (mate in 14 with best play).");
    expect(describeTb({ ...r, category: "syzygy-win", dtm: null }, "White")).toBe("White to move wins.");
  });
  it("explains failures in plain words", async () => {
    const kqk = "8/8/8/4k3/8/8/8/3QK3 w - - 0 1";
    const offline = (async () => { throw new TypeError("Failed to fetch"); }) as unknown as typeof fetch;
    await expect(probeTablebase(kqk, { fetch: offline })).rejects.toThrow(/Could not reach the Lichess tablebase/);
    await expect(probeTablebase(kqk, { fetch: (async () => new Response("", { status: 429 })) as unknown as typeof fetch })).rejects.toThrow(/busy/);
  });
  it("refuses more than 7 pieces", async () => {
    await expect(probeTablebase("rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1")).rejects.toThrow(/7 pieces/);
  });
});

describe("opponent profile", () => {
  const g = (w: string, b: string, res: string, moves: string) => `[White "${w}"]\n[Black "${b}"]\n[Result "${res}"]\n\n${moves} ${res}`;
  it("aggregates openings by colour with the player's score", () => {
    const p = opponentProfile("Magnus", [
      g("magnus", "x", "1-0", "1. e4 e5 2. Nf3 Nc6"),
      g("Magnus", "y", "1/2-1/2", "1. e4 c5 2. Nf3 d6"),
      g("z", "Magnus", "1-0", "1. d4 Nf6 2. c4 e6"),
      g("a", "b", "1-0", "1. e4 e5"),
    ]);
    expect(p.games).toBe(3);
    expect(p.asWhite.games).toBe(2);
    expect(p.asWhite.score).toBe(0.75);
    expect(p.asBlack.score).toBe(0);
    expect(nextMoves(p.asWhite.lines, [])[0]).toMatchObject({ moves: ["e4"], games: 2 });
    expect(nextMoves(p.asWhite.lines, ["e4"]).map((l) => l.moves[1])).toEqual(["e5", "c5"]);
  });
});

describe("repertoire drill", () => {
  it("walks the tree", () => {
    let t = newTree();
    const a = addMove(t, ROOT_ID, "e2e4")!;
    t = a.tree;
    const b = addMove(t, a.nodeId, "e7e5")!;
    t = b.tree;
    const c = addMove(t, a.nodeId, "c7c5")!;
    t = c.tree;
    const d = addMove(t, b.nodeId, "g1f3")!;
    t = d.tree;
    expect(drillStep(t, ROOT_ID)).toMatchObject({ turn: "w", options: [a.nodeId] });
    expect(matchRepertoireMove(t, ROOT_ID, "e2e4")).toBe(a.nodeId);
    expect(matchRepertoireMove(t, ROOT_ID, "d2d4")).toBeNull();
    expect(pickReply(t, a.nodeId, 0.9)).toBe(c.nodeId);
    expect(repertoireSize(t, "w")).toBe(2);
  });
});
