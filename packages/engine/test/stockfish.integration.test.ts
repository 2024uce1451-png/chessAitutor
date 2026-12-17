import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { applyMove, legalMovesUci, pvToSan } from "../../core/src";
import { UciEngine } from "../src";
import { NodeProcessTransport } from "../src/node";

// Runs the real Stockfish 19 Lite WASM build under Node through the same
// NodeProcessTransport the desktop app uses for native binaries.
const require = createRequire(import.meta.url);
const enginePath: string = require("stockfish").findEngine("lite-single");

function startEngine() {
  return new UciEngine(new NodeProcessTransport({ command: process.execPath, args: [enginePath] }), {
    kind: "stockfish-wasm-node",
  });
}

describe("Stockfish integration", () => {
  it("analyses with MultiPV + WDL and every PV is legal", async () => {
    const engine = startEngine();
    try {
      const id = await engine.init();
      expect(id.name).toMatch(/Stockfish/);
      const fen = "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3";
      const snap = await engine.analyze({ fen, multiPv: 3, limits: { depth: 10 } }).done;
      expect(snap.finished).toBe(true);
      expect(snap.lines).toHaveLength(3);
      expect(snap.depth).toBeGreaterThanOrEqual(10);
      const distinctFirstMoves = new Set(snap.lines.map((l) => l.pv[0]));
      expect(distinctFirstMoves.size).toBe(3);
      for (const line of snap.lines) {
        expect(line.wdl).toBeDefined();
        expect(line.wdl!.win + line.wdl!.draw + line.wdl!.loss).toBe(1000);
        const conv = pvToSan(fen, line.pv);
        expect(conv.invalidAt).toBeUndefined();
      }
      expect(legalMovesUci(fen)).toContain(snap.bestMove);
    } finally {
      engine.dispose();
    }
  });

  it("finds a forced mate and reports it as a mate score", async () => {
    const engine = startEngine();
    try {
      // White mates in 1 with Qxf7#.
      const fen = "r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4";
      const snap = await engine.analyze({ fen, limits: { depth: 8 } }).done;
      expect(snap.bestMove).toBe("h5f7");
      expect(snap.lines[0]!.score).toEqual({ kind: "mate", value: 1 });
      const after = applyMove(fen, snap.bestMove!)!;
      const mated = await engine.analyze({ fen: after.fenAfter, limits: { depth: 5 } }).done;
      expect(mated.bestMove).toBeNull();
    } finally {
      engine.dispose();
    }
  });

  it("stops an infinite search and switches positions cleanly", async () => {
    const engine = startEngine();
    try {
      const a = engine.analyze({ fen: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1", limits: { infinite: true } });
      await new Promise((r) => setTimeout(r, 400));
      const fenB = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";
      const b = engine.analyze({ fen: fenB, limits: { depth: 8 } });
      const sa = await a.done;
      expect(sa.finished).toBe(true);
      const sb = await b.done;
      expect(sb.fen).toBe(fenB);
      for (const l of sb.lines) expect(pvToSan(fenB, l.pv).invalidAt).toBeUndefined();
    } finally {
      engine.dispose();
    }
  });
});
