import { exportPgnTree, importPgnTree, mainline, type GameTree } from "@chessmind/core";
import type { Row, SqlDriver, SqlValue } from "./driver";

export type GameSource = "manual" | "pgn" | "lichess" | "chesscom";

export interface GameRecordRow {
  id: number;
  pgn: string;
  white: string;
  black: string;
  whiteElo: number | null;
  blackElo: number | null;
  result: string;
  date: string;
  event: string;
  site: string;
  eco: string;
  opening: string;
  timeControl: string;
  source: GameSource;
  sourceId: string | null;
  /** The account the game was imported for ("my games"), lower case. */
  owner: string | null;
  /** The owner's colour in this game, if known. */
  myColor: "w" | "b" | null;
  plies: number;
  createdAt: string;
  updatedAt: string;
  tags: string[];
}

export interface GameFilter {
  text?: string;
  result?: string;
  tag?: string;
  source?: GameSource;
  owner?: string;
  limit?: number;
  offset?: number;
}

export interface AddGameInput {
  pgn: string;
  source: GameSource;
  sourceId?: string;
  owner?: string;
  tags?: string[];
}

const SCHEMA_VERSION = 1;

const MIGRATIONS: Record<number, string[]> = {
  1: [
    `CREATE TABLE games (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      pgn TEXT NOT NULL,
      white TEXT NOT NULL DEFAULT '', black TEXT NOT NULL DEFAULT '',
      white_elo INTEGER, black_elo INTEGER,
      result TEXT NOT NULL DEFAULT '*', date TEXT NOT NULL DEFAULT '', event TEXT NOT NULL DEFAULT '',
      site TEXT NOT NULL DEFAULT '', eco TEXT NOT NULL DEFAULT '', opening TEXT NOT NULL DEFAULT '',
      time_control TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL, source_id TEXT UNIQUE, owner TEXT, my_color TEXT,
      plies INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX games_players ON games (white, black)`,
    `CREATE INDEX games_owner ON games (owner)`,
    `CREATE TABLE tags (game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE, tag TEXT NOT NULL, PRIMARY KEY (game_id, tag))`,
    `CREATE TABLE evals (key TEXT PRIMARY KEY, depth INTEGER NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE TABLE reviews (game_id INTEGER PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE, data TEXT NOT NULL, created_at TEXT NOT NULL)`,
    `CREATE TABLE puzzles (
      id INTEGER PRIMARY KEY AUTOINCREMENT, fen TEXT NOT NULL, solution TEXT NOT NULL, data TEXT NOT NULL,
      game_id INTEGER REFERENCES games(id) ON DELETE SET NULL, ply INTEGER,
      attempts INTEGER NOT NULL DEFAULT 0, solved INTEGER NOT NULL DEFAULT 0, streak INTEGER NOT NULL DEFAULT 0,
      due TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE (fen, solution)
    )`,
    `CREATE TABLE repertoire (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, color TEXT NOT NULL, pgn TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  ],
};

const now = () => new Date().toISOString();
const str = (v: SqlValue | undefined) => (v == null ? "" : String(v));
const num = (v: SqlValue | undefined) => (v == null || v === "" ? null : Number(v));

function toGame(r: Row, tags: string[]): GameRecordRow {
  return {
    id: Number(r.id),
    pgn: str(r.pgn),
    white: str(r.white),
    black: str(r.black),
    whiteElo: num(r.white_elo),
    blackElo: num(r.black_elo),
    result: str(r.result),
    date: str(r.date),
    event: str(r.event),
    site: str(r.site),
    eco: str(r.eco),
    opening: str(r.opening),
    timeControl: str(r.time_control),
    source: str(r.source) as GameSource,
    sourceId: r.source_id == null ? null : String(r.source_id),
    owner: r.owner == null ? null : String(r.owner),
    myColor: r.my_color === "w" || r.my_color === "b" ? r.my_color : null,
    plies: Number(r.plies ?? 0),
    createdAt: str(r.created_at),
    updatedAt: str(r.updated_at),
    tags,
  };
}

/** Header values extracted from a validated PGN. */
export function gameMeta(tree: GameTree, owner?: string) {
  const h = tree.headers;
  const o = owner?.toLowerCase();
  const myColor = o ? (h.White?.toLowerCase() === o ? "w" : h.Black?.toLowerCase() === o ? "b" : null) : null;
  const elo = (v?: string) => (v && /^\d+$/.test(v) ? Number(v) : null);
  return {
    white: h.White ?? "",
    black: h.Black ?? "",
    whiteElo: elo(h.WhiteElo),
    blackElo: elo(h.BlackElo),
    result: h.Result ?? "*",
    date: h.UTCDate ?? h.Date ?? "",
    event: h.Event ?? "",
    site: h.Site ?? "",
    eco: h.ECO ?? "",
    opening: h.Opening ?? "",
    timeControl: h.TimeControl ?? "",
    myColor,
    plies: mainline(tree).length,
  };
}

/**
 * The local library: games, tags, cached engine results, reviews, puzzles,
 * repertoires and small settings, all in one SQLite database on this device.
 */
export class ChessMindDb {
  private constructor(readonly driver: SqlDriver) {}

  static async open(driver: SqlDriver): Promise<ChessMindDb> {
    const db = new ChessMindDb(driver);
    await db.migrate();
    return db;
  }

  get storage(): string {
    return this.driver.storage;
  }

  private async migrate() {
    await this.driver.query("PRAGMA foreign_keys = ON");
    const [row] = await this.driver.query("PRAGMA user_version");
    let v = Number(row?.user_version ?? 0);
    while (v < SCHEMA_VERSION) {
      v++;
      await this.driver.transaction([...MIGRATIONS[v]!.map((sql) => ({ sql })), { sql: `PRAGMA user_version = ${v}` }]);
    }
  }

  // -------------------------------------------------------------- games

  /**
   * Validates and stores a game. Returns its id, or the existing id when a game
   * with the same source id was imported before (no duplicates).
   */
  async addGame(input: AddGameInput): Promise<{ id: number; duplicate: boolean } | { error: string }> {
    const parsed = importPgnTree(input.pgn);
    if (!parsed.ok) return { error: parsed.error };
    if (input.sourceId) {
      const [dup] = await this.driver.query("SELECT id FROM games WHERE source_id = ?", [input.sourceId]);
      if (dup) return { id: Number(dup.id), duplicate: true };
    }
    const m = gameMeta(parsed.tree, input.owner);
    const t = now();
    const pgn = exportPgnTree(parsed.tree);
    await this.driver.query(
      `INSERT INTO games (pgn, white, black, white_elo, black_elo, result, date, event, site, eco, opening, time_control,
        source, source_id, owner, my_color, plies, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [pgn, m.white, m.black, m.whiteElo, m.blackElo, m.result, m.date, m.event, m.site, m.eco, m.opening, m.timeControl,
        input.source, input.sourceId ?? null, input.owner?.toLowerCase() ?? null, m.myColor, m.plies, t, t],
    );
    const [idRow] = await this.driver.query("SELECT last_insert_rowid() AS id");
    const id = Number(idRow!.id);
    if (input.tags?.length) await this.setTags(id, input.tags);
    return { id, duplicate: false };
  }

  /** Replaces a game's PGN (e.g. after annotating it), keeping its id, source and tags. */
  async updateGamePgn(id: number, pgnText: string): Promise<{ ok: true } | { error: string }> {
    const parsed = importPgnTree(pgnText);
    if (!parsed.ok) return { error: parsed.error };
    const [g] = await this.driver.query("SELECT owner FROM games WHERE id = ?", [id]);
    if (!g) return { error: "Game not found" };
    const m = gameMeta(parsed.tree, g.owner == null ? undefined : String(g.owner));
    await this.driver.query(
      `UPDATE games SET pgn = ?, white = ?, black = ?, white_elo = ?, black_elo = ?, result = ?, date = ?, event = ?, site = ?,
        eco = ?, opening = ?, time_control = ?, my_color = ?, plies = ?, updated_at = ? WHERE id = ?`,
      [exportPgnTree(parsed.tree), m.white, m.black, m.whiteElo, m.blackElo, m.result, m.date, m.event, m.site, m.eco, m.opening,
        m.timeControl, m.myColor, m.plies, now(), id],
    );
    return { ok: true };
  }

  async getGame(id: number): Promise<GameRecordRow | null> {
    const [r] = await this.driver.query("SELECT * FROM games WHERE id = ?", [id]);
    if (!r) return null;
    return toGame(r, await this.tagsOf(id));
  }

  async listGames(f: GameFilter = {}): Promise<{ games: GameRecordRow[]; total: number }> {
    const where: string[] = [];
    const bind: SqlValue[] = [];
    if (f.text?.trim()) {
      const like = `%${f.text.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
      where.push(`(white LIKE ? ESCAPE '\\' OR black LIKE ? ESCAPE '\\' OR event LIKE ? ESCAPE '\\' OR opening LIKE ? ESCAPE '\\' OR eco LIKE ? ESCAPE '\\')`);
      bind.push(like, like, like, like, like);
    }
    if (f.result) {
      where.push("result = ?");
      bind.push(f.result);
    }
    if (f.source) {
      where.push("source = ?");
      bind.push(f.source);
    }
    if (f.owner) {
      where.push("owner = ?");
      bind.push(f.owner.toLowerCase());
    }
    if (f.tag) {
      where.push("id IN (SELECT game_id FROM tags WHERE tag = ?)");
      bind.push(f.tag);
    }
    const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const [c] = await this.driver.query(`SELECT COUNT(*) AS n FROM games ${w}`, bind);
    const rows = await this.driver.query(
      `SELECT * FROM games ${w} ORDER BY date DESC, id DESC LIMIT ? OFFSET ?`,
      [...bind, f.limit ?? 50, f.offset ?? 0],
    );
    const games: GameRecordRow[] = [];
    for (const r of rows) games.push(toGame(r, await this.tagsOf(Number(r.id))));
    return { games, total: Number(c?.n ?? 0) };
  }

  async deleteGame(id: number): Promise<void> {
    await this.driver.query("DELETE FROM games WHERE id = ?", [id]);
  }

  private async tagsOf(id: number): Promise<string[]> {
    return (await this.driver.query("SELECT tag FROM tags WHERE game_id = ? ORDER BY tag", [id])).map((r) => String(r.tag));
  }

  async setTags(id: number, tags: string[]): Promise<void> {
    const clean = [...new Set(tags.map((t) => t.trim().toLowerCase()).filter((t) => t && t.length <= 40))];
    await this.driver.transaction([
      { sql: "DELETE FROM tags WHERE game_id = ?", bind: [id] },
      ...clean.map((t) => ({ sql: "INSERT INTO tags (game_id, tag) VALUES (?, ?)", bind: [id, t] })),
    ]);
  }

  async allTags(): Promise<{ tag: string; count: number }[]> {
    return (await this.driver.query("SELECT tag, COUNT(*) AS n FROM tags GROUP BY tag ORDER BY tag")).map((r) => ({ tag: String(r.tag), count: Number(r.n) }));
  }

  async owners(): Promise<string[]> {
    return (await this.driver.query("SELECT DISTINCT owner FROM games WHERE owner IS NOT NULL ORDER BY owner")).map((r) => String(r.owner));
  }

  /** All matching games as one PGN file. */
  async exportPgn(f: GameFilter = {}): Promise<string> {
    const { games } = await this.listGames({ ...f, limit: 100_000, offset: 0 });
    return games.map((g) => g.pgn.trim()).join("\n\n") + (games.length ? "\n" : "");
  }

  // -------------------------------------------------------------- engine results cache

  async saveEvals(items: { key: string; depth: number; data: unknown }[]): Promise<void> {
    if (!items.length) return;
    const t = now();
    await this.driver.transaction(
      items.map((i) => ({
        // Keep the deeper result; equal depth replaces.
        sql: `INSERT INTO evals (key, depth, data, updated_at) VALUES (?, ?, ?, ?)
              ON CONFLICT(key) DO UPDATE SET depth = excluded.depth, data = excluded.data, updated_at = excluded.updated_at
              WHERE excluded.depth >= evals.depth`,
        bind: [i.key, i.depth, JSON.stringify(i.data), t],
      })),
    );
  }

  async loadEvals(limit = 20_000): Promise<unknown[]> {
    return (await this.driver.query("SELECT data FROM evals ORDER BY updated_at DESC LIMIT ?", [limit])).map((r) => JSON.parse(String(r.data)));
  }

  // -------------------------------------------------------------- reviews

  async saveReview(gameId: number, data: unknown): Promise<void> {
    await this.driver.query(
      "INSERT INTO reviews (game_id, data, created_at) VALUES (?, ?, ?) ON CONFLICT(game_id) DO UPDATE SET data = excluded.data, created_at = excluded.created_at",
      [gameId, JSON.stringify(data), now()],
    );
  }

  async getReview<T>(gameId: number): Promise<T | null> {
    const [r] = await this.driver.query("SELECT data FROM reviews WHERE game_id = ?", [gameId]);
    return r ? (JSON.parse(String(r.data)) as T) : null;
  }

  async allReviews<T>(): Promise<{ gameId: number; createdAt: string; data: T }[]> {
    return (await this.driver.query("SELECT game_id, data, created_at FROM reviews ORDER BY created_at")).map((r) => ({
      gameId: Number(r.game_id),
      createdAt: String(r.created_at),
      data: JSON.parse(String(r.data)) as T,
    }));
  }

  // -------------------------------------------------------------- puzzles

  async addPuzzle(p: { fen: string; solution: string[]; data: unknown; gameId?: number; ply?: number }): Promise<boolean> {
    const before = await this.driver.query("SELECT id FROM puzzles WHERE fen = ? AND solution = ?", [p.fen, p.solution.join(" ")]);
    if (before.length) return false;
    await this.driver.query(
      "INSERT INTO puzzles (fen, solution, data, game_id, ply, due, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [p.fen, p.solution.join(" "), JSON.stringify(p.data), p.gameId ?? null, p.ply ?? null, now(), now()],
    );
    return true;
  }

  async duePuzzles(limit = 20): Promise<PuzzleRow[]> {
    return (await this.driver.query("SELECT * FROM puzzles WHERE due <= ? ORDER BY due LIMIT ?", [now(), limit])).map(toPuzzle);
  }

  async allPuzzles(): Promise<PuzzleRow[]> {
    return (await this.driver.query("SELECT * FROM puzzles ORDER BY created_at DESC")).map(toPuzzle);
  }

  /**
   * Records an attempt. Spaced repetition: a solved puzzle comes back after
   * 1, 3, 7, 14, 30 days as the streak grows; a failed one comes back tomorrow.
   */
  async recordPuzzleAttempt(id: number, solved: boolean): Promise<void> {
    const [r] = await this.driver.query("SELECT streak FROM puzzles WHERE id = ?", [id]);
    if (!r) return;
    const streak = solved ? Number(r.streak) + 1 : 0;
    const days = solved ? ([1, 3, 7, 14, 30][Math.min(streak - 1, 4)] ?? 30) : 1;
    const due = new Date(Date.now() + days * 86_400_000).toISOString();
    await this.driver.query(
      "UPDATE puzzles SET attempts = attempts + 1, solved = solved + ?, streak = ?, due = ? WHERE id = ?",
      [solved ? 1 : 0, streak, due, id],
    );
  }

  async deletePuzzle(id: number): Promise<void> {
    await this.driver.query("DELETE FROM puzzles WHERE id = ?", [id]);
  }

  // -------------------------------------------------------------- repertoire

  async listRepertoires(): Promise<RepertoireRow[]> {
    return (await this.driver.query("SELECT * FROM repertoire ORDER BY name")).map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      color: r.color === "b" ? "b" : "w",
      pgn: String(r.pgn),
      updatedAt: String(r.updated_at),
    }));
  }

  async saveRepertoire(r: { id?: number; name: string; color: "w" | "b"; pgn: string }): Promise<number> {
    if (r.id) {
      await this.driver.query("UPDATE repertoire SET name = ?, color = ?, pgn = ?, updated_at = ? WHERE id = ?", [r.name, r.color, r.pgn, now(), r.id]);
      return r.id;
    }
    await this.driver.query("INSERT INTO repertoire (name, color, pgn, updated_at) VALUES (?, ?, ?, ?)", [r.name, r.color, r.pgn, now()]);
    const [idRow] = await this.driver.query("SELECT last_insert_rowid() AS id");
    return Number(idRow!.id);
  }

  async deleteRepertoire(id: number): Promise<void> {
    await this.driver.query("DELETE FROM repertoire WHERE id = ?", [id]);
  }

  // -------------------------------------------------------------- small values

  async getKv<T>(key: string): Promise<T | null> {
    const [r] = await this.driver.query("SELECT value FROM kv WHERE key = ?", [key]);
    return r ? (JSON.parse(String(r.value)) as T) : null;
  }

  async setKv(key: string, value: unknown): Promise<void> {
    await this.driver.query("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [key, JSON.stringify(value)]);
  }

  /** Deletes everything (used by "Delete all my data"). */
  async wipe(): Promise<void> {
    await this.driver.transaction(["tags", "reviews", "puzzles", "games", "evals", "repertoire", "kv"].map((t) => ({ sql: `DELETE FROM ${t}` })));
  }
}

export interface PuzzleRow {
  id: number;
  fen: string;
  solution: string[];
  data: Record<string, unknown>;
  gameId: number | null;
  ply: number | null;
  attempts: number;
  solved: number;
  streak: number;
  due: string;
}

function toPuzzle(r: Row): PuzzleRow {
  return {
    id: Number(r.id),
    fen: String(r.fen),
    solution: String(r.solution).split(" "),
    data: JSON.parse(String(r.data)) as Record<string, unknown>,
    gameId: r.game_id == null ? null : Number(r.game_id),
    ply: r.ply == null ? null : Number(r.ply),
    attempts: Number(r.attempts),
    solved: Number(r.solved),
    streak: Number(r.streak),
    due: String(r.due),
  };
}

export interface RepertoireRow {
  id: number;
  name: string;
  color: "w" | "b";
  pgn: string;
  updatedAt: string;
}
