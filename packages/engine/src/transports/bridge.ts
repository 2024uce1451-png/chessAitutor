import type { UciTransport } from "../types";

export type EngineStartResult =
  | { ok: true; engine: "native" | "bundled-wasm"; path: string }
  | { ok: false; error: string };

/**
 * The narrow API a privileged host (Electron preload) exposes to the renderer.
 * The host owns the engine process; the renderer only exchanges UCI text, and
 * the host validates every command against an allowlist.
 */
export interface EngineBridge {
  start(): Promise<EngineStartResult>;
  send(command: string): void;
  onLine(listener: (line: string) => void): () => void;
  stop(): void;
}

/** Starts the host engine lazily and buffers commands until it is running. */
export class BridgeTransport implements UciTransport {
  private readonly ready: Promise<EngineStartResult>;
  private readonly errorListeners = new Set<(e: Error) => void>();
  private started = false;
  private readonly buffer: string[] = [];
  startResult: EngineStartResult | null = null;

  constructor(private readonly bridge: EngineBridge) {
    this.ready = bridge.start().then(
      (r) => r,
      (e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }),
    );
    void this.ready.then((r) => {
      this.startResult = r;
      if (!r.ok) {
        const err = new Error(r.error);
        for (const l of this.errorListeners) l(err);
        return;
      }
      this.started = true;
      for (const c of this.buffer.splice(0)) bridge.send(c);
    });
  }

  send(command: string): void {
    if (this.started) this.bridge.send(command);
    else this.buffer.push(command);
  }
  onLine(listener: (line: string) => void): () => void {
    return this.bridge.onLine(listener);
  }
  onError(listener: (e: Error) => void): () => void {
    this.errorListeners.add(listener);
    return () => this.errorListeners.delete(listener);
  }
  terminate(): void {
    this.bridge.stop();
  }
}
