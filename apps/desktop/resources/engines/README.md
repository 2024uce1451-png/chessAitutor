Place a native Stockfish binary here to bundle it with the desktop build
(`stockfish.exe` on Windows, `stockfish` on macOS/Linux). Official builds:
https://stockfishchess.org/download/ (GPL-3.0; see docs/LICENSING.md for the
obligations that come with redistributing it).

Without a binary here, the desktop app falls back to the Stockfish WASM build
running under Electron's Node runtime, or to CHESSMIND_STOCKFISH_PATH if set.
