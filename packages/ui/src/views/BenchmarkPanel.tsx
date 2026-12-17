import { useRef, useState } from "react";
import { runBenchmark, type BenchmarkResult } from "@chessmind/engine";
import { useWorkbench } from "../workbench";

/** Runs the fixed benchmark suite on the current engine and settings. */
export function BenchmarkPanel() {
  const wb = useWorkbench();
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
    setProgress("Starting…");
    try {
      const r = await runBenchmark(wb.engine, {
        depth: 16,
        solveMs: 2000,
        options: {
          Threads: String(wb.applied.threads ?? "?"),
          Hash: `${wb.applied.hashMb ?? "?"} MB`,
        },
        signal: signal.current,
        onProgress: (n, t, l) => setProgress(`${n}/${t}: ${l}`),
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
      <h2>Engine benchmark</h2>
      <p className="cm-muted cm-small">
        A fixed suite: time to depth 16 on three positions (speed), then six forced mates with 2 seconds each (solving).
        Results come from this engine with these settings on this device.
      </p>
      <div className="cm-toolbar">
        <button type="button" onClick={() => void start()} disabled={!wb.engine || running}>Run benchmark</button>
        {running && (
          <button type="button" onClick={() => (signal.current.cancelled = true)}>Stop after this position</button>
        )}
      </div>
      {running && <p className="cm-small" role="status">{progress}</p>}
      {error && <p className="cm-warn">{error}</p>}
      {result && (
        <>
          <p className="cm-small">
            <strong>{result.engine}</strong> ({result.kind}, {Object.entries(result.options).map(([k, v]) => `${k} ${v}`).join(", ")}):{" "}
            {(result.overallNps / 1000).toFixed(0)}k nodes/s overall, solved {result.solved}/{result.solve.length}.
          </p>
          <table className="cm-table">
            <thead>
              <tr><th>Position</th><th>Depth</th><th>Time</th><th>Nodes/s</th></tr>
            </thead>
            <tbody>
              {result.speed.map((s) => (
                <tr key={s.name}><td>{s.name}</td><td>{s.depth}</td><td>{(s.timeMs / 1000).toFixed(2)} s</td><td>{(s.nps / 1000).toFixed(0)}k</td></tr>
              ))}
              {result.solve.map((s) => (
                <tr key={s.name}><td>{s.name}</td><td>{s.depth}</td><td colSpan={2}>{s.solved ? "Solved" : `Not solved (played ${s.played ?? "nothing"}, expected ${s.expected})`}</td></tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
