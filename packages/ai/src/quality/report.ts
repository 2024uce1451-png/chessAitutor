import type { RatingSummary } from "./ratings";
import type { BenchReport } from "./run";
import type { Summary } from "./score";

const pct = (x: number | null) => (x === null ? "n/a" : `${Math.round(x * 100)}%`);
const signed = (x: number, unit = "") => `${x > 0 ? "+" : ""}${Math.round(x * 10) / 10}${unit}`;

function row(name: string, s: Summary, base?: Summary): string {
  const d = base ? ` (${signed(s.score - base.score)})` : "";
  return `| ${name} | ${s.positions} | **${s.score}**${d} | ${pct(s.grounding)} | ${pct(s.modelHallucination)} | ${pct(s.motifCoverage)} | ${pct(s.evalConsistency)} | ${pct(s.keyMove)} | ${s.shownIssues} |`;
}

/** A Markdown report, with changes against a baseline report when given. */
export function reportMarkdown(r: BenchReport, base?: BenchReport, human?: RatingSummary): string {
  const out: string[] = [];
  out.push(`# Coach quality report`, "");
  out.push(`- Explainer: ${r.provider}, model \`${r.model}\``);
  out.push(`- Ground truth: ${r.engine}, depth ${r.truthDepth}`);
  out.push(`- Run: ${r.ranAt}${base ? `; compared with ${base.provider} \`${base.model}\` from ${base.ranAt}` : ""}`, "");
  out.push("Score is 0-100. Grounding: shown statements that hold up against Stockfish. Dropped: share of the model's own text the verifier removed. Motifs: curated ideas mentioned. Eval: evaluation statements that agree with Stockfish. Key move: names Stockfish's first choice. Issues: problems in text the user would see (should be 0).", "");
  const head = "| | Positions | Score | Grounding | Dropped | Motifs | Eval | Key move | Issues |\n|---|---|---|---|---|---|---|---|---|";
  out.push(head, row("**All**", r.summary, base?.summary));
  for (const [k, s] of Object.entries(r.byCategory)) out.push(row(k, s, base?.byCategory[k]));
  for (const [k, s] of Object.entries(r.byLevel)) out.push(row(`level: ${k}`, s, base?.byLevel[k]));
  if (human) {
    out.push("", "## Human ratings", "", `${human.ratings} ratings from ${human.raters} rater(s) on ${human.positions} position(s). Means (1-5): ${Object.entries(human.mean).map(([k, v]) => `${k} ${v}`).join(", ") || "none"}.`);
    for (const e of human.reportedErrors) out.push(`- ${e.id} (${e.rater}): ${e.errors}`);
  }
  const baseItems = new Map(base?.items.map((i) => [i.position.id, i.score.score]));
  out.push("", "## Positions", "", "| Id | Position | Level | Score | Missed motifs | Key move | Issues |", "|---|---|---|---|---|---|---|");
  for (const it of r.items) {
    const b = baseItems.get(it.position.id);
    const d = b === undefined ? "" : ` (${signed(it.score.score - b)})`;
    out.push(`| ${it.position.id} | ${it.position.title} | ${it.position.level} | ${it.score.score}${d} | ${it.score.motifsMissed.join(", ") || "-"} | ${it.score.keyMove ? "yes" : "no"} | ${it.score.issues.length}${it.error ? " (no answer)" : ""} |`);
  }
  const issues = r.items.flatMap((it) => it.score.issues.map((x) => `- ${it.position.id}: "${x.text.slice(0, 120)}" ${x.issue}`));
  if (issues.length) out.push("", "## Problems in shown text", "", ...issues);
  return out.join("\n") + "\n";
}
