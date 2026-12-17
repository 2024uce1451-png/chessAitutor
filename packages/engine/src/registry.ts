import type { EngineProvider } from "./types";

/**
 * Describes an engine the app can offer. New engines (other UCI engines,
 * different Stockfish builds, cloud engines) register a descriptor; the UI and
 * future benchmark harness work against EngineProvider only.
 */
export interface EngineDescriptor {
  id: string;
  label: string;
  /** Where it runs. */
  runtime: "wasm-worker" | "native-process" | "remote";
  license: string;
  /** Rough strength notes shown to users. Never a claimed rating. */
  notes?: string;
  available(): boolean | Promise<boolean>;
  create(): EngineProvider;
}

export class EngineRegistry {
  private readonly engines = new Map<string, EngineDescriptor>();
  register(d: EngineDescriptor): void {
    this.engines.set(d.id, d);
  }
  get(id: string): EngineDescriptor | undefined {
    return this.engines.get(id);
  }
  list(): EngineDescriptor[] {
    return [...this.engines.values()];
  }
  async firstAvailable(preferred: string[] = []): Promise<EngineDescriptor | undefined> {
    const ordered = [...preferred.map((p) => this.engines.get(p)).filter(Boolean), ...this.engines.values()] as EngineDescriptor[];
    for (const d of ordered) if (await d.available()) return d;
    return undefined;
  }
}
