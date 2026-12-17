import type { BenchReport } from "./run";

/**
 * Human ratings. Automatic metrics cannot tell whether an explanation is
 * actually instructive; strong players can. `ratingSheet` turns a report into
 * a CSV that raters fill in (1-5 per column); `parseRatings` reads it back.
 */
export const RATING_COLUMNS = ["correct", "useful", "level_fit"] as const;
export type RatingColumn = (typeof RATING_COLUMNS)[number];

export interface HumanRating {
  id: string;
  rater: string;
  scores: Partial<Record<RatingColumn, number>>;
  errors: string;
}

const q = (s: string) => `"${s.replace(/"/g, '""')}"`;

export function ratingSheet(r: BenchReport): string {
  const head = ["id", "title", "level", "fen", "move", "explanation", ...RATING_COLUMNS, "errors", "rater"];
  const rows = r.items.map((it) => {
    const text = [it.explanation.summary, ...it.explanation.claims.map((c) => `- ${c.text}`)].filter(Boolean).join("\n");
    return [it.position.id, it.position.title, it.position.level, it.position.fen, it.position.move ?? "", text, "", "", "", "", ""].map((x) => q(String(x))).join(",");
  });
  return [head.join(","), ...rows].join("\n") + "\n";
}

/** Minimal RFC 4180 CSV reader (quoted fields, doubled quotes, newlines inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let f = "";
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQ) {
      if (ch === '"' && text[i + 1] === '"') (f += '"'), i++;
      else if (ch === '"') inQ = false;
      else f += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ",") row.push(f), (f = "");
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(f), rows.push(row), (row = []), (f = "");
    } else f += ch;
  }
  if (f || row.length) row.push(f), rows.push(row);
  return rows.filter((r) => r.some((c) => c.trim()));
}

export function parseRatings(csv: string): HumanRating[] {
  const [head, ...rows] = parseCsv(csv);
  if (!head) return [];
  const col = (name: string) => head.findIndex((h) => h.trim().toLowerCase() === name);
  const out: HumanRating[] = [];
  for (const r of rows) {
    const scores: HumanRating["scores"] = {};
    for (const c of RATING_COLUMNS) {
      const v = Number(r[col(c)]);
      if (Number.isInteger(v) && v >= 1 && v <= 5) scores[c] = v;
    }
    if (!Object.keys(scores).length) continue;
    out.push({ id: r[col("id")] ?? "", rater: r[col("rater")]?.trim() || "anonymous", scores, errors: r[col("errors")]?.trim() ?? "" });
  }
  return out;
}

export interface RatingSummary {
  ratings: number;
  raters: number;
  positions: number;
  mean: Partial<Record<RatingColumn, number>>;
  /** Positions where a rater reported a concrete error. */
  reportedErrors: { id: string; rater: string; errors: string }[];
}

export function summarizeRatings(rs: HumanRating[]): RatingSummary {
  const mean: RatingSummary["mean"] = {};
  for (const c of RATING_COLUMNS) {
    const v = rs.map((r) => r.scores[c]).filter((x): x is number => x !== undefined);
    if (v.length) mean[c] = Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100;
  }
  return {
    ratings: rs.length,
    raters: new Set(rs.map((r) => r.rater)).size,
    positions: new Set(rs.map((r) => r.id)).size,
    mean,
    reportedErrors: rs.filter((r) => r.errors).map(({ id, rater, errors }) => ({ id, rater, errors })),
  };
}
