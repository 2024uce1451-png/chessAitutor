import { describe, expect, it } from "vitest";
import { exportPgn, fenAt, importFen, importPgn, newGame, playMove, statusAt } from "../src";

const OPERA = `[Event "Paris"]
[Site "Paris FRA"]
[Date "1858.??.??"]
[Round "?"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7
8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7
14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;

describe("PGN", () => {
  it("imports a full game and validates every move", () => {
    const r = importPgn(OPERA);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.game.moves).toHaveLength(33);
    expect(r.game.headers.White).toBe("Paul Morphy");
    expect(statusAt(r.game, 33).isCheckmate).toBe(true);
  });

  it("round-trips through export", () => {
    const r = importPgn(OPERA);
    if (!r.ok) throw new Error(r.error);
    const again = importPgn(exportPgn(r.game));
    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.game.moves.map((m) => m.san)).toEqual(r.game.moves.map((m) => m.san));
    expect(exportPgn(r.game)).toContain("17. Rd8# 1-0");
  });

  it("rejects PGNs with illegal moves", () => {
    expect(importPgn("1. e4 e5 2. Ke3 *").ok).toBe(false);
    expect(importPgn("1. e5 *").ok).toBe(false);
  });

  it("supports games from a custom FEN", () => {
    const fen = "4k3/8/8/8/8/8/4P3/4K3 b - - 0 40";
    const r = importFen(fen);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const p = playMove(r.game, 0, "e8d7")!;
    const pgn = exportPgn(p.game);
    expect(pgn).toContain('[FEN "4k3/8/8/8/8/8/4P3/4K3 b - - 0 40"]');
    expect(pgn).toContain("40... Kd7");
    const back = importPgn(pgn);
    expect(back.ok && fenAt(back.game, 1)).toBe(p.move.fenAfter);
  });
});

describe("game record", () => {
  it("truncates the mainline when a different move is played mid-game", () => {
    let g = newGame();
    let ply = 0;
    for (const m of ["e2e4", "e7e5", "g1f3"]) ({ game: g, ply } = playMove(g, ply, m)!);
    const alt = playMove(g, 1, "c7c5")!;
    expect(alt.game.moves.map((m) => m.san)).toEqual(["e4", "c5"]);
    const same = playMove(g, 1, "e7e5")!;
    expect(same.game).toBe(g);
    expect(same.ply).toBe(2);
  });

  it("refuses moves after the game is over", () => {
    const r = importPgn("1. f3 e5 2. g4 Qh4# 0-1");
    if (!r.ok) throw new Error(r.error);
    expect(playMove(r.game, 4, "e1f2")).toBeNull();
  });
});
