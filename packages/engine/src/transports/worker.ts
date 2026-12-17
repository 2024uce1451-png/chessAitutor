import type { UciTransport } from "../types";

/**
 * Runs a UCI engine (e.g. Stockfish WASM) inside a Web Worker.
 * The worker script speaks UCI via postMessage strings.
 */
export class WorkerTransport implements UciTransport {
  private readonly worker: Worker;
  private readonly listeners = new Set<(line: string) => void>();
  private readonly errorListeners = new Set<(e: Error) => void>();

  constructor(scriptUrl: string | URL) {
    this.worker = new Worker(scriptUrl);
    this.worker.onmessage = (ev: MessageEvent) => {
      const data = typeof ev.data === "string" ? ev.data : String(ev.data);
      for (const l of this.listeners) l(data);
    };
    this.worker.onerror = (ev: ErrorEvent) => {
      const err = new Error(ev.message || "Engine worker failed to load");
      for (const l of this.errorListeners) l(err);
    };
  }

  send(command: string): void {
    this.worker.postMessage(command);
  }
  onLine(listener: (line: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  onError(listener: (e: Error) => void): () => void {
    this.errorListeners.add(listener);
    return () => this.errorListeners.delete(listener);
  }
  terminate(): void {
    this.worker.terminate();
    this.listeners.clear();
  }
}
