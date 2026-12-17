import { formatSanLine, pvToSan, applyMove } from "@chessmind/core";
import { formatScore, type AnalysisSnapshot } from "@chessmind/engine";

export interface EngineLinesProps {
  snapshot: AnalysisSnapshot | null;
  /** Called when the user clicks the first move of a line. */
  onPlayMove?: (uci: string) => void;
  maxPlies?: number;
}

function formatNodes(n?: number): string {
  if (n === undefined) return "—";
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}G`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(0)}k`;
  return String(n);
}

/** Engine output table. Every PV move is legality-checked before display. */
export function EngineLines({ snapshot, onPlayMove, maxPlies = 14 }: EngineLinesProps) {
  if (!snapshot || snapshot.lines.length === 0) {
    return <p className="cm-muted">Waiting for engine output…</p>;
  }
  const terminal = snapshot.lines[0]!.score.kind === "mate" && snapshot.lines[0]!.score.value === 0;
  if (terminal) return <p className="cm-muted">No legal moves: the side to move is checkmated.</p>;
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
