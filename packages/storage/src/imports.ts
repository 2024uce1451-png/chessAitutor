/**
 * Imports a player's own public games through the sites' official public APIs:
 *  - Lichess: GET https://lichess.org/api/games/user/{username} (documented
 *    public API, no token needed for public games, CORS enabled).
 *  - Chess.com: Published-Data API, https://api.chess.com/pub/player/{username}/games/archives
 *    and the monthly archives it lists (read-only public data, CORS enabled).
 * Requests go one at a time, as both APIs ask. Only standard chess is imported.
 */

export interface ImportedGame {
  pgn: string;
  /** Stable id for de-duplication, e.g. "lichess:abcd1234". */
  sourceId: string;
}

export interface ImportOptions {
  max: number;
  fetch?: typeof fetch;
  signal?: AbortSignal;
  onProgress?: (n: number) => void;
}

const USERNAME = /^[A-Za-z0-9][A-Za-z0-9_-]{1,29}$/;

export function validUsername(u: string): boolean {
  return USERNAME.test(u.trim());
}

export async function importFromLichess(username: string, o: ImportOptions): Promise<ImportedGame[]> {
  const u = username.trim();
  if (!validUsername(u)) throw new Error("That doesn't look like a Lichess username");
  const f = o.fetch ?? fetch;
  const max = Math.max(1, Math.min(500, Math.floor(o.max)));
  const url = `https://lichess.org/api/games/user/${encodeURIComponent(u)}?max=${max}&pgnInJson=true&moves=true&tags=true&clocks=false&evals=false&opening=true&perfType=ultraBullet,bullet,blitz,rapid,classical,correspondence`;
  const res = await f(url, { headers: { Accept: "application/x-ndjson" }, signal: o.signal });
  if (res.status === 404) throw new Error(`Lichess has no user "${u}"`);
  if (res.status === 429) throw new Error("Lichess is rate limiting requests. Wait a minute and try again.");
  if (!res.ok) throw new Error(`Lichess answered ${res.status}`);
  const text = await res.text();
  const out: ImportedGame[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let g: { id?: string; variant?: string; pgn?: string };
    try {
      g = JSON.parse(line) as typeof g;
    } catch {
      continue;
    }
    if (!g.id || !g.pgn || (g.variant && g.variant !== "standard")) continue;
    out.push({ pgn: g.pgn, sourceId: `lichess:${g.id}` });
    o.onProgress?.(out.length);
  }
  return out;
}

export async function importFromChessCom(username: string, o: ImportOptions): Promise<ImportedGame[]> {
  const u = username.trim().toLowerCase();
  if (!validUsername(u)) throw new Error("That doesn't look like a Chess.com username");
  const f = o.fetch ?? fetch;
  const max = Math.max(1, Math.min(500, Math.floor(o.max)));
  const res = await f(`https://api.chess.com/pub/player/${encodeURIComponent(u)}/games/archives`, { signal: o.signal });
  if (res.status === 404) throw new Error(`Chess.com has no user "${u}"`);
  if (res.status === 429) throw new Error("Chess.com is rate limiting requests. Wait a minute and try again.");
  if (!res.ok) throw new Error(`Chess.com answered ${res.status}`);
  const { archives = [] } = (await res.json()) as { archives?: string[] };
  const out: ImportedGame[] = [];
  // Newest month first, until we have enough games.
  for (const archive of [...archives].reverse()) {
    if (out.length >= max) break;
    if (!archive.startsWith("https://api.chess.com/pub/player/")) continue;
    const r = await f(archive, { signal: o.signal });
    if (!r.ok) throw new Error(`Chess.com answered ${r.status} for ${archive}`);
    const { games = [] } = (await r.json()) as { games?: { pgn?: string; uuid?: string; url?: string; rules?: string; end_time?: number }[] };
    const sorted = [...games].sort((a, b) => (b.end_time ?? 0) - (a.end_time ?? 0));
    for (const g of sorted) {
      if (out.length >= max) break;
      if (!g.pgn || (g.rules && g.rules !== "chess")) continue;
      out.push({ pgn: g.pgn, sourceId: `chesscom:${g.uuid ?? g.url ?? out.length}` });
      o.onProgress?.(out.length);
    }
  }
  return out;
}
