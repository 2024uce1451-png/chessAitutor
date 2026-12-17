import Anthropic from "@anthropic-ai/sdk";
import { EXPLANATION_SCHEMA } from "./prompt";

/**
 * A text model that answers a system + user prompt with JSON text. The
 * explanation pipeline (facts, prompt, verification) is the same for all.
 */
export interface ModelProvider {
  readonly id: string;
  readonly label: string;
  /** "local" never sends data off the device. */
  readonly locality: "local" | "remote";
  readonly model: string;
  complete(system: string, user: string, signal?: AbortSignal): Promise<string>;
}

export interface ProviderConfig {
  kind: "ollama" | "openai" | "anthropic";
  model: string;
  /** Ollama: http://localhost:11434. OpenAI-compatible: https://api.openai.com/v1 (or any compatible server). */
  baseUrl?: string;
  apiKey?: string;
}

export const DEFAULT_OLLAMA_URL = "http://localhost:11434";
export const DEFAULT_OPENAI_URL = "https://api.openai.com/v1";
export const DEFAULT_ANTHROPIC_MODEL = "claude-opus-5-5";
/** Suggested local models (pull with `ollama pull <name>`). */
export const SUGGESTED_OLLAMA_MODELS = ["qwen3:8b", "qwen2.5:7b", "deepseek-r1:8b", "qwen3:14b", "deepseek-r1:14b"];

const trimSlash = (u: string) => u.replace(/\/+$/, "");

async function failText(r: Response): Promise<string> {
  try {
    return (await r.text()).slice(0, 300);
  } catch {
    return "";
  }
}

export class OllamaProvider implements ModelProvider {
  readonly id = "ollama";
  readonly label = "Ollama (local)";
  readonly locality = "local" as const;
  constructor(
    readonly model: string,
    private readonly baseUrl = DEFAULT_OLLAMA_URL,
  ) {}

  async complete(system: string, user: string, signal?: AbortSignal): Promise<string> {
    const r = await fetch(`${trimSlash(this.baseUrl)}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: this.model,
        stream: false,
        format: EXPLANATION_SCHEMA,
        options: { temperature: 0.2 },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal,
    });
    if (!r.ok) throw new Error(`Ollama answered ${r.status}: ${await failText(r)}`);
    const j = (await r.json()) as { message?: { content?: string } };
    return j.message?.content ?? "";
  }
}

/** Lists the models installed in a local Ollama, or throws if it cannot be reached. */
export async function listOllamaModels(baseUrl = DEFAULT_OLLAMA_URL, signal?: AbortSignal): Promise<string[]> {
  const r = await fetch(`${trimSlash(baseUrl)}/api/tags`, { signal });
  if (!r.ok) throw new Error(`Ollama answered ${r.status}`);
  const j = (await r.json()) as { models?: { name: string }[] };
  return (j.models ?? []).map((m) => m.name);
}

/** Any server with the OpenAI chat-completions API (OpenAI, DeepSeek, OpenRouter, LM Studio, vLLM...). */
export class OpenAICompatibleProvider implements ModelProvider {
  readonly id = "openai";
  readonly label: string;
  readonly locality: "local" | "remote";
  constructor(
    readonly model: string,
    private readonly baseUrl = DEFAULT_OPENAI_URL,
    private readonly apiKey?: string,
  ) {
    this.locality = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(baseUrl) ? "local" : "remote";
    this.label = this.locality === "local" ? "OpenAI-compatible (local server)" : "OpenAI-compatible (online)";
  }

  async complete(system: string, user: string, signal?: AbortSignal): Promise<string> {
    const r = await fetch(`${trimSlash(this.baseUrl)}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}) },
      body: JSON.stringify({
        model: this.model,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal,
    });
    if (!r.ok) throw new Error(`The server answered ${r.status}: ${await failText(r)}`);
    const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
    return j.choices?.[0]?.message?.content ?? "";
  }
}

/** Anthropic's Messages API, called from the user's own device with the user's own key. */
export class AnthropicProvider implements ModelProvider {
  readonly id = "anthropic";
  readonly label = "Anthropic (online)";
  readonly locality = "remote" as const;
  private readonly client: Anthropic;
  constructor(
    readonly model: string,
    apiKey: string,
  ) {
    // The key belongs to the user and stays on their device; ChessMind has no server.
    this.client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  }

  async complete(system: string, user: string, signal?: AbortSignal): Promise<string> {
    // Server-side fallback: if the model declines, the API retries on a fallback model in the same call.
    const r = await this.client.beta.messages.create(
      {
        model: this.model,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        max_tokens: 8000,
        system,
        output_config: { effort: "low", format: { type: "json_schema", schema: EXPLANATION_SCHEMA as unknown as Record<string, unknown> } },
        messages: [{ role: "user", content: user }],
      },
      { signal },
    );
    if (r.stop_reason === "refusal") throw new Error("The model declined to answer.");
    return r.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  }
}

export function createProvider(c: ProviderConfig): ModelProvider {
  if (!c.model.trim()) throw new Error("Choose a model first.");
  if (c.kind === "ollama") return new OllamaProvider(c.model, c.baseUrl || DEFAULT_OLLAMA_URL);
  if (c.kind === "openai") return new OpenAICompatibleProvider(c.model, c.baseUrl || DEFAULT_OPENAI_URL, c.apiKey);
  if (!c.apiKey) throw new Error("Enter your Anthropic API key first.");
  return new AnthropicProvider(c.model, c.apiKey);
}
