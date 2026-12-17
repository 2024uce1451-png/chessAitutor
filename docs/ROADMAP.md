# Roadmap

We build one feature at a time. Each milestone ships working, tested software
before the next one starts. The three things ChessMind should be best at:

1. The strongest practical analysis on the user's own hardware.
2. The most trustworthy, understandable explanation of every critical decision.
3. Personalised training that actually improves a player's chess.

Guiding principle: *don't just show players the best move. Teach them how to
think about the position.*

## M0: Foundation ✅ (this release)

- [x] Monorepo: shared `core` / `engine` / `ui` / `ai` packages, Next.js web,
      Electron desktop
- [x] Interactive board: click, drag (mouse/touch), full keyboard control,
      promotion picker, legal-move hints, last move/check highlights, arrows
- [x] chess.js legality, verified with perft (start position, Kiwipete), plus
      castling, en passant, promotion, pins, checkmate, stalemate, repetition
- [x] PGN import/export (mainline), FEN load, copy/download
- [x] UCI client: handshake, options, MultiPV, WDL, bounds, mate scores,
      strict stop/bestmove sequencing, command sanitisation
- [x] Stockfish 19 Lite WASM in a Web Worker (web)
- [x] Desktop: native Stockfish via main process + IPC (configured path or
      bundled binary), WASM fallback
- [x] Eval bar (WDL-based when available), engine lines with SAN, play-from-line
- [x] Tests: 57 (legality, PGN, parser incl. real Stockfish output, engine
      sequencing, real Stockfish integration, desktop engine resolution)

## M1: Analysis workbench ✅

- [x] Game tree: variations, comments, NAGs; PGN with variations (import,
      export, promote / make main line / delete, undo)
- [x] Evaluation graph across the game (from stored engine snapshots only;
      "Analyse line" fills it at a fixed depth)
- [x] Engine settings panel: threads, hash, MultiPV, depth/time/nodes, clear hash;
      saved per browser, clamped to what the engine declares
- [x] Engine choice (Settings): Lite multi-threaded / single-threaded on web, native or fallback on desktop
- [x] Multi-threaded web engine (Stockfish 19 Lite, COOP/COEP via `apps/web/vercel.json`).
      Not done: the full-network web engine (99 MB WASM): it exceeds Vercel's
      100 MB upload limit with the rest of the site, and GitHub release downloads
      send no CORS headers. Full strength is the desktop app's native engine.
- [x] Native Stockfish manager for desktop: official universal build (it detects
      CPU features itself), downloaded from GitHub, SHA-256 checked against the
      published and pinned digests
- [x] About/licences screen
- [x] Engine benchmark harness (fixed suite: nodes/s, time-to-depth, solve rate):
      Settings → Engine benchmark, or `pnpm bench [engine-path] [depth]`
- [x] Board settings: themes, coordinates, legal-move dots, move animation,
      high-contrast mode. One piece set (cburnett) for licence reasons.

## M2: Local library ✅

- [x] SQLite storage: SQLite WASM in a worker with the OPFS SAH-pool VFS (web
      and the desktop renderer alike; this replaced the planned
      `better-sqlite3`, so there is one storage code path). Falls back to an
      in-memory database, and says so, if OPFS is unavailable.
- [x] Game library: search (players, event, opening), result/tag/source
      filters, tags, open in analysis, save annotated games back, PGN file
      import (many games), export
- [x] Position cache: engine results persist across visits
- [x] Lichess and Chess.com imports of a user's public games via the official
      public APIs (no tokens), de-duplicated

## M3: Game review (done)

- [x] Batch analysis of a full game (main line, MultiPV 2, fixed depth), with
      progress and stop; results also fill the analysis eval graph
- [x] Move classification from the loss of the mover's expected score (engine
      WDL): best / only move / excellent <2 / good 2–5 / inaccuracy 5–10 /
      mistake 10–20 / blunder 20+ points. Thresholds are shown in the UI
      (`packages/analysis/src/review.ts`)
- [x] Accuracy per move and per side: the published Lichess curve
      103.1668·e^(−0.04354·loss) − 3.1669 applied to those losses
- [x] Critical moments (largest swings), engine's preferred move as SAN and arrow
- [x] Heatmaps from the rules only: square control (attackers per side, pins
      ignored) and piece mobility, labelled as such
- [x] Reviews saved per library game; "Open annotated in analysis" writes
      ?!/?/??/□ NAGs and engine comments into the PGN

## M4: AI explanation layer (done)

- [x] Fact sheet built by code (`packages/ai/src/facts.ts`): engine lines in
      SAN with depth, score and expected score; rules facts from chess.js:
      material, loose pieces, absolute pins, mate and capture threats (null
      move), checks/captures/double attacks of each line's first move,
      material after a line plays out (never mid-exchange), the played move's
      rank and cost, the opponent's best reply
- [x] Providers: built-in (no model, always available), Ollama (Qwen,
      DeepSeek...), any OpenAI-compatible server, Anthropic (user's key,
      server-side fallback on refusal)
- [x] Claim verification (`verify.ts`): every claim cites fact ids; moves,
      decimal numbers and percentages must appear in the cited facts; squares
      must be in the facts or occupied; evaluation words need an engine fact.
      Failing claims are dropped and shown as "removed", never rewritten
- [x] Levels beginner → master, 8 languages for model output, read aloud
      (Web Speech API), optional free-text question
- [x] Coach quality benchmark (`pnpm coach:bench`, docs/COACH_QUALITY.md):
      50 labelled positions, Stockfish ground truth, automatic scores for
      grounding, dropped claims, motif coverage, evaluation consistency and key
      move, for the built-in explainer or any Ollama/OpenAI-compatible/Anthropic
      model; rating sheets for strong players
- [ ] Human ratings from strong players on the 50 positions (sheet ready)

## M5: Training (done)

- [x] Batch review of library games (Train → My weaknesses), then a weakness
      report from the stored reviews: missed tactics, pieces left undefended,
      blunders per game, accuracy by phase and by opening, accuracy over time
      (`packages/analysis/src/training.ts`). Only your side counts when the
      library knows it
- [x] Puzzles from your own mistakes, kept only when the engine's best move is
      at least 20 points of expected score better than its second choice;
      spaced repetition 1/3/7/14/30 days; alternative mates accepted
- [x] Endgame practice (7 exercises, all ≤ 7 pieces) against the Lichess
      tablebase, judging each move exactly; engine fallback when offline.
      Exercise goals checked with Stockfish in tests
- [x] Repertoire: save the analysis board (with variations) as a repertoire,
      drill it with random stored replies
- [x] Opponent prep from public Lichess / Chess.com games: opening tree by
      colour with frequency and the opponent's score; optional save to library

## M6: Coaching and platform (done, with the limits below)

- [x] Coach screen: a training plan built by fixed, visible rules from the
      weakness report (each task says why), with checkboxes saved locally;
      progress table (accuracy overall and last 5 vs previous 5 games,
      blunders per game, puzzle success rate)
- [x] Play screen: games against Stockfish at UCI_Elo 1320–2700 or full
      strength, on its own engine instance; chess clock with increment
      (bullet to classical), flag fall (draw if the opponent cannot mate),
      resign, draw offers (accepted only when level after move 20), save
      and review
- [x] Voice: AI coach explanations read aloud with the Web Speech API
- [x] Languages: AI coach explanations in 8 languages (model coaches get a
      language instruction)
- [x] Full interface translation: every screen in English, Hindi, Spanish,
      French, German, Portuguese, Russian and Chinese (`packages/ui/src/locales`,
      checked by `packages/ui/test/i18n.test.ts`)
- [x] Built-in coach (no AI model) in Hindi, from the same rule and engine
      facts (`packages/ai/src/localize.ts`)
- [ ] Built-in coach templates for the other six languages (they get English
      from the built-in coach today)
- [ ] Optional end-to-end-encrypted cloud sync (needs a server and accounts;
      everything is local today, export PGN to move data)
- [ ] Desktop: API keys in the OS keychain (`safeStorage`), local TTS voices,
      signed Windows installer (needs a code-signing certificate)
- [x] Evaluation harness for AI explanation quality across models (M4)
## Ongoing

- Accessibility audits (screen readers, keyboard-only, contrast)
- Security reviews for local services; dependency updates
- Performance budgets (engine start time, UI frame time)
