import { parseUciLine, sanitizeUciCommand } from "./uci-parser";
import { scoreToWhite, wdlToWhite, type Side } from "./score";
import type {
  AnalysisHandle,
  AnalysisLine,
  AnalysisRequest,
  AnalysisSnapshot,
  EngineIdentity,
  EngineProvider,
  EngineState,
  UciInfo,
  UciOptionDef,
  UciTransport,
} from "./types";

export interface UciEngineConfig {
  /** Short provider id, e.g. "stockfish-wasm" or "stockfish-native". */
  kind: string;
  /** Options applied after `uciok` when the engine declares them. */
  initialOptions?: Record<string, string | number | boolean>;
  /** Timeout for `uciok`/`readyok` handshakes. */
  handshakeTimeoutMs?: number;
  /** Optional raw I/O tap for debugging consoles. */
  onRawLine?: (direction: "in" | "out", line: string) => void;
}

interface Search {
  req: AnalysisRequest;
  sideToMove: Side;
  onUpdate?: (s: AnalysisSnapshot) => void;
  lines: Map<number, AnalysisLine>;
  stats: Pick<AnalysisSnapshot, "nodes" | "nps" | "timeMs" | "hashfull">;
  cancelled: boolean;
  started: boolean;
  resolve: (s: AnalysisSnapshot) => void;
  done: Promise<AnalysisSnapshot>;
}

interface Waiter {
  type: "uciok" | "readyok";
  resolve: () => void;
  reject: (e: Error) => void;
}

const DEFAULT_OPTIONS = { UCI_ShowWDL: true };

/**
 * A UCI protocol client over any line transport. Handles the handshake,
 * option management, strict sequencing of searches (stop → bestmove → next),
 * and aggregation of MultiPV `info` lines into snapshots.
 */
export class UciEngine implements EngineProvider {
  readonly kind: string;
  private _state: EngineState = "uninitialized";
  private _identity: EngineIdentity | null = null;
  private readonly _options = new Map<string, UciOptionDef>();
  private readonly optionValues = new Map<string, string>();
  private readonly config: UciEngineConfig;
  private unsubscribe: (() => void) | null = null;
  private waiters: Waiter[] = [];
  private active: Search | null = null;
  private queue: Promise<void> = Promise.resolve();
  private latest: Search | null = null;
  private initPromise: Promise<EngineIdentity> | null = null;
  private pendingName: string | undefined;
  private pendingAuthor: string | undefined;

  constructor(private readonly transport: UciTransport, config: UciEngineConfig) {
    this.kind = config.kind;
    this.config = config;
    this.unsubscribe = transport.onLine((l) => this.handleLine(l));
    transport.onError?.((e) => {
      this._state = "error";
      this.failWaiters(e);
    });
  }

  get state(): EngineState {
    return this._state;
  }
  get identity(): EngineIdentity | null {
    return this._identity;
  }
  get options(): ReadonlyMap<string, UciOptionDef> {
    return this._options;
  }

  init(): Promise<EngineIdentity> {
    this.initPromise ??= (async () => {
      this._state = "initializing";
      const ok = this.waitFor("uciok");
      this.send("uci");
      await ok;
      this._identity = { name: this.pendingName ?? "Unknown UCI engine", ...(this.pendingAuthor ? { author: this.pendingAuthor } : {}) };
      const opts = { ...DEFAULT_OPTIONS, ...this.config.initialOptions };
      for (const [k, v] of Object.entries(opts)) if (this._options.has(k)) this.writeOption(k, v);
      await this.isReady();
      this._state = "ready";
      return this._identity;
    })();
    return this.initPromise;
  }

  async setOption(name: string, value: string | number | boolean): Promise<void> {
    await this.init();
    if (!this._options.has(name)) throw new Error(`Engine does not support option "${name}"`);
    await this.stop();
    await this.enqueue(async () => {
      this.writeOption(name, value);
      await this.isReady();
    });
  }

  analyze(req: AnalysisRequest, onUpdate?: (s: AnalysisSnapshot) => void): AnalysisHandle {
    let resolve!: (s: AnalysisSnapshot) => void;
    const done = new Promise<AnalysisSnapshot>((r) => (resolve = r));
    const search: Search = {
      req,
      sideToMove: req.fen.trim().split(/\s+/)[1] === "b" ? "b" : "w",
      onUpdate,
      lines: new Map(),
      stats: {},
      cancelled: false,
      started: false,
      resolve,
      done,
    };
    // Latest wins: cancel anything queued or running.
    if (this.latest && this.latest !== search) this.cancel(this.latest);
    this.latest = search;

    this.enqueue(async () => {
      await this.init();
      if (search.cancelled) return search.resolve(this.snapshot(search, true));
      const multiPv = clampInt(req.multiPv ?? 1, 1, 256);
      if (this._options.has("MultiPV") && this.optionValues.get("MultiPV") !== String(multiPv)) {
        this.writeOption("MultiPV", multiPv);
      }
      await this.isReady();
      if (search.cancelled) return search.resolve(this.snapshot(search, true));
      this.active = search;
      search.started = true;
      this._state = "searching";
      const h = req.history;
      this.send(
        h && h.moves.length > 0 ? `position fen ${h.startFen.trim()} moves ${h.moves.join(" ")}` : `position fen ${req.fen.trim()}`,
      );
      this.send(goCommand(req));
      await search.done;
    });

    return { done, stop: () => this.cancel(search) };
  }

  async stop(): Promise<void> {
    if (this.latest) this.cancel(this.latest);
    await this.queue;
  }

  dispose(): void {
    if (this._state === "disposed") return;
    if (this.latest) this.cancel(this.latest);
    try {
      this.send("quit");
    } catch {
      /* ignore */
    }
    this.unsubscribe?.();
    this.transport.terminate();
    this._state = "disposed";
    this.failWaiters(new Error("Engine disposed"));
  }

  // ---------------------------------------------------------------- internals

  private cancel(search: Search) {
    if (search.cancelled) return;
    search.cancelled = true;
    if (this.active === search) this.send("stop");
    // A search that never started resolves when its queue slot runs.
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const next = this.queue.then(task, task);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private isReady(): Promise<void> {
    const p = this.waitFor("readyok");
    this.send("isready");
    return p;
  }

  private waitFor(type: "uciok" | "readyok"): Promise<void> {
    const timeout = this.config.handshakeTimeoutMs ?? 20_000;
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== waiter);
        reject(new Error(`Engine did not answer ${type} within ${timeout} ms`));
      }, timeout);
      const waiter: Waiter = {
        type,
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: (e: Error) => {
          clearTimeout(timer);
          reject(e);
        },
      };
      this.waiters.push(waiter);
    });
  }

  private failWaiters(e: Error) {
    const ws = this.waiters;
    this.waiters = [];
    for (const w of ws) w.reject(e);
    if (this.active) this.finish(this.active, {});
  }

  private writeOption(name: string, value: string | number | boolean) {
    const v = String(value);
    // Button options (e.g. "Clear Hash") take no value.
    if (this._options.get(name)?.type === "button") {
      this.send(`setoption name ${name}`);
      return;
    }
    this.send(`setoption name ${name} value ${v}`);
    this.optionValues.set(name, v);
  }

  private send(cmd: string) {
    const clean = sanitizeUciCommand(cmd);
    this.config.onRawLine?.("out", clean);
    this.transport.send(clean);
  }

  private handleLine(raw: string) {
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      this.config.onRawLine?.("in", line);
      const msg = parseUciLine(line);
      switch (msg.type) {
        case "id":
          if (msg.field === "name") this.pendingName = msg.value;
          else this.pendingAuthor = msg.value;
          break;
        case "option":
          this._options.set(msg.option.name, msg.option);
          if (msg.option.default !== undefined) this.optionValues.set(msg.option.name, msg.option.default);
          break;
        case "uciok":
        case "readyok": {
          const idx = this.waiters.findIndex((w) => w.type === msg.type);
          if (idx >= 0) this.waiters.splice(idx, 1)[0]!.resolve();
          break;
        }
        case "info":
          if (this.active) this.handleInfo(this.active, msg.info);
          break;
        case "bestmove":
          if (this.active) this.finish(this.active, { bestMove: msg.move, ponder: msg.ponder });
          break;
      }
    }
  }

  private handleInfo(search: Search, info: UciInfo) {
    if (info.nodes !== undefined) search.stats.nodes = info.nodes;
    if (info.nps !== undefined) search.stats.nps = info.nps;
    if (info.time !== undefined) search.stats.timeMs = info.time;
    if (info.hashfull !== undefined) search.stats.hashfull = info.hashfull;
    if (!info.score || info.depth === undefined) return;
    // `score mate 0` at depth 0 (no pv) is how engines report "side to move is mated".
    const terminal = info.score.kind === "mate" && info.score.value === 0;
    if ((!info.pv || info.pv.length === 0) && !terminal) return;
    const multipv = info.multipv ?? 1;
    const prev = search.lines.get(multipv);
    // Don't let a bound-only (aspiration window fail) result replace an exact one of the same depth.
    if (info.score.bound && prev && !prev.score.bound && prev.depth >= info.depth) return;
    const line: AnalysisLine = {
      multipv,
      depth: info.depth,
      ...(info.seldepth !== undefined ? { seldepth: info.seldepth } : {}),
      score: info.score,
      scoreWhite: scoreToWhite(info.score, search.sideToMove),
      ...(info.wdl ? { wdl: info.wdl, wdlWhite: wdlToWhite(info.wdl, search.sideToMove) } : {}),
      pv: info.pv ?? [],
      ...(info.nodes !== undefined ? { nodes: info.nodes } : {}),
      ...(info.nps !== undefined ? { nps: info.nps } : {}),
      ...(info.time !== undefined ? { timeMs: info.time } : {}),
    };
    search.lines.set(multipv, line);
    if (!search.cancelled) search.onUpdate?.(this.snapshot(search, false));
  }

  private finish(search: Search, end: { bestMove?: string | null; ponder?: string }) {
    this.active = null;
    if (this._state === "searching") this._state = "ready";
    const snap = this.snapshot(search, true);
    if (end.bestMove !== undefined) snap.bestMove = end.bestMove;
    if (end.ponder) snap.ponder = end.ponder;
    if (!search.cancelled) search.onUpdate?.(snap);
    search.resolve(snap);
  }

  private snapshot(search: Search, finished: boolean): AnalysisSnapshot {
    const lines = [...search.lines.values()].sort((a, b) => a.multipv - b.multipv);
    return {
      fen: search.req.fen,
      engineName: this._identity?.name ?? this.kind,
      lines,
      depth: lines[0]?.depth ?? 0,
      ...search.stats,
      finished,
    };
  }
}

function goCommand(req: AnalysisRequest): string {
  const l = req.limits ?? {};
  const parts = ["go"];
  if (l.depth !== undefined) parts.push(`depth ${clampInt(l.depth, 1, 245)}`);
  if (l.movetimeMs !== undefined) parts.push(`movetime ${clampInt(l.movetimeMs, 1, 86_400_000)}`);
  if (l.nodes !== undefined) parts.push(`nodes ${clampInt(l.nodes, 1, Number.MAX_SAFE_INTEGER)}`);
  if (parts.length === 1) parts.push("infinite");
  return parts.join(" ");
}

function clampInt(n: number, lo: number, hi: number): number {
  if (!Number.isFinite(n)) return lo;
  return Math.min(hi, Math.max(lo, Math.round(n)));
}
