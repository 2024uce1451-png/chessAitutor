import { ChessMindDb, WorkerDriver } from "@chessmind/storage";

/** Opens the local library: SQLite WASM in a worker, stored in OPFS (see public/sqlite/chessmind-db-worker.mjs). */
export async function openLocalDb(): Promise<ChessMindDb> {
  const driver = await WorkerDriver.open(new URL("./sqlite/chessmind-db-worker.mjs", window.location.href));
  return ChessMindDb.open(driver);
}
