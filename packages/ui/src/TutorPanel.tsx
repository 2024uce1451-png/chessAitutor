import { useCallback, useEffect, useRef, useState } from "react";
import { AUDIENCES, buildFacts, builtinExplanation, createProvider, explainWithModel, type Explanation, type ExplanationAudience, type FactLine } from "@chessmind/ai";
import { searchToDepth, type AnalysisLine, type EngineProvider } from "@chessmind/engine";
import { providerConfig } from "./aiPrefs";
import { useWorkbench } from "./workbench";
import { t } from "./i18n";

export interface TutorPanelProps {
  engine: EngineProvider | null;
  /** Position on the board. */
  fen: string;
  /** Start FEN + UCI moves reaching `fen`, so the engine sees repetitions. */
  history: { startFen: string; moves: string[] };
  /** The move that led to `fen`, if any: lets the coach explain that move. */
  lastMove: { uci: string; san: string; fenBefore: string } | null;
  gameOver: boolean;
  /** Pauses live analysis while the coach uses the engine. */
  onBusy: (busy: boolean) => void;
}

const toFactLines = (lines: AnalysisLine[]): FactLine[] =>
  lines
    .filter((l) => !l.scoreWhite.bound && l.pv.length)
    .map((l) => ({ pv: l.pv, depth: l.depth, scoreWhite: { kind: l.scoreWhite.kind, value: l.scoreWhite.value }, ...(l.wdlWhite ? { wdlWhite: l.wdlWhite } : {}) }) as FactLine);

const SPEECH_LANG: Record<string, string> = { en: "en-US", hi: "hi-IN", es: "es-ES", fr: "fr-FR", de: "de-DE", pt: "pt-BR", ru: "ru-RU", zh: "zh-CN" };

function speak(text: string, lang: string) {
  if (typeof speechSynthesis === "undefined") return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = SPEECH_LANG[lang] ?? "en-US";
  speechSynthesis.speak(u);
}

/**
 * The AI coach: runs the engine, turns its output and the rules into numbered
 * facts, asks the chosen model to explain them, and shows only the claims that
 * pass verification. Without a model it explains from the facts directly.
 */
export function TutorPanel({ engine, fen, history, lastMove, gameOver, onBusy }: TutorPanelProps) {
  const wb = useWorkbench();
  const ai = wb.ai;
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<(Explanation & { fen: string; focus: "position" | "move" }) | null>(null);
  const [error, setError] = useState("");
  const [question, setQuestion] = useState("");
  const abort = useRef<AbortController | null>(null);

  // A new position makes an old explanation stale; keep it visible but marked.
  const stale = result !== null && result.fen !== fen;

  useEffect(() => () => abort.current?.abort(), []);

  const run = useCallback(
    async (focus: "position" | "move") => {
      if (!engine) return;
      abort.current?.abort();
      const ctl = new AbortController();
      abort.current = ctl;
      setError("");
      onBusy(true);
      try {
        setBusy(`Engine: analysing to depth ${ai.depth}…`);
        const baseFen = focus === "move" && lastMove ? lastMove.fenBefore : fen;
        const baseHistory = focus === "move" && lastMove ? { startFen: history.startFen, moves: history.moves.slice(0, -1) } : history;
        const snap = await searchToDepth(engine, { fen: baseFen, history: baseHistory, multiPv: 3, limits: { depth: ai.depth } }, () => ctl.signal.aborted);
        if (ctl.signal.aborted) return;
        let after: FactLine[] | undefined;
        if (focus === "move" && lastMove && !gameOver) {
          setBusy(`Engine: checking the reply to ${lastMove.san}…`);
          const s2 = await searchToDepth(engine, { fen, history, multiPv: 1, limits: { depth: ai.depth } }, () => ctl.signal.aborted);
          if (ctl.signal.aborted) return;
          after = toFactLines(s2.lines);
        }
        const sheet = buildFacts({ fen: baseFen, engineName: snap.engineName, lines: toFactLines(snap.lines), ...(focus === "move" && lastMove ? { move: lastMove.uci } : {}), ...(after ? { afterLines: after } : {}) });
        const req = { sheet, audience: ai.audience, language: ai.language, focus, question };
        const cfg = providerConfig(ai);
        let exp: Explanation;
        if (!cfg) exp = builtinExplanation(req);
        else {
          const provider = createProvider(cfg);
          setBusy(`${provider.label}: ${provider.model} is writing…`);
          exp = await explainWithModel(provider, req, ctl.signal);
        }
        if (ctl.signal.aborted) return;
        setResult({ ...exp, fen, focus });
        if (ai.speak) speak([exp.summary, ...exp.claims.map((c) => c.text)].join(" "), ai.language);
      } catch (e) {
        if (!ctl.signal.aborted) {
          const msg = e instanceof Error ? e.message : String(e);
          setError(
            /Failed to fetch|NetworkError|Load failed/i.test(msg) && ai.provider === "ollama"
              ? `Could not reach Ollama at ${ai.ollamaUrl}. Is it running, and does OLLAMA_ORIGINS allow this site? See Settings → AI coach.`
              : msg,
          );
        }
      } finally {
        if (abort.current === ctl) {
          setBusy(null);
          onBusy(false);
        }
      }
    },
    [engine, fen, history, lastMove, gameOver, ai, question, onBusy],
  );

  const cancel = () => {
    abort.current?.abort();
    void engine?.stop();
    setBusy(null);
    onBusy(false);
  };

  const providerName = ai.provider === "builtin" ? "built-in (no AI model)" : ai.provider === "ollama" ? `Ollama · ${ai.ollamaModel || "no model chosen"}` : ai.provider === "openai" ? `OpenAI-compatible · ${ai.openaiModel || "no model chosen"}` : `Anthropic · ${ai.anthropicModel}`;

  return (
    <div className="cm-tutor">
      <div className="cm-toolbar">
        <button type="button" disabled={!engine || !!busy || gameOver} onClick={() => void run("position")}>Explain position</button>
        <button type="button" disabled={!engine || !!busy || !lastMove} onClick={() => void run("move")}>
          Explain {lastMove ? lastMove.san : "move"}
        </button>
        <select aria-label="Explanation level" value={ai.audience} onChange={(e) => wb.setAi({ ...ai, audience: e.target.value as ExplanationAudience })}>
          {AUDIENCES.map((a) => (
            <option key={a.id} value={a.id}>{a.label}</option>
          ))}
        </select>
      </div>
      {ai.provider !== "builtin" && (
        <input className="cm-input" type="text" placeholder="Optional question, e.g. why not take the pawn?" aria-label="Question for the coach" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={500} />
      )}
      <p className="cm-muted cm-small">
        Coach: {providerName}.{" "}
        <button type="button" className="cm-linkish" onClick={() => wb.setView("settings")}>Change</button>
      </p>
      {busy && (
        <p className="cm-small" role="status">
          {busy} <button type="button" className="cm-linkish" onClick={cancel}>Stop</button>
        </p>
      )}
      {error && <p className="cm-warn">{error}</p>}
      {result && (
        <div className={`cm-explanation${stale ? " cm-stale" : ""}`} aria-live="polite">
          {stale && <p className="cm-muted cm-small">This explanation is for an earlier position.</p>}
          <p className="cm-habit">
            <strong>{t(wb.uiLang, "simple.habit")}</strong>
            {result.habit.text}
          </p>
          <p><strong>{result.summary}</strong></p>
          <ul>
            {result.claims.map((c, i) => (
              <li key={i}>
                {c.text}{" "}
                {wb.level !== "beginner" && (
                  <span className="cm-evidence" title={c.facts.map((f) => f.text).join("\n")}>
                    [{c.evidence.join(", ")}]
                  </span>
                )}
              </li>
            ))}
          </ul>
          <p className="cm-muted cm-small">
            {result.provider}
            {result.locality !== "builtin" ? ` (${result.model}, ${result.locality === "local" ? "on this device" : "online"})` : ""}. Every statement cites the numbered facts below; statements whose moves, numbers or squares are not in the facts are removed.
            {result.rejected.length > 0 && ` ${result.rejected.length} unverifiable statement${result.rejected.length > 1 ? "s were" : " was"} removed.`}
            {result.summaryReplaced && " The model's summary could not be verified and was replaced by the engine's own."}
            {result.locality === "builtin" && ai.language !== "en" && " The built-in coach writes in English only; choose an AI model for other languages."}
          </p>
          {typeof speechSynthesis !== "undefined" && (
            <button type="button" className="cm-linkish" onClick={() => speak([result.summary, ...result.claims.map((c) => c.text)].join(" "), ai.language)}>🔊 Read aloud</button>
          )}
          <details>
            <summary className="cm-small">Facts given to the coach ({result.sheet.facts.length})</summary>
            <ol className="cm-facts">
              {result.sheet.facts.map((f) => (
                <li key={f.id} value={undefined}>
                  <code>{f.id}</code> {f.text}
                </li>
              ))}
            </ol>
          </details>
          {result.rejected.length > 0 && (
            <details>
              <summary className="cm-small">Removed statements ({result.rejected.length})</summary>
              <ul className="cm-small">
                {result.rejected.map((r, i) => (
                  <li key={i}>
                    “{r.text}” <span className="cm-muted">({r.reason})</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
