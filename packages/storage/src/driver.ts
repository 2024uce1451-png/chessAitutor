/** A value SQLite can store. */
export type SqlValue = string | number | null;
export type Row = Record<string, SqlValue>;

/**
 * Minimal async SQL interface. Implemented by a Web Worker running SQLite WASM
 * (browser and desktop renderer) and by SQLite WASM directly under Node (tests).
 */
export interface SqlDriver {
  /** Runs one statement and returns its rows (empty for writes). */
  query(sql: string, bind?: SqlValue[]): Promise<Row[]>;
  /** Runs several statements in one transaction; all or nothing. */
  transaction(statements: { sql: string; bind?: SqlValue[] }[]): Promise<void>;
  /** Where the data lives, shown to the user, e.g. "OPFS (persistent)" or "memory (lost on reload)". */
  readonly storage: string;
  close(): Promise<void>;
}

/** Minimal shape of sqlite3.oo1.DB used by the in-process driver. */
export interface Oo1Db {
  exec(opts: { sql: string; bind?: SqlValue[]; rowMode: "object"; returnValue: "resultRows" }): Row[];
  exec(sql: string): unknown;
  close(): void;
}

/** Driver over an in-process sqlite3.oo1.DB (Node tests, or inside the worker). */
export class Oo1Driver implements SqlDriver {
  constructor(private readonly db: Oo1Db, readonly storage: string) {}
  async query(sql: string, bind: SqlValue[] = []): Promise<Row[]> {
    return this.db.exec({ sql, bind, rowMode: "object", returnValue: "resultRows" });
  }
  async transaction(statements: { sql: string; bind?: SqlValue[] }[]): Promise<void> {
    this.db.exec("BEGIN");
    try {
      for (const s of statements) this.db.exec({ sql: s.sql, bind: s.bind ?? [], rowMode: "object", returnValue: "resultRows" });
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  async close(): Promise<void> {
    this.db.close();
  }
}

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };

/** Driver that talks to the SQLite worker (public/sqlite/chessmind-db-worker.mjs). */
export class WorkerDriver implements SqlDriver {
  private seq = 0;
  private readonly pending = new Map<number, Pending>();
  private constructor(private readonly worker: Worker, readonly storage: string) {
    worker.onmessage = (ev: MessageEvent) => {
      const { id, ok, result, error } = ev.data as { id: number; ok: boolean; result?: unknown; error?: string };
      const p = this.pending.get(id);
      if (!p) return;
      this.pending.delete(id);
      if (ok) p.resolve(result);
      else p.reject(new Error(error ?? "Database error"));
    };
  }

  /** Starts the worker and waits until the database is open. */
  static async open(workerUrl: string | URL, timeoutMs = 15_000): Promise<WorkerDriver> {
    const worker = new Worker(workerUrl, { type: "module" });
    const storage = await new Promise<string>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("Database worker did not start")), timeoutMs);
      worker.onmessage = (ev: MessageEvent) => {
        const d = ev.data as { type?: string; storage?: string; error?: string };
        if (d.type === "ready") {
          clearTimeout(t);
          resolve(d.storage ?? "unknown");
        } else if (d.type === "failed") {
          clearTimeout(t);
          reject(new Error(d.error ?? "Database failed to open"));
        }
      };
      worker.onerror = (e) => {
        clearTimeout(t);
        reject(new Error(e.message || "Database worker failed to load"));
      };
    });
    return new WorkerDriver(worker, storage);
  }

  private call<T>(msg: Record<string, unknown>): Promise<T> {
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.worker.postMessage({ id, ...msg });
    });
  }
  query(sql: string, bind: SqlValue[] = []): Promise<Row[]> {
    return this.call<Row[]>({ op: "query", sql, bind });
  }
  transaction(statements: { sql: string; bind?: SqlValue[] }[]): Promise<void> {
    return this.call<void>({ op: "transaction", statements });
  }
  async close(): Promise<void> {
    await this.call<void>({ op: "close" }).catch(() => undefined);
    this.worker.terminate();
  }
}
