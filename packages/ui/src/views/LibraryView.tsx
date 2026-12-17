import { useCallback, useEffect, useRef, useState } from "react";
import { importPgnTree, mainline, splitPgnGames } from "@chessmind/core";
import {
  importFromChessCom,
  importFromLichess,
  validUsername,
  type GameFilter,
  type GameRecordRow,
  type GameSource,
} from "@chessmind/storage";
import { useWorkbench } from "../workbench";

const PAGE = 50;
export const ACCOUNTS_KEY = "accounts";

export interface Accounts {
  lichess?: string;
  chesscom?: string;
}

/** The local game library: import, search, tag, open, export. */
export function LibraryView() {
  const wb = useWorkbench();
  const db = wb.db;
  const [filter, setFilter] = useState<GameFilter>({});
  const [page, setPage] = useState(0);
  const [games, setGames] = useState<GameRecordRow[]>([]);
  const [total, setTotal] = useState(0);
  const [tags, setTags] = useState<{ tag: string; count: number }[]>([]);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [paste, setPaste] = useState("");
  const [accounts, setAccounts] = useState<Accounts>({});
  const [site, setSite] = useState<"lichess" | "chesscom">("lichess");
  const [username, setUsername] = useState("");
  const [count, setCount] = useState(50);
  const [editingTags, setEditingTags] = useState<{ id: number; text: string } | null>(null);
  const abort = useRef<AbortController | null>(null);

  const reload = useCallback(async () => {
    if (!db) return;
    const r = await db.listGames({ ...filter, limit: PAGE, offset: page * PAGE });
    setGames(r.games);
    setTotal(r.total);
    setTags(await db.allTags());
  }, [db, filter, page]);

  useEffect(() => {
    void reload();
  }, [reload, wb.libraryVersion]);

  useEffect(() => {
    if (!db) return;
    void db.getKv<Accounts>(ACCOUNTS_KEY).then((a) => {
      if (!a) return;
      setAccounts(a);
      setUsername(a.lichess ?? a.chesscom ?? "");
      if (!a.lichess && a.chesscom) setSite("chesscom");
    });
  }, [db]);

  const addMany = async (pgns: { pgn: string; sourceId?: string }[], source: GameSource, owner?: string) => {
    if (!db) return;
    let added = 0;
    let dup = 0;
    const errors: string[] = [];
    for (const [i, g] of pgns.entries()) {
      const r = await db.addGame({ pgn: g.pgn, source, ...(g.sourceId ? { sourceId: g.sourceId } : {}), ...(owner ? { owner } : {}) });
      if ("error" in r) errors.push(`Game ${i + 1}: ${r.error}`);
      else if (r.duplicate) dup++;
      else added++;
      if (i % 10 === 0) setStatus(`Saving ${i + 1}/${pgns.length}…`);
    }
    setStatus(
      `Added ${added} game${added === 1 ? "" : "s"}${dup ? `, ${dup} already in the library` : ""}${errors.length ? `, ${errors.length} rejected (${errors.slice(0, 3).join("; ")}${errors.length > 3 ? "; …" : ""})` : ""}.`,
    );
    wb.libraryChanged();
  };

  const importText = async (text: string) => {
    const parts = splitPgnGames(text);
    if (!parts.length) {
      setStatus("No games found in that text.");
      return;
    }
    setBusy(true);
    try {
      await addMany(parts.map((pgn) => ({ pgn })), "pgn");
    } finally {
      setBusy(false);
    }
  };

  const importOnline = async () => {
    if (!db) return;
    const u = username.trim();
    if (!validUsername(u)) {
      setStatus("Enter a valid username.");
      return;
    }
    setBusy(true);
    abort.current = new AbortController();
    setStatus(`Asking ${site === "lichess" ? "Lichess" : "Chess.com"} for ${u}'s games…`);
    try {
      const opts = { max: count, signal: abort.current.signal, onProgress: (n: number) => setStatus(`Downloaded ${n} games…`) };
      const got = site === "lichess" ? await importFromLichess(u, opts) : await importFromChessCom(u, opts);
      await addMany(got, site, u);
      const next = { ...accounts, [site]: u };
      setAccounts(next);
      await db.setKv(ACCOUNTS_KEY, next);
    } catch (e) {
      setStatus(e instanceof Error && e.name === "AbortError" ? "Import stopped." : `Import failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
      abort.current = null;
    }
  };

  const open = (g: GameRecordRow) => {
    const r = importPgnTree(g.pgn);
    if (!r.ok) {
      setStatus(`Could not open game: ${r.error}`);
      return;
    }
    const main = mainline(r.tree);
    wb.openInAnalysis(r.tree, main.at(-1), g.id);
    wb.setMessage(`Opened ${g.white} – ${g.black} from the library.`);
  };

  const download = async () => {
    if (!db) return;
    const text = await db.exportPgn(filter);
    const url = URL.createObjectURL(new Blob([text], { type: "application/x-chess-pgn" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "chessmind-library.pgn";
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!db) {
    return (
      <div className="cm-view cm-narrow">
        <section className="cm-panel">
          <h2>Library</h2>
          <p>{wb.dbStatus}</p>
        </section>
      </div>
    );
  }

  const pages = Math.max(1, Math.ceil(total / PAGE));
  return (
    <div className="cm-view cm-wide">
      <section className="cm-panel">
        <h2>Add games</h2>
        <p className="cm-muted cm-small">{wb.dbStatus}. Every move of every game is checked for legality before it is saved.</p>
        <div className="cm-import-grid">
          <div>
            <h3 className="cm-h3">Your Lichess or Chess.com games</h3>
            <div className="cm-toolbar">
              <select value={site} onChange={(e) => setSite(e.target.value as "lichess" | "chesscom")} aria-label="Site">
                <option value="lichess">Lichess</option>
                <option value="chesscom">Chess.com</option>
              </select>
              <input type="text" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username" aria-label="Username" />
              <select value={count} onChange={(e) => setCount(Number(e.target.value))} aria-label="How many games">
                {[20, 50, 100, 200, 500].map((n) => (
                  <option key={n} value={n}>Last {n}</option>
                ))}
              </select>
              <button type="button" onClick={() => void importOnline()} disabled={busy}>Import</button>
              {busy && abort.current && <button type="button" onClick={() => abort.current?.abort()}>Stop</button>}
            </div>
            <p className="cm-muted cm-small">
              Uses each site&apos;s official public API for public games only; no password or token. Imported games are marked as that
              account&apos;s, which the review and training views use to find your moves.
            </p>
          </div>
          <div>
            <h3 className="cm-h3">PGN file or text</h3>
            <div className="cm-toolbar">
              <label className="cm-filebtn">
                Choose PGN file…
                <input
                  type="file"
                  accept=".pgn,application/x-chess-pgn,text/plain"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) await importText(await f.text());
                  }}
                />
              </label>
            </div>
            <textarea rows={3} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="…or paste one or more games" aria-label="Paste PGN" />
            <div className="cm-toolbar">
              <button type="button" onClick={() => void importText(paste).then(() => setPaste(""))} disabled={busy || !paste.trim()}>Add pasted games</button>
            </div>
          </div>
        </div>
        {status && <p className="cm-small" role="status">{status}</p>}
      </section>

      <section className="cm-panel">
        <div className="cm-panel-head">
          <h2>Games ({total})</h2>
          <input
            type="text"
            placeholder="Search players, event, opening"
            aria-label="Search games"
            value={filter.text ?? ""}
            onChange={(e) => {
              setPage(0);
              setFilter({ ...filter, text: e.target.value });
            }}
          />
          <select aria-label="Result" value={filter.result ?? ""} onChange={(e) => (setPage(0), setFilter({ ...filter, result: e.target.value || undefined }))}>
            <option value="">Any result</option>
            <option value="1-0">1-0</option>
            <option value="0-1">0-1</option>
            <option value="1/2-1/2">½-½</option>
          </select>
          <select aria-label="Tag" value={filter.tag ?? ""} onChange={(e) => (setPage(0), setFilter({ ...filter, tag: e.target.value || undefined }))}>
            <option value="">Any tag</option>
            {tags.map((t) => (
              <option key={t.tag} value={t.tag}>{t.tag} ({t.count})</option>
            ))}
          </select>
          <select aria-label="Source" value={filter.source ?? ""} onChange={(e) => (setPage(0), setFilter({ ...filter, source: (e.target.value || undefined) as GameSource | undefined }))}>
            <option value="">Any source</option>
            <option value="lichess">Lichess</option>
            <option value="chesscom">Chess.com</option>
            <option value="pgn">PGN</option>
            <option value="manual">Saved from analysis</option>
          </select>
          <button type="button" onClick={() => void download()} disabled={!total}>Export PGN</button>
        </div>
        {games.length === 0 ? (
          <p className="cm-muted">No games yet. Import your games above, or save one from the analysis board.</p>
        ) : (
          <div className="cm-table-wrap">
            <table className="cm-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>White</th>
                  <th>Black</th>
                  <th>Result</th>
                  <th>Opening</th>
                  <th>Moves</th>
                  <th>Tags</th>
                  <th><span className="cm-sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {games.map((g) => (
                  <tr key={g.id}>
                    <td>{g.date.replace(/\?\?/g, "").replace(/\.+$/, "") || "—"}</td>
                    <td className={g.myColor === "w" ? "cm-me" : ""}>{g.white || "?"}{g.whiteElo ? ` (${g.whiteElo})` : ""}</td>
                    <td className={g.myColor === "b" ? "cm-me" : ""}>{g.black || "?"}{g.blackElo ? ` (${g.blackElo})` : ""}</td>
                    <td>{g.result === "1/2-1/2" ? "½-½" : g.result}</td>
                    <td>{[g.eco, g.opening].filter(Boolean).join(" ") || "—"}</td>
                    <td>{Math.ceil(g.plies / 2)}</td>
                    <td>
                      {editingTags?.id === g.id ? (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            await db.setTags(g.id, editingTags.text.split(","));
                            setEditingTags(null);
                            wb.libraryChanged();
                          }}
                        >
                          <input type="text" autoFocus value={editingTags.text} onChange={(e) => setEditingTags({ id: g.id, text: e.target.value })} aria-label="Tags, comma separated" />
                        </form>
                      ) : (
                        <button type="button" className="cm-linkish" onClick={() => setEditingTags({ id: g.id, text: g.tags.join(", ") })}>
                          {g.tags.length ? g.tags.join(", ") : "add"}
                        </button>
                      )}
                    </td>
                    <td className="cm-actions">
                      <button type="button" onClick={() => open(g)}>Open</button>
                      <button type="button" onClick={() => (wb.setReviewGame(g.id), wb.setView("review"))}>Review</button>
                      <button
                        type="button"
                        aria-label={`Delete ${g.white} vs ${g.black}`}
                        onClick={async () => {
                          if (!window.confirm(`Delete ${g.white} – ${g.black} from the library?`)) return;
                          await db.deleteGame(g.id);
                          wb.libraryChanged();
                        }}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <div className="cm-toolbar">
            <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
            <span className="cm-muted cm-small">Page {page + 1} of {pages}</span>
            <button type="button" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        )}
      </section>
    </div>
  );
}
