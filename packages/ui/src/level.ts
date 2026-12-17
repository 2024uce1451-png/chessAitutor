import type { ExplanationAudience } from "@chessmind/ai";

/**
 * How much engine detail the interface shows. It changes presentation only:
 * the engine, its numbers and every verified fact are the same at each level.
 */
export type SkillLevel = "beginner" | "intermediate" | "advanced";

export const SKILL_LEVELS: SkillLevel[] = ["beginner", "intermediate", "advanced"];

/** The coach's explanation style that goes with each level (still changeable on its own). */
export const LEVEL_AUDIENCE: Record<SkillLevel, ExplanationAudience> = {
  beginner: "beginner",
  intermediate: "club",
  advanced: "advanced",
};

export function parseLevel(raw: unknown): SkillLevel {
  return SKILL_LEVELS.includes(raw as SkillLevel) ? (raw as SkillLevel) : "intermediate";
}

/** Tour state kept in localStorage: "done" once finished or skipped. */
export function parseTourState(raw: unknown): "new" | "done" {
  return raw === "done" ? "done" : "new";
}
