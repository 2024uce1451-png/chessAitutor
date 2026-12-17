// Coach quality benchmark. See docs/COACH_QUALITY.md.
//
//   pnpm coach:bench                                   built-in explainer, report vs baseline
//   pnpm coach:bench --provider ollama --model qwen3:8b
//   pnpm coach:bench --provider openai --model gpt-x --base-url https://api.openai.com/v1   (key: OPENAI_API_KEY)
//   pnpm coach:bench --provider anthropic --model claude-opus-5-5                           (key: ANTHROPIC_API_KEY)
//   pnpm coach:bench --refresh-truth [--depth 18] [--engine /path/to/stockfish]
//   pnpm coach:bench --sheet ratings.csv               write a sheet for human raters
//   pnpm coach:bench --ratings filled.csv              add human ratings to the report
//   pnpm coach:bench --save-baseline                   make this run the new baseline
//   pnpm coach:bench --min-score 60                    exit 1 below this score (for CI)
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { pvToSan } from "../packages/core/src";
import { searchToDepth, UciEngine, type AnalysisSnapshot } from "../packages/engine/src";
import { NodeProcessTransport } from "../packages/engine/src/node";
import { createProvider, type FactLine, type ProviderConfig } from "../packages/ai/src";
import {
  BENCH_POSITIONS,
  parseRatings,
  positionAfter,
  ratingSheet,
  reportMarkdown,
  runCoachBench,
  summarizeRatings,
  type BenchReport,
  type GroundTruth,
  type TruthEntry,
} from "../packages/ai/src/quality";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "bench", "coach");
const TRUTH = join(dir, "ground-truth.json");
const BASELINE = join(dir, "baseline-builtin.json");

const argv = process.argv.slice(2);
const flag = (n: string) => argv.includes(`--${n}`);
const opt = (n: string) => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const log = (s: string) => process.stderr.write(s + "\n");

function toLines(s: AnalysisSnapshot): FactLine[] {
  return s.lines.map((l) => ({ pv: l.pv, depth: l.depth, scoreWhite: l.scoreWhite, ...(l.wdlWhite ? { wdlWhite: l.wdlWhite } : {}) }));
}

async function refreshTruth() {
  const depth = Number(opt("depth") ?? 18);
  const multiPv = 3;
  const require = createRequire(import.meta.url);
  const path = opt("engine");
  const transport = path ? new NodeProcessTransport({ command: path, args: [] }) : new NodeProcessTransport({ command: process.execPath, args: [require("stockfish").findEngine("lite-single")] });
  const engine = new UciEngine(transport, { kind: path ? "native" : "stockfish-wasm-node" });
  const id = await engine.init();
  const entries: TruthEntry[] = [];
  const warnings: string[] = [];
  for (const [i, p] of BENCH_POSITIONS.entries()) {
    const snap = await searchToDepth(engine, { fen: p.fen, multiPv, limits: { depth } });
    const lines = toLines(snap);
    const bestSan = lines[0] ? (pvToSan(p.fen, lines[0].pv.slice(0, 1)).san[0] ?? null) : null;
    const e: TruthEntry = { id: p.id, fen: p.fen, lines, bestSan };
    if (p.move) {
      const after = positionAfter(p.fen, p.move);
      e.move = p.move;
      e.afterLines = after.gameOver ? [] : toLines(await searchToDepth(engine, { fen: after.fen, multiPv: 2, limits: { depth } }));
    }
    if (p.expectBest && bestSan?.replace(/[+#]$/, "") !== p.expectBest.replace(/[+#]$/, "")) warnings.push(`${p.id}: curated best move ${p.expectBest}, Stockfish chose ${bestSan}`);
    entries.push(e);
    log(`[${i + 1}/${BENCH_POSITIONS.length}] ${p.id} ${bestSan ?? "-"} ${lines[0] ? JSON.stringify(lines[0].scoreWhite) : ""}`);
  }
  engine.dispose();
  const truth: GroundTruth = { engine: id.name, depth, multiPv, generatedAt: new Date().toISOString(), entries };
  mkdirSync(dir, { recursive: true });
  writeFileSync(TRUTH, JSON.stringify(truth, null, 1) + "\n");
  log(`Wrote ${TRUTH}`);
  for (const w of warnings) log(`WARNING ${w}`);
  if (warnings.length) process.exitCode = 1;
}

async function bench() {
  if (!existsSync(TRUTH)) throw new Error("No ground truth yet: run pnpm coach:bench --refresh-truth");
  const truth = JSON.parse(readFileSync(TRUTH, "utf8")) as GroundTruth;
  const kind = (opt("provider") ?? "builtin") as ProviderConfig["kind"] | "builtin";
  const env = process.env;
  const apiKey = opt("api-key-env") ? env[opt("api-key-env")!] : kind === "anthropic" ? env.ANTHROPIC_API_KEY : kind === "openai" ? env.OPENAI_API_KEY : undefined;
  const provider = kind === "builtin" ? undefined : createProvider({ kind, model: opt("model") ?? "", ...(opt("base-url") ? { baseUrl: opt("base-url")! } : {}), ...(apiKey ? { apiKey } : {}) });
  const only = opt("only")?.split(",").filter(Boolean);
  const report = await runCoachBench({ truth, ...(provider ? { provider } : {}), ...(only ? { only } : {}), ...(opt("language") ? { language: opt("language")! } : {}), onProgress: (n, t, id) => log(`[${n}/${t}] ${id}`) });
  const base = existsSync(BASELINE) && !flag("save-baseline") ? (JSON.parse(readFileSync(BASELINE, "utf8")) as BenchReport) : undefined;
  const human = opt("ratings") ? summarizeRatings(parseRatings(readFileSync(opt("ratings")!, "utf8"))) : undefined;
  const md = reportMarkdown(report, base, human);
  const out = resolve(opt("out") ?? join(dir, "reports"));
  mkdirSync(out, { recursive: true });
  const stem = `${(provider?.model ?? "builtin").replace(/[^\w.-]+/g, "_")}-${report.ranAt.replace(/[:.]/g, "-")}`;
  writeFileSync(join(out, `${stem}.json`), JSON.stringify(report, null, 1));
  writeFileSync(join(out, `${stem}.md`), md);
  if (flag("save-baseline")) writeFileSync(BASELINE, JSON.stringify(report, null, 1) + "\n");
  if (opt("sheet")) writeFileSync(opt("sheet")!, ratingSheet(report));
  console.log(md);
  log(`Report: ${join(out, stem)}.md${flag("save-baseline") ? `; baseline updated` : ""}`);
  const min = opt("min-score");
  if (min && report.summary.score < Number(min)) {
    log(`Score ${report.summary.score} is below --min-score ${min}`);
    process.exitCode = 1;
  }
}

await (flag("refresh-truth") ? refreshTruth() : bench());
