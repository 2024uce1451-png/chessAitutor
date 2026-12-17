import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  compareWhiteScores,
  formatScore,
  isAllowedUciCommand,
  parseUciLine,
  sanitizeUciCommand,
  scoreToWhite,
  wdlToWhite,
} from "../src";

// Real output captured from Stockfish 19 Lite WASM (stockfish npm 19.0.2), MultiPV 3, UCI_ShowWDL.
const SESSION = readFileSync(new URL("./fixtures/stockfish19-lite-session.txt", import.meta.url), "utf8")
  .split("\n")
  .filter(Boolean);

describe("parseUciLine: info", () => {
  it("parses a full MultiPV line with WDL", () => {
    const m = parseUciLine(
      "info depth 12 seldepth 19 multipv 1 score cp 22 wdl 43 949 8 nodes 117147 nps 403955 hashfull 33 time 290 pv d2d4 e5d4 f3d4 g8f6",
    );
    expect(m).toEqual({
      type: "info",
      info: {
        depth: 12,
        seldepth: 19,
        multipv: 1,
        score: { kind: "cp", value: 22 },
        wdl: { win: 43, draw: 949, loss: 8 },
        nodes: 117147,
        nps: 403955,
        hashfull: 33,
        time: 290,
        pv: ["d2d4", "e5d4", "f3d4", "g8f6"],
      },
    });
  });

  it("parses mate scores including negative and mate 0", () => {
    expect(parseUciLine("info depth 20 score mate 3 pv h5f7").type).toBe("info");
    const neg = parseUciLine("info depth 20 multipv 2 score mate -4 pv a2a3");
    expect(neg.type === "info" && neg.info.score).toEqual({ kind: "mate", value: -4 });
    const zero = parseUciLine("info depth 0 score mate 0");
    expect(zero.type === "info" && zero.info).toEqual({ depth: 0, score: { kind: "mate", value: 0 } });
  });

  it("parses lowerbound/upperbound", () => {
    const lb = parseUciLine("info depth 18 score cp 45 lowerbound nodes 10 pv e2e4");
    expect(lb.type === "info" && lb.info.score).toEqual({ kind: "cp", value: 45, bound: "lower" });
    const ub = parseUciLine("info depth 18 score cp -12 upperbound wdl 10 900 90 pv e2e4");
    expect(ub.type === "info" && ub.info.score).toEqual({ kind: "cp", value: -12, bound: "upper" });
    expect(ub.type === "info" && ub.info.wdl).toEqual({ win: 10, draw: 900, loss: 90 });
  });

  it("parses promotions in pv, currmove and info string", () => {
    const p = parseUciLine("info depth 5 score cp 900 pv e7e8q d8e8");
    expect(p.type === "info" && p.info.pv).toEqual(["e7e8q", "d8e8"]);
    const c = parseUciLine("info depth 9 currmove g1f3 currmovenumber 4");
    expect(c.type === "info" && c.info).toEqual({ depth: 9, currmove: "g1f3", currmovenumber: 4 });
    const s = parseUciLine("info string NNUE evaluation using nn-xyz.nnue enabled");
    expect(s.type === "info" && s.info.string).toBe("NNUE evaluation using nn-xyz.nnue enabled");
  });

  it("ignores malformed values instead of guessing", () => {
    const m = parseUciLine("info depth x score cp abc wdl 1 2 nodes 5 pv zz e2e4");
    expect(m.type === "info" && m.info.depth).toBeUndefined();
    expect(m.type === "info" && m.info.score).toBeUndefined();
    expect(m.type === "info" && m.info.pv).toEqual([]);
  });
});

describe("parseUciLine: other messages", () => {
  it("parses id, uciok, readyok", () => {
    expect(parseUciLine("id name Stockfish 19 Lite WASM")).toEqual({ type: "id", field: "name", value: "Stockfish 19 Lite WASM" });
    expect(parseUciLine("uciok")).toEqual({ type: "uciok" });
    expect(parseUciLine("readyok")).toEqual({ type: "readyok" });
  });

  it("parses bestmove with ponder and (none)", () => {
    expect(parseUciLine("bestmove d2d4 ponder e5d4")).toEqual({ type: "bestmove", move: "d2d4", ponder: "e5d4" });
    expect(parseUciLine("bestmove e7e8q")).toEqual({ type: "bestmove", move: "e7e8q" });
    expect(parseUciLine("bestmove (none)")).toEqual({ type: "bestmove", move: null });
  });

  it("parses option declarations", () => {
    expect(parseUciLine("option name MultiPV type spin default 1 min 1 max 256")).toEqual({
      type: "option",
      option: { name: "MultiPV", type: "spin", default: "1", min: 1, max: 256 },
    });
    expect(parseUciLine("option name Clear Hash type button")).toEqual({
      type: "option",
      option: { name: "Clear Hash", type: "button" },
    });
    expect(parseUciLine("option name UCI_ShowWDL type check default false")).toMatchObject({
      option: { name: "UCI_ShowWDL", type: "check", default: "false" },
    });
    expect(parseUciLine("option name Style type combo default Normal var Solid var Normal var Risky")).toMatchObject({
      option: { type: "combo", default: "Normal", vars: ["Solid", "Normal", "Risky"] },
    });
    expect(parseUciLine("option name SyzygyPath type string default <empty>")).toMatchObject({
      option: { type: "string", default: "" },
    });
  });

  it("returns unknown for banner/unrecognised lines", () => {
    expect(parseUciLine("Stockfish 19 Lite WASM by the Stockfish developers").type).toBe("unknown");
  });
});

describe("real Stockfish session fixture", () => {
  const msgs = SESSION.map(parseUciLine);
  it("contains the expected handshake and options", () => {
    expect(msgs.some((m) => m.type === "uciok")).toBe(true);
    const options = msgs.flatMap((m) => (m.type === "option" ? [m.option.name] : []));
    expect(options).toEqual(expect.arrayContaining(["MultiPV", "UCI_ShowWDL", "Hash", "Threads", "Skill Level"]));
  });

  it("every scored info line with a pv has depth, multipv and a WDL summing to 1000", () => {
    const infos = msgs.flatMap((m) => (m.type === "info" && m.info.pv?.length ? [m.info] : []));
    expect(infos.length).toBeGreaterThan(30);
    for (const i of infos) {
      expect(i.depth).toBeGreaterThan(0);
      expect([1, 2, 3]).toContain(i.multipv);
      expect(i.score).toBeDefined();
      expect(i.wdl!.win + i.wdl!.draw + i.wdl!.loss).toBe(1000);
    }
  });

  it("reports bestmove (none) for a checkmated side", () => {
    const last = msgs.filter((m) => m.type === "bestmove").at(-1);
    expect(last).toEqual({ type: "bestmove", move: null });
  });
});

describe("score helpers", () => {
  it("converts to White's point of view", () => {
    expect(scoreToWhite({ kind: "cp", value: 35 }, "b")).toEqual({ kind: "cp", value: -35 });
    expect(scoreToWhite({ kind: "mate", value: -2 }, "b")).toEqual({ kind: "mate", value: 2 });
    expect(scoreToWhite({ kind: "cp", value: 10, bound: "lower" }, "b")).toEqual({ kind: "cp", value: -10, bound: "upper" });
    expect(scoreToWhite({ kind: "cp", value: 35 }, "w")).toEqual({ kind: "cp", value: 35 });
    expect(wdlToWhite({ win: 100, draw: 800, loss: 100 + 0 }, "b")).toEqual({ win: 100, draw: 800, loss: 100 });
    expect(wdlToWhite({ win: 300, draw: 600, loss: 100 }, "b")).toEqual({ win: 100, draw: 600, loss: 300 });
  });

  it("formats scores", () => {
    expect(formatScore({ kind: "cp", value: 35 })).toBe("+0.35");
    expect(formatScore({ kind: "cp", value: -120 })).toBe("−1.20");
    expect(formatScore({ kind: "cp", value: 0 })).toBe("0.00");
    expect(formatScore({ kind: "mate", value: 3 })).toBe("#3");
    expect(formatScore({ kind: "mate", value: -2 })).toBe("#-2");
    expect(formatScore({ kind: "cp", value: 50, bound: "lower" })).toBe("≥+0.50");
  });

  it("orders mates above centipawns", () => {
    const sorted = [
      { kind: "cp" as const, value: 500 },
      { kind: "mate" as const, value: -1 },
      { kind: "mate" as const, value: 2 },
      { kind: "mate" as const, value: 5 },
      { kind: "cp" as const, value: -300 },
    ].sort(compareWhiteScores);
    expect(sorted.map(formatScore)).toEqual(["#-1", "−3.00", "+5.00", "#5", "#2"]);
  });
});

describe("command safety", () => {
  it("rejects injected newlines and control characters", () => {
    expect(() => sanitizeUciCommand("go depth 10\nquit")).toThrow();
    expect(() => sanitizeUciCommand("go\u0000")).toThrow();
    expect(sanitizeUciCommand("  go depth 10 ")).toBe("go depth 10");
  });

  it("allowlists commands for privileged hosts", () => {
    expect(isAllowedUciCommand("position fen 8/8/8/8/8/8/8/K6k w - - 0 1")).toBe(true);
    expect(isAllowedUciCommand("setoption name MultiPV value 3")).toBe(true);
    expect(isAllowedUciCommand("setoption name EvalFile value /etc/passwd")).toBe(false);
    expect(isAllowedUciCommand("setoption name SyzygyPath value C:\\")).toBe(false);
    expect(isAllowedUciCommand("eval")).toBe(false);
    expect(isAllowedUciCommand("go\nquit")).toBe(false);
  });
});
