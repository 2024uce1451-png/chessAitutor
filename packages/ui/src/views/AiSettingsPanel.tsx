import { useState } from "react";
import { AUDIENCES, LANGUAGES, ProviderError, SUGGESTED_ANTHROPIC_MODELS, SUGGESTED_OLLAMA_MODELS, createProvider, isOllamaCloudModel, listOllamaModels, type ExplanationAudience } from "@chessmind/ai";
import { providerConfig, type AiPrefs } from "../aiPrefs";
import { tk } from "../i18n";
import { useT, useWorkbench } from "../workbench";

const PROVIDERS: { id: AiPrefs["provider"]; label: string }[] = [
  { id: "builtin", label: tk("Built-in (no AI model, works everywhere)") },
  { id: "ollama", label: tk("Ollama on this computer (Qwen, DeepSeek…)") },
  { id: "openai", label: tk("OpenAI-compatible server (online or local)") },
  { id: "anthropic", label: tk("Anthropic Claude (online, your key)") },
];
const AUDIENCE_LABEL: Record<ExplanationAudience, string> = { beginner: tk("Beginner"), club: tk("Club player"), advanced: tk("Advanced"), master: tk("Master") };

/** Settings for the AI coach: provider, model, keys, level, language, voice. */
export function AiSettingsPanel() {
  const wb = useWorkbench();
  const t = useT();
  const ai = wb.ai;
  const set = (p: Partial<AiPrefs>) => wb.setAi({ ...ai, ...p });
  const [models, setModels] = useState<string[] | null>(null);
  const [status, setStatus] = useState("");
  const origin = typeof location !== "undefined" ? location.origin : "";

  const detect = async () => {
    setStatus(t("Looking for Ollama…"));
    try {
      const all = await listOllamaModels(ai.ollamaUrl);
      // Cloud models run on ollama.com, need an account and answer 402 without a plan: offer local ones only.
      const m = all.filter((n) => !isOllamaCloudModel(n));
      setModels(m);
      const hidden = all.length > m.length ? ` ${t("Cloud models are hidden: they run on ollama.com and need an account (they can answer 402).")}` : "";
      setStatus((m.length ? t.n(m.length, "Ollama is running with {n} model.", "Ollama is running with {n} models.") : t("Ollama is running but has no models. Pull one, e.g. ollama pull qwen3:8b")) + hidden);
      // Pick an installed model when the chosen one is missing (e.g. qwen3:8b chosen but qwen2.5:7b pulled).
      if (!m.includes(ai.ollamaModel) && m[0]) set({ ollamaModel: m[0] });
    } catch (e) {
      setStatus(e instanceof ProviderError && e.kind !== "unreachable" ? e.message : t("Could not reach Ollama at {url}. Start it with OLLAMA_ORIGINS set (see below).", { url: ai.ollamaUrl }));
    }
  };

  const test = async () => {
    const cfg = providerConfig(ai);
    if (!cfg) return;
    setStatus(t("Testing…"));
    try {
      const p = createProvider(cfg);
      const raw = await p.complete('Reply with JSON only: {"summary": "ok", "claims": []}', "Test.");
      setStatus(raw.includes("ok") ? t("{provider} answered. Ready.", { provider: p.label }) : t("{provider} answered, but not with the expected JSON. Try another model.", { provider: p.label }));
    } catch (e) {
      setStatus(t("Failed: {error}", { error: e instanceof Error ? e.message : String(e) }));
    }
  };

  return (
    <section className="cm-panel">
      <h2>{t("AI coach")}</h2>
      <div className="cm-settings">
        <label className="cm-setting">
          <span className="cm-setting-label">{t("Explanations by")}</span>
          <select value={ai.provider} onChange={(e) => { set({ provider: e.target.value as AiPrefs["provider"] }); setStatus(""); }}>
            {PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>{t(p.label)}</option>
            ))}
          </select>
        </label>

        {ai.provider === "builtin" && (
          <p className="cm-muted cm-small">
            {t("The built-in coach turns the engine's lines and rule-checked facts (threats, loose pieces, pins, double attacks, material) into plain sentences. It never guesses, but it is not as fluent as a language model.")}
          </p>
        )}

        {ai.provider === "ollama" && (
          <>
            <label className="cm-setting">
              <span className="cm-setting-label">{t("Ollama address")}</span>
              <input className="cm-input" value={ai.ollamaUrl} onChange={(e) => set({ ollamaUrl: e.target.value.trim() })} />
            </label>
            <label className="cm-setting">
              <span className="cm-setting-label">{t("Model")}</span>
              <input className="cm-input" list="cm-ollama-models" value={ai.ollamaModel} placeholder={t("e.g. qwen3:8b")} onChange={(e) => set({ ollamaModel: e.target.value.trim() })} />
              <datalist id="cm-ollama-models">
                {(models ?? SUGGESTED_OLLAMA_MODELS).map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </label>
            <div className="cm-toolbar">
              <button type="button" onClick={() => void detect()}>{t("Detect models")}</button>
              <button type="button" onClick={() => void test()} disabled={!ai.ollamaModel}>{t("Test")}</button>
            </div>
            {isOllamaCloudModel(ai.ollamaModel) && (
              <p className="cm-small" role="alert">
                {t("\"{model}\" is a cloud model: it runs on ollama.com, not on your computer, and needs an ollama.com account (it answers 402 without a paid plan). Pick a local model such as qwen3:8b instead.", { model: ai.ollamaModel })}
              </p>
            )}
            <details className="cm-small" open={!models}>
              <summary>{t("Set up Ollama (one time)")}</summary>
              <ol>
                <li>{t("Install Ollama from ollama.com and start it.")}</li>
                <li>
                  {t("Open Command Prompt (press Start, type cmd, press Enter). This is not the Ollama chat window. Download a local model:")} <code>ollama pull qwen3:8b</code>{" "}
                  {t("Do not pick a model whose name ends in cloud.")}
                </li>
                {origin.startsWith("http") && (
                  <>
                    <li>
                      {t("Let this website talk to Ollama. In Command Prompt (not inside Ollama) run:")} <code>setx OLLAMA_ORIGINS "{origin}"</code>{" "}
                      {t("Then right-click the Ollama icon in the taskbar, choose Quit, and start Ollama again.")}
                    </li>
                    <li>{t("If the browser asks to let this site access devices on your local network, choose Allow.")}</li>
                  </>
                )}
                <li>{t("Press Detect models, pick one, then Test.")}</li>
              </ol>
              <p className="cm-muted">{t("The desktop app needs no setting.")}</p>
            </details>
          </>
        )}

        {ai.provider === "openai" && (
          <>
            <label className="cm-setting">
              <span className="cm-setting-label">{t("Server URL")}</span>
              <input className="cm-input" value={ai.openaiUrl} onChange={(e) => set({ openaiUrl: e.target.value.trim() })} />
            </label>
            <label className="cm-setting">
              <span className="cm-setting-label">{t("Model")}</span>
              <input className="cm-input" value={ai.openaiModel} placeholder={t("model name on that server")} onChange={(e) => set({ openaiModel: e.target.value.trim() })} />
            </label>
            <label className="cm-setting">
              <span className="cm-setting-label">{t("API key")}</span>
              <input className="cm-input" type="password" autoComplete="off" value={ai.openaiKey} onChange={(e) => set({ openaiKey: e.target.value.trim() })} />
            </label>
            <div className="cm-toolbar">
              <button type="button" onClick={() => void test()} disabled={!ai.openaiModel}>{t("Test")}</button>
            </div>
            <p className="cm-muted cm-small">{t("Works with OpenAI, DeepSeek's API, OpenRouter, LM Studio, vLLM and other servers that speak the OpenAI chat API (the server must allow browser requests). Sends the position, the moves and the engine's lines; nothing else.")}</p>
          </>
        )}

        {ai.provider === "anthropic" && (
          <>
            <label className="cm-setting">
              <span className="cm-setting-label">{t("Model")}</span>
              <input className="cm-input" list="cm-anthropic-models" value={ai.anthropicModel} onChange={(e) => set({ anthropicModel: e.target.value.trim() })} />
              <datalist id="cm-anthropic-models">
                {SUGGESTED_ANTHROPIC_MODELS.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </label>
            <label className="cm-setting">
              <span className="cm-setting-label">{t("API key")}</span>
              <input className="cm-input" type="password" autoComplete="off" value={ai.anthropicKey} onChange={(e) => set({ anthropicKey: e.target.value.trim() })} />
            </label>
            <div className="cm-toolbar">
              <button type="button" onClick={() => void test()} disabled={!ai.anthropicKey}>{t("Test")}</button>
            </div>
            <p className="cm-muted cm-small">{t("Your key goes straight from this device to api.anthropic.com; ChessMind has no server. Sends the position, the moves and the engine's lines; nothing else. Usage is billed to your Anthropic account. If the model declines a request, Anthropic's server-side fallback retries it on another model.")}</p>
          </>
        )}

        {ai.provider !== "builtin" && (
          <p className="cm-muted cm-small">{t("Keys are stored only in this browser or app (local storage), never in the game library or exports. Clear them here when you are done on a shared computer.")}</p>
        )}

        <label className="cm-setting">
          <span className="cm-setting-label">{t("Default level")}</span>
          <select value={ai.audience} onChange={(e) => set({ audience: e.target.value as ExplanationAudience })}>
            {AUDIENCES.map((a) => (
              <option key={a.id} value={a.id}>{t(AUDIENCE_LABEL[a.id])}</option>
            ))}
          </select>
        </label>
        <label className="cm-setting">
          <span className="cm-setting-label">{t("Explanation language")}</span>
          <select value={ai.language} onChange={(e) => set({ language: e.target.value })}>
            <option value="auto">{t("Same as the interface")}</option>
            {LANGUAGES.map((l) => (
              <option key={l.id} value={l.id}>{l.label}</option>
            ))}
          </select>
        </label>
        <label className="cm-setting">
          <span className="cm-setting-label">{t("Engine depth for explanations")}</span>
          <select value={ai.depth} onChange={(e) => set({ depth: Number(e.target.value) })}>
            {[10, 12, 14, 16, 18, 20, 22].map((d) => (
              <option key={d} value={d}>{t("Depth {depth}", { depth: d })}</option>
            ))}
          </select>
        </label>
        <label className="cm-check-row">
          <input type="checkbox" checked={ai.speak} onChange={(e) => set({ speak: e.target.checked })} /> {t("Read explanations aloud (uses your system's voices)")}
        </label>
        {status && <p className="cm-small" role="status">{status}</p>}
      </div>
    </section>
  );
}
