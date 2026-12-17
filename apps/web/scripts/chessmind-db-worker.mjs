// ChessMind database worker: SQLite WASM with the OPFS "SAH pool" VFS, which
// keeps the database in the browser's origin-private file system (persistent,
// private to this site, no special headers needed). If OPFS is unavailable the
// database lives in memory and the app says so.
import sqlite3InitModule from "./index.mjs";

let db = null;

function rows(sql, bind) {
  return db.exec({ sql, bind: bind ?? [], rowMode: "object", returnValue: "resultRows" });
}

(async () => {
  try {
    const sqlite3 = await sqlite3InitModule();
    let storage;
    try {
      const pool = await sqlite3.installOpfsSAHPoolVfs({ name: "chessmind-pool" });
      db = new pool.OpfsSAHPoolDb("/chessmind.sqlite3");
      storage = "this browser's private storage (OPFS), kept between visits";
    } catch (e) {
      db = new sqlite3.oo1.DB(":memory:", "c");
      storage = `memory only, lost when you close the tab (${e && e.message ? e.message : "OPFS unavailable"})`;
    }
    postMessage({ type: "ready", storage });
  } catch (e) {
    postMessage({ type: "failed", error: String(e && e.message ? e.message : e) });
  }
})();

onmessage = (ev) => {
  const { id, op, sql, bind, statements } = ev.data;
  try {
    if (!db) throw new Error("Database not open");
    if (op === "query") return postMessage({ id, ok: true, result: rows(sql, bind) });
    if (op === "transaction") {
      db.exec("BEGIN");
      try {
        for (const s of statements) rows(s.sql, s.bind);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      return postMessage({ id, ok: true });
    }
    if (op === "close") {
      db.close();
      db = null;
      return postMessage({ id, ok: true });
    }
    throw new Error(`Unknown op ${op}`);
  } catch (e) {
    postMessage({ id, ok: false, error: String(e && e.message ? e.message : e) });
  }
};
