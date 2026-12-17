import type { Fact, FactSheet } from "./facts";
import { buildPrompt, parseModelJson, type ExplanationAudience } from "./prompt";
import type { ModelProvider } from "./providers";
import { pickHabit, type Habit } from "./habit";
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
  /** A thinking habit to practise here, picked from which facts exist (states no facts itself). */
  habit: Habit;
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

const BUILTIN = "Built-in (no AI model)";

const pick = (sheet: FactSheet, pred: (f: Fact) => boolean) => sheet.facts.filter(pred);

/**
 * Explanation built from the facts alone, with no language model: always
 * available, always grounded, English only. Used when no AI model is set up,
 * and for the summary when a model's summary fails verification.
 */
export function builtinExplanation(req: ExplainRequest): Explanation {
  if (req.audience === "beginner") return beginnerExplanation(req);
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
  if (lines.length > 1) add(lines.slice(1), `Alternatives the engine considered: ${lines.slice(1).map(lineOf).join("; ")}.`);
  for (const f of pick(s, (f) => f.kind === "threat" || f.kind === "tactic").slice(0, 5)) add([f], f.text);
  const summary = req.focus === "move" ? (by("move:rank")[0]?.text ?? "") : (lines[0] ? `Engine's first choice: ${lineOf(lines[0])}.` : "The engine has not analysed this position yet.");
  return { summary, summaryReplaced: false, claims, rejected: [], provider: BUILTIN, model: "rules + engine facts", locality: "builtin", sheet: s, habit: pickHabit(s, req.focus) };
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
    habit: pickHabit(req.sheet, req.focus),
  };
}

/** The first SAN move of an engine-line fact. */
function firstMoveOf(f: Fact): string {
  return lineOf(f).replace(/^\d+\.(?:\.\.)?\s*/, "").split(/\s+/)[0] ?? "";
}

/** "In plain words, engine line 1 means: White is winning." → "White is winning". */
function plainOf(f: Fact | undefined): string {
  return f?.text.match(/means: (.*)\.$/)?.[1] ?? "";
}

/** "1. Nxe5 (first move of engine line 1) captures a pawn." → "Nxe5 captures a pawn". */
function whatItDoes(f: Fact): string {
  return f.text.replace(/^\d+\.(?:\.\.)?\s*/, "").replace(/\s*\([^)]*\)/, "").replace(/\.$/, "");
}

/**
 * Beginner wording: the same facts, fewer numbers and one idea at a time.
 * Evaluations are given in words (from the engine's own score), only the
 * first move of each line is named, and the thinking habit comes first.
 */
function beginnerExplanation(req: ExplainRequest): Explanation {
  const s = req.sheet;
  const claims: VerifiedClaim[] = [];
  const by = (id: string) => s.facts.find((f) => f.id === id);
  const add = (facts: (Fact | undefined)[], text: string) => {
    const fs = facts.filter((f): f is Fact => !!f);
    if (fs.length && text) claims.push({ text, evidence: fs.map((f) => f.id), facts: fs });
  };
  const best = by("pv:1");
  const bestPlain = by("pv:1:plain");
  const bestFirst = by("pv:1:first");
  let summary: string;
  if (req.focus === "move") {
    const played = by("move:played");
    const san = played?.text.match(/is \d+\.(?:\.\.)? ?(\S+?), played by/)?.[1] ?? "";
    const rank = by("move:rank");
    const top = /first choice \(engine line 1\)/.test(rank?.text ?? "");
    const reply = by("after:1");
    const afterPlain = by("after:1:plain");
    if (top) summary = `${san} was the engine's top choice.`;
    else if (best) summary = `The engine preferred ${firstMoveOf(best)} to ${san}.`;
    else summary = played?.text ?? "";
    const what = played?.text.match(/; it (.*)\.$/)?.[1];
    if (what) add([played], `${san} ${what}.`);
    // How much the move gave away, in words. Same bands as the review's move classes
    // (packages/analysis THRESHOLDS: 5 / 10 / 20 points of expected score).
    const cost = by("move:cost");
    const lost = Number(cost?.text.match(/\((\d+) points\)/)?.[1] ?? 0);
    if (cost && lost >= 5) add([cost], `By the engine's figures, ${san} ${lost >= 20 ? "is a blunder: it gives away a lot" : lost >= 10 ? "is a mistake: it gives away a fair amount" : "is an inaccuracy: it gives away a little"}.`);
    if (afterPlain) add([afterPlain], `After ${san}: ${plainOf(afterPlain)}.`);
    if (!top && best && bestPlain) add([best, bestPlain], `With ${firstMoveOf(best)} instead: ${plainOf(bestPlain)}.`);
    if (reply) {
      const rf = by("after:1:first");
      add([reply, ...(rf ? [rf] : [])], rf ? `The opponent's best answer is ${whatItDoes(rf).replace(/^(\S+) /, "$1, which ")}.` : `The opponent's best answer is ${firstMoveOf(reply)}.`);
    }
    // Loose pieces after the move, most valuable first.
    const worth = (f: Fact) => ["queen", "rook", "bishop", "knight", "pawn"].findIndex((p) => f.text.includes(` ${p} on `));
    const loose = s.facts.filter((f) => /^move:loose\d+$/.test(f.id)).sort((a, b) => worth(a) - worth(b));
    for (const f of loose.slice(0, 2)) add([f], f.text);
    if (!top && bestFirst) add([bestFirst], `Why ${firstMoveOf(best!)} is better: ${whatItDoes(bestFirst)}.`);
    const mat = by("pv:1:material");
    if (!top && mat) add([mat], mat.text);
    add([by("move:result")], by("move:result")?.text ?? "");
  } else {
    summary = best && bestPlain ? `${plainOf(bestPlain)}. The engine's best move is ${firstMoveOf(best)}.` : "The engine has not analysed this position yet.";
    add([by("pos:turn")], by("pos:turn")?.text ?? "");
    for (const f of s.facts.filter((f) => f.kind === "threat").slice(0, 2)) add([f], f.text);
    for (const f of s.facts.filter((f) => /^pos:(loose|pin)\d+$/.test(f.id)).slice(0, 2)) add([f], f.text);
    if (bestFirst) add([bestFirst], `What the best move does: ${whatItDoes(bestFirst)}.`);
    const mat = by("pv:1:material");
    if (mat) add([mat], mat.text);
  }
  return { summary, summaryReplaced: false, claims, rejected: [], provider: BUILTIN, model: "rules + engine facts", locality: "builtin", sheet: s, habit: pickHabit(s, req.focus) };
}
