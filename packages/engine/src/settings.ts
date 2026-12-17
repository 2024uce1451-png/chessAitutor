import type { AnalysisLimits, UciOptionDef } from "./types";

/**
 * User-facing engine settings. Threads and hash are only applied when the
 * running engine declares those options, and are clamped to the range it
 * declares, so a setting can never ask the engine for something it rejects.
 */
export interface EngineSettings {
  threads: number;
  hashMb: number;
  multiPv: number;
  limit: SearchLimit;
}

export type SearchLimit =
  | { kind: "infinite" }
  | { kind: "depth"; depth: number }
  | { kind: "time"; seconds: number }
  | { kind: "nodes"; nodes: number };

export const DEFAULT_ENGINE_SETTINGS: EngineSettings = {
  threads: 1,
  hashMb: 64,
  multiPv: 3,
  limit: { kind: "infinite" },
};

export const MULTIPV_CHOICES = [1, 2, 3, 4, 5] as const;
export const DEPTH_CHOICES = [12, 16, 20, 24, 30, 40] as const;
export const TIME_CHOICES = [1, 3, 5, 10, 30, 60] as const;
export const NODES_CHOICES = [100_000, 1_000_000, 10_000_000, 100_000_000] as const;
const HASH_STEPS = [16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192] as const;

/** Converts a search limit into UCI `go` limits. */
export function limitsFor(limit: SearchLimit): AnalysisLimits {
  switch (limit.kind) {
    case "depth":
      return { depth: limit.depth };
    case "time":
      return { movetimeMs: Math.round(limit.seconds * 1000) };
    case "nodes":
      return { nodes: limit.nodes };
    default:
      return { infinite: true };
  }
}

export function describeLimit(limit: SearchLimit): string {
  switch (limit.kind) {
    case "depth":
      return `depth ${limit.depth}`;
    case "time":
      return `${limit.seconds} s per position`;
    case "nodes":
      return `${limit.nodes.toLocaleString("en-US")} nodes per position`;
    default:
      return "infinite";
  }
}

function spinRange(def: UciOptionDef | undefined): { min: number; max: number } | null {
  if (!def || def.type !== "spin") return null;
  return { min: def.min ?? 1, max: def.max ?? Number.MAX_SAFE_INTEGER };
}

/**
 * Thread counts to offer: 1 up to the smaller of what the engine declares and
 * the device's logical cores. Empty when the engine has no Threads option.
 */
export function threadChoices(def: UciOptionDef | undefined, hardwareThreads: number): number[] {
  const r = spinRange(def);
  if (!r) return [];
  const max = Math.max(r.min, Math.min(r.max, Math.max(1, Math.floor(hardwareThreads))));
  const out: number[] = [];
  for (let t = r.min; t <= max; t++) out.push(t);
  return out;
}

/**
 * Hash sizes (MB) to offer: powers of two within the engine's declared range
 * and the platform cap (WASM memory is limited; native gets more).
 */
export function hashChoices(def: UciOptionDef | undefined, platformCapMb: number): number[] {
  const r = spinRange(def);
  if (!r) return [];
  const out = HASH_STEPS.filter((h) => h >= r.min && h <= r.max && h <= platformCapMb);
  return out.length ? [...out] : [Math.max(r.min, Math.min(r.max, platformCapMb))];
}

/** The value from `choices` nearest to `wanted` (ties go to the smaller). */
export function nearestChoice(choices: readonly number[], wanted: number): number | undefined {
  let best: number | undefined;
  for (const c of choices) if (best === undefined || Math.abs(c - wanted) < Math.abs(best - wanted)) best = c;
  return best;
}

const isInt = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

/**
 * Reads saved settings (e.g. from localStorage). Anything missing or invalid
 * falls back to the default, so a corrupted or old value can't break the app.
 */
export function parseEngineSettings(raw: unknown): EngineSettings {
  const d = DEFAULT_ENGINE_SETTINGS;
  let obj: Record<string, unknown> = {};
  if (typeof raw === "string") {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object") obj = parsed as Record<string, unknown>;
    } catch {
      /* fall back to defaults */
    }
  } else if (raw && typeof raw === "object") obj = raw as Record<string, unknown>;

  const l = (obj.limit ?? {}) as Record<string, unknown>;
  let limit: SearchLimit = d.limit;
  if (l.kind === "depth" && isInt(l.depth, 1, 245)) limit = { kind: "depth", depth: l.depth };
  else if (l.kind === "time" && typeof l.seconds === "number" && l.seconds > 0 && l.seconds <= 3600) limit = { kind: "time", seconds: l.seconds };
  else if (l.kind === "nodes" && isInt(l.nodes, 1, 1e12)) limit = { kind: "nodes", nodes: l.nodes };

  return {
    threads: isInt(obj.threads, 1, 1024) ? obj.threads : d.threads,
    hashMb: isInt(obj.hashMb, 1, 1 << 25) ? obj.hashMb : d.hashMb,
    multiPv: isInt(obj.multiPv, 1, 5) ? obj.multiPv : d.multiPv,
    limit,
  };
}
