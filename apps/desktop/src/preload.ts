import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";

// Only this narrow, string-only API is exposed to the renderer.
contextBridge.exposeInMainWorld("chessmindDesktop", {
  platform: process.platform,
  engine: {
    start: () => ipcRenderer.invoke("engine:start"),
    send: (cmd: string) => {
      if (typeof cmd === "string") ipcRenderer.send("engine:send", cmd);
    },
    onLine: (listener: (line: string) => void) => {
      const h = (_e: IpcRendererEvent, line: string) => listener(line);
      ipcRenderer.on("engine:line", h);
      return () => ipcRenderer.removeListener("engine:line", h);
    },
    stop: () => ipcRenderer.send("engine:stop"),
  },
  stockfish: {
    status: () => ipcRenderer.invoke("stockfish:status"),
    latest: () => ipcRenderer.invoke("stockfish:latest"),
    install: () => ipcRenderer.invoke("stockfish:install"),
    remove: () => ipcRenderer.invoke("stockfish:remove"),
    onProgress: (listener: (p: { phase: string; received?: number; total?: number }) => void) => {
      const h = (_e: IpcRendererEvent, p: { phase: string; received?: number; total?: number }) => listener(p);
      ipcRenderer.on("stockfish:progress", h);
      return () => ipcRenderer.removeListener("stockfish:progress", h);
    },
  },
});
