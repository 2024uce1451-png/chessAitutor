import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { legalMovesUci } from "../../core/src";
import { UciEngine, searchToDepth } from "../../engine/src";
import { NodeProcessTransport } from "../../engine/src/node";
import { ENDGAMES, pieceCount } from "../src";

const require = createRequire(import.meta.url);

describe("endgame exercises", () => {
  it("are legal, tablebase-sized, and the engine agrees with the goal", async () => {
    const engine = new UciEngine(new NodeProcessTransport({ command: process.execPath, args: [require("stockfish").findEngine("lite-single")] }), { kind: "stockfish-wasm-node" });
    try {
      for (const e of ENDGAMES) {
        expect(legalMovesUci(e.fen).length).toBeGreaterThan(0);
        expect(pieceCount(e.fen)).toBeLessThanOrEqual(7);
        const s = await searchToDepth(engine, { fen: e.fen, limits: { depth: 22 } });
        const sc = s.lines[0]!.scoreWhite;
        const white = sc.kind === "mate" ? (sc.value > 0 ? 10000 : -10000) : sc.value;
        if (e.goal === "win") expect(white, e.id).toBeGreaterThan(150);
        else expect(Math.abs(white), e.id).toBeLessThan(100);
      }
    } finally {
      engine.dispose();
    }
  }, 180_000);
});
