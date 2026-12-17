import { BridgeTransport, UciEngine, WorkerTransport, type EngineBridge, type EngineProvider } from "@chessmind/engine";

declare global {
  interface Window {
    /** Present only inside the Electron desktop app (see apps/desktop/src/preload.ts). */
    chessmindDesktop?: { platform: string; engine: EngineBridge };
  }
}

export const STOCKFISH_WASM_URL = "./engines/stockfish-19-lite-single.js";

export function platformLabel(): string {
  return typeof window !== "undefined" && window.chessmindDesktop ? "Desktop" : "Web";
}

/**
 * Largest hash to offer. The single-threaded WASM build shares the tab's
 * memory, so it is kept modest; the desktop engine runs as its own process.
 */
export function hashCapMb(): number {
  return typeof window !== "undefined" && window.chessmindDesktop ? 4096 : 256;
}

/**
 * Picks the engine for the current platform:
 *  - Desktop (Electron): a Stockfish process owned by the main process (native
 *    binary if available, else the WASM build under Node; see engine-resolver),
 *    reached through a narrow IPC bridge.
 *  - Web: Stockfish 19 Lite WASM, single-threaded, in a Web Worker.
 */
export function createPlatformEngine(): EngineProvider {
  const desktop = typeof window !== "undefined" ? window.chessmindDesktop : undefined;
  if (desktop) {
    return new UciEngine(new BridgeTransport(desktop.engine), { kind: "desktop-ipc", initialOptions: { Hash: 128 } });
  }
  return new UciEngine(new WorkerTransport(new URL(STOCKFISH_WASM_URL, window.location.href)), {
    kind: "stockfish-wasm",
    initialOptions: { Hash: 64 },
  });
}
