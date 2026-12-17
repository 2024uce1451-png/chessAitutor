# ChessMind AI

Local-first chess analysis and training for the web and Windows desktop, built
on one shared TypeScript/React codebase. Stockfish does the calculating; a
separate AI layer (planned) will explain the engine's findings and must never
make up evaluations.

> Status: **M0, foundation.** A working analysis board with legal-move
> enforcement, PGN/FEN import/export, and live Stockfish analysis (MultiPV,
> WDL, arrows, eval bar) on web (WASM) and desktop (Electron). See
> [docs/ROADMAP.md](docs/ROADMAP.md).

## Quick start

Requirements: Node 20+ and pnpm 10.

```bash
pnpm install
pnpm test               # 57 tests: legality, PGN, UCI parsing, engine sequencing, real Stockfish runs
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
- [Roadmap](docs/ROADMAP.md)
- [Licensing](docs/LICENSING.md): read before distributing anything
- [Security](docs/SECURITY.md)

## License

GPL-3.0-or-later (see [LICENSE](LICENSE) and [docs/LICENSING.md](docs/LICENSING.md)).
