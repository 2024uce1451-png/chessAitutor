import { Chess } from "chess.js";
import { pvToSan } from "@chessmind/core";
import { expectedScoreWhite } from "@chessmind/engine";
import type { Explanation } from "../explain";
import { MOTIFS, type BenchPosition, type Motif } from "./positions";
import { cpWhite, type TruthEntry } from "./truth";

/**
 * Automatic quality metrics for one explanation of one benchmark position.
 * The checks here are independent of the claim verifier (verify.ts): they
 * re-check the text the user would actually see against Stockfish's ground
 * truth, so a regression in the verifier shows up as a lower score.
 *
 *  - grounding: share of shown statements that cite facts and pass every
 *    independent check (moves exist, numbers match the engine, evaluation
 *    words agree with the engine);
 *  - modelHallucination: share of what the model wrote that the verifier had
 *    to drop (rejected claims, plus a replaced summary). 0 for the built-in;
 *  - motifCoverage: share of the curated ideas the shown text mentions;
 *  - evalConsistency: share of evaluation statements ("White is winning",
 *    "+1.20", "equal") that agree with Stockfish; null if there were none;
 *  - keyMove: does the text name Stockfish's first choice?
 */
export interface StatementIssue {
  text: string;
  issue: string;
}

export interface PositionScore {
  id: string;
  category: BenchPosition["category"];
  level: BenchPosition["level"];
  statements: number;
  grounding: number;
  modelHallucination: number;
  motifCoverage: number;
  motifsFound: Motif[];
  motifsMissed: Motif[];
  evalConsistency: number | null;
  keyMove: boolean;
  /** Weighted 0-100 score of the metrics above. */
  score: number;
  issues: StatementIssue[];
}

export const WEIGHTS = { grounding: 0.3, honesty: 0.2, motifs: 0.25, eval: 0.15, keyMove: 0.1 } as const;

const MOVE_RE = /\b(?:O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][18]=[QRBN])[+#]?/g;
const strip = (s: string) => s.replace(/[+#!?]+$/, "");

function legalSans(fen: string, flip = false): string[] {
  let f = fen;
  if (flip) {
    const p = fen.split(" ");
    p[1] = p[1] === "w" ? "b" : "w";
    p[3] = "-";
    f = p.join(" ");
  }
  try {
    return new Chess(f).moves().map(strip);
  } catch {
    return [];
  }
}

/** Everything a statement may legitimately name or quote for this position. */
export interface TruthContext {
  allowedMoves: Set<string>;
  /** Engine evaluations in pawns (White's view) of every truth line. */
  evals: number[];
  /** Expected scores in % (both sides' views) and their differences. */
  percents: number[];
  /** White's view, in centipawns, of the position and (for a move) the position after it. */
  bands: number[];
  bestSan: string | null;
}

export function truthContext(t: TruthEntry): TruthContext {
  const allowed = new Set<string>([...legalSans(t.fen), ...legalSans(t.fen, true)]);
  const lines = [...t.lines];
  const fens = [t.fen];
  if (t.move) {
    const c = new Chess(t.fen);
    c.move({ from: t.move.slice(0, 2), to: t.move.slice(2, 4), ...(t.move.length > 4 ? { promotion: t.move[4] } : {}) });
    fens.push(c.fen());
    legalSans(c.fen()).concat(legalSans(c.fen(), true)).forEach((m) => allowed.add(m));
    lines.push(...(t.afterLines ?? []));
  }
  for (const [i, ls] of [t.lines, t.afterLines ?? []].entries()) for (const l of ls) pvToSan(fens[i] ?? t.fen, l.pv).san.forEach((m) => allowed.add(strip(m)));
  const evals = lines.filter((l) => l.scoreWhite.kind === "cp").map((l) => l.scoreWhite.value / 100);
  const pct = lines.map((l) => Math.round(expectedScoreWhite(l.scoreWhite, l.wdlWhite).value * 100));
  const percents = [...pct, ...pct.map((p) => 100 - p)];
  for (const a of percents) for (const b of percents) percents.length < 400 && percents.push(Math.abs(a - b));
  const bands = [t.lines[0], t.afterLines?.[0]].filter((l): l is NonNullable<typeof l> => !!l).map((l) => cpWhite(l.scoreWhite));
  if (t.move && fens[1]) {
    // The game ended with the move: the result is the truth for the position after it.
    const after = new Chess(fens[1]);
    if (after.isCheckmate()) bands.push(after.turn() === "w" ? -100000 : 100000);
    else if (after.isDraw() || after.isStalemate()) bands.push(0);
  }
  return { allowedMoves: allowed, evals, percents, bands, bestSan: t.bestSan ? strip(t.bestSan) : null };
}

type Verdict = { side: "White" | "Black"; min: number } | { equal: true; tolerance: number } | { mate: "White" | "Black" };

const NOT_MATERIAL = /material|pawns? of|points? of/i;

/** Evaluation statements in a sentence, as what they claim about the engine's number. */
export function evalVerdicts(text: string): Verdict[] {
  const out: Verdict[] = [];
  const other = (s: string) => (s === "White" ? "Black" : "White") as "White" | "Black";
  for (const m of text.matchAll(/\b(White|Black)\b[^.;:]{0,25}?\b(?:is|stands|remains|looks)\s+(clearly |much |slightly |a bit |completely |totally )?(winning|better|worse|lost|losing)\b/g)) {
    const side = m[1] as "White" | "Black";
    const strong = /winning|lost|losing/.test(m[3]!) || /clearly|much|completely|totally/.test(m[2] ?? "");
    const good = /winning|better/.test(m[3]!);
    out.push({ side: good ? side : other(side), min: strong ? 150 : 30 });
  }
  for (const m of text.matchAll(/\b(White|Black)\b has (?:a |an |the )?(decisive|winning|big|large|clear|slight|small|healthy|)\s*(?:advantage|edge|upper hand)/g)) {
    out.push({ side: m[1] as "White" | "Black", min: /decisive|winning|big|large|clear/.test(m[2] ?? "") ? 150 : 30 });
  }
  for (const m of text.matchAll(/\b(White|Black) (?:can|will) (?:force )?(?:check)?mate\b/g)) out.push({ mate: m[1] as "White" | "Black" });
  if (/\b(roughly|about|nearly|dead) (equal|level|even)\b|\bequal position\b|\bbalanced\b|\bposition is (equal|level)\b/i.test(text)) out.push({ equal: true, tolerance: 60 });
  if (/\b(is|are|remains|looks) (a )?(dead )?draw(n)?\b|\bdrawn (position|ending|endgame)\b/i.test(text)) out.push({ equal: true, tolerance: 100 });
  return out;
}

function verdictOk(v: Verdict, cp: number): boolean {
  if ("mate" in v) return v.mate === "White" ? cp > 90000 : cp < -90000;
  if ("equal" in v) return Math.abs(cp) <= v.tolerance;
  return v.side === "White" ? cp >= v.min : cp <= -v.min;
}

/** Problems with one statement the user would see; empty when it holds up. */
export function checkStatement(text: string, ctx: TruthContext): string[] {
  const issues: string[] = [];
  for (const m of text.match(MOVE_RE) ?? []) if (!ctx.allowedMoves.has(strip(m))) issues.push(`names ${m}, which is neither legal here nor in an engine line`);
  for (const m of text.matchAll(/(?:^|[^\w.])([+\-−]?\d+\.\d+)(?!\d)/g)) {
    if (NOT_MATERIAL.test(text.slice(m.index!, m.index! + 40))) continue;
    const v = Number(m[1]!.replace("−", "-"));
    if (!ctx.evals.some((e) => Math.abs(Math.abs(e) - Math.abs(v)) <= 0.3)) issues.push(`quotes ${m[1]}, which matches no engine evaluation`);
  }
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s?%/g)) {
    const v = Number(m[1]);
    if (!ctx.percents.some((p) => Math.abs(p - v) <= 2)) issues.push(`quotes ${m[1]}%, which matches no engine expected score`);
  }
  for (const v of evalVerdicts(text)) if (!ctx.bands.some((cp) => verdictOk(v, cp))) issues.push(`its evaluation words disagree with Stockfish (${ctx.bands.map((b) => (Math.abs(b) > 90000 ? "mate" : (b / 100).toFixed(2))).join(" / ")})`);
  return issues;
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;

export function scoreExplanation(pos: BenchPosition, truth: TruthEntry, exp: Pick<Explanation, "summary" | "summaryReplaced" | "claims" | "rejected">): PositionScore {
  const ctx = truthContext(truth);
  const shown = [exp.summary, ...exp.claims.map((c) => c.text)].map((s) => s.trim()).filter(Boolean);
  const issues: StatementIssue[] = [];
  let good = 0;
  let evalStatements = 0;
  let evalBad = 0;
  shown.forEach((text, i) => {
    const found = checkStatement(text, ctx);
    const cites = i === 0 || (exp.claims[i - 1]?.evidence.length ?? 0) > 0;
    if (!cites) found.push("cites no facts");
    found.forEach((issue) => issues.push({ text, issue }));
    if (!found.length) good++;
    const verdicts = evalVerdicts(text).length + (text.match(/(?:^|[^\w.])[+\-−]?\d+\.\d+(?!\d)/g)?.length ?? 0);
    evalStatements += verdicts;
    evalBad += found.filter((f) => /evaluation|quotes/.test(f)).length;
  });
  const all = shown.join("\n");
  const motifsFound = pos.motifs.filter((m) => MOTIFS[m].test(all));
  const written = exp.claims.length + exp.rejected.length + 1;
  const modelHallucination = (exp.rejected.length + (exp.summaryReplaced ? 1 : 0)) / written;
  const grounding = shown.length ? good / shown.length : 0;
  const motifCoverage = pos.motifs.length ? motifsFound.length / pos.motifs.length : 1;
  const evalConsistency = evalStatements ? Math.max(0, 1 - evalBad / evalStatements) : null;
  const best = ctx.bestSan;
  const named = new Set((all.match(MOVE_RE) ?? []).map(strip));
  const pawnMove = !!best && /^[a-h][1-8]$/.test(best) && new RegExp(`\\b${best}\\b`).test(all);
  const keyMove = !!best && (named.has(best) || pawnMove);
  const parts: [number, number][] = [
    [WEIGHTS.grounding, grounding],
    [WEIGHTS.honesty, 1 - modelHallucination],
    [WEIGHTS.motifs, motifCoverage],
    [WEIGHTS.keyMove, keyMove ? 1 : 0],
  ];
  if (evalConsistency !== null) parts.push([WEIGHTS.eval, evalConsistency]);
  const score = (100 * parts.reduce((s, [w, v]) => s + w * v, 0)) / parts.reduce((s, [w]) => s + w, 0);
  return {
    id: pos.id,
    category: pos.category,
    level: pos.level,
    statements: shown.length,
    grounding: round3(grounding),
    modelHallucination: round3(modelHallucination),
    motifCoverage: round3(motifCoverage),
    motifsFound,
    motifsMissed: pos.motifs.filter((m) => !motifsFound.includes(m)),
    evalConsistency: evalConsistency === null ? null : round3(evalConsistency),
    keyMove,
    score: Math.round(score * 10) / 10,
    issues,
  };
}

export interface Summary {
  positions: number;
  score: number;
  grounding: number;
  modelHallucination: number;
  motifCoverage: number;
  evalConsistency: number | null;
  keyMove: number;
  shownIssues: number;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export function summarize(scores: PositionScore[]): Summary {
  const ev = scores.map((s) => s.evalConsistency).filter((x): x is number => x !== null);
  return {
    positions: scores.length,
    score: Math.round(mean(scores.map((s) => s.score)) * 10) / 10,
    grounding: round3(mean(scores.map((s) => s.grounding))),
    modelHallucination: round3(mean(scores.map((s) => s.modelHallucination))),
    motifCoverage: round3(mean(scores.map((s) => s.motifCoverage))),
    evalConsistency: ev.length ? round3(mean(ev)) : null,
    keyMove: round3(mean(scores.map((s) => (s.keyMove ? 1 : 0)))),
    shownIssues: scores.reduce((n, s) => n + s.issues.length, 0),
  };
}

export function groupSummaries(scores: PositionScore[], key: "category" | "level"): Record<string, Summary> {
  const groups: Record<string, PositionScore[]> = {};
  for (const s of scores) (groups[s[key]] ??= []).push(s);
  return Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, summarize(v)]));
}
