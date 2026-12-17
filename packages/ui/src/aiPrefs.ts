import { AUDIENCES, DEFAULT_ANTHROPIC_MODEL, DEFAULT_OLLAMA_URL, DEFAULT_OPENAI_URL, LANGUAGES, type ExplanationAudience, type ProviderConfig } from "@chessmind/ai";

/** AI coach preferences, saved in this browser / app only (API keys included). */
export interface AiPrefs {
  provider: "builtin" | ProviderConfig["kind"];
  ollamaUrl: string;
  ollamaModel: string;
  openaiUrl: string;
  openaiModel: string;
  openaiKey: string;
  anthropicModel: string;
  anthropicKey: string;
  audience: ExplanationAudience;
  /** Explanation language id, or "auto" to follow the interface language. */
  language: string;
  /** Engine depth for the coach's own searches. */
  depth: number;
  /** Read explanations aloud (Web Speech API). */
  speak: boolean;
}

export const DEFAULT_AI_PREFS: AiPrefs = {
  provider: "builtin",
  ollamaUrl: DEFAULT_OLLAMA_URL,
  ollamaModel: "",
  openaiUrl: DEFAULT_OPENAI_URL,
  openaiModel: "",
  openaiKey: "",
  anthropicModel: DEFAULT_ANTHROPIC_MODEL,
  anthropicKey: "",
  audience: "club",
  language: "auto",
  depth: 14,
  speak: false,
};

export function parseAiPrefs(raw: unknown): AiPrefs {
  let o: Record<string, unknown> = {};
  try {
    const v = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (v && typeof v === "object") o = v as Record<string, unknown>;
  } catch {
    /* defaults */
  }
  const d = DEFAULT_AI_PREFS;
  const str = (k: keyof AiPrefs) => (typeof o[k] === "string" ? (o[k] as string) : (d[k] as string));
  return {
    provider: ["builtin", "ollama", "openai", "anthropic"].includes(o.provider as string) ? (o.provider as AiPrefs["provider"]) : d.provider,
    ollamaUrl: str("ollamaUrl"),
    ollamaModel: str("ollamaModel"),
    openaiUrl: str("openaiUrl"),
    openaiModel: str("openaiModel"),
    openaiKey: str("openaiKey"),
    anthropicModel: str("anthropicModel") || d.anthropicModel,
    anthropicKey: str("anthropicKey"),
    audience: AUDIENCES.some((a) => a.id === o.audience) ? (o.audience as ExplanationAudience) : d.audience,
    language: o.language === "auto" || LANGUAGES.some((l) => l.id === o.language) ? (o.language as string) : d.language,
    depth: typeof o.depth === "number" && o.depth >= 8 && o.depth <= 30 ? o.depth : d.depth,
    speak: typeof o.speak === "boolean" ? o.speak : d.speak,
  };
}

/** The provider config for the chosen provider, or null for the built-in explainer. */
export function providerConfig(p: AiPrefs): ProviderConfig | null {
  if (p.provider === "ollama") return { kind: "ollama", model: p.ollamaModel, baseUrl: p.ollamaUrl };
  if (p.provider === "openai") return { kind: "openai", model: p.openaiModel, baseUrl: p.openaiUrl, apiKey: p.openaiKey };
  if (p.provider === "anthropic") return { kind: "anthropic", model: p.anthropicModel, apiKey: p.anthropicKey };
  return null;
}

/** The language the coach writes in: the chosen one, or the interface language for "auto". */
export function coachLanguage(ai: Pick<AiPrefs, "language">, uiLang: string): string {
  if (ai.language !== "auto") return ai.language;
  return LANGUAGES.some((l) => l.id === uiLang) ? uiLang : "en";
}
