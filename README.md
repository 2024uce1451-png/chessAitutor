# ChessMind AI

Local-first chess analysis and training for the web and Windows desktop, built
on one shared TypeScript/React codebase. Stockfish does the calculating; a
separate AI layer explains the engine's findings and is checked so it cannot
make up evaluations.

> Status: **M0–M6 built.** See [docs/ROADMAP.md](docs/ROADMAP.md) for what is
> done and what is still open (cloud sync, full interface translation,
> signed installer).

What's in the app:

- **Analyse**: board with variations, comments and NAGs; live Stockfish
  (multi-threaded WASM on the web, native on desktop) with MultiPV, WDL,
  arrows, eval graph; engine settings and benchmark; **Coach** panel that
  explains positions and moves from engine and rule facts (built-in, or Ollama
  Qwen/DeepSeek, OpenAI-compatible, Anthropic), dropping any claim it cannot
  verify.
- **Review**: whole-game analysis, move classes with shown thresholds,
  accuracy, critical moments, heatmaps, annotated PGN.
- **Play**: games against Stockfish at a chosen Elo with a chess clock.
- **Train**: weakness report, puzzles from your own mistakes (spaced
  repetition), tablebase-judged endgames, repertoire drill, opponent prep.
- **Coach**: a rule-based training plan and progress numbers.
- **Library**: local SQLite (OPFS) game library, Lichess / Chess.com import,
  tags, search, PGN export.
- **Skill level and guided tour**: beginner / intermediate / advanced
  (Settings). Beginner shows the engine's verdict in words instead of numbers,
  explains each reviewed move ("Why?") from the review's own engine results,
  and the coach gives one thinking habit to practise per position. The engine
  and its results are identical at every level. A short tour opens on the
  first visit (restart it from the header or Settings).

## Quick start

Requirements: Node 20+ and pnpm 10.

```bash
pnpm install
pnpm test               # 121 tests: legality, PGN, UCI, engine, storage, review, AI verification, training
pnpm dev                # web app on http://localhost:3000
pnpm build              # static export in apps/web/out (any static host works)
pnpm desktop:build && pnpm --filter @chessmind/desktop exec electron .   # desktop app
pnpm --filter @chessmind/desktop dist:win   # Windows installer (run on Windows or with wine)
```

Desktop engine selection: set `CHESSMIND_STOCKFISH_PATH` to a native Stockfish
binary, or drop `stockfish.exe` into `apps/desktop/resources/engines/`. With
neither, the desktop app runs the bundled Stockfish WASM build in its main
process, so it always works.

## Using the board

- Move by click-click, drag-and-drop (mouse/touch/pen), or keyboard: Tab to the
  board, arrow keys to move focus, Enter/Space to pick up and drop, Esc to cancel.
- ← / → / Home / End step through the game, `f` flips the board.
- Click an engine line to play its first move.
- Paste a PGN or FEN and press **Load**; copy or download the PGN at any time.

## Layout

```
packages/core     chess rules (chess.js), game record, PGN/FEN, PV→SAN conversion
packages/engine   UCI protocol client, parser, EngineProvider interface, transports
packages/ui       React board, eval bar, engine lines, move list, AnalysisApp
packages/ai       explanation-layer interfaces only (not implemented yet)
apps/web          Next.js static app; Stockfish WASM in a Web Worker
apps/desktop      Electron shell; Stockfish process in main, narrow IPC bridge
docs/             architecture, engine API, roadmap, licensing, security
```

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Engine API](docs/ENGINE_API.md)
- [Coach quality benchmark](docs/COACH_QUALITY.md)
- [Roadmap](docs/ROADMAP.md)
- [Licensing](docs/LICENSING.md): read before distributing anything
- [Security](docs/SECURITY.md)

## License

GPL-3.0-or-later (see [LICENSE](LICENSE) and [docs/LICENSING.md](docs/LICENSING.md)).
