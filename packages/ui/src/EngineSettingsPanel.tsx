import {
  DEPTH_CHOICES,
  MULTIPV_CHOICES,
  NODES_CHOICES,
  TIME_CHOICES,
  type EngineSettings,
  type SearchLimit,
} from "@chessmind/engine";

export interface EngineSettingsPanelProps {
  settings: EngineSettings;
  onChange: (s: EngineSettings) => void;
  engineName: string | null;
  engineKind: string | null;
  threadOptions: number[];
  hashOptions: number[];
  /** What the engine is actually running with, once applied. */
  applied: { threads?: number; hashMb?: number };
  hardwareThreads: number;
  onClearHash?: () => void;
}

const LIMIT_LABEL: Record<SearchLimit["kind"], string> = {
  infinite: "Infinite (until you move on)",
  depth: "Fixed depth",
  time: "Fixed time per position",
  nodes: "Fixed nodes per position",
};

function defaultLimit(kind: SearchLimit["kind"]): SearchLimit {
  switch (kind) {
    case "depth":
      return { kind, depth: 22 };
    case "time":
      return { kind, seconds: 5 };
    case "nodes":
      return { kind, nodes: 1_000_000 };
    default:
      return { kind: "infinite" };
  }
}

/** Engine settings: search limit, lines, threads and hash, limited to what the running engine declares. */
export function EngineSettingsPanel({
  settings,
  onChange,
  engineName,
  engineKind,
  threadOptions,
  hashOptions,
  applied,
  hardwareThreads,
  onClearHash,
}: EngineSettingsPanelProps) {
  const set = (patch: Partial<EngineSettings>) => onChange({ ...settings, ...patch });
  const l = settings.limit;
  const singleThread = threadOptions.length <= 1;

  return (
    <div className="cm-settings" role="group" aria-label="Engine settings">
      <div className="cm-setting">
        <span className="cm-setting-label">Engine</span>
        <span>
          {engineName ?? "Not loaded"}
          {engineKind && <span className="cm-muted cm-small"> ({engineKind})</span>}
        </span>
      </div>

      <label className="cm-setting">
        <span className="cm-setting-label">Search</span>
        <select value={l.kind} onChange={(e) => set({ limit: defaultLimit(e.target.value as SearchLimit["kind"]) })}>
          {(Object.keys(LIMIT_LABEL) as SearchLimit["kind"][]).map((k) => (
            <option key={k} value={k}>{LIMIT_LABEL[k]}</option>
          ))}
        </select>
        {l.kind === "depth" && (
          <select aria-label="Depth" value={l.depth} onChange={(e) => set({ limit: { kind: "depth", depth: Number(e.target.value) } })}>
            {[...new Set([...DEPTH_CHOICES, l.depth])].sort((a, b) => a - b).map((d) => (
              <option key={d} value={d}>Depth {d}</option>
            ))}
          </select>
        )}
        {l.kind === "time" && (
          <select aria-label="Seconds per position" value={l.seconds} onChange={(e) => set({ limit: { kind: "time", seconds: Number(e.target.value) } })}>
            {[...new Set([...TIME_CHOICES, l.seconds])].sort((a, b) => a - b).map((s) => (
              <option key={s} value={s}>{s} s</option>
            ))}
          </select>
        )}
        {l.kind === "nodes" && (
          <select aria-label="Nodes per position" value={l.nodes} onChange={(e) => set({ limit: { kind: "nodes", nodes: Number(e.target.value) } })}>
            {[...new Set([...NODES_CHOICES, l.nodes])].sort((a, b) => a - b).map((n) => (
              <option key={n} value={n}>{n.toLocaleString("en-US")}</option>
            ))}
          </select>
        )}
      </label>

      <label className="cm-setting">
        <span className="cm-setting-label">Lines</span>
        <select value={settings.multiPv} onChange={(e) => set({ multiPv: Number(e.target.value) })}>
          {MULTIPV_CHOICES.map((n) => (
            <option key={n} value={n}>{n} {n === 1 ? "line" : "lines"}</option>
          ))}
        </select>
        <span className="cm-muted cm-small">More lines show alternatives but make each one slower.</span>
      </label>

      <label className="cm-setting">
        <span className="cm-setting-label">Threads</span>
        {threadOptions.length ? (
          <select value={applied.threads ?? settings.threads} disabled={singleThread} onChange={(e) => set({ threads: Number(e.target.value) })}>
            {threadOptions.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        ) : (
          <span className="cm-muted">Not offered by this engine</span>
        )}
        <span className="cm-muted cm-small">
          {singleThread
            ? "This engine build runs on one thread. A multi-threaded web engine is planned."
            : `This device reports ${hardwareThreads} logical cores.`}
        </span>
      </label>

      <label className="cm-setting">
        <span className="cm-setting-label">Hash</span>
        {hashOptions.length ? (
          <select value={applied.hashMb ?? settings.hashMb} onChange={(e) => set({ hashMb: Number(e.target.value) })}>
            {hashOptions.map((h) => (
              <option key={h} value={h}>{h >= 1024 ? `${h / 1024} GB` : `${h} MB`}</option>
            ))}
          </select>
        ) : (
          <span className="cm-muted">Not offered by this engine</span>
        )}
        {onClearHash && (
          <button type="button" onClick={onClearHash}>Clear hash</button>
        )}
        <span className="cm-muted cm-small">Memory for remembering positions it has searched.</span>
      </label>
      <p className="cm-muted cm-small">Settings are saved in this browser and applied whenever the engine starts.</p>
    </div>
  );
}
