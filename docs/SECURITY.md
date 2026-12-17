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

## Planned local services (M4)

- Ollama must be reached at `127.0.0.1` only. Never expose it on `0.0.0.0`.
  Check its origin settings (`OLLAMA_ORIGINS`) and document them for users.
- Online AI providers are opt-in per provider. API keys go in the OS keychain
  (desktop) and are never synced. The prompt preview shows exactly what leaves
  the device.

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
