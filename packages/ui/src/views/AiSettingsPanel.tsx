import { useState } from "react";
import { AUDIENCES, LANGUAGES, SUGGESTED_OLLAMA_MODELS, createProvider, listOllamaModels, type ExplanationAudience } from "@chessmind/ai";
import { providerConfig, type AiPrefs } from "../aiPrefs";
import { useWorkbench } from "../workbench";

const PROVIDERS: { id: AiPrefs["provider"]; label: string }[] = [
  { id: "builtin", label: "Built-in (no AI model, works everywhere)" },
  { id: "ollama", label: "Ollama on this computer (Qwen, DeepSeek…)" },
  { id: "openai", label: "OpenAI-compatible server (online or local)" },
  { id: "anthropic", label: "Anthropic Claude (online, your key)" },
];

/** Settings for the AI coach: provider, model, keys, level, language, voice. */
export function AiSettingsPanel() {
  const wb = useWorkbench();
  const ai = wb.ai;
  const set = (p: Partial<AiPrefs>) => wb.setAi({ ...ai, ...p });
  const [models, setModels] = useState<string[] | null>(null);
  const [status, setStatus] = useState("");
  const origin = typeof location !== "undefined" ? location.origin : "";

  const detect = async () => {
    setStatus("Looking for Ollama…");
    try {
      const m = await listOllamaModels(ai.ollamaUrl);
      setModels(m);
      setStatus(m.length ? `Ollama is running with ${m.length} model${m.length > 1 ? "s" : ""}.` : "Ollama is running but has no models. Pull one, e.g. ollama pull qwen3:8b");
      if (!ai.ollamaModel && m[0]) set({ ollamaModel: m[0] });
    } catch {
      setStatus(`Could not reach Ollama at ${ai.ollamaUrl}. Start it with OLLAMA_ORIGINS set (see below).`);
    }
  };

  const test = async () => {
    const cfg = providerConfig(ai);
    if (!cfg) return;
    setStatus("Testing…");
    try {
      const p = createProvider(cfg);
      const raw = await p.complete('Reply with JSON only: {"summary": "ok", "claims": []}', "Test.");
      setStatus(raw.includes("ok") ? `${p.label} answered. Ready.` : `${p.label} answered, but not with the expected JSON. Try another model.`);
    } catch (e) {
      setStatus(`Failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <section className="cm-panel">
      <h2>AI coach</h2>
      <div className="cm-settings">
        <label className="cm-setting">
          <span className="cm-setting-label">Explanations by</span>
          <select value={ai.provider} onChange={(e) => { set({ provider: e.target.value as AiPrefs["provider"] }); setStatus(""); }}>
            {PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
        </label>

        {ai.provider === "builtin" && (
          <p className="cm-muted cm-small">
            The built-in coach turns the engine's lines and rule-checked facts (threats, loose pieces, pins, double attacks, material) into plain English. It never guesses, but it is not as fluent as a language model.
          </p>
        )}

        {ai.provider === "ollama" && (
          <>
            <label className="cm-setting">
              <span className="cm-setting-label">Ollama address</span>
              <input className="cm-input" value={ai.ollamaUrl} onChange={(e) => set({ ollamaUrl: e.target.value.trim() })} />
            </label>
            <label className="cm-setting">
              <span className="cm-setting-label">Model</span>
              <input className="cm-input" list="cm-ollama-models" value={ai.ollamaModel} placeholder="e.g. qwen3:8b" onChange={(e) => set({ ollamaModel: e.target.value.trim() })} />
              <datalist id="cm-ollama-models">
                {(models ?? SUGGESTED_OLLAMA_MODELS).map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </label>
            <div className="cm-toolbar">
              <button type="button" onClick={() => void detect()}>Detect models</button>
              <button type="button" onClick={() => void test()} disabled={!ai.ollamaModel}>Test</button>
            </div>
            <p className="cm-muted cm-small">
              Everything stays on your computer. Install Ollama from ollama.com, then <code>ollama pull qwen3:8b</code> (or <code>deepseek-r1:8b</code>; larger models explain better but are slower).
              {origin.startsWith("http") && (
                <>
                  {" "}Because this page is a website, Ollama must allow it: quit Ollama and start it with <code>OLLAMA_ORIGINS={origin}</code> (Windows: <code>setx OLLAMA_ORIGINS {origin}</code>, then restart Ollama). The desktop app needs no setting.
                </>
              )}
            </p>
          </>
        )}

        {ai.provider === "openai" && (
          <>
            <label className="cm-setting">
              <span className="cm-setting-label">Server URL</span>
              <input className="cm-input" value={ai.openaiUrl} onChange={(e) => set({ openaiUrl: e.target.value.trim() })} />
            </label>
            <label className="cm-setting">
              <span className="cm-setting-label">Model</span>
              <input className="cm-input" value={ai.openaiModel} placeholder="model name on that server" onChange={(e) => set({ openaiModel: e.target.value.trim() })} />
            </label>
            <label className="cm-setting">
              <span className="cm-setting-label">API key</span>
              <input className="cm-input" type="password" autoComplete="off" value={ai.openaiKey} onChange={(e) => set({ openaiKey: e.target.value.trim() })} />
            </label>
            <div className="cm-toolbar">
              <button type="button" onClick={() => void test()} disabled={!ai.openaiModel}>Test</button>
            </div>
            <p className="cm-muted cm-small">Works with OpenAI, DeepSeek's API, OpenRouter, LM Studio, vLLM and other servers that speak the OpenAI chat API (the server must allow browser requests). Sends the position, the moves and the engine's lines; nothing else.</p>
          </>
        )}

        {ai.provider === "anthropic" && (
          <>
            <label className="cm-setting">
              <span className="cm-setting-label">Model</span>
              <input className="cm-input" value={ai.anthropicModel} onChange={(e) => set({ anthropicModel: e.target.value.trim() })} />
            </label>
            <label className="cm-setting">
              <span className="cm-setting-label">API key</span>
              <input className="cm-input" type="password" autoComplete="off" value={ai.anthropicKey} onChange={(e) => set({ anthropicKey: e.target.value.trim() })} />
            </label>
            <div className="cm-toolbar">
              <button type="button" onClick={() => void test()} disabled={!ai.anthropicKey}>Test</button>
            </div>
            <p className="cm-muted cm-small">Your key goes straight from this device to api.anthropic.com; ChessMind has no server. Sends the position, the moves and the engine's lines; nothing else. Usage is billed to your Anthropic account. If the model declines a request, Anthropic's server-side fallback retries it on another model.</p>
          </>
        )}

        {ai.provider !== "builtin" && (
          <p className="cm-muted cm-small">Keys are stored only in this browser or app (local storage), never in the game library or exports. Clear them here when you are done on a shared computer.</p>
        )}

        <label className="cm-setting">
          <span className="cm-setting-label">Default level</span>
          <select value={ai.audience} onChange={(e) => set({ audience: e.target.value as ExplanationAudience })}>
            {AUDIENCES.map((a) => (
              <option key={a.id} value={a.id}>{a.label}</option>
            ))}
          </select>
        </label>
        <label className="cm-setting">
          <span className="cm-setting-label">Language</span>
          <select value={ai.language} onChange={(e) => set({ language: e.target.value })}>
            {LANGUAGES.map((l) => (
              <option key={l.id} value={l.id}>{l.label}</option>
            ))}
          </select>
        </label>
        <label className="cm-setting">
          <span className="cm-setting-label">Engine depth for explanations</span>
          <select value={ai.depth} onChange={(e) => set({ depth: Number(e.target.value) })}>
            {[10, 12, 14, 16, 18, 20, 22].map((d) => (
              <option key={d} value={d}>Depth {d}</option>
            ))}
          </select>
        </label>
        <label className="cm-check-row">
          <input type="checkbox" checked={ai.speak} onChange={(e) => set({ speak: e.target.checked })} /> Read explanations aloud (uses your system's voices)
        </label>
        {status && <p className="cm-small" role="status">{status}</p>}
      </div>
    </section>
  );
}
