# Engine API (`@chessmind/engine`)

## EngineProvider

```ts
interface EngineProvider {
  kind: string;                         // "stockfish-wasm", "desktop-ipc", ...
  state: "uninitialized" | "initializing" | "ready" | "searching" | "error" | "disposed";
  identity: { name: string; author?: string } | null;   // from `id name` / `id author`
  options: ReadonlyMap<string, UciOptionDef>;           // as declared by the engine
  init(): Promise<EngineIdentity>;                      // uci → uciok → setoption… → isready
  setOption(name, value): Promise<void>;                // rejects options the engine didn't declare
  analyze(req, onUpdate?): { done: Promise<AnalysisSnapshot>; stop(): void };
  stop(): Promise<void>;
  dispose(): void;
}
```

`UciEngine` implements it over any `UciTransport`:

```ts
interface UciTransport {
  send(command: string): void;
  onLine(listener: (line: string) => void): () => void;
  onError?(listener: (e: Error) => void): () => void;
  terminate(): void;
}
```

Transports shipped: `WorkerTransport` (browser), `BridgeTransport` (Electron
renderer), `NodeProcessTransport` (`@chessmind/engine/node`, for Electron main
and Node), `MockTransport` (tests).

## AnalysisRequest

```ts
{
  fen: string;                                  // position to analyse; snapshots report this FEN
  history?: { startFen: string; moves: string[] }; // optional, lets the engine see repetitions
  multiPv?: number;                             // 1..256
  limits?: { depth?; movetimeMs?; nodes?; infinite? }   // none = infinite
}
```

## AnalysisSnapshot

```ts
{
  fen, engineName, depth, nodes?, nps?, timeMs?, hashfull?,
  lines: AnalysisLine[],        // ordered by multipv rank
  bestMove?: string | null,     // null = no legal move (checkmate/stalemate)
  ponder?: string,
  finished: boolean
}
AnalysisLine = {
  multipv, depth, seldepth?,
  score, scoreWhite,            // { kind: "cp" | "mate", value, bound?: "lower" | "upper" }
  wdl?, wdlWhite?,              // permille, only when the engine reports it (UCI_ShowWDL)
  pv: string[],                 // UCI moves exactly as reported
  nodes?, nps?, timeMs?
}
```

Conventions:

- `score mate 0` with no PV means the side to move is checkmated.
- A bound score (`lowerbound`/`upperbound`) never replaces an exact score at
  the same or greater depth.
- `UCI_ShowWDL` is switched on automatically when the engine declares it.

## Parser

`parseUciLine(line)` returns a typed message: `id`, `option`, `uciok`,
`readyok`, `bestmove`, `info`, or `unknown`. Malformed numeric fields are
dropped rather than guessed. Tests use a real captured Stockfish 19 session
(`packages/engine/test/fixtures`).

## Safety helpers

- `sanitizeUciCommand(cmd)` rejects control characters (no command smuggling
  via `\n`) and overlong input. All `UciEngine` output goes through it.
- `isAllowedUciCommand(cmd)` is the allowlist the Electron main process applies
  to renderer commands. It also blocks `setoption` for file-path options
  (`EvalFile`, `SyzygyPath`, `Debug Log File`).

## Adding an engine

1. Write (or reuse) a `UciTransport` for wherever it runs.
2. Wrap it: `new UciEngine(transport, { kind: "my-engine" })`.
3. Register an `EngineDescriptor` in an `EngineRegistry` with its runtime and
   licence. The UI and the planned benchmark harness only see `EngineProvider`.
