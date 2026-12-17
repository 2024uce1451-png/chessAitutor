import { formatSanLine, pvToSan, applyMove } from "@chessmind/core";
import { evalVerdict, formatScore, type AnalysisSnapshot } from "@chessmind/engine";
import { t, verdictLabel } from "./i18n";

export interface EngineLinesProps {
  snapshot: AnalysisSnapshot | null;
  /** Called when the user clicks the first move of a line. */
  onPlayMove?: (uci: string) => void;
  maxPlies?: number;
  /**
   * Beginner presentation: the engine's verdict in words and its best move,
   * with the full table folded away under "Engine details".
   */
  simple?: boolean;
  lang?: string;
}

function formatNodes(n?: number): string {
  if (n === undefined) return "—";
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}G`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(0)}k`;
  return String(n);
}

/** Engine output table. Every PV move is legality-checked before display. */
export function EngineLines({ snapshot, onPlayMove, maxPlies = 14, simple = false, lang = "en" }: EngineLinesProps) {
  if (!snapshot || snapshot.lines.length === 0) {
    return <p className="cm-muted">{simple ? t(lang, "simple.thinking") : "Waiting for engine output…"}</p>;
  }
  const terminal = snapshot.lines[0]!.score.kind === "mate" && snapshot.lines[0]!.score.value === 0;
  if (terminal) return <p className="cm-muted">No legal moves: the side to move is checkmated.</p>;
  if (simple) {
    const top = snapshot.lines[0]!;
    const first = top.pv[0];
    const san = first ? applyMove(snapshot.fen, first)?.san : undefined;
    return (
      <div>
        <p className="cm-simple-eval">
          <strong>{verdictLabel(lang, evalVerdict(top.scoreWhite, top.wdlWhite))}.</strong>
        </p>
        {san && first && (
          <p>
            {onPlayMove ? (
              <button type="button" className="cm-linkish" onClick={() => onPlayMove(first)}>{t(lang, "simple.bestMove", { move: san })}</button>
            ) : (
              t(lang, "simple.bestMove", { move: san })
            )}
          </p>
        )}
        <details>
          <summary className="cm-small">{t(lang, "simple.details")}</summary>
          <EngineLines snapshot={snapshot} {...(onPlayMove ? { onPlayMove } : {})} maxPlies={maxPlies} />
        </details>
      </div>
    );
  }
  return (
    <div>
      <div className="cm-engine-stats" aria-live="off">
        <span>{snapshot.engineName}</span>
        <span>depth {snapshot.depth}</span>
        <span>{formatNodes(snapshot.nodes)} nodes</span>
        <span>{formatNodes(snapshot.nps)}/s</span>
        {snapshot.finished && <span className="cm-done">done</span>}
      </div>
      <ol className="cm-lines">
        {snapshot.lines.map((l) => {
          const conv = pvToSan(snapshot.fen, l.pv.slice(0, maxPlies));
          const first = l.pv[0];
          const firstSan = first ? applyMove(snapshot.fen, first)?.san : undefined;
          return (
            <li key={l.multipv} className="cm-line">
              <span className={`cm-score ${l.scoreWhite.value >= 0 ? "cm-pos" : "cm-neg"}`}>{formatScore(l.scoreWhite)}</span>
              {l.wdlWhite && (
                <span className="cm-wdl" title="Win / draw / loss for White, as reported by the engine">
                  {(l.wdlWhite.win / 10).toFixed(0)}/{(l.wdlWhite.draw / 10).toFixed(0)}/{(l.wdlWhite.loss / 10).toFixed(0)}
                </span>
              )}
              <span className="cm-pv">
                {first && firstSan && onPlayMove ? (
                  <button type="button" className="cm-linkish" onClick={() => onPlayMove(first)} title={`Play ${firstSan}`}>
                    {formatSanLine(snapshot.fen, conv.san)}
                  </button>
                ) : (
                  formatSanLine(snapshot.fen, conv.san)
                )}
                {conv.invalidAt !== undefined && <span className="cm-warn"> (engine line truncated: illegal move)</span>}
              </span>
              <span className="cm-depth">d{l.depth}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
