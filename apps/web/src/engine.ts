import { BridgeTransport, UciEngine, WorkerTransport, type EngineBridge } from "@chessmind/engine";
import { tk, type EngineChoice } from "@chessmind/ui";

export interface StockfishProgress {
  phase: string;
  received?: number;
  total?: number;
}

export interface DesktopStockfishApi {
  status(): Promise<{
    installed: { tag: string; asset: string; sha256: string; path: string; installedAt: string } | null;
    configured: string | null;
    platform: string;
    arch: string;
    installing: boolean;
  } | null>;
  latest(): Promise<{ tag: string; asset: string; size: number } | { error: string }>;
  install(): Promise<{ ok: true; installed: { tag: string; sha256: string } } | { ok: false; error: string }>;
  remove(): Promise<{ ok: boolean }>;
  onProgress(listener: (p: StockfishProgress) => void): () => void;
}

declare global {
  interface Window {
    /** Present only inside the Electron desktop app (see apps/desktop/src/preload.ts). */
    chessmindDesktop?: { platform: string; engine: EngineBridge; stockfish?: DesktopStockfishApi };
  }
}

const LITE_SINGLE = "./engines/stockfish-19-lite-single.js";
const LITE_THREADED = "./engines/stockfish-19-lite.js";

export function isDesktop(): boolean {
  return typeof window !== "undefined" && !!window.chessmindDesktop;
}

export function platformLabel(): string {
  return isDesktop() ? tk("Desktop") : tk("Web");
}

/**
 * Largest hash to offer. The WASM builds share the tab's memory, so it is
 * kept modest; the desktop engine runs as its own process.
 */
export function hashCapMb(): number {
  return isDesktop() ? 4096 : 256;
}

/** Multi-threaded WASM needs SharedArrayBuffer, which needs a cross-origin isolated page (COOP + COEP headers). */
export function canUseThreads(): boolean {
  return typeof window !== "undefined" && window.crossOriginIsolated === true && typeof SharedArrayBuffer !== "undefined";
}

/**
 * Engines this platform can run, best first:
 *  - Desktop: a Stockfish process owned by the main process (the native
 *    binary installed by the Stockfish manager, a configured or bundled one,
 *    else WASM under Node; see engine-resolver), reached over a narrow IPC bridge.
 *  - Web: Stockfish 19 Lite WASM, multi-threaded when the page is
 *    cross-origin isolated, otherwise single-threaded.
 */
export function platformEngines(): EngineChoice[] {
  const desktop = typeof window !== "undefined" ? window.chessmindDesktop : undefined;
  if (desktop) {
    return [
      {
        id: "desktop",
        label: "Stockfish (desktop)",
        notes: tk("Runs as a separate process. Install the official native build under Settings for full strength on all your cores."),
        create: () => new UciEngine(new BridgeTransport(desktop.engine), { kind: "desktop-ipc", initialOptions: { Hash: 128 } }),
      },
    ];
  }
  const out: EngineChoice[] = [];
  if (canUseThreads()) {
    out.push({
      id: "sf19-lite-mt",
      label: "Stockfish 19 Lite, multi-threaded (WASM)",
      notes: tk("Uses several cores. Small neural network (about 1.6 MB), so weaker than full Stockfish on the desktop app."),
      create: () => new UciEngine(new WorkerTransport(new URL(LITE_THREADED, window.location.href)), { kind: "stockfish-wasm-mt", initialOptions: { Hash: 64 } }),
    });
  }
  out.push({
    id: "sf19-lite",
    label: "Stockfish 19 Lite, single thread (WASM)",
    notes: tk("Works in every browser. Small neural network, one core."),
    create: () => new UciEngine(new WorkerTransport(new URL(LITE_SINGLE, window.location.href)), { kind: "stockfish-wasm", initialOptions: { Hash: 64 } }),
  });
  return out;
}
