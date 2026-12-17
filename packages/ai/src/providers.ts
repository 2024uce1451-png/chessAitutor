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

/** Claude models offered in settings; the first is the default. */
export const SUGGESTED_ANTHROPIC_MODELS = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];
/** Models that accept Anthropic's server-side refusal fallback; other models reject the parameter. */
const ANTHROPIC_FALLBACK_MODELS = /^claude-(fable-5-[12]|opus-5(-5)?|sonnet-5-5)$/;

const trimSlash = (u: string) => u.replace(/\/+$/, "");

/**
 * An error the coach can show as it is: plain words on what went wrong and
 * what to do. `kind` lets the UI and tests tell the cases apart.
 */
export class ProviderError extends Error {
  constructor(
    readonly kind: "unreachable" | "auth" | "model" | "cloud-model" | "quota" | "rate" | "memory" | "server" | "refused" | "bad-request",
    message: string,
    readonly detail = "",
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

/** True for a fetch that never got an answer: server down, wrong address, CORS or a blocked local-network request. */
export function isNetworkError(e: unknown): boolean {
  if (!(e instanceof Error) || e.name === "AbortError") return false;
  return e instanceof TypeError || /Failed to fetch|NetworkError|Load failed|fetch failed|ECONNREFUSED/i.test(e.message);
}

/** Ollama models that run on ollama.com's servers instead of this computer (`:cloud` / `-cloud` tags). */
export function isOllamaCloudModel(name: string): boolean {
  return /(^|[:-])cloud$/i.test(name.trim());
}

async function failText(r: Response): Promise<string> {
  try {
    const t = await r.text();
    try {
      const j = JSON.parse(t) as { error?: string | { message?: string } };
      if (typeof j.error === "string") return j.error.slice(0, 300);
      if (j.error && typeof j.error.message === "string") return j.error.message.slice(0, 300);
    } catch {
      /* not JSON */
    }
    return t.slice(0, 300);
  } catch {
    return "";
  }
}

function pageOrigin(): string {
  return typeof location !== "undefined" && location.origin.startsWith("http") ? location.origin : "";
}

/** Plain-words reason for an Ollama failure. */
export function ollamaError(status: number | "network", body: string, model: string, baseUrl: string): ProviderError {
  const origin = pageOrigin();
  if (status === "network") {
    return new ProviderError(
      "unreachable",
      `Could not reach Ollama at ${baseUrl}. Check that Ollama is running (its icon is in the taskbar).` +
        (origin
          ? ` If it is running, it is not allowing this website yet: run setx OLLAMA_ORIGINS "${origin}" in Command Prompt or PowerShell, then fully quit Ollama (right-click its taskbar icon → Quit) and start it again, because setx only takes effect after a restart. Also allow "local network access" for this site if the browser asks (lock icon next to the address).`
          : ""),
      "not-running",
    );
  }
  const b = body.toLowerCase();
  if (isOllamaCloudModel(model) || status === 401 || status === 402 || /unauthori[sz]ed|subscription|upgrade|usage limit|sign ?in/.test(b)) {
    return new ProviderError(
      "cloud-model",
      `"${model}" is an Ollama cloud model: it runs on ollama.com's servers and needs an ollama.com account (and a paid plan for heavy use), so it answered ${status}. Use a local model instead, for example: ollama pull qwen3:8b, then pick qwen3:8b here.`,
      body,
    );
  }
  if (status === 404 || /not found|pull/.test(b)) {
    return new ProviderError("model", `Ollama does not have the model "${model}". Install it with: ollama pull ${model || "qwen3:8b"} (or press Detect models and pick one you have).`, body);
  }
  if (/memory|out of memory|oom/.test(b)) {
    return new ProviderError("memory", `"${model}" needs more memory than this computer has free. Close other programs or use a smaller model such as qwen3:4b or qwen2.5:3b.`, body);
  }
  if (status === 403) {
    return new ProviderError("unreachable", `Ollama refused this website (403). Set OLLAMA_ORIGINS=${pageOrigin() || "<this site>"} and restart Ollama.`, body);
  }
  return new ProviderError("server", `Ollama answered ${status}${body ? `: ${body}` : ""}`, body);
}

/** Plain-words reason for an OpenAI-compatible server failure. */
export function openAiError(status: number | "network", body: string, model: string, baseUrl: string): ProviderError {
  if (status === "network")
    return new ProviderError("unreachable", `Could not reach ${baseUrl}. Check the address and your internet connection. Some servers do not accept requests from web pages (CORS); the desktop app avoids that.`);
  const b = body.toLowerCase();
  if (status === 401) return new ProviderError("auth", "The server rejected the API key (401). Copy the key again from your provider's dashboard.", body);
  if (status === 402 || /quota|insufficient balance|billing|credit/.test(b))
    return new ProviderError("quota", `Your account at ${baseUrl} has no credit left (${status}). Add credit on the provider's website or use a local model.`, body);
  if (status === 429) return new ProviderError("rate", "Too many requests (429). Wait a minute and try again.", body);
  if (status === 404) return new ProviderError("model", `The server does not know the model "${model}" or the address is wrong (404). Check both; the address usually ends in /v1.`, body);
  if (status === 403) return new ProviderError("auth", `The key is not allowed to use "${model}" (403).`, body);
  return new ProviderError("server", `The server answered ${status}${body ? `: ${body}` : ""}`, body);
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
    let r: Response;
    try {
      r = await fetch(`${trimSlash(this.baseUrl)}/api/chat`, {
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
    } catch (e) {
      throw isNetworkError(e) ? ollamaError("network", "", this.model, this.baseUrl) : e;
    }
    if (!r.ok) throw ollamaError(r.status, await failText(r), this.model, this.baseUrl);
    const j = (await r.json()) as { message?: { content?: string } };
    return j.message?.content ?? "";
  }
}

/** Lists the models installed in a local Ollama, or throws if it cannot be reached. */
export async function listOllamaModels(baseUrl = DEFAULT_OLLAMA_URL, signal?: AbortSignal): Promise<string[]> {
  let r: Response;
  try {
    r = await fetch(`${trimSlash(baseUrl)}/api/tags`, { signal });
  } catch (e) {
    throw isNetworkError(e) ? ollamaError("network", "", "", baseUrl) : e;
  }
  if (!r.ok) throw ollamaError(r.status, await failText(r), "", baseUrl);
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
    let r: Response;
    try {
      r = await fetch(`${trimSlash(this.baseUrl)}/chat/completions`, {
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
    } catch (e) {
      throw isNetworkError(e) ? openAiError("network", "", this.model, this.baseUrl) : e;
    }
    if (!r.ok) throw openAiError(r.status, await failText(r), this.model, this.baseUrl);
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
    fetchImpl?: typeof fetch,
  ) {
    // The key belongs to the user and stays on their device; ChessMind has no server.
    // dangerouslyAllowBrowser makes the SDK send the anthropic-dangerous-direct-browser-access
    // header, which api.anthropic.com requires for calls from a web page.
    this.client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true, ...(fetchImpl ? { fetch: fetchImpl } : {}) });
  }

  async complete(system: string, user: string, signal?: AbortSignal): Promise<string> {
    // Server-side fallback (only on models that accept it): if the model declines, the API retries on a fallback model in the same call.
    const fallback = ANTHROPIC_FALLBACK_MODELS.test(this.model);
    let r: Anthropic.Beta.BetaMessage;
    try {
      r = await this.client.beta.messages.create(
        {
          model: this.model,
          ...(fallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
          max_tokens: 8000,
          system,
          output_config: { effort: "low", format: { type: "json_schema", schema: EXPLANATION_SCHEMA as unknown as Record<string, unknown> } },
          messages: [{ role: "user", content: user }],
        },
        { signal },
      );
    } catch (e) {
      throw anthropicError(e, this.model);
    }
    if (r.stop_reason === "refusal") throw new ProviderError("refused", "The model declined to answer this one. Try again, or use the built-in coach.");
    return r.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  }
}

/** Plain-words reason for an Anthropic API failure, from the SDK's typed errors. */
export function anthropicError(e: unknown, model: string): unknown {
  if (e instanceof Anthropic.APIUserAbortError) return e;
  if (e instanceof Anthropic.APIConnectionError)
    return new ProviderError("unreachable", "Could not reach api.anthropic.com. Check your internet connection (some office or school networks block it).");
  if (e instanceof Anthropic.AuthenticationError)
    return new ProviderError("auth", "Anthropic rejected the API key (401). Check that you copied the whole key (it starts with sk-ant-) from console.anthropic.com → API keys.", e.message);
  if (e instanceof Anthropic.PermissionDeniedError) return new ProviderError("auth", `This API key may not use "${model}" (403). Check the key's workspace in the Anthropic Console.`, e.message);
  if (e instanceof Anthropic.NotFoundError) return new ProviderError("model", `Anthropic has no model called "${model}". Pick one from the list, e.g. claude-sonnet-5-5.`, e.message);
  if (e instanceof Anthropic.RateLimitError) return new ProviderError("rate", "Anthropic is limiting requests from this key (429). Wait a minute and try again.", e.message);
  if (e instanceof Anthropic.BadRequestError) {
    if (/credit balance|billing/i.test(e.message))
      return new ProviderError("quota", "Your Anthropic account has no credit left. Add credit at console.anthropic.com → Billing, or use a local model.", e.message);
    return new ProviderError("bad-request", `Anthropic could not use this request (400): ${e.message}`, e.message);
  }
  if (e instanceof Anthropic.APIError && (e.status === 529 || e.status === 503 || (e.status ?? 0) >= 500))
    return new ProviderError("server", "Anthropic's servers are busy right now. Try again in a minute.", e.message);
  return e;
}

export function createProvider(c: ProviderConfig): ModelProvider {
  if (!c.model.trim()) throw new Error("Choose a model first.");
  if (c.kind === "ollama") return new OllamaProvider(c.model, c.baseUrl || DEFAULT_OLLAMA_URL);
  if (c.kind === "openai") return new OpenAICompatibleProvider(c.model, c.baseUrl || DEFAULT_OPENAI_URL, c.apiKey);
  if (!c.apiKey) throw new Error("Enter your Anthropic API key first.");
  return new AnthropicProvider(c.model, c.apiKey);
}
