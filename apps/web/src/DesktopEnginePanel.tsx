"use client";

import { useCallback, useEffect, useState } from "react";
import { useWorkbench } from "@chessmind/ui";
import type { DesktopStockfishApi, StockfishProgress } from "./engine";

type Status = Awaited<ReturnType<DesktopStockfishApi["status"]>>;

/** Desktop only: install the official native Stockfish release, checksum-verified. */
export function DesktopEnginePanel({ api }: { api: DesktopStockfishApi }) {
  const wb = useWorkbench();
  const [status, setStatus] = useState<Status>(null);
  const [latest, setLatest] = useState<string>("");
  const [progress, setProgress] = useState<StockfishProgress | null>(null);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setStatus(await api.status());
    const l = await api.latest();
    setLatest("error" in l ? `Could not check GitHub: ${l.error}` : `Latest official release: ${l.tag} (${l.asset}, ${(l.size / 1e6).toFixed(0)} MB)`);
  }, [api]);

  useEffect(() => {
    void refresh();
    return api.onProgress(setProgress);
  }, [api, refresh]);

  const install = async () => {
    setError("");
    const r = await api.install();
    setProgress(null);
    if (!r.ok) setError(r.error);
    else wb.reloadEngine();
    await refresh();
  };

  const inst = status?.installed;
  return (
    <section className="cm-panel">
      <h2>Native Stockfish</h2>
      <p className="cm-small">
        {inst
          ? `Installed: ${inst.tag} (${inst.asset}). SHA-256 verified: ${inst.sha256.slice(0, 16)}…`
          : "Not installed. The app is using the bundled or fallback engine."}
        {status?.configured && ` A path set in CHESSMIND_STOCKFISH_PATH takes priority: ${status.configured}.`}
      </p>
      <p className="cm-muted cm-small">{latest}</p>
      <p className="cm-muted cm-small">
        Downloads the official build for {status ? `${status.platform}/${status.arch}` : "this computer"} from
        github.com/official-stockfish, checks its SHA-256 against the published checksum before anything runs, and keeps it
        in your user data folder. The build detects your CPU&apos;s features (AVX2, AVX-512, …) itself.
      </p>
      {progress && (
        <p className="cm-small" role="status">
          {progress.phase}
          {progress.total ? ` ${Math.round(((progress.received ?? 0) / progress.total) * 100)}%` : ""}
        </p>
      )}
      {error && <p className="cm-warn">{error}</p>}
      <div className="cm-toolbar">
        <button type="button" onClick={() => void install()} disabled={!!progress || status?.installing}>
          {inst ? "Reinstall / update" : "Download and install"}
        </button>
        {inst && (
          <button
            type="button"
            onClick={async () => {
              await api.remove();
              wb.reloadEngine();
              await refresh();
            }}
          >
            Remove
          </button>
        )}
      </div>
    </section>
  );
}
