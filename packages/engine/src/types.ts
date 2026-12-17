/**
 * Engine-layer types. Everything here describes data that came from an engine
 * over UCI; nothing in this package computes or estimates an evaluation itself.
 */

export type ScoreBound = "lower" | "upper";

/** A UCI score. `cp` is centipawns, `mate` is moves to mate (negative = getting mated). */
export type EngineScore =
  | { kind: "cp"; value: number; bound?: ScoreBound }
  | { kind: "mate"; value: number; bound?: ScoreBound };

/** Win/draw/loss expectation in permille, as reported by the engine (UCI_ShowWDL). */
export interface Wdl {
  win: number;
  draw: number;
  loss: number;
}

/** A parsed UCI `info` line. Fields are only present if the engine sent them. */
export interface UciInfo {
  depth?: number;
  seldepth?: number;
  multipv?: number;
  score?: EngineScore;
  wdl?: Wdl;
  nodes?: number;
  nps?: number;
  hashfull?: number;
  tbhits?: number;
  time?: number;
  pv?: string[];
  currmove?: string;
  currmovenumber?: number;
  string?: string;
}

export interface UciOptionDef {
  name: string;
  type: "check" | "spin" | "combo" | "button" | "string";
  default?: string;
  min?: number;
  max?: number;
  vars?: string[];
}

export type UciMessage =
  | { type: "id"; field: "name" | "author"; value: string }
  | { type: "option"; option: UciOptionDef }
  | { type: "uciok" }
  | { type: "readyok" }
  | { type: "bestmove"; move: string | null; ponder?: string }
  | { type: "info"; info: UciInfo }
  | { type: "unknown"; raw: string };

/** One principal variation of an analysis, as reported by the engine. */
export interface AnalysisLine {
  multipv: number;
  depth: number;
  seldepth?: number;
  /** Score from the side to move's point of view (raw UCI). */
  score: EngineScore;
  /** Same score from White's point of view (sign-flipped if Black to move). */
  scoreWhite: EngineScore;
  wdl?: Wdl;
  wdlWhite?: Wdl;
  /** Moves in UCI notation, exactly as reported. */
  pv: string[];
  nodes?: number;
  nps?: number;
  timeMs?: number;
}

export interface AnalysisSnapshot {
  fen: string;
  engineName: string;
  /** Lines ordered by multipv rank (1 = best). */
  lines: AnalysisLine[];
  /** Depth of the top line. */
  depth: number;
  nodes?: number;
  nps?: number;
  timeMs?: number;
  hashfull?: number;
  /** Set once the engine sends `bestmove`. null = no legal move (mate/stalemate). */
  bestMove?: string | null;
  ponder?: string;
  finished: boolean;
}

export interface AnalysisLimits {
  depth?: number;
  movetimeMs?: number;
  nodes?: number;
  /** Search until stopped. Ignored if depth/movetime/nodes are set. */
  infinite?: boolean;
}

export interface AnalysisRequest {
  /** The position to analyse. Snapshots always report this FEN. */
  fen: string;
  /**
   * Optional game history leading to `fen` (start FEN + UCI moves), so the
   * engine can see repetitions. The caller guarantees it reaches `fen`.
   */
  history?: { startFen: string; moves: string[] };
  multiPv?: number;
  limits?: AnalysisLimits;
}

export interface AnalysisHandle {
  /** Resolves with the final snapshot after `bestmove` (or after stop). */
  done: Promise<AnalysisSnapshot>;
  stop(): void;
}

export interface EngineIdentity {
  name: string;
  author?: string;
}

export type EngineState = "uninitialized" | "initializing" | "ready" | "searching" | "error" | "disposed";

/**
 * The contract every chess calculation engine implements, whether it runs as
 * WASM in a Web Worker, a native process in Electron, or something else.
 */
export interface EngineProvider {
  readonly kind: string;
  readonly state: EngineState;
  readonly identity: EngineIdentity | null;
  readonly options: ReadonlyMap<string, UciOptionDef>;
  init(): Promise<EngineIdentity>;
  setOption(name: string, value: string | number | boolean): Promise<void>;
  /** Starts a search. Any running or queued search is stopped first (latest wins). */
  analyze(req: AnalysisRequest, onUpdate?: (s: AnalysisSnapshot) => void): AnalysisHandle;
  stop(): Promise<void>;
  dispose(): void;
}

/** Line-oriented UCI pipe. Implemented per platform. */
export interface UciTransport {
  send(command: string): void;
  /** Subscribe to engine output lines. Returns an unsubscribe function. */
  onLine(listener: (line: string) => void): () => void;
  onError?(listener: (error: Error) => void): () => void;
  terminate(): void;
}
