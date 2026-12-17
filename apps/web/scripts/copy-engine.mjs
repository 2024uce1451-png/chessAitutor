// Copies the Stockfish WASM build (GPL-3.0, see docs/LICENSING.md) into
// public/engines so it is served as a static asset next to the app, together
// with its licence text.
import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const pkgDir = dirname(require.resolve("stockfish/package.json"));
const out = join(here, "..", "public", "engines");
mkdirSync(out, { recursive: true });
// Lite single-threaded works everywhere; Lite multi-threaded needs a cross-origin isolated page (see vercel.json).
for (const f of ["stockfish-19-lite-single.js", "stockfish-19-lite-single.wasm", "stockfish-19-lite.js", "stockfish-19-lite.wasm"]) {
  copyFileSync(join(pkgDir, "bin", f), join(out, f));
}
copyFileSync(join(pkgDir, "Copying.txt"), join(out, "STOCKFISH-COPYING.txt"));
const version = require("stockfish/package.json").version;
console.log(`[copy-engine] stockfish.js ${version} (lite single + multi-threaded) -> public/engines`);

// SQLite WASM (public domain; JS wrapper Apache-2.0) for the local library, plus our worker.
const sqliteDir = join(dirname(require.resolve("@sqlite.org/sqlite-wasm/package.json")), "dist");
const sqliteOut = join(here, "..", "public", "sqlite");
mkdirSync(sqliteOut, { recursive: true });
for (const f of readdirSync(sqliteDir)) {
  if (/\.(mjs|js|wasm)$/.test(f) && f !== "node.mjs") copyFileSync(join(sqliteDir, f), join(sqliteOut, f));
}
copyFileSync(join(sqliteDir, "LICENSE.md"), join(sqliteOut, "SQLITE-WASM-LICENSE.md"));
copyFileSync(join(here, "chessmind-db-worker.mjs"), join(sqliteOut, "chessmind-db-worker.mjs"));
console.log(`[copy-engine] sqlite-wasm ${require("@sqlite.org/sqlite-wasm/package.json").version} -> public/sqlite`);
