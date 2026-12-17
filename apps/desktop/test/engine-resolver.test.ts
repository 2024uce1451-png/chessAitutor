import { describe, expect, it } from "vitest";
import { resolveEngine } from "../src/engine-resolver";

const base = { bundledDir: "/res/engines", execPath: "/app/electron", wasmEnginePath: "/nm/stockfish.js" };

describe("desktop engine resolution", () => {
  it("prefers a configured native binary", () => {
    const r = resolveEngine({ ...base, platform: "win32", configuredPath: "C:/sf/stockfish.exe", exists: () => true });
    expect(r).toMatchObject({ kind: "native", command: "C:/sf/stockfish.exe" });
  });

  it("falls back to the bundled native binary with the platform's file name", () => {
    const seen: string[] = [];
    const r = resolveEngine({ ...base, platform: "win32", configuredPath: "/missing", exists: (p) => (seen.push(p), p.endsWith("stockfish.exe")) });
    expect(r?.kind).toBe("native");
    expect(r?.command.replace(/\\/g, "/")).toBe("/res/engines/stockfish.exe");
  });

  it("falls back to WASM under Electron's Node runtime", () => {
    const r = resolveEngine({ ...base, platform: "linux", exists: (p) => p === "/nm/stockfish.js" });
    expect(r).toMatchObject({ kind: "bundled-wasm", command: "/app/electron", args: ["/nm/stockfish.js"], env: { ELECTRON_RUN_AS_NODE: "1" } });
  });

  it("returns null when nothing is available", () => {
    expect(resolveEngine({ ...base, platform: "linux", exists: () => false })).toBeNull();
  });
});
