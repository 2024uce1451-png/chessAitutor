import { useRef, useState } from "react";
import { runBenchmark, type BenchmarkResult } from "@chessmind/engine";
import { tk } from "../i18n";
import { useT, useWorkbench } from "../workbench";

/** Benchmark position names from @chessmind/engine, listed so they get translated. */
export const BENCH_NAMES = [
  tk("Start position"), tk("Kiwipete (perft test position)"), tk("Mate in 1: Scholar's mate"), tk("Mate in 1: back rank"),
  tk("Mate in 1: smothered"), tk("Mate in 1: Fool's mate"), tk("Mate in 2: rook lift"), tk("Mate in 3: king hunt"),
];

/** Runs the fixed benchmark suite on the current engine and settings. */
export function BenchmarkPanel() {
  const wb = useWorkbench();
  const t = useT();
  const [progress, setProgress] = useState<string>("");
  const [result, setResult] = useState<BenchmarkResult | null>(null);
  const [error, setError] = useState("");
  const signal = useRef({ cancelled: false });
  const running = progress !== "";

  const start = async () => {
    if (!wb.engine) return;
    signal.current = { cancelled: false };
    setError("");
    setResult(null);
    setProgress(t("Starting…"));
    try {
      const r = await runBenchmark(wb.engine, {
        depth: 16,
        solveMs: 2000,
        options: {
          Threads: String(wb.applied.threads ?? "?"),
          Hash: `${wb.applied.hashMb ?? "?"} MB`,
        },
        signal: signal.current,
        onProgress: (n, total, l) => setProgress(`${n}/${total}: ${t(l)}`),
      });
      setResult(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setProgress("");
    }
  };

  return (
    <section className="cm-panel">
      <h2>{t("Engine benchmark")}</h2>
      <p className="cm-muted cm-small">
        {t("A fixed suite: time to depth 16 on three positions (speed), then six forced mates with 2 seconds each (solving). Results come from this engine with these settings on this device.")}
      </p>
      <div className="cm-toolbar">
        <button type="button" onClick={() => void start()} disabled={!wb.engine || running}>{t("Run benchmark")}</button>
        {running && (
          <button type="button" onClick={() => (signal.current.cancelled = true)}>{t("Stop after this position")}</button>
        )}
      </div>
      {running && <p className="cm-small" role="status">{progress}</p>}
      {error && <p className="cm-warn">{error}</p>}
      {result && (
        <>
          <p className="cm-small">
            <strong>{result.engine}</strong> ({result.kind}, {Object.entries(result.options).map(([k, v]) => `${k} ${v}`).join(", ")}):{" "}
            {t("{knps}k nodes/s overall, solved {solved}/{total}.", { knps: (result.overallNps / 1000).toFixed(0), solved: result.solved, total: result.solve.length })}
          </p>
          <table className="cm-table">
            <thead>
              <tr><th>{t("Position")}</th><th>{t("Depth")}</th><th>{t("Time")}</th><th>{t("Nodes/s")}</th></tr>
            </thead>
            <tbody>
              {result.speed.map((s) => (
                <tr key={s.name}><td>{t(s.name)}</td><td>{s.depth}</td><td>{t("{seconds} s", { seconds: (s.timeMs / 1000).toFixed(2) })}</td><td>{(s.nps / 1000).toFixed(0)}k</td></tr>
              ))}
              {result.solve.map((s) => (
                <tr key={s.name}><td>{t(s.name)}</td><td>{s.depth}</td><td colSpan={2}>{s.solved ? t("Solved") : t("Not solved (played {played}, expected {expected})", { played: s.played ?? t("nothing"), expected: s.expected })}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
