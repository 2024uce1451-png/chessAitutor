import type { UciTransport } from "../types";

/** Scriptable in-memory engine for tests. */
export class MockTransport implements UciTransport {
  readonly sent: string[] = [];
  private readonly listeners = new Set<(line: string) => void>();
  constructor(private readonly respond: (cmd: string, emit: (line: string) => void) => void) {}
  send(command: string): void {
    this.sent.push(command);
    queueMicrotask(() => this.respond(command, (l) => this.emit(l)));
  }
  emit(line: string) {
    for (const l of this.listeners) l(line);
  }
  onLine(listener: (line: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  terminate(): void {
    this.listeners.clear();
  }
}
