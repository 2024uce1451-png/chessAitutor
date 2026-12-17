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
});
