import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { beforeEach, describe, expect, it } from "vitest";
import { splitPgnGames } from "../../core/src";
import { ChessMindDb, Oo1Driver, importFromChessCom, importFromLichess, type Oo1Db } from "../src";

async function memoryDb(): Promise<ChessMindDb> {
  const sqlite3 = await sqlite3InitModule();
  const raw = new sqlite3.oo1.DB(":memory:", "c") as unknown as Oo1Db;
  return ChessMindDb.open(new Oo1Driver(raw, "memory"));
}

const G1 = `[Event "Club"]
[Site "Home"]
[Date "2026.12.01"]
[White "Alice"]
[Black "Bob"]
[WhiteElo "1500"]
[Result "1-0"]
[ECO "C20"]

1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0`;
const G2 = `[Event "Blitz {not a comment}"]
[White "Bob"]
[Black "alice"]
[Result "0-1"]

1. d4 {a [bracket] in a comment} d5 2. c4 e6 0-1`;

describe("library database", () => {
  let db: ChessMindDb;
  beforeEach(async () => {
    db = await memoryDb();
  });

  it("splits multi-game PGN files", () => {
    const parts = splitPgnGames(`${G1}\n\n${G2}\n`);
    expect(parts).toHaveLength(2);
    expect(parts[1]).toContain("a [bracket] in a comment");
  });

  it("stores validated games with metadata, tags and search", async () => {
    const a = await db.addGame({ pgn: G1, source: "pgn", tags: ["Opening trap", "club"] });
    const b = await db.addGame({ pgn: G2, source: "lichess", sourceId: "lichess:x1", owner: "Alice" });
    expect(a).toMatchObject({ duplicate: false });
    expect(b).toMatchObject({ duplicate: false });
    expect(await db.addGame({ pgn: "1. e4 e5 2. Ke3 *", source: "pgn" })).toHaveProperty("error");
    const again = await db.addGame({ pgn: G2, source: "lichess", sourceId: "lichess:x1" });
    expect(again).toMatchObject({ duplicate: true });

    const all = await db.listGames();
    expect(all.total).toBe(2);
    const g1 = all.games.find((g) => g.white === "Alice")!;
    expect(g1).toMatchObject({ black: "Bob", whiteElo: 1500, result: "1-0", eco: "C20", plies: 7, tags: ["club", "opening trap"] });
    const g2 = all.games.find((g) => g.white === "Bob")!;
    expect(g2.myColor).toBe("b");
    expect(g2.owner).toBe("alice");

    expect((await db.listGames({ text: "ali" })).total).toBe(2);
    expect((await db.listGames({ result: "1-0" })).total).toBe(1);
    expect((await db.listGames({ tag: "club" })).games[0]!.white).toBe("Alice");
    expect((await db.listGames({ text: "%" })).total).toBe(0);
    expect(await db.allTags()).toEqual([{ tag: "club", count: 1 }, { tag: "opening trap", count: 1 }]);
    expect(await db.owners()).toEqual(["alice"]);

    const pgn = await db.exportPgn();
    expect(splitPgnGames(pgn)).toHaveLength(2);

    await db.deleteGame(g1.id);
    expect((await db.listGames()).total).toBe(1);
    expect(await db.allTags()).toEqual([]);
  });

  it("keeps the deeper cached engine result", async () => {
    await db.saveEvals([{ key: "k", depth: 20, data: { d: 20 } }]);
    await db.saveEvals([{ key: "k", depth: 10, data: { d: 10 } }]);
    expect(await db.loadEvals()).toEqual([{ d: 20 }]);
    await db.saveEvals([{ key: "k", depth: 22, data: { d: 22 } }]);
    expect(await db.loadEvals()).toEqual([{ d: 22 }]);
  });

  it("schedules puzzles with spaced repetition and stores reviews, repertoires and settings", async () => {
    expect(await db.addPuzzle({ fen: "f", solution: ["e2e4"], data: { theme: "x" } })).toBe(true);
    expect(await db.addPuzzle({ fen: "f", solution: ["e2e4"], data: {} })).toBe(false);
    const [p] = await db.duePuzzles();
    await db.recordPuzzleAttempt(p!.id, true);
    expect(await db.duePuzzles()).toHaveLength(0);
    const [after] = await db.allPuzzles();
    expect(after).toMatchObject({ attempts: 1, solved: 1, streak: 1 });

    const { id } = (await db.addGame({ pgn: G1, source: "pgn" })) as { id: number };
    await db.saveReview(id, { accuracy: 90 });
    expect(await db.getReview(id)).toEqual({ accuracy: 90 });
    const rid = await db.saveRepertoire({ name: "White 1.e4", color: "w", pgn: "1. e4 *" });
    expect((await db.listRepertoires())[0]).toMatchObject({ id: rid, color: "w" });
    await db.setKv("coach", { level: 2 });
    expect(await db.getKv("coach")).toEqual({ level: 2 });
    await db.wipe();
    expect((await db.listGames()).total).toBe(0);
  });
});

describe("game imports", () => {
  it("reads Lichess NDJSON and skips variants", async () => {
    const body = [
      JSON.stringify({ id: "aaaa1111", variant: "standard", pgn: G1 }),
      JSON.stringify({ id: "bbbb2222", variant: "chess960", pgn: G2 }),
      "",
    ].join("\n");
    let asked = "";
    const games = await importFromLichess("Alice_1", {
      max: 10,
      fetch: (async (url: string) => ((asked = url), new Response(body))) as unknown as typeof fetch,
    });
    expect(asked).toContain("https://lichess.org/api/games/user/Alice_1?max=10");
    expect(games).toEqual([{ pgn: G1, sourceId: "lichess:aaaa1111" }]);
    await expect(importFromLichess("bad name!", { max: 1 })).rejects.toThrow();
    await expect(
      importFromLichess("nobody", { max: 1, fetch: (async () => new Response("", { status: 404 })) as unknown as typeof fetch }),
    ).rejects.toThrow(/no user/);
  });

  it("walks Chess.com monthly archives newest first", async () => {
    const base = "https://api.chess.com/pub/player/alice/games/";
    const responses: Record<string, unknown> = {
      [`${base}archives`]: { archives: [`${base}2026/10`, `${base}2026/11`] },
      [`${base}2026/11`]: { games: [{ pgn: G1, uuid: "u1", rules: "chess", end_time: 2 }, { pgn: G2, uuid: "u2", rules: "chess960", end_time: 3 }] },
      [`${base}2026/10`]: { games: [{ pgn: G2, uuid: "u3", rules: "chess", end_time: 1 }] },
    };
    const games = await importFromChessCom("Alice", {
      max: 5,
      fetch: (async (url: string) => new Response(JSON.stringify(responses[url]))) as unknown as typeof fetch,
    });
    expect(games.map((g) => g.sourceId)).toEqual(["chesscom:u1", "chesscom:u3"]);
  });

  // Contract tests: response shapes and status codes as the live APIs returned them on 2026-12-17.
  const fx = (h: (url: string) => Response | Promise<Response>) => (async (url: string) => h(url)) as unknown as typeof fetch;

  it("explains failures in plain words", async () => {
    const offline = fx(() => Promise.reject(new TypeError("Failed to fetch")));
    await expect(importFromLichess("alice", { max: 1, fetch: offline })).rejects.toThrow(/Could not reach Lichess/);
    await expect(importFromChessCom("alice", { max: 1, fetch: offline })).rejects.toThrow(/Could not reach Chess.com/);
    await expect(importFromLichess("alice", { max: 1, fetch: fx(() => new Response("", { status: 429 })) })).rejects.toThrow(/rate limiting/);
    await expect(importFromLichess("alice", { max: 1, fetch: fx(() => new Response("", { status: 503 })) })).rejects.toThrow(/having trouble/);
    // Chess.com's real 404 body.
    const notFound = fx(() => new Response(JSON.stringify({ code: 0, message: 'User "zzqq" not found.' }), { status: 404 }));
    await expect(importFromChessCom("zzqq_nobody", { max: 1, fetch: notFound })).rejects.toThrow(/has no user "zzqq_nobody"/);
    await expect(importFromLichess("alice", { max: 1, fetch: fx(() => new Response("")) })).rejects.toThrow(/no public standard chess games/);
    await expect(importFromChessCom("alice", { max: 1, fetch: fx(() => new Response(JSON.stringify({ archives: [] }))) })).rejects.toThrow(/no public standard chess games/);
  });

  it("keeps Chess.com games already fetched when a later month fails", async () => {
    const base = "https://api.chess.com/pub/player/alice/games/";
    const games = await importFromChessCom("alice", {
      max: 5,
      fetch: fx((url) =>
        url.endsWith("archives")
          ? new Response(JSON.stringify({ archives: [`${base}2026/10`, `${base}2026/11`] }))
          : url.endsWith("2026/11")
            ? new Response(JSON.stringify({ games: [{ pgn: G1, uuid: "u1", rules: "chess", end_time: 2 }] }))
            : new Response("", { status: 500 }),
      ),
    });
    expect(games.map((g) => g.sourceId)).toEqual(["chesscom:u1"]);
  });
});
