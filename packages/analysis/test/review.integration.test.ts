import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { importPgnTree } from "../../core/src";
import { UciEngine } from "../../engine/src";
import { NodeProcessTransport } from "../../engine/src/node";
import { reviewGame } from "../src";

const require = createRequire(import.meta.url);

const tree0 = (pgn: string) => {
  const r = importPgnTree(pgn);
  if (!r.ok) throw new Error(r.error);
  return r.tree;
};

describe("reviewGame on real Stockfish", () => {
  it("flags a hung queen as a blunder and finds the mate as best", async () => {
    const engine = new UciEngine(new NodeProcessTransport({ command: process.execPath, args: [require("stockfish").findEngine("lite-single")] }), { kind: "stockfish-wasm-node" });
    try {
      // 2...Qh4?? hangs the queen to 3. Nxh4.
      const tree = tree0("1. e4 e5 2. Nf3 Qh4 3. Nxh4 *");
      let last = 0;
      const r = await reviewGame(engine, tree, { depth: 10, onProgress: (d) => (last = d) });
      expect(r).not.toBeNull();
      expect(last).toBe(6);
      expect(r!.positions).toHaveLength(6);
      expect(r!.moves).toHaveLength(5);
      expect(r!.moves[3]!.san).toBe("Qh4");
      expect(r!.moves[3]!.cls).toBe("blunder");
      expect(r!.moves[4]!.cls === "best" || r!.moves[4]!.cls === "only").toBe(true);
      expect(r!.accuracy.w!).toBeGreaterThan(r!.accuracy.b!);
    } finally {
      engine.dispose();
    }
  }, 120_000);
});
