import type { Fact, FactSheet } from "./facts";
import { buildPrompt, parseModelJson, type ExplanationAudience } from "./prompt";
import type { ModelProvider } from "./providers";
import { verifyClaims, verifySummary, type Rejected, type VerifiedClaim } from "./verify";

export interface Explanation {
  summary: string;
  /** True when the model's summary failed verification and a rules/engine summary was used instead. */
  summaryReplaced: boolean;
  claims: VerifiedClaim[];
  rejected: Rejected[];
  provider: string;
  model: string;
  locality: "local" | "remote" | "builtin";
  sheet: FactSheet;
}

export interface ExplainRequest {
  sheet: FactSheet;
  audience: ExplanationAudience;
  language: string;
  focus: "position" | "move";
  question?: string;
}

/** The SAN line inside an engine-line fact ("Engine line 1 (SF, depth 18): 1. e4 e5. evaluation ..."). */
function lineOf(f: Fact): string {
  return f.text.match(/\): (.*?)\. (?:evaluation|White can|Black can)/)?.[1] ?? f.text;
}

const pick = (sheet: FactSheet, pred: (f: Fact) => boolean) => sheet.facts.filter(pred);

/**
 * Explanation built from the facts alone, with no language model: always
 * available, always grounded, English only. Used when no AI model is set up,
 * and for the summary when a model's summary fails verification.
 */
export function builtinExplanation(req: ExplainRequest): Explanation {
  const s = req.sheet;
  const claims: VerifiedClaim[] = [];
  const add = (facts: Fact[], text: string) => facts.length && claims.push({ text, evidence: facts.map((f) => f.id), facts });
  const by = (id: string) => pick(s, (f) => f.id === id);
  if (req.focus === "move") {
    add(by("move:played"), by("move:played")[0]?.text ?? "");
    add(by("move:rank"), by("move:rank")[0]?.text ?? "");
    add(by("move:cost"), by("move:cost")[0]?.text ?? "");
    add(by("move:result"), by("move:result")[0]?.text ?? "");
    const reply = by("after:1");
    if (reply.length) add(reply, `The opponent's best reply, according to the engine: ${lineOf(reply[0]!)}.`);
  }
  const lines = pick(s, (f) => /^pv:\d+$/.test(f.id));
  // A forced mate is the one verdict worth saying in words at every level.
  const mate = lines[0]?.text.match(/(White|Black) can force mate in \d+/)?.[0];
  if (lines[0]) add([lines[0]], `The engine's first choice: ${lineOf(lines[0])}.${mate ? ` ${mate}.` : ""}`);
  if (lines.length > 1 && req.audience !== "beginner") add(lines.slice(1), `Alternatives the engine considered: ${lines.slice(1).map(lineOf).join("; ")}.`);
  for (const f of pick(s, (f) => f.kind === "threat" || f.kind === "tactic").slice(0, 5)) add([f], f.text);
  const summary = req.focus === "move" ? (by("move:rank")[0]?.text ?? "") : (lines[0] ? `Engine's first choice: ${lineOf(lines[0])}.` : "The engine has not analysed this position yet.");
  return { summary, summaryReplaced: false, claims, rejected: [], provider: "Built-in (no AI model)", model: "rules + engine facts", locality: "builtin", sheet: s };
}

/** Asks a model for an explanation and keeps only the verified parts. */
export async function explainWithModel(provider: ModelProvider, req: ExplainRequest, signal?: AbortSignal): Promise<Explanation> {
  const { system, user } = buildPrompt(req);
  const raw = await provider.complete(system, user, signal);
  const parsed = parseModelJson(raw);
  const { kept, rejected } = verifyClaims(parsed.claims, req.sheet);
  const okSummary = verifySummary(parsed.summary, req.sheet);
  return {
    summary: okSummary ? parsed.summary : builtinExplanation(req).summary,
    summaryReplaced: !okSummary,
    claims: kept,
    rejected,
    provider: provider.label,
    model: provider.model,
    locality: provider.locality,
    sheet: req.sheet,
  };
}
