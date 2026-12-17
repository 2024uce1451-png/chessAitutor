import { describe, expect, it } from "vitest";
import {
  DEFAULT_ENGINE_SETTINGS,
  MockTransport,
  UciEngine,
  hashChoices,
  limitsFor,
  nearestChoice,
  parseEngineSettings,
  threadChoices,
} from "../src";

describe("engine settings", () => {
  it("offers threads within both the engine's range and the device's cores", () => {
    expect(threadChoices({ name: "Threads", type: "spin", min: 1, max: 1 }, 8)).toEqual([1]);
    expect(threadChoices({ name: "Threads", type: "spin", min: 1, max: 1024 }, 4)).toEqual([1, 2, 3, 4]);
    expect(threadChoices(undefined, 8)).toEqual([]);
  });

  it("offers hash sizes within the engine's range and the platform cap", () => {
    const def = { name: "Hash", type: "spin" as const, min: 1, max: 33554432 };
    expect(hashChoices(def, 256)).toEqual([16, 32, 64, 128, 256]);
    expect(hashChoices({ ...def, max: 100 }, 4096)).toEqual([16, 32, 64]);
    expect(hashChoices({ ...def, max: 8 }, 256)).toEqual([8]);
    expect(nearestChoice([16, 32, 64], 128)).toBe(64);
    expect(nearestChoice([], 1)).toBeUndefined();
  });

  it("turns limits into go parameters", () => {
    expect(limitsFor({ kind: "infinite" })).toEqual({ infinite: true });
    expect(limitsFor({ kind: "depth", depth: 20 })).toEqual({ depth: 20 });
    expect(limitsFor({ kind: "time", seconds: 2.5 })).toEqual({ movetimeMs: 2500 });
    expect(limitsFor({ kind: "nodes", nodes: 1000 })).toEqual({ nodes: 1000 });
  });

  it("reads saved settings defensively", () => {
    expect(parseEngineSettings(null)).toEqual(DEFAULT_ENGINE_SETTINGS);
    expect(parseEngineSettings("not json")).toEqual(DEFAULT_ENGINE_SETTINGS);
    const s = parseEngineSettings(JSON.stringify({ threads: 4, hashMb: 512, multiPv: 2, limit: { kind: "time", seconds: 5 } }));
    expect(s).toEqual({ threads: 4, hashMb: 512, multiPv: 2, limit: { kind: "time", seconds: 5 } });
    const bad = parseEngineSettings({ threads: -1, hashMb: "big", multiPv: 99, limit: { kind: "depth", depth: 999 } });
    expect(bad).toEqual(DEFAULT_ENGINE_SETTINGS);
  });

  it("sends button options without a value", async () => {
    const t = new MockTransport((cmd, reply) => {
      if (cmd === "uci") {
        reply("id name Mock");
        reply("option name Clear Hash type button");
        reply("option name Hash type spin default 16 min 1 max 1024");
        reply("uciok");
      } else if (cmd === "isready") reply("readyok");
    });
    const e = new UciEngine(t, { kind: "mock" });
    await e.init();
    await e.setOption("Clear Hash", true);
    await e.setOption("Hash", 128);
    expect(t.sent).toContain("setoption name Clear Hash");
    expect(t.sent).toContain("setoption name Hash value 128");
  });
});
