# Licensing notes

*Engineering notes, not legal advice. Have a lawyer review them before a
commercial release.*

## Summary

| Component | License | How we use it |
| --- | --- | --- |
| Stockfish (engine and NNUE nets) | GPL-3.0 | Calculation engine |
| stockfish.js 19.0.2 (WASM build, npm `stockfish`) | GPL-3.0 (engine), MIT (JS wrapper code) | Web engine; desktop fallback |
| chess.js 1.4.0 | BSD-2-Clause | Move legality, PGN/FEN |
| Piece set "cburnett" (Colin M.L. Burnett, via lichess-org/lila) | GPL-2.0-or-later | Board pieces (`packages/ui/src/pieces.ts`) |
| Next.js, React | MIT | Web UI |
| @anthropic-ai/sdk | MIT | Optional online AI provider |
| @sqlite.org/sqlite-wasm | Public domain (SQLite) / Apache-2.0 (wrapper) | Local library |
| Electron | MIT (bundles Chromium: BSD and others) | Desktop shell |
| electron-builder, esbuild, Vitest, TypeScript | MIT / Apache-2.0 | Build and test tools (not shipped) |

**ChessMind's own code is GPL-3.0-or-later.**

## Why the whole app is GPL-3.0-or-later

Stockfish is GPL-3.0. Distributing it, whether as a `.wasm` file served by our
website or as `stockfish.exe` in the Windows installer, is "conveying" it under
the GPL. Whether the rest of the app is a separate program (talking UCI over a
pipe or `postMessage`) or one combined work is a grey area, especially on the
web, where the WASM engine ships inside the same page bundle.

Licensing the whole app GPL-3.0-or-later removes that ambiguity. It also lets
us use the GPL-2.0-or-later cburnett pieces. This is a product decision, and it
can be revisited.

- **Want a closed-source app later?** Keep the engine a strictly separate
  program: ship it as its own download or ask the user to install it, talk to
  it only over UCI, and replace the GPL piece set. Then get legal review.

## What we must do when distributing

1. **Ship the licence text.** `LICENSE` (GPL-3.0) is in the repo root;
   `apps/web/public/engines/STOCKFISH-COPYING.txt` is served next to the
   WASM engine; the Windows installer shows `LICENSE`.
2. **Provide the corresponding source** for every GPL binary we ship:
   - Stockfish native: link the exact upstream release tag (e.g.
     `official-stockfish/Stockfish` `sf_17.1` or newer) and keep a copy of
     that source available for at least 3 years, or ship it.
   - stockfish.js WASM: link `nmrugg/stockfish.js` at tag `v19.0.2`.
   - ChessMind itself: the public repository at the released tag.
3. **Credit the authors** in an About screen: the Stockfish developers (AUTHORS
   file), Nathan Rugg (stockfish.js), Colin M.L. Burnett (pieces), Jeff
   Hlywa (chess.js). The About screen (`packages/ui/src/views/AboutView.tsx`) does this.
4. **No extra restrictions.** We can't add terms that limit users' GPL
   rights, such as anti-reverse-engineering clauses, to anything GPL-covered.
5. **Trademarks.** "Stockfish" is the engine's name. We say "powered by
   Stockfish" and don't present ChessMind as Stockfish.

## Engine strength claims

We describe engine output, never a rating. The default web engine is
Stockfish 19 **Lite** (small network, single thread). That is far stronger
than humans, but weaker than full Stockfish on native hardware, and the UI
names the engine and depth with every evaluation. We do not claim
"Super-GM strength" for ChessMind, and we do not claim perfect explanations.

## Planned integrations (check before building)

| Item | Note |
| --- | --- |
| Ollama | MIT. Runs locally; bind to `127.0.0.1` only. |
| Qwen models | Most are Apache-2.0, but some sizes/versions use the Qwen licence. Check each model card before recommending or bundling it. |
| DeepSeek models | Newer releases (e.g. R1) are MIT; older ones use the DeepSeek model licence. Check each model. |
| Lichess API | Public API with rate limits. Import only the user's own or public games, and follow their API terms. |
| Chess.com PubAPI | Read-only public data. Follow their terms and rate limits; no scraping. |
| SQLite | Public domain. |
| Syzygy tablebases | Free to use. Large files: download on demand, don't bundle. |
