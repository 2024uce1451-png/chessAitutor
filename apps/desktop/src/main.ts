import { app, BrowserWindow, ipcMain, net, protocol, session, shell, type IpcMainInvokeEvent } from "electron";
import { createRequire } from "node:module";
import { join, normalize, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { isAllowedUciCommand } from "@chessmind/engine";
import { NodeProcessTransport } from "@chessmind/engine/node";
import { resolveEngine } from "./engine-resolver";
import { StockfishManager } from "./stockfish-manager";

const DEV_URL = process.env.CHESSMIND_DEV_URL;
const isPackaged = app.isPackaged;
const webRoot = isPackaged ? join(process.resourcesPath, "web") : join(__dirname, "..", "..", "web", "out");
const enginesDir = isPackaged ? join(process.resourcesPath, "engines") : join(__dirname, "..", "resources", "engines");

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: false } },
]);

// ---------------------------------------------------------------- Stockfish manager
let manager: StockfishManager | null = null;
let installing = false;
function getManager(): StockfishManager {
  manager ??= new StockfishManager({
    dataDir: app.getPath("userData"),
    platform: process.platform,
    arch: process.arch,
    fetch: (url, init) => net.fetch(String(url), init),
  });
  return manager;
}

ipcMain.handle("stockfish:status", (e) => {
  if (!senderOk(e)) return null;
  const m = getManager().installed();
  return { installed: m, configured: process.env.CHESSMIND_STOCKFISH_PATH ?? null, platform: process.platform, arch: process.arch, installing };
});

ipcMain.handle("stockfish:latest", async (e) => {
  if (!senderOk(e)) return { error: "Untrusted sender" };
  try {
    const r = await getManager().latest();
    return "error" in r ? r : { tag: r.tag, asset: r.asset.name, size: r.asset.size };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle("stockfish:install", async (e) => {
  if (!senderOk(e)) return { ok: false, error: "Untrusted sender" };
  if (installing) return { ok: false, error: "An install is already running" };
  installing = true;
  const m = new StockfishManager({
    dataDir: app.getPath("userData"),
    platform: process.platform,
    arch: process.arch,
    fetch: (url, init) => net.fetch(String(url), init),
    onProgress: (p) => !e.sender.isDestroyed() && e.sender.send("stockfish:progress", p),
  });
  try {
    const inst = await m.install();
    return { ok: true, installed: inst };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    installing = false;
  }
});

ipcMain.handle("stockfish:remove", (e) => {
  if (!senderOk(e)) return { ok: false };
  getManager().remove();
  return { ok: true };
});

// ---------------------------------------------------------------- engine host
// One engine process per window, owned by the main process. The renderer can
// only send allowlisted UCI commands; it can never choose the executable.
const engines = new Map<number, NodeProcessTransport>();

function wasmFallbackPath(): string | undefined {
  try {
    const req = createRequire(__filename);
    return req("stockfish").findEngine("lite-single") as string;
  } catch {
    return undefined;
  }
}

function senderOk(e: IpcMainInvokeEvent | Electron.IpcMainEvent): boolean {
  const url = e.senderFrame?.url ?? "";
  return url.startsWith("app://chessmind/") || (!!DEV_URL && url.startsWith(DEV_URL));
}

ipcMain.handle("engine:start", (e) => {
  if (!senderOk(e)) return { ok: false, error: "Untrusted sender" };
  const id = e.sender.id;
  engines.get(id)?.terminate();
  const resolved = resolveEngine({
    configuredPath: process.env.CHESSMIND_STOCKFISH_PATH,
    managedPath: getManager().installed()?.path,
    bundledDir: enginesDir,
    platform: process.platform,
    execPath: process.execPath,
    wasmEnginePath: wasmFallbackPath(),
  });
  if (!resolved) return { ok: false, error: "No Stockfish engine found. Set CHESSMIND_STOCKFISH_PATH to a Stockfish binary." };
  const t = new NodeProcessTransport({
    command: resolved.command,
    args: resolved.args,
    env: { ...process.env, ...(resolved.env ?? {}) },
  });
  t.onLine((line) => {
    if (!e.sender.isDestroyed()) e.sender.send("engine:line", line);
  });
  t.onError((err) => {
    if (!e.sender.isDestroyed()) e.sender.send("engine:line", `info string ChessMind engine error: ${err.message}`);
  });
  engines.set(id, t);
  e.sender.once("destroyed", () => {
    engines.get(id)?.terminate();
    engines.delete(id);
  });
  return { ok: true, engine: resolved.kind, path: resolved.label };
});

ipcMain.on("engine:send", (e, cmd: unknown) => {
  if (!senderOk(e) || typeof cmd !== "string" || !isAllowedUciCommand(cmd)) return;
  engines.get(e.sender.id)?.send(cmd);
});

ipcMain.on("engine:stop", (e) => {
  engines.get(e.sender.id)?.terminate();
  engines.delete(e.sender.id);
});

// ---------------------------------------------------------------- windows
function createWindow() {
  const win = new BrowserWindow({
    width: 1320,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    title: "ChessMind AI",
    backgroundColor: "#16181b",
    webPreferences: {
      preload: join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });
  // Open external links in the OS browser; never navigate the app window away.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (ev, url) => {
    if (!url.startsWith("app://chessmind/") && !(DEV_URL && url.startsWith(DEV_URL))) ev.preventDefault();
  });
  void win.loadURL(DEV_URL ?? "app://chessmind/index.html");
}

app.whenReady().then(() => {
  // Serve the static web build from app://chessmind/, confined to webRoot.
  protocol.handle("app", (req) => {
    const { pathname } = new URL(req.url);
    let rel = decodeURIComponent(pathname);
    if (rel.endsWith("/")) rel += "index.html";
    const file = normalize(join(webRoot, rel));
    if (!file.startsWith(webRoot + sep)) return new Response("Forbidden", { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });

  // Strict CSP: no remote code; wasm allowed for the engine; workers from self.
  // Network only to the services the user's features call (imports, tablebase, local Ollama, opt-in AI providers).
  session.defaultSession.webRequest.onHeadersReceived((details, cb) => {
    cb({
      responseHeaders: {
        ...details.responseHeaders,
        "Content-Security-Policy": [
          "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; worker-src 'self' blob:; connect-src 'self' https://lichess.org https://api.chess.com https://tablebase.lichess.ovh https://explorer.lichess.ovh http://localhost:11434 http://127.0.0.1:11434 https://api.anthropic.com https://api.openai.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
        ],
      },
    });
  });
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));

  createWindow();
  app.on("activate", () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});

app.on("window-all-closed", () => {
  for (const t of engines.values()) t.terminate();
  engines.clear();
  if (process.platform !== "darwin") app.quit();
});
