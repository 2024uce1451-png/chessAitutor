# Architecture

## Principles

1. **One codebase, two shells.** All chess logic and UI live in workspace
   packages. `apps/web` (Next.js static export) and `apps/desktop` (Electron)
   are thin shells that choose an engine transport.
2. **Engines and AI providers are plugins.** The UI depends on the
   `EngineProvider` interface, never on Stockfish directly. The same will hold
   for `ExplanationProvider` in the AI layer.
3. **Facts flow one way.** chess.js decides legality. The engine decides
   evaluations. The (future) AI layer may only explain facts handed to it,
   with citations; it can't create or change them.
4. **Local-first.** No network calls are needed to analyse. The web build is
   static files; the desktop app runs fully offline.

## Package graph

```
            ┌──────────────┐
            │  apps/web    │  Next.js static export
            │  apps/desktop│  Electron (main + preload), loads the web export
            └──────┬───────┘
                   │
            ┌──────▼───────┐
            │ @chessmind/ui │  Board, EvalBar, EngineLines, MoveTree, AnnotationPanel, AnalysisApp
            └──┬────────┬──┘
               │        │
   ┌───────────▼──┐  ┌──▼──────────────┐   ┌────────────────┐
   │ @chessmind/  │  │ @chessmind/     │◄──┤ @chessmind/ai  │ (interfaces only)
   │ core         │  │ engine          │   └────────────────┘
   │ chess.js     │  │ UCI client      │
   └──────────────┘  └─────────────────┘
```

Packages are consumed as TypeScript source (`transpilePackages` in Next.js,
esbuild bundling for Electron main, Vitest for tests), so there is no
per-package build step.

## Engine pipeline

```
AnalysisApp ──useEngineAnalysis──► EngineProvider (UciEngine)
                                     │  sequencing: stop → bestmove → position → go
                                     │  aggregation: MultiPV info lines → AnalysisSnapshot
                                     ▼
                                UciTransport
          ┌──────────────────────────┼─────────────────────────────┐
   WorkerTransport             BridgeTransport                NodeProcessTransport
   (web: WASM in Worker)       (desktop renderer → IPC)       (desktop main, tests)
                                     │ allowlisted UCI only         ▲
                                     └──────── Electron main ───────┘
```

- **Latest wins.** Starting a new analysis cancels any running or queued one.
  Output arriving after `stop` is never attributed to the new position.
- **Scores** are stored both as reported (side to move) and converted to
  White's point of view. WDL is shown only if the engine reports it.
- **PVs are re-validated.** `pvToSan` replays each PV move through chess.js and
  stops at the first illegal move rather than guessing.

## Desktop engine resolution

`apps/desktop/src/engine-resolver.ts`, in order:

1. `CHESSMIND_STOCKFISH_PATH` (user-chosen native binary)
2. `resources/engines/stockfish(.exe)` shipped with the installer
3. Stockfish WASM run under Electron's Node runtime (`ELECTRON_RUN_AS_NODE`)

The renderer never chooses the executable; it can only start, stop, and send
allowlisted UCI commands.

## Planned modules (not built yet)

| Module | Interface location | Milestone |
| --- | --- | --- |
| AI explanations (Ollama: Qwen, DeepSeek; optional online) | `packages/ai` | M4 |
| Storage (SQLite on desktop, SQLite-WASM/OPFS on web) | `packages/storage` | M2 |
| Game tree with variations/annotations | `packages/core` | M1 |
| Engine benchmarking harness | `packages/engine` (`EngineRegistry`) | M1 |
| Training (puzzles, endgames, repertoire) | `packages/training` | M5 |


## AI coach (`@chessmind/ai`)

`buildFacts` → `buildPrompt` → `ModelProvider.complete` → `parseModelJson` →
`verifyClaims`. The model never sees anything that is not a numbered fact, and
nothing it says reaches the user unless it passes the verifier. The UI
(`TutorPanel`) runs its own fixed-depth searches with `searchToDepth`, pausing
live analysis while it does. See docs/SECURITY.md for providers and keys.

## Analysis (`@chessmind/analysis`)

Engine-driven features built on `core` + `engine`, with no UI code:

- `review.ts`: `reviewGame(engine, tree, {depth})` analyses every main-line
  position and `buildReview` turns the results into move classes, accuracy and
  critical moments. Finished positions take their value from the rules, never
  the engine. `annotateTree` writes the review into the game as PGN NAGs and
  comments.
- `heatmap.ts`: square control and mobility from chess.js, no engine.

## Storage (`@chessmind/storage`)

`ChessMindDb` (schema + migrations via `PRAGMA user_version`) runs over a
small async `SqlDriver`. In the app the driver is `WorkerDriver`, talking to
`public/sqlite/chessmind-db-worker.mjs` (SQLite WASM + OPFS SAH pool); tests
use `Oo1Driver` on SQLite WASM under Node with an in-memory database. Tables:
games, tags, evals (position cache), reviews, puzzles, repertoire, kv.

## App shell

`ChessMindApp` → `WorkbenchProvider` (engine, engine settings, stored
evaluations, the analysis game, board preferences, database) → views
(Analyse, Library, Review, Train, Play, Coach, Settings, About). Platforms pass
in their engines (`EngineChoice[]`), a database opener and extra settings.
