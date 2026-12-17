import type { FactSheet } from "./facts";

/**
 * A thinking habit to practise in this position: the question a coach would
 * ask the student before telling them the move. Chosen only from which facts
 * the rules and the engine produced; the habit itself states no chess facts,
 * it points the reader at the ones listed.
 */
export type HabitId = "in-check" | "threat" | "loose-own" | "forcing" | "plan" | "blunder-check" | "opponent-reply" | "why-it-works";

export interface Habit {
  id: HabitId;
  text: string;
}

export const HABITS: Record<HabitId, string> = {
  "in-check": "You are in check. Before anything else, list every way out: move the king, block the check, or capture the checking piece.",
  threat: "First ask: what does my opponent want to do next? Here there is a real threat (see the facts), so deal with it before your own plans.",
  "loose-own": "Look at your own pieces: which ones are attacked and not defended enough? Loose pieces are where tactics happen.",
  forcing: "Look at forcing moves first: checks, captures and attacks. The engine's choice here is one of them, so try to find it yourself before looking.",
  plan: "Nothing is hanging and there is no direct tactic. Think about a plan: which of your pieces does the least, and where would it be more useful?",
  "blunder-check": "Before you let go of a piece, do a safety check: after my move, which of my pieces are attacked and not defended?",
  "opponent-reply": "Before you play a move, imagine your opponent's best answer: what can they check, capture or attack next?",
  "why-it-works": "This matched the engine's choice. Ask yourself why it works, so you can find moves like it on your own.",
};

const has = (s: FactSheet, re: RegExp) => s.facts.some((f) => re.test(f.id));

export function pickHabit(sheet: FactSheet, focus: "position" | "move"): Habit {
  const facts = sheet.facts;
  const byId = (id: string) => facts.find((f) => f.id === id)?.text ?? "";
  let id: HabitId;
  if (focus === "move") {
    const rank = byId("move:rank");
    if (has(sheet, /^move:loose\d+$/)) id = "blunder-check";
    else if (/is the engine's first choice/.test(rank)) id = "why-it-works";
    else if (/captures|gives check|is checkmate/.test(byId("after:1:first"))) id = "opponent-reply";
    else id = "blunder-check";
  } else {
    const turn = byId("pos:turn");
    const mover = turn.startsWith("White") ? "white" : "black";
    const ownLoose = facts.some((f) => /^pos:loose\d+$/.test(f.id) && f.text.startsWith(`The ${mover} `));
    if (/in check/.test(turn)) id = "in-check";
    else if (has(sheet, /^pos:threat\d+$/)) id = "threat";
    else if (ownLoose) id = "loose-own";
    else if (/captures|gives check|is checkmate|double attack/.test(byId("pv:1:first"))) id = "forcing";
    else id = "plan";
  }
  return { id, text: HABITS[id] };
}
