import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import type { UciTransport } from "../types";

export interface NodeProcessOptions {
  /** Executable path, e.g. a native stockfish binary. */
  command: string;
  args?: string[];
  env?: NodeJS.ProcessEnv;
  cwd?: string;
}

/**
 * Spawns a UCI engine as a child process (used by Electron's main process for
 * native Stockfish, and by tests). No shell is involved, so the path and args
 * are never interpreted by a shell.
 */
export class NodeProcessTransport implements UciTransport {
  private readonly proc: ChildProcessWithoutNullStreams;
  private readonly listeners = new Set<(line: string) => void>();
  private readonly errorListeners = new Set<(e: Error) => void>();
  private exited = false;

  constructor(opts: NodeProcessOptions) {
    this.proc = spawn(opts.command, opts.args ?? [], {
      stdio: "pipe",
      shell: false,
      windowsHide: true,
      env: opts.env ?? process.env,
      ...(opts.cwd ? { cwd: opts.cwd } : {}),
    });
    const rl = createInterface({ input: this.proc.stdout });
    rl.on("line", (line) => {
      for (const l of this.listeners) l(line);
    });
    this.proc.on("error", (e) => this.emitError(e));
    this.proc.on("exit", (code, signal) => {
      this.exited = true;
      if (code !== 0 && signal !== "SIGTERM") this.emitError(new Error(`Engine exited (code ${code}, signal ${signal})`));
    });
  }

  private emitError(e: Error) {
    for (const l of this.errorListeners) l(e);
  }

  send(command: string): void {
    if (this.exited) throw new Error("Engine process has exited");
    this.proc.stdin.write(`${command}\n`);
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
    if (!this.exited) this.proc.kill("SIGTERM");
    this.listeners.clear();
  }
}
