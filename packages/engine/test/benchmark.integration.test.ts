import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { legalMovesUci } from "../../core/src";
import { SOLVE_SUITE, SPEED_SUITE, UciEngine, runBenchmark } from "../src";
import { NodeProcessTransport } from "../src/node";

const require = createRequire(import.meta.url);

describe("benchmark harness", () => {
  it("every suite position is legal and every expected move is legal", () => {
    for (const p of SPEED_SUITE) expect(legalMovesUci(p.fen).length).toBeGreaterThan(0);
    for (const p of SOLVE_SUITE) expect(legalMovesUci(p.fen)).toContain(p.best);
  });

  it("runs the suite on real Stockfish and solves the forced mates", async () => {
    const engine = new UciEngine(new NodeProcessTransport({ command: process.execPath, args: [require("stockfish").findEngine("lite-single")] }), { kind: "stockfish-wasm-node" });
    try {
      const r = await runBenchmark(engine, { depth: 10, solveMs: 1500 });
      expect(r.engine).toMatch(/Stockfish/);
      expect(r.speed).toHaveLength(SPEED_SUITE.length);
      for (const s of r.speed) {
        expect(s.depth).toBeGreaterThanOrEqual(10);
        expect(s.nodes).toBeGreaterThan(0);
      }
      expect(r.overallNps).toBeGreaterThan(0);
      expect(r.solved).toBe(SOLVE_SUITE.length);
    } finally {
      engine.dispose();
    }
  }, 120_000);
});
