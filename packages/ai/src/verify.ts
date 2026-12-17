import type { Fact, FactSheet } from "./facts";

/**
 * Claim verification. A model's claim is kept only if:
 *  1. it cites at least one fact id, and every cited id exists;
 *  2. every chess move it names (piece moves, captures, castling, promotions)
 *     appears in the text of a cited fact;
 *  3. every number with a decimal point or a % sign appears in a cited fact
 *     (so it cannot invent evaluations or percentages);
 *  4. every square it names holds a piece in a discussed position, or appears
 *     in some fact;
 *  5. if it uses evaluation words (winning, advantage, better, ...) or says
 *     mate, at least one cited fact is an engine fact / mentions mate.
 * Anything else is dropped and counted, never rewritten.
 */
export interface RawClaim {
  text: string;
  evidence: string[];
}

export interface VerifiedClaim extends RawClaim {
  facts: Fact[];
}

export interface Rejected {
  text: string;
  reason: string;
}

const MOVE_RE = /\b(?:O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][18]=[QRBN])[+#]?/g;
const SQUARE_RE = /\b[a-h][1-8]\b/g;
const NUMBER_RE = /[+\-−]?\d+(?:\.\d+)?%|[+\-−]?\d+\.\d+/g;
const EVAL_WORDS = /\b(winning|wins the game|losing|advantage|better|worse|equal|equality|drawn|draw|blunder|mistake|inaccuracy)\b/i;
const MATE_WORDS = /\b(mate|checkmate|mates)\b/i;

const norm = (s: string) => s.replace(/[−–]/g, "-").replace(/[+#]$/, "");

export function checkClaim(claim: RawClaim, sheet: FactSheet): { ok: true; facts: Fact[] } | { ok: false; reason: string } {
  const text = String(claim.text ?? "").trim();
  if (!text) return { ok: false, reason: "empty" };
  const ids = Array.isArray(claim.evidence) ? claim.evidence.map(String) : [];
  if (!ids.length) return { ok: false, reason: "cites no facts" };
  const byId = new Map(sheet.facts.map((f) => [f.id, f]));
  const cited: Fact[] = [];
  for (const id of ids) {
    const f = byId.get(id);
    if (!f) return { ok: false, reason: `cites unknown fact "${id}"` };
    cited.push(f);
  }
  const citedText = norm(cited.map((f) => f.text).join(" \n "));
  const allText = sheet.facts.map((f) => f.text).join(" \n ");
  for (const m of text.match(MOVE_RE) ?? []) {
    const mv = norm(m);
    if (!citedText.includes(mv)) return { ok: false, reason: `move ${m} is not in the cited facts` };
  }
  for (const n of text.match(NUMBER_RE) ?? []) {
    const v = norm(n).replace(/^\+/, "");
    if (!citedText.includes(v)) return { ok: false, reason: `number ${n} is not in the cited facts` };
  }
  for (const sq of text.match(SQUARE_RE) ?? []) {
    if (!sheet.occupied.has(sq) && !allText.includes(sq)) return { ok: false, reason: `square ${sq} is not part of the facts` };
  }
  if (EVAL_WORDS.test(text) && !cited.some((f) => f.kind === "engine" || f.kind === "move")) return { ok: false, reason: "judges the position without citing the engine" };
  if (MATE_WORDS.test(text) && !/mate/i.test(citedText)) return { ok: false, reason: "mentions mate but no cited fact does" };
  return { ok: true, facts: cited };
}

export function verifyClaims(claims: RawClaim[], sheet: FactSheet): { kept: VerifiedClaim[]; rejected: Rejected[] } {
  const kept: VerifiedClaim[] = [];
  const rejected: Rejected[] = [];
  for (const c of claims) {
    const r = checkClaim(c, sheet);
    if (r.ok) kept.push({ text: String(c.text).trim(), evidence: c.evidence.map(String), facts: r.facts });
    else rejected.push({ text: String(c?.text ?? ""), reason: r.reason });
  }
  return { kept, rejected };
}

/** The summary is checked like a claim that may cite every fact. */
export function verifySummary(summary: string, sheet: FactSheet): boolean {
  if (!summary.trim()) return false;
  return checkClaim({ text: summary, evidence: sheet.facts.map((f) => f.id) }, sheet).ok;
}
