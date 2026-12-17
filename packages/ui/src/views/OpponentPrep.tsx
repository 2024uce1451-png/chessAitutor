import { useMemo, useState } from "react";
import { addMove, newTree, ROOT_ID } from "@chessmind/core";
import { nextMoves, opponentProfile, type LineStat, type OpponentProfile } from "@chessmind/analysis";
import { importFromChessCom, importFromLichess, validUsername, type ImportedGame } from "@chessmind/storage";
import { useT, useWorkbench } from "../workbench";

/** Opponent preparation: their openings and results from public games, no engine involved. */
export function OpponentPrep() {
  const wb = useWorkbench();
  const t = useT();
  const [site, setSite] = useState<"lichess" | "chesscom">("lichess");
  const [user, setUser] = useState("");
  const [max, setMax] = useState(100);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [profile, setProfile] = useState<OpponentProfile | null>(null);
  const [games, setGames] = useState<ImportedGame[]>([]);

  const load = async () => {
    setError("");
    if (!validUsername(user)) return setError(t("Enter a valid username."));
    setBusy(true);
    try {
      const got = site === "lichess" ? await importFromLichess(user, { max }) : await importFromChessCom(user, { max });
      setGames(got);
      setProfile(opponentProfile(user, got.map((g) => g.pgn), 8));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const saveToLibrary = async () => {
    if (!wb.db) return;
    let n = 0;
    for (const g of games) {
      const r = await wb.db.addGame({ pgn: g.pgn, source: site, sourceId: g.sourceId, tags: [`opponent:${user.toLowerCase()}`] }).catch(() => null);
      if (r && "id" in r && !r.duplicate) n++;
    }
    wb.libraryChanged();
    setError(t("{n} new games saved to the library, tagged {tag}.", { n, tag: `opponent:${user.toLowerCase()}` }));
  };

  return (
    <>
      <section className="cm-panel">
        <h2>{t("Prepare for an opponent")}</h2>
        <div className="cm-toolbar">
          <select value={site} onChange={(e) => setSite(e.target.value as "lichess" | "chesscom")} aria-label={t("Site")}>
            <option value="lichess">Lichess</option>
            <option value="chesscom">Chess.com</option>
          </select>
          <input className="cm-input" placeholder={t("Opponent's username")} value={user} onChange={(e) => setUser(e.target.value)} aria-label={t("Opponent's username")} />
          <select value={max} onChange={(e) => setMax(Number(e.target.value))} aria-label={t("Games")}>
            {[50, 100, 200, 500].map((n) => <option key={n} value={n}>{t("last {n} games", { n })}</option>)}
          </select>
          <button type="button" disabled={busy} onClick={() => void load()}>{busy ? t("Loading…") : t("Analyse openings")}</button>
        </div>
        {error && <p className="cm-small" role="status">{error}</p>}
        <p className="cm-muted cm-small">{t("Uses the site's public API for public games only. Nothing is saved unless you choose to.")}</p>
      </section>
      {profile && (
        <>
          <section className="cm-panel">
            <div className="cm-panel-head">
              <h2>{t("{player}: {n} games", { player: profile.player, n: profile.games })}</h2>
              <button type="button" onClick={() => void saveToLibrary()}>{t("Save games to library")}</button>
            </div>
            <div className="cm-import-grid">
              <OpeningTree title={t("As White ({n} games, scores {pct}%)", { n: profile.asWhite.games, pct: Math.round(profile.asWhite.score * 100) })} lines={profile.asWhite.lines} />
              <OpeningTree title={t("As Black ({n} games, scores {pct}%)", { n: profile.asBlack.games, pct: Math.round(profile.asBlack.score * 100) })} lines={profile.asBlack.lines} />
            </div>
            <p className="cm-muted cm-small">{t("Score is the opponent's result in those games (win 1, draw ½). Small samples say little.")}</p>
          </section>
        </>
      )}
    </>
  );
}

function OpeningTree({ title, lines }: { title: string; lines: LineStat[] }) {
  const wb = useWorkbench();
  const t = useT();
  const [path, setPath] = useState<string[]>([]);
  const next = useMemo(() => nextMoves(lines, path), [lines, path]);
  const parentGames = path.length ? lines.find((l) => l.moves.length === path.length && l.moves.every((m, i) => m === path[i]))?.games ?? 0 : next.reduce((a, b) => a + b.games, 0);
  const openOnBoard = () => {
    let tree = newTree();
    let id = ROOT_ID;
    for (const san of path) {
      const r = addMove(tree, id, san);
      if (!r) break;
      tree = r.tree;
      id = r.nodeId;
    }
    wb.openInAnalysis(tree, id);
  };
  const label = (i: number, san: string) => (i % 2 === 0 ? `${i / 2 + 1}. ${san}` : `${san}`);
  return (
    <div>
      <h3 className="cm-h3">{title}</h3>
      <p className="cm-small">
        <button type="button" className="cm-linkish" onClick={() => setPath([])}>{t("Start")}</button>
        {path.map((m, i) => (
          <span key={i}> · <button type="button" className="cm-linkish" onClick={() => setPath(path.slice(0, i + 1))}>{label(i, m)}</button></span>
        ))}
        {path.length > 0 && <> · <button type="button" className="cm-linkish" onClick={openOnBoard}>{t("open on board")}</button></>}
      </p>
      {next.length === 0 ? (
        <p className="cm-muted cm-small">{t("No more data for this line.")}</p>
      ) : (
        <table className="cm-table">
          <thead><tr><th scope="col">{t("Move")}</th><th scope="col">{t("Games")}</th><th scope="col">{t("Share")}</th><th scope="col">{t("Their score")}</th></tr></thead>
          <tbody>
            {next.slice(0, 8).map((l) => (
              <tr key={l.moves.join(" ")}>
                <td><button type="button" className="cm-linkish" onClick={() => setPath(l.moves)}>{label(l.moves.length - 1, l.moves[l.moves.length - 1]!)}</button></td>
                <td>{l.games}</td>
                <td>{parentGames ? Math.round((l.games / parentGames) * 100) : 0}%</td>
                <td>{Math.round(l.score * 100)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
