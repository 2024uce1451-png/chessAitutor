import { buildFacts } from "../facts";
import { builtinExplanation, explainWithModel, type Explanation } from "../explain";
import type { ExplanationAudience } from "../prompt";
import type { ModelProvider } from "../providers";
import { BENCH_POSITIONS, type BenchLevel, type BenchPosition } from "./positions";
import { groupSummaries, scoreExplanation, summarize, type PositionScore, type Summary } from "./score";
import type { GroundTruth, TruthEntry } from "./truth";

export const LEVEL_AUDIENCE: Record<BenchLevel, ExplanationAudience> = { beginner: "beginner", club: "club", advanced: "advanced", strong: "master" };

export interface BenchItem {
  position: BenchPosition;
  explanation: Pick<Explanation, "summary" | "summaryReplaced" | "claims" | "rejected">;
  score: PositionScore;
  error?: string;
}

export interface BenchReport {
  provider: string;
  model: string;
  engine: string;
  truthDepth: number;
  ranAt: string;
  summary: Summary;
  byCategory: Record<string, Summary>;
  byLevel: Record<string, Summary>;
  items: BenchItem[];
}

export interface BenchOptions {
  truth: GroundTruth;
  /** Omit for the built-in (no model) explainer. */
  provider?: ModelProvider;
  only?: string[];
  language?: string;
  onProgress?: (done: number, total: number, id: string) => void;
}

/** Runs the explainer over the benchmark, with the committed engine facts, and scores every answer. */
export async function runCoachBench(o: BenchOptions): Promise<BenchReport> {
  const byId = new Map<string, TruthEntry>(o.truth.entries.map((e) => [e.id, e]));
  const positions = BENCH_POSITIONS.filter((p) => !o.only?.length || o.only.includes(p.id));
  const items: BenchItem[] = [];
  for (const [i, position] of positions.entries()) {
    const t = byId.get(position.id);
    if (!t || t.fen !== position.fen || t.move !== position.move) throw new Error(`Ground truth for ${position.id} is missing or stale: run pnpm coach:bench --refresh-truth`);
    const sheet = buildFacts({ fen: t.fen, engineName: o.truth.engine, lines: t.lines, ...(t.move ? { move: t.move, afterLines: t.afterLines ?? [] } : {}) });
    const req = { sheet, audience: LEVEL_AUDIENCE[position.level], language: o.language ?? "en", focus: position.focus };
    let explanation: BenchItem["explanation"];
    let error: string | undefined;
    try {
      explanation = o.provider ? await explainWithModel(o.provider, req) : builtinExplanation(req);
    } catch (e) {
      // A model that fails to answer scores zero for that position rather than being skipped.
      error = e instanceof Error ? e.message : String(e);
      explanation = { summary: "", summaryReplaced: true, claims: [], rejected: [{ text: "", reason: `no answer: ${error}` }] };
    }
    // Keep only what was shown and dropped (the fact sheet is rebuilt from the ground truth on demand).
    explanation = { summary: explanation.summary, summaryReplaced: explanation.summaryReplaced, claims: explanation.claims.map((c) => ({ text: c.text, evidence: c.evidence, facts: [] })), rejected: explanation.rejected };
    items.push({ position, explanation, score: scoreExplanation(position, t, explanation), ...(error ? { error } : {}) });
    o.onProgress?.(i + 1, positions.length, position.id);
  }
  const scores = items.map((x) => x.score);
  return {
    provider: o.provider?.label ?? "Built-in (no AI model)",
    model: o.provider?.model ?? "rules + engine facts",
    engine: o.truth.engine,
    truthDepth: o.truth.depth,
    ranAt: new Date().toISOString(),
    summary: summarize(scores),
    byCategory: groupSummaries(scores, "category"),
    byLevel: groupSummaries(scores, "level"),
    items,
  };
}
