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
import { useT, useWorkbench } from "../workbench";

const PAGE = 50;
export const ACCOUNTS_KEY = "accounts";

export interface Accounts {
  lichess?: string;
  chesscom?: string;
}

/** The local game library: import, search, tag, open, export. */
export function LibraryView() {
  const wb = useWorkbench();
  const t = useT();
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
      if ("error" in r) errors.push(t("Game {n}: {error}", { n: i + 1, error: r.error }));
      else if (r.duplicate) dup++;
      else added++;
      if (i % 10 === 0) setStatus(t("Saving {done}/{total}…", { done: i + 1, total: pgns.length }));
    }
    const parts = [t.n(added, "Added {n} game.", "Added {n} games.")];
    if (dup) parts.push(t("{n} already in the library.", { n: dup }));
    if (errors.length) parts.push(t("{n} rejected ({errors}).", { n: errors.length, errors: `${errors.slice(0, 3).join("; ")}${errors.length > 3 ? "; …" : ""}` }));
    setStatus(parts.join(" "));
    wb.libraryChanged();
  };

  const importText = async (text: string) => {
    const parts = splitPgnGames(text);
    if (!parts.length) {
      setStatus(t("No games found in that text."));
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
      setStatus(t("Enter a valid username."));
      return;
    }
    setBusy(true);
    abort.current = new AbortController();
    setStatus(t("Asking {site} for the games of {user}…", { site: site === "lichess" ? "Lichess" : "Chess.com", user: u }));
    try {
      const opts = { max: count, signal: abort.current.signal, onProgress: (n: number) => setStatus(t("Downloaded {n} games…", { n })) };
      const got = site === "lichess" ? await importFromLichess(u, opts) : await importFromChessCom(u, opts);
      await addMany(got, site, u);
      const next = { ...accounts, [site]: u };
      setAccounts(next);
      await db.setKv(ACCOUNTS_KEY, next);
    } catch (e) {
      setStatus(e instanceof Error && e.name === "AbortError" ? t("Import stopped.") : t("Import failed: {error}", { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
      abort.current = null;
    }
  };

  const open = (g: GameRecordRow) => {
    const r = importPgnTree(g.pgn);
    if (!r.ok) {
      setStatus(t("Could not open game: {error}", { error: r.error }));
      return;
    }
    const main = mainline(r.tree);
    wb.openInAnalysis(r.tree, main.at(-1), g.id);
    wb.setMessage(t("Opened {white} – {black} from the library.", { white: g.white, black: g.black }));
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
          <h2>{t("Library")}</h2>
          <p>{wb.dbStatus}</p>
        </section>
      </div>
    );
  }

  const pages = Math.max(1, Math.ceil(total / PAGE));
  return (
    <div className="cm-view cm-wide">
      <section className="cm-panel">
        <h2>{t("Add games")}</h2>
        <p className="cm-muted cm-small">{wb.dbStatus}. {t("Every move of every game is checked for legality before it is saved.")}</p>
        <div className="cm-import-grid">
          <div>
            <h3 className="cm-h3">{t("Your Lichess or Chess.com games")}</h3>
            <div className="cm-toolbar">
              <select value={site} onChange={(e) => setSite(e.target.value as "lichess" | "chesscom")} aria-label={t("Site")}>
                <option value="lichess">Lichess</option>
                <option value="chesscom">Chess.com</option>
              </select>
              <input type="text" value={username} onChange={(e) => setUsername(e.target.value)} placeholder={t("Username")} aria-label={t("Username")} />
              <select value={count} onChange={(e) => setCount(Number(e.target.value))} aria-label={t("How many games")}>
                {[20, 50, 100, 200, 500].map((n) => (
                  <option key={n} value={n}>{t("Last {n}", { n })}</option>
                ))}
              </select>
              <button type="button" onClick={() => void importOnline()} disabled={busy}>{t("Import")}</button>
              {busy && abort.current && <button type="button" onClick={() => abort.current?.abort()}>{t("Stop")}</button>}
            </div>
            <p className="cm-muted cm-small">
              {t("Uses each site's official public API for public games only; no password or token. Imported games are marked as that account's, which the review and training views use to find your moves.")}
            </p>
          </div>
          <div>
            <h3 className="cm-h3">{t("PGN file or text")}</h3>
            <div className="cm-toolbar">
              <label className="cm-filebtn">
                {t("Choose PGN file…")}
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
            <textarea rows={3} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={t("…or paste one or more games")} aria-label={t("Paste PGN")} />
            <div className="cm-toolbar">
              <button type="button" onClick={() => void importText(paste).then(() => setPaste(""))} disabled={busy || !paste.trim()}>{t("Add pasted games")}</button>
            </div>
          </div>
        </div>
        {status && <p className="cm-small" role="status">{status}</p>}
      </section>

      <section className="cm-panel">
        <div className="cm-panel-head">
          <h2>{t("Games ({n})", { n: total })}</h2>
          <input
            type="text"
            placeholder={t("Search players, event, opening")}
            aria-label={t("Search games")}
            value={filter.text ?? ""}
            onChange={(e) => {
              setPage(0);
              setFilter({ ...filter, text: e.target.value });
            }}
          />
          <select aria-label={t("Result")} value={filter.result ?? ""} onChange={(e) => (setPage(0), setFilter({ ...filter, result: e.target.value || undefined }))}>
            <option value="">{t("Any result")}</option>
            <option value="1-0">1-0</option>
            <option value="0-1">0-1</option>
            <option value="1/2-1/2">½-½</option>
          </select>
          <select aria-label={t("Tag")} value={filter.tag ?? ""} onChange={(e) => (setPage(0), setFilter({ ...filter, tag: e.target.value || undefined }))}>
            <option value="">{t("Any tag")}</option>
            {tags.map((x) => (
              <option key={x.tag} value={x.tag}>{x.tag} ({x.count})</option>
            ))}
          </select>
          <select aria-label={t("Source")} value={filter.source ?? ""} onChange={(e) => (setPage(0), setFilter({ ...filter, source: (e.target.value || undefined) as GameSource | undefined }))}>
            <option value="">{t("Any source")}</option>
            <option value="lichess">Lichess</option>
            <option value="chesscom">Chess.com</option>
            <option value="pgn">PGN</option>
            <option value="manual">{t("Saved from analysis")}</option>
          </select>
          <button type="button" onClick={() => void download()} disabled={!total}>{t("Export PGN")}</button>
        </div>
        {games.length === 0 ? (
          <p className="cm-muted">{t("No games yet. Import your games above, or save one from the analysis board.")}</p>
        ) : (
          <div className="cm-table-wrap">
            <table className="cm-table">
              <thead>
                <tr>
                  <th>{t("Date")}</th>
                  <th>{t("White")}</th>
                  <th>{t("Black")}</th>
                  <th>{t("Result")}</th>
                  <th>{t("Opening")}</th>
                  <th>{t("Moves")}</th>
                  <th>{t("Tags")}</th>
                  <th><span className="cm-sr-only">{t("Actions")}</span></th>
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
                          <input type="text" autoFocus value={editingTags.text} onChange={(e) => setEditingTags({ id: g.id, text: e.target.value })} aria-label={t("Tags, comma separated")} />
                        </form>
                      ) : (
                        <button type="button" className="cm-linkish" onClick={() => setEditingTags({ id: g.id, text: g.tags.join(", ") })}>
                          {g.tags.length ? g.tags.join(", ") : t("add")}
                        </button>
                      )}
                    </td>
                    <td className="cm-actions">
                      <button type="button" onClick={() => open(g)}>{t("Open")}</button>
                      <button type="button" onClick={() => (wb.setReviewGame(g.id), wb.setView("review"))}>{t("Review")}</button>
                      <button
                        type="button"
                        aria-label={t("Delete {white} vs {black}", { white: g.white, black: g.black })}
                        onClick={async () => {
                          if (!window.confirm(t("Delete {white} – {black} from the library?", { white: g.white, black: g.black }))) return;
                          await db.deleteGame(g.id);
                          wb.libraryChanged();
                        }}
                      >
                        {t("Delete")}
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
            <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>{t("Previous")}</button>
            <span className="cm-muted cm-small">{t("Page {n} of {total}", { n: page + 1, total: pages })}</span>
            <button type="button" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>{t("Next")}</button>
          </div>
        )}
      </section>
    </div>
  );
}
