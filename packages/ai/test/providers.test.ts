import { afterEach, describe, expect, it, vi } from "vitest";
import { AnthropicProvider, OllamaProvider, OpenAICompatibleProvider, ProviderError, isOllamaCloudModel, listOllamaModels } from "../src";

/**
 * Contract tests for the model providers. Status codes and bodies follow what
 * Ollama, OpenAI-compatible servers and api.anthropic.com send.
 */
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "request-id": "req_test" } });
const stub = (h: (url: string, init?: RequestInit) => Response | Promise<Response>) => {
  const f = vi.fn(async (url: string, init?: RequestInit) => h(url, init));
  vi.stubGlobal("fetch", f);
  return f;
};
const kindOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof ProviderError ? e.kind : `other: ${String(e)}`;
  }
  return "no error";
};
afterEach(() => vi.unstubAllGlobals());

describe("Ollama", () => {
  it("sends a structured chat request and reads the answer", async () => {
    const f = stub(() => json(200, { message: { role: "assistant", content: '{"summary":"ok","claims":[]}' } }));
    const out = await new OllamaProvider("qwen3:8b", "http://localhost:11434/").complete("sys", "user");
    expect(out).toContain("ok");
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("http://localhost:11434/api/chat");
    const body = JSON.parse(String(init!.body));
    expect(body).toMatchObject({ model: "qwen3:8b", stream: false });
    expect(body.format).toBeTypeOf("object");
  });

  it("tells the user when Ollama cannot be reached (not running, or OLLAMA_ORIGINS missing)", async () => {
    stub(() => Promise.reject(new TypeError("Failed to fetch")));
    const p = new OllamaProvider("qwen3:8b").complete("s", "u");
    await expect(p).rejects.toThrow(/Could not reach Ollama at http:\/\/localhost:11434/);
    expect(await kindOf(listOllamaModels())).toBe("unreachable");
  });

  it("explains a cloud model's 402 and points to a local model", async () => {
    stub(() => json(402, { error: "this model requires a subscription, upgrade for access" }));
    const p = new OllamaProvider("gpt-oss:120b-cloud").complete("s", "u");
    await expect(p).rejects.toThrow(/cloud model.*ollama pull qwen3:8b/s);
    stub(() => json(401, { error: "unauthorized", signin_url: "https://ollama.com/connect" }));
    expect(await kindOf(new OllamaProvider("deepseek-v3.1:671b-cloud").complete("s", "u"))).toBe("cloud-model");
  });

  it("says how to install a missing model", async () => {
    stub(() => json(404, { error: 'model "qwen3:8b" not found, try pulling it first' }));
    await expect(new OllamaProvider("qwen3:8b").complete("s", "u")).rejects.toThrow(/ollama pull qwen3:8b/);
  });

  it("suggests a smaller model when memory runs out", async () => {
    stub(() => json(500, { error: "model requires more system memory (12.0 GiB) than is available (6.1 GiB)" }));
    expect(await kindOf(new OllamaProvider("qwen3:14b").complete("s", "u"))).toBe("memory");
  });

  it("recognises cloud model names", () => {
    expect(isOllamaCloudModel("gpt-oss:120b-cloud")).toBe(true);
    expect(isOllamaCloudModel("qwen3-coder:480b-cloud")).toBe(true);
    expect(isOllamaCloudModel("kimi-k2:cloud")).toBe(true);
    expect(isOllamaCloudModel("qwen3:8b")).toBe(false);
    expect(isOllamaCloudModel("cloudy-model:7b")).toBe(false);
  });
});

describe("OpenAI-compatible servers", () => {
  it("sends the key and reads choices", async () => {
    const f = stub(() => json(200, { choices: [{ message: { content: '{"summary":"ok","claims":[]}' } }] }));
    await new OpenAICompatibleProvider("gpt-x", "https://api.example.com/v1", "sk-test").complete("s", "u");
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("https://api.example.com/v1/chat/completions");
    expect((init!.headers as Record<string, string>).Authorization).toBe("Bearer sk-test");
  });

  it.each([
    [401, { error: { message: "Incorrect API key provided" } }, "auth"],
    [429, { error: { message: "You exceeded your current quota", type: "insufficient_quota" } }, "quota"],
    [429, { error: { message: "Rate limit reached" } }, "rate"],
    [402, { error: { message: "Insufficient Balance" } }, "quota"],
    [404, { error: { message: "The model `x` does not exist" } }, "model"],
  ])("maps %i to %s", async (status, body, kind) => {
    stub(() => json(status, body));
    expect(await kindOf(new OpenAICompatibleProvider("x", "https://api.example.com/v1", "k").complete("s", "u"))).toBe(kind);
  });
});

describe("Anthropic", () => {
  const ok = { id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-5", content: [{ type: "text", text: '{"summary":"ok","claims":[]}' }], stop_reason: "end_turn", stop_details: null, usage: { input_tokens: 1, output_tokens: 1 } };
  const call = (model: string, f: typeof fetch) => new AnthropicProvider(model, "sk-ant-test", f).complete("sys", "user");
  const capture = (res: () => Response) => {
    const calls: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
    const f = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
      return res();
    }) as unknown as typeof fetch;
    return { f, calls };
  };

  it("calls the Messages API from the browser with the required headers", async () => {
    const { f, calls } = capture(() => json(200, ok));
    expect(await call("claude-opus-5-5", f)).toContain("ok");
    const c = calls[0]!;
    expect(c.url).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
    // SDK 1.x sends the key as a bearer token; api.anthropic.com accepts API keys that way (checked live: it answers "invalid x-api-key" for a bad one).
    expect(c.headers.get("authorization")).toBe("Bearer sk-ant-test");
    expect(c.headers.get("anthropic-dangerous-direct-browser-access")).toBe("true");
    expect(c.headers.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
    expect(c.body).toMatchObject({ model: "claude-opus-5-5", fallbacks: "default", max_tokens: 8000 });
    expect((c.body.output_config as { format: { type: string } }).format.type).toBe("json_schema");
  });

  it("leaves out the refusal fallback on models that do not take it", async () => {
    const { f, calls } = capture(() => json(200, { ...ok, model: "claude-haiku-5-5" }));
    await call("claude-haiku-5-5", f);
    expect(calls[0]!.body.fallbacks).toBeUndefined();
    expect(calls[0]!.headers.get("anthropic-beta")).toBeNull();
  });

  it.each([
    [401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }, "auth"],
    [404, { type: "error", error: { type: "not_found_error", message: "model: claude-nope" } }, "model"],
    [400, { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." } }, "quota"],
  ])("maps %i to %s", async (status, body, kind) => {
    const { f } = capture(() => json(status, body));
    expect(await kindOf(call("claude-opus-5-5", f))).toBe(kind);
  });

  it("reports a refusal in plain words", async () => {
    const { f } = capture(() => json(200, { ...ok, content: [], stop_reason: "refusal" }));
    expect(await kindOf(call("claude-opus-5-5", f))).toBe("refused");
  });
});
