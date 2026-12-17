/**
 * @chessmind/ai: interface placeholders for the explanation layer.
 *
 * NOT IMPLEMENTED YET (see docs/ROADMAP.md, milestone M4). This file fixes the
 * contract so the board/engine work can be built against it:
 *
 *  - The explanation layer NEVER produces evaluations. It receives verified
 *    engine facts (EngineFacts) and must cite them.
 *  - Every claim in an Explanation carries evidence ids that point back to an
 *    engine line or a rules-derived fact (legal moves, material, checks).
 *  - Providers are pluggable: local Ollama models (e.g. Qwen, DeepSeek) first,
 *    optional online providers only with explicit user opt-in.
 */
import type { AnalysisLine, AnalysisSnapshot } from "@chessmind/engine";

/** Facts the explainer is allowed to rely on. Built by code, not by a model. */
export interface EngineFacts {
  fen: string;
  engineName: string;
  depth: number;
  lines: AnalysisLine[];
  /** Move under discussion (UCI), if any. */
  move?: string;
  /** Rules-derived facts computed with chess.js (e.g. "move gives check"). */
  ruleFacts: { id: string; text: string }[];
}

export interface ExplanationClaim {
  text: string;
  /** Ids of engine lines ("pv:1") or rule facts that support the claim. */
  evidence: string[];
}

export interface Explanation {
  summary: string;
  claims: ExplanationClaim[];
  provider: string;
  model: string;
  /** Claims whose evidence could not be verified are dropped and counted here. */
  rejectedClaims: number;
}

export type ExplanationAudience = "beginner" | "club" | "advanced" | "master";

export interface ExplanationRequest {
  facts: EngineFacts;
  audience: ExplanationAudience;
  language: string;
  question?: string;
}

export interface ExplanationProvider {
  readonly id: string;
  /** "local" providers never send data off the device. */
  readonly locality: "local" | "remote";
  available(): Promise<boolean>;
  explain(req: ExplanationRequest, signal?: AbortSignal): Promise<Explanation>;
}

/** Helper for the future pipeline: turn an engine snapshot into citable facts. */
export function factsFromSnapshot(snapshot: AnalysisSnapshot, ruleFacts: EngineFacts["ruleFacts"] = []): EngineFacts {
  return {
    fen: snapshot.fen,
    engineName: snapshot.engineName,
    depth: snapshot.depth,
    lines: snapshot.lines,
    ruleFacts,
  };
}
