# Security and privacy

## Desktop (Electron)

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
- The preload exposes only `chessmindDesktop.engine.{start, send, onLine, stop}`,
  and only strings pass through it.
- The main process accepts IPC only from `app://chessmind/` (or the dev URL).
  It applies `isAllowedUciCommand` (an allowlist of UCI verbs, no control
  characters, no file-path options), so a compromised renderer can't make the
  engine read arbitrary files or run other programs.
- The engine executable is picked by the main process from settings or
  environment, never by the renderer. Spawning uses `shell: false`.
- The app is served from a custom `app://` protocol confined to the web build
  directory (path traversal returns 403). A strict CSP is set with no remote
  scripts. Navigation away from the app is blocked, and external links open in
  the OS browser. All permission requests (camera, mic, etc.) are denied by
  default.

## Web

- Static export, with no server-side code and no network calls during analysis.
- The engine runs in a Web Worker from the same origin.
- **Deployment TODO:** send `Content-Security-Policy`,
  `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer` from the
  static host. If we switch to the multi-threaded engine, also send
  `Cross-Origin-Opener-Policy: same-origin` and
  `Cross-Origin-Embedder-Policy: require-corp`.

## AI coach (M4)

- Ollama is reached at `http://localhost:11434` by default; keep it bound to
  `127.0.0.1` (its default). Never expose it on `0.0.0.0`.
- The website can only call Ollama if the user allows the site's origin, e.g.
  `OLLAMA_ORIGINS=https://<your-site>`; the Settings page shows the exact value.
  The desktop app (`app://`) is allowed by Ollama's defaults.
- Online providers (Anthropic, OpenAI-compatible) are opt-in. The request goes
  straight from the user's device to the provider with the user's own key;
  there is no ChessMind server. What is sent: the FEN, the engine's lines and
  rule-derived facts, the optional question. Nothing from the library.
- API keys are kept in the browser's/app's local storage only (not in the
  SQLite library, not in exports). On the desktop, a future step is the OS
  keychain via `safeStorage`.
- Desktop CSP `connect-src` allows `localhost:11434`, `api.anthropic.com` and
  `api.openai.com`. Other OpenAI-compatible hosts work on the website but are
  blocked by the desktop CSP until added there.

## Privacy defaults

- Local-first: games and settings stay on the device.
- No telemetry. (Disable Next.js build telemetry with
  `NEXT_TELEMETRY_DISABLED=1`; it only affects developers, not users.)
- Cloud sync, when built, is opt-in and end-to-end encrypted where feasible.

## Native Stockfish manager (desktop)

- Runs in the main process only; the renderer can ask for status, install or
  remove, never for a URL or a path.
- Only `api.github.com/repos/official-stockfish/Stockfish/releases/latest` and
  asset URLs under `github.com/official-stockfish/Stockfish/releases/download/`
  are used.
- The archive's SHA-256 must equal the digest GitHub publishes for the asset;
  for known releases (sf_19) it must also equal the digest pinned in
  `apps/desktop/src/stockfish-manager.ts`. No checksum, no install. Nothing is
  executed before verification.
- The binary lives in the user's data folder; the manifest is trusted only for
  paths inside that folder.

## Web headers

`apps/web/vercel.json` sends `Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp` (needed for the multi-threaded
engine's `SharedArrayBuffer`), plus `X-Content-Type-Options: nosniff` and
`Referrer-Policy: no-referrer`. Requests to other sites (Lichess, Chess.com,
Ollama, AI providers) must be CORS requests, which these headers allow.
