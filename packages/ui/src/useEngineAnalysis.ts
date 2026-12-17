import { useEffect, useRef, useState } from "react";
import type { AnalysisLimits, AnalysisSnapshot, EngineProvider } from "@chessmind/engine";

export interface AnalysisSettings {
  enabled: boolean;
  multiPv: number;
  /** undefined = infinite */
  limits?: AnalysisLimits;
  /** Change this to restart the search, e.g. after engine options changed. */
  restartKey?: number;
}

/**
 * Runs engine analysis for `fen` whenever it changes, throttling UI updates.
 * Only snapshots for the current FEN are ever returned.
 */
export function useEngineAnalysis(engine: EngineProvider | null,
  fen: string,
  history: { startFen: string; moves: string[] } | undefined,
  settings: AnalysisSettings,
) {
  const [snapshot, setSnapshot] = useState<AnalysisSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<AnalysisSnapshot | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const historyKey = history ? `${history.startFen}|${history.moves.join(" ")}` : "";
  const limitsKey = JSON.stringify(settings.limits ?? null);
  const limitsRef = useRef(settings.limits);
  limitsRef.current = settings.limits;
  const historyRef = useRef(history);
  historyRef.current = history;

  useEffect(() => {
    setSnapshot(null);
    if (!engine || !settings.enabled) return;
    let alive = true;
    const flush = () => {
      timer.current = null;
      if (alive && pending.current) setSnapshot(pending.current);
    };
    const handle = engine.analyze(
      {
        fen,
        ...(historyRef.current ? { history: historyRef.current } : {}),
        multiPv: settings.multiPv,
        limits: limitsRef.current ?? { infinite: true },
      },
      (s) => {
        if (s.fen !== fen) return;
        pending.current = s;
        if (s.finished) flush();
        else timer.current ??= setTimeout(flush, 120);
      },
    );
    handle.done.then(
      (s) => alive && s.fen === fen && s.lines.length > 0 && setSnapshot(s),
      (e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      alive = false;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      pending.current = null;
      handle.stop();
    };
  }, [engine, fen, historyKey, settings.enabled, settings.multiPv, limitsKey, settings.restartKey]);

  return { snapshot, error };
}
