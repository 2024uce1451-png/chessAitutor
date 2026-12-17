// Engine benchmark from the command line: pnpm bench [path-to-uci-engine] [depth]
// Without a path it runs the bundled Stockfish 19 Lite WASM build under Node.
import { createRequire } from "node:module";
import { EngineRegistry, UciEngine, runBenchmark } from "../packages/engine/src";
import { NodeProcessTransport } from "../packages/engine/src/node";

const require = createRequire(import.meta.url);
// Arguments: an optional engine path and an optional depth, in any order.
const args = process.argv.slice(2).filter(Boolean);
const depthArg = args.find((a) => /^\d+$/.test(a));
const path = args.find((a) => a !== depthArg);
const registry = new EngineRegistry();
registry.register({
  id: "custom",
  label: `UCI engine at ${path}`,
  runtime: "native-process",
  license: "see engine",
  available: () => !!path,
  create: () => new UciEngine(new NodeProcessTransport({ command: path!, args: [] }), { kind: "native" }),
});
registry.register({
  id: "sf19-lite-wasm",
  label: "Stockfish 19 Lite WASM (Node)",
  runtime: "wasm-worker",
  license: "GPL-3.0",
  available: () => true,
  create: () =>
    new UciEngine(new NodeProcessTransport({ command: process.execPath, args: [require("stockfish").findEngine("lite-single")] }), {
      kind: "stockfish-wasm-node",
    }),
});
const d = await registry.firstAvailable(["custom"]);
const engine = d!.create();
const result = await runBenchmark(engine, {
  depth: Number(depthArg) || 16,
  onProgress: (n, t, l) => process.stderr.write(`[${n}/${t}] ${l}\n`),
});
engine.dispose();
console.log(JSON.stringify({ engineId: d!.id, ...result }, null, 2));
