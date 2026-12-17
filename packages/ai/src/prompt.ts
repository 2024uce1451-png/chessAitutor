import type { FactSheet } from "./facts";

export type ExplanationAudience = "beginner" | "club" | "advanced" | "master";

export const AUDIENCES: { id: ExplanationAudience; label: string; guide: string }[] = [
  { id: "beginner", label: "Beginner", guide: "The reader knows how the pieces move but little else. Use plain words, explain any chess term you use (fork, pin, development), and focus on one or two ideas. Do not quote evaluation numbers or percentages; use the 'In plain words' facts instead. Name only the first move of a line, and say why it helps (what it attacks, defends or wins)." },
  { id: "club", label: "Club player", guide: "The reader is a club player. Name tactical motifs and plans, keep it practical." },
  { id: "advanced", label: "Advanced", guide: "The reader is a strong tournament player. Be concise and concrete; compare the candidate lines." },
  { id: "master", label: "Master", guide: "The reader is a titled player. Be terse and precise; focus on the critical differences between lines." },
];

export const LANGUAGES: { id: string; label: string }[] = [
  { id: "en", label: "English" },
  { id: "hi", label: "हिन्दी (Hindi)" },
  { id: "es", label: "Español" },
  { id: "fr", label: "Français" },
  { id: "de", label: "Deutsch" },
  { id: "pt", label: "Português" },
  { id: "ru", label: "Русский" },
  { id: "zh", label: "中文" },
];

/** JSON shape the model must return. */
export const EXPLANATION_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    claims: {
      type: "array",
      items: {
        type: "object",
        properties: { text: { type: "string" }, evidence: { type: "array", items: { type: "string" } } },
        required: ["text", "evidence"],
        additionalProperties: false,
      },
    },
  },
  required: ["summary", "claims"],
  additionalProperties: false,
} as const;

export interface PromptInput {
  sheet: FactSheet;
  audience: ExplanationAudience;
  language: string;
  question?: string;
  focus: "position" | "move";
}

export function buildPrompt(p: PromptInput): { system: string; user: string } {
  const aud = AUDIENCES.find((a) => a.id === p.audience) ?? AUDIENCES[1]!;
  const lang = LANGUAGES.find((l) => l.id === p.language)?.label ?? p.language;
  const system = [
    "You are ChessMind's chess coach. You explain chess positions and moves so the reader learns how to think, not just what to play.",
    "You do not calculate. A chess engine and the rules of chess have produced a list of FACTS, each with an id. They are the only source of truth.",
    "Rules:",
    "- Every claim must cite the ids of the facts that support it in its evidence list.",
    "- Only mention moves that appear in the facts you cite, written exactly in the same SAN notation.",
    "- Never state an evaluation, percentage or number that is not in the cited facts. Do not invent variations.",
    "- If the facts do not answer something, say that the engine output does not show it, rather than guessing.",
    "- Explain the ideas: threats, tactics (checks, captures, double attacks, pins, loose pieces), what each side wants, and why the engine's choice beats the alternatives.",
    `- Audience: ${aud.guide}`,
    `- Write the summary and every claim in ${lang}. Keep chess moves in standard SAN.`,
    "- Give a one- to three-sentence summary and 3 to 6 claims, each at most two sentences.",
    'Reply with JSON only: {"summary": string, "claims": [{"text": string, "evidence": [fact ids]}]}.',
  ].join("\n");
  const facts = p.sheet.facts.map((f) => `[${f.id}] ${f.text}`).join("\n");
  const task =
    p.focus === "move"
      ? "Explain the move under discussion: what it does, whether the engine agrees with it, and what the alternatives and the opponent's best reply show."
      : "Explain this position: what the side to move should be thinking about, the engine's candidate moves and the ideas behind them, and any threats.";
  const user = `FEN: ${p.sheet.fen}\n\nFACTS:\n${facts}\n\nTASK: ${task}${p.question?.trim() ? `\nThe reader also asks: "${p.question.trim().slice(0, 500)}"` : ""}`;
  return { system, user };
}

/** Pulls the JSON object out of a model reply (tolerates code fences and <think> blocks). */
export function parseModelJson(raw: string): { summary: string; claims: { text: string; evidence: string[] }[] } {
  let s = raw.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) s = fence[1]!.trim();
  const a = s.indexOf("{");
  const b = s.lastIndexOf("}");
  if (a < 0 || b < a) throw new Error("The model did not return JSON.");
  const j = JSON.parse(s.slice(a, b + 1)) as { summary?: unknown; claims?: unknown };
  const claims = Array.isArray(j.claims)
    ? j.claims.map((c: { text?: unknown; evidence?: unknown }) => ({ text: String(c?.text ?? ""), evidence: Array.isArray(c?.evidence) ? c.evidence.map(String) : [] }))
    : [];
  return { summary: typeof j.summary === "string" ? j.summary : "", claims };
}
