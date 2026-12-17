import { describe, expect, it } from "vitest";
import { MockTransport, UciEngine, type AnalysisSnapshot } from "../src";

const START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const BLACK_TO_MOVE = "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1";

/** A tiny fake engine: answers the handshake and lets the test drive searches. */
function fakeEngine() {
  let searching = false;
  const t = new MockTransport((cmd, emit) => {
    if (cmd === "uci") {
      emit("id name FakeFish 1");
      emit("option name MultiPV type spin default 1 min 1 max 256");
      emit("option name UCI_ShowWDL type check default false");
      emit("uciok");
    } else if (cmd === "isready") emit("readyok");
    else if (cmd.startsWith("go")) searching = true;
    else if (cmd === "stop" && searching) {
      searching = false;
      emit("bestmove e2e4");
    }
  });
  return {
    t,
    finish(move = "e2e4") {
      searching = false;
      t.emit(`bestmove ${move}`);
    },
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("UciEngine", () => {
  it("performs the handshake and enables WDL when supported", async () => {
    const { t } = fakeEngine();
    const e = new UciEngine(t, { kind: "fake" });
    const id = await e.init();
    expect(id.name).toBe("FakeFish 1");
    expect(e.state).toBe("ready");
    expect(t.sent).toEqual(["uci", "setoption name UCI_ShowWDL value true", "isready"]);
    expect(e.options.get("MultiPV")?.max).toBe(256);
  });

  it("aggregates MultiPV lines into ordered snapshots with White-POV scores", async () => {
    const { t, finish } = fakeEngine();
    const e = new UciEngine(t, { kind: "fake" });
    const updates: AnalysisSnapshot[] = [];
    const h = e.analyze({ fen: BLACK_TO_MOVE, multiPv: 2, limits: { depth: 10 } }, (s) => updates.push(s));
    while (!t.sent.some((c) => c.startsWith("go"))) await tick();
    expect(t.sent).toContain("setoption name MultiPV value 2");
    expect(t.sent).toContain(`position fen ${BLACK_TO_MOVE}`);
    expect(t.sent.at(-1)).toBe("go depth 10");

    t.emit("info depth 10 seldepth 14 multipv 2 score cp -40 wdl 20 900 80 nodes 1000 nps 5000 time 200 pv e7e5 g1f3");
    t.emit("info depth 10 seldepth 12 multipv 1 score cp 25 wdl 60 900 40 nodes 1000 nps 5000 time 200 pv c7c5");
    finish("c7c5");
    const final = await h.done;

    expect(final.finished).toBe(true);
    expect(final.bestMove).toBe("c7c5");
    expect(final.lines.map((l) => l.multipv)).toEqual([1, 2]);
    expect(final.lines[0]!.score).toEqual({ kind: "cp", value: 25 });
    expect(final.lines[0]!.scoreWhite).toEqual({ kind: "cp", value: -25 });
    expect(final.lines[0]!.wdlWhite).toEqual({ win: 40, draw: 900, loss: 60 });
    expect(final.lines[1]!.pv).toEqual(["e7e5", "g1f3"]);
    expect(final.depth).toBe(10);
    expect(updates.length).toBe(3);
  });

  it("does not replace an exact score with a bound at the same depth", async () => {
    const { t, finish } = fakeEngine();
    const e = new UciEngine(t, { kind: "fake" });
    const h = e.analyze({ fen: START, limits: { depth: 5 } });
    while (!t.sent.some((c) => c.startsWith("go"))) await tick();
    t.emit("info depth 5 multipv 1 score cp 30 pv e2e4");
    t.emit("info depth 5 multipv 1 score cp 60 lowerbound pv d2d4");
    finish();
    const s = await h.done;
    expect(s.lines[0]!.score).toEqual({ kind: "cp", value: 30 });
  });

  it("sequences searches: stop → bestmove → new position (latest wins)", async () => {
    const { t, finish } = fakeEngine();
    const e = new UciEngine(t, { kind: "fake" });
    const first = e.analyze({ fen: START, limits: { infinite: true } });
    while (!t.sent.includes("go infinite")) await tick();
    t.emit("info depth 3 multipv 1 score cp 20 pv e2e4");

    const second = e.analyze({ fen: BLACK_TO_MOVE, limits: { depth: 4 } }, () => undefined);
    // The old search is stopped; stale lines after stop must not leak into the new search.
    const s1 = await first.done;
    expect(s1.lines[0]!.pv).toEqual(["e2e4"]);
    while (!t.sent.includes("go depth 4")) await tick();
    const stopIdx = t.sent.indexOf("stop");
    const posIdx = t.sent.indexOf(`position fen ${BLACK_TO_MOVE}`);
    expect(stopIdx).toBeGreaterThan(-1);
    expect(posIdx).toBeGreaterThan(stopIdx);
    t.emit("info depth 4 multipv 1 score cp -10 pv c7c5");
    finish("c7c5");
    const s2 = await second.done;
    expect(s2.fen).toBe(BLACK_TO_MOVE);
    expect(s2.lines.map((l) => l.pv[0])).toEqual(["c7c5"]);
  });

  it("cancels a queued search that never started", async () => {
    const { t, finish } = fakeEngine();
    const e = new UciEngine(t, { kind: "fake" });
    const a = e.analyze({ fen: START, limits: { infinite: true } });
    const b = e.analyze({ fen: START, limits: { depth: 2 } });
    const c = e.analyze({ fen: BLACK_TO_MOVE, limits: { depth: 3 } });
    await a.done;
    const sb = await b.done;
    expect(sb.lines).toEqual([]);
    while (!t.sent.includes("go depth 3")) await tick();
    expect(t.sent.filter((x) => x.startsWith("go"))).not.toContain("go depth 2");
    finish();
    await c.done;
  });

  it("reports checkmate as mate 0 with no best move", async () => {
    const { t } = fakeEngine();
    const e = new UciEngine(t, { kind: "fake" });
    const h = e.analyze({ fen: START, limits: { depth: 5 } });
    while (!t.sent.some((c) => c.startsWith("go"))) await tick();
    t.emit("info depth 0 score mate 0");
    t.emit("bestmove (none)");
    const s = await h.done;
    expect(s.bestMove).toBeNull();
    expect(s.lines[0]!.score).toEqual({ kind: "mate", value: 0 });
  });

  it("sends game history so the engine can see repetitions, but reports the analysed FEN", async () => {
    const { t, finish } = fakeEngine();
    const e = new UciEngine(t, { kind: "fake" });
    const h = e.analyze({ fen: BLACK_TO_MOVE, history: { startFen: START, moves: ["e2e4"] }, limits: { depth: 3 } });
    while (!t.sent.some((c) => c.startsWith("go"))) await tick();
    expect(t.sent).toContain(`position fen ${START} moves e2e4`);
    t.emit("info depth 3 multipv 1 score cp 30 pv c7c5");
    finish("c7c5");
    const s = await h.done;
    expect(s.fen).toBe(BLACK_TO_MOVE);
    expect(s.lines[0]!.scoreWhite).toEqual({ kind: "cp", value: -30 });
  });

  it("times out if the engine never answers", async () => {
    const t = new MockTransport(() => undefined);
    const e = new UciEngine(t, { kind: "dead", handshakeTimeoutMs: 50 });
    await expect(e.init()).rejects.toThrow(/uciok/);
  });

  it("rejects unsupported options", async () => {
    const { t } = fakeEngine();
    const e = new UciEngine(t, { kind: "fake" });
    await expect(e.setOption("Threads", 4)).rejects.toThrow(/does not support/);
  });
});
