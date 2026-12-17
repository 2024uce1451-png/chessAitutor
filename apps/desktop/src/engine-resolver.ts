import { existsSync, statSync } from "node:fs";
import { join } from "node:path";

export type ResolvedEngine =
  | { kind: "native"; command: string; args: string[]; env?: NodeJS.ProcessEnv; label: string }
  | { kind: "bundled-wasm"; command: string; args: string[]; env: NodeJS.ProcessEnv; label: string };

export interface ResolveOptions {
  /** Explicit path from user settings or CHESSMIND_STOCKFISH_PATH. */
  configuredPath?: string;
  /** Native binary installed by the Stockfish manager (official release, checksum verified). */
  managedPath?: string;
  /** Directory holding bundled engines (process.resourcesPath/engines when packaged). */
  bundledDir: string;
  platform: NodeJS.Platform;
  /** Electron executable (used with ELECTRON_RUN_AS_NODE to run the WASM build). */
  execPath: string;
  /** Path to the stockfish.js WASM engine for the fallback. */
  wasmEnginePath?: string;
  exists?: (p: string) => boolean;
}

const isFile = (p: string) => {
  try {
    return existsSync(p) && statSync(p).isFile();
  } catch {
    return false;
  }
};

/**
 * Decides which Stockfish to run on desktop, in order of preference:
 *  1. A user-configured native binary (fastest, full strength, multithreaded).
 *  2. The official release installed by the Stockfish manager.
 *  3. A native binary shipped in resources/engines (see docs/LICENSING.md).
 *  4. The Stockfish WASM build run under Electron's Node runtime, so the app
 *     always works even with no native binary present.
 */
export function resolveEngine(o: ResolveOptions): ResolvedEngine | null {
  const exists = o.exists ?? isFile;
  if (o.configuredPath && exists(o.configuredPath)) {
    return { kind: "native", command: o.configuredPath, args: [], label: `Native Stockfish (${o.configuredPath})` };
  }
  if (o.managedPath && exists(o.managedPath)) {
    return { kind: "native", command: o.managedPath, args: [], label: "Native Stockfish (installed by ChessMind)" };
  }
  const exe = o.platform === "win32" ? "stockfish.exe" : "stockfish";
  const bundled = join(o.bundledDir, exe);
  if (exists(bundled)) return { kind: "native", command: bundled, args: [], label: "Native Stockfish (bundled)" };
  if (o.wasmEnginePath && exists(o.wasmEnginePath)) {
    return {
      kind: "bundled-wasm",
      command: o.execPath,
      args: [o.wasmEnginePath],
      env: { ELECTRON_RUN_AS_NODE: "1" },
      label: "Stockfish WASM (fallback)",
    };
  }
  return null;
}
