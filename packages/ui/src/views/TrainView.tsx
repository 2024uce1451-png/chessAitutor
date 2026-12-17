import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyMove, importPgnTree, pvToSan, sideToMove, formatSanLine, type Square } from "@chessmind/core";
import { isPuzzleAnswer, puzzlesFromReview, reviewGame, weaknessReport, type GameReview, type ReviewedGame, type WeaknessReport } from "@chessmind/analysis";
import type { GameRecordRow, PuzzleRow } from "@chessmind/storage";
import { Board } from "../Board";
import { tk } from "../i18n";
import { openingName, phaseName, sideName, weaknessText } from "../labels";
import { useT, useWorkbench } from "../workbench";
import { EndgameTrainer } from "./EndgameTrainer";
import { RepertoireTrainer } from "./RepertoireTrainer";
import { OpponentPrep } from "./OpponentPrep";

type Tab = "puzzles" | "weaknesses" | "endgames" | "openings" | "opponent";
const TABS: { id: Tab; label: string }[] = [
  { id: "weaknesses", label: tk("My weaknesses") },
  { id: "puzzles", label: tk("Puzzles") },
  { id: "endgames", label: tk("Endgames") },
  { id: "openings", label: tk("Repertoire") },
  { id: "opponent", label: tk("Opponent prep") },
];
const THEME: Record<string, string> = { mate: tk("mate"), check: tk("check"), capture: tk("capture"), promotion: tk("promotion"), "quiet move": tk("quiet move") };

/** Loads every library game with its stored review. */
async function loadReviewed(db: NonNullable<ReturnType<typeof useWorkbench>["db"]>): Promise<{ reviewed: ReviewedGame[]; unreviewed: GameRecordRow[] }> {
  const { games } = await db.listGames({ limit: 100000 });
  const reviews = new Map((await db.allReviews<GameReview>()).map((r) => [r.gameId, r.data]));
  const reviewed: ReviewedGame[] = [];
  const unreviewed: GameRecordRow[] = [];
  for (const g of games) {
    const r = reviews.get(g.id);
    if (r && Array.isArray(r.moves)) reviewed.push({ gameId: g.id, date: g.date || r.createdAt, myColor: g.myColor, opening: g.opening || g.eco, review: r });
    else unreviewed.push(g);
  }
  return { reviewed, unreviewed };
}

/** Training: weaknesses from reviewed games, puzzles from your own mistakes, endgames, repertoire and opponent prep. */
export function TrainView() {
  const wb = useWorkbench();
  const t = useT();
  const [tab, setTab] = useState<Tab>("weaknesses");
  if (!wb.db) return <div className="cm-view cm-narrow"><section className="cm-panel"><p className="cm-muted">{wb.dbStatus || t("Opening the local library…")}</p></section></div>;
  return (
    <div className="cm-view cm-wide">
      <nav className="cm-tabs" aria-label={t("Training")}>
        {TABS.map((x) => (
          <button key={x.id} type="button" className={tab === x.id ? "cm-on" : ""} aria-current={tab === x.id ? "page" : undefined} onClick={() => setTab(x.id)}>
            {t(x.label)}
          </button>
        ))}
      </nav>
      {tab === "weaknesses" && <Weaknesses onTrain={setTab} />}
      {tab === "puzzles" && <Puzzles />}
      {tab === "endgames" && <EndgameTrainer />}
      {tab === "openings" && <RepertoireTrainer />}
      {tab === "opponent" && <OpponentPrep />}
    </div>
  );
}

// ------------------------------------------------------------------ weaknesses

function Weaknesses({ onTrain }: { onTrain: (tab: Tab) => void }) {
  const wb = useWorkbench();
  const t = useT();
  const db = wb.db!;
  const [data, setData] = useState<{ reviewed: ReviewedGame[]; unreviewed: GameRecordRow[] } | null>(null);
  const [batch, setBatch] = useState<{ done: number; total: number; pos: string } | null>(null);
  const [depth, setDepth] = useState(10);
  const [count, setCount] = useState(10);
  const stop = useRef<{ cancelled: boolean } | null>(null);

  const reload = useCallback(async () => setData(await loadReviewed(db)), [db]);
  useEffect(() => {
    void reload();
  }, [reload, wb.libraryVersion]);
  useEffect(() => () => {
    if (stop.current) stop.current.cancelled = true;
  }, []);

  const report: WeaknessReport | null = useMemo(() => (data ? weaknessReport(data.reviewed) : null), [data]);

  const reviewMany = async () => {
    if (!wb.engine || !data) return;
    const todo = data.unreviewed.slice(0, count);
    const sig = { cancelled: false };
    stop.current = sig;
    for (let i = 0; i < todo.length && !sig.cancelled; i++) {
      const g = todo[i]!;
      const parsed = importPgnTree(g.pgn);
      if (!parsed.ok) continue;
      setBatch({ done: i, total: todo.length, pos: "" });
      const r = await reviewGame(wb.engine, parsed.tree, { depth, signal: sig, onProgress: (d, n) => setBatch({ done: i, total: todo.length, pos: `${d}/${n}` }) });
      if (r) await db.saveReview(g.id, r);
    }
    stop.current = null;
    setBatch(null);
    wb.libraryChanged();
    await reload();
  };

  if (!data || !report) return <section className="cm-panel"><p className="cm-muted">{t("Loading…")}</p></section>;
  return (
    <>
      <section className="cm-panel">
        <div className="cm-panel-head">
          <h2>{t("Your games")}</h2>
        </div>
        <p className="cm-small">
          {t("{reviewed} reviewed, {unreviewed} not reviewed yet.", { reviewed: data.reviewed.length, unreviewed: data.unreviewed.length })}{" "}
          {report.bothSides && data.reviewed.length > 0 && t("None of the reviewed games says which side was yours (import with your username in the Library), so both sides are counted.")}
        </p>
        {batch ? (
          <p className="cm-small" role="status">
            {t("Reviewing game {n} of {total} (position {pos})…", { n: batch.done + 1, total: batch.total, pos: batch.pos })}{" "}
            <button type="button" className="cm-linkish" onClick={() => { if (stop.current) stop.current.cancelled = true; void wb.engine?.stop(); }}>{t("Stop")}</button>
          </p>
        ) : data.unreviewed.length > 0 ? (
          <div className="cm-toolbar">
            <button type="button" disabled={!wb.engine} onClick={() => void reviewMany()}>{t("Review")}</button>
            <select aria-label={t("How many games")} value={count} onChange={(e) => setCount(Number(e.target.value))}>
              {[5, 10, 25, 50, 100].map((n) => <option key={n} value={n}>{t.n(n, "{n} game", "{n} games")}</option>)}
            </select>
            <select aria-label={t("Depth")} value={depth} onChange={(e) => setDepth(Number(e.target.value))}>
              {[8, 10, 12, 14].map((d) => <option key={d} value={d}>{t("depth {depth}", { depth: d })}</option>)}
            </select>
            <span className="cm-muted cm-small">{t("newest first; about 1 s per position at depth 10 here")}</span>
          </div>
        ) : data.reviewed.length === 0 ? (
          <p className="cm-muted cm-small">{t("Import your games in the Library first.")}</p>
        ) : null}
      </section>

      {report.moves > 0 && (
        <>
          <section className="cm-panel">
            <h2>{t("What to work on")}</h2>
            {report.weaknesses.length === 0 ? (
              <p className="cm-muted">{t("No clear weakness in these games. Review more games for a better picture.")}</p>
            ) : (
              <ol className="cm-weak">
                {report.weaknesses.map((w) => {
                  const wt = weaknessText(w, t);
                  return (
                    <li key={w.id}>
                      <strong>{wt.title}.</strong> {wt.detail}{" "}
                      {w.train !== "review" && (
                        <button type="button" className="cm-linkish" onClick={() => onTrain(w.train as Tab)}>
                          {w.train === "puzzles" ? t("Train: puzzles →") : w.train === "endgames" ? t("Train: endgames →") : t("Train: repertoire →")}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
            <p className="cm-muted cm-small">
              {t.n(report.games, "From {n} reviewed game ({moves} of your moves).", "From {n} reviewed games ({moves} of your moves).", { moves: report.moves })}{" "}
              {t("Overall accuracy {n}.", { n: report.accuracy?.toFixed(1) ?? "–" })}{" "}
              {t("All numbers come from the stored engine reviews; with few games they are noisy.")}
            </p>
          </section>

          <section className="cm-panel">
            <h2>{t("By phase")}</h2>
            <table className="cm-table">
              <thead>
                <tr><th scope="col">{t("Phase")}</th><th scope="col">{t("Moves")}</th><th scope="col">{t("Accuracy")}</th><th scope="col">{t("Inaccuracies or worse")}</th></tr>
              </thead>
              <tbody>
                {report.phases.map((p) => (
                  <tr key={p.phase}><th scope="row">{phaseName(p.phase, t)}</th><td>{p.moves}</td><td>{p.accuracy?.toFixed(1) ?? "–"}</td><td>{p.errors}</td></tr>
                ))}
              </tbody>
            </table>
            <p className="cm-muted cm-small">{t("Opening = your first 12 moves; endgame = few pieces left (13 points or less, or no queens and 20 or less).")}</p>
          </section>

          {report.trend.length >= 2 && (
            <section className="cm-panel">
              <h2>{t("Accuracy over time")}</h2>
              <TrendChart points={report.trend} />
            </section>
          )}

          {report.openings.length > 0 && (
            <section className="cm-panel">
              <h2>{t("Openings")}</h2>
              <table className="cm-table">
                <thead><tr><th scope="col">{t("Opening")}</th><th scope="col">{t("Games")}</th><th scope="col">{t("Accuracy (first 12 moves)")}</th></tr></thead>
                <tbody>
                  {report.openings.slice(0, 12).map((o) => (
                    <tr key={o.name}><td>{openingName(o.name, t)}</td><td>{o.games}</td><td>{o.accuracy?.toFixed(1) ?? "–"}</td></tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </>
      )}
    </>
  );
}

/** One-series line chart of per-game accuracy, with hover values and a table for screen readers. */
function TrendChart({ points }: { points: { gameId: number; date: string; accuracy: number }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const t = useT();
  const W = 640;
  const H = 180;
  const pad = { l: 34, r: 10, top: 10, b: 22 };
  const x = (i: number) => pad.l + (points.length === 1 ? 0 : (i / (points.length - 1)) * (W - pad.l - pad.r));
  const y = (a: number) => pad.top + (1 - a / 100) * (H - pad.top - pad.b);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.accuracy).toFixed(1)}`).join(" ");
  const h = hover !== null ? points[hover] : null;
  return (
    <div className="cm-trend">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t("Accuracy per reviewed game, oldest to newest")} onMouseLeave={() => setHover(null)}>
        {[0, 25, 50, 75, 100].map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} className="cm-grid" />
            <text x={pad.l - 6} y={y(v) + 4} textAnchor="end" className="cm-axis">{v}</text>
          </g>
        ))}
        <path d={d} className="cm-trend-line" />
        {points.map((p, i) => (
          <g key={p.gameId}>
            <circle cx={x(i)} cy={y(p.accuracy)} r={hover === i ? 5 : 4} className="cm-trend-dot" />
            <rect x={x(i) - 10} y={pad.top} width={20} height={H - pad.top - pad.b} fill="transparent" onMouseEnter={() => setHover(i)} />
          </g>
        ))}
        {h && hover !== null && <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={H - pad.b} className="cm-crosshair" />}
      </svg>
      <p className="cm-small cm-muted" aria-live="polite">{h ? t("{date}: accuracy {n}", { date: h.date.slice(0, 10) || t("undated"), n: h.accuracy.toFixed(1) }) : t("Hover a point for its value.")}</p>
      <table className="cm-sr-only">
        <caption>{t("Accuracy per game")}</caption>
        <tbody>{points.map((p) => <tr key={p.gameId}><td>{p.date.slice(0, 10)}</td><td>{p.accuracy.toFixed(1)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

// ------------------------------------------------------------------ puzzles

function Puzzles() {
  const wb = useWorkbench();
  const t = useT();
  const db = wb.db!;
  const [due, setDue] = useState<PuzzleRow[]>([]);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState("");
  const [cur, setCur] = useState<PuzzleRow | null>(null);
  const [fen, setFen] = useState("");
  const [state, setState] = useState<"solving" | "wrong" | "solved" | "shown">("solving");
  const [recorded, setRecorded] = useState(false);

  const reload = useCallback(async () => {
    const d = await db.duePuzzles(50);
    setDue(d);
    setTotal((await db.allPuzzles()).length);
    return d;
  }, [db]);

  const start = (p: PuzzleRow | undefined) => {
    setCur(p ?? null);
    setFen(p?.fen ?? "");
    setState("solving");
    setRecorded(false);
  };

  useEffect(() => {
    void reload().then((d) => start(d[0]));
  }, [reload]);

  const generate = async () => {
    setStatus(t("Looking for puzzles in your reviewed games…"));
    const { reviewed } = await loadReviewed(db);
    const anyMine = reviewed.some((g) => g.myColor);
    let added = 0;
    for (const g of reviewed) {
      if (anyMine && !g.myColor) continue;
      for (const c of puzzlesFromReview(g.review, g.myColor ?? undefined)) {
        if (await db.addPuzzle({ fen: c.fen, solution: c.solution, data: c.data, gameId: g.gameId, ply: c.ply })) added++;
      }
    }
    setStatus(
      reviewed.length === 0
        ? t("No reviewed games yet. Review some games first (My weaknesses tab).")
        : t.n(added, "{n} new puzzle from {games} reviewed games.", "{n} new puzzles from {games} reviewed games.", { games: reviewed.length }),
    );
    const d = await reload();
    if (!cur) start(d[0]);
  };

  const record = async (solved: boolean) => {
    if (!cur || recorded) return;
    setRecorded(true);
    await db.recordPuzzleAttempt(cur.id, solved);
  };

  const onMove = (m: { from: Square; to: Square; promotion?: string }) => {
    if (!cur || state === "solved" || state === "shown") return false;
    const uci = `${m.from}${m.to}${m.promotion ?? ""}`;
    if (isPuzzleAnswer(cur.fen, cur.solution[0]!, uci)) {
      const after = applyMove(cur.fen, uci);
      if (after) setFen(after.fenAfter);
      setState("solved");
      void record(true);
    } else {
      setState("wrong");
      void record(false);
    }
    return false;
  };

  const next = async () => {
    const d = await reload();
    start(d.find((p) => p.id !== cur?.id) ?? d[0]);
  };

  const data = (cur?.data ?? {}) as { bestSan?: string; playedSan?: string; lineSan?: string[]; themes?: string[]; engine?: string; depth?: number; gap?: number };
  const toMove = cur ? sideToMove(cur.fen) : "w";

  return (
    <div className="cm-main">
      <section className="cm-board-col" aria-label={t("Puzzle board")}>
        {cur ? (
          <>
            <Board fen={fen} orientation={toMove} movable={state === "solving" || state === "wrong" ? toMove : "none"} onMove={onMove} theme={wb.board.theme} showCoordinates={wb.board.coordinates} showLegalHints={wb.board.legalHints} animate={wb.board.animate} label={t("Puzzle board")} />
            <p className="cm-status" role="status" aria-live="polite">
              {state === "solving" && t("{side} to move. Find the best move.", { side: sideName(toMove, t) })}
              {state === "wrong" && t("Not the engine's move. Try again, or show the solution.")}
              {state === "solved" && t("Correct: {move}.", { move: data.bestSan ?? "" })}
              {state === "shown" && t("The answer was {move}.", { move: data.bestSan ?? "" })}
            </p>
          </>
        ) : (
          <p className="cm-muted">{t("No puzzle due.")} {total ? t("Come back later, or find new ones.") : t("Find puzzles in your reviewed games to start.")}</p>
        )}
      </section>
      <section className="cm-side">
        <div className="cm-panel">
          <h2>{t("Puzzles from your games")}</h2>
          <p className="cm-small">{t("{due} due now, {total} in total. Solved puzzles come back after 1, 3, 7, 14 and 30 days; missed ones tomorrow.", { due: due.length, total })}</p>
          <div className="cm-toolbar">
            <button type="button" onClick={() => void generate()}>{t("Find new puzzles")}</button>
            {cur && (state === "solving" || state === "wrong") && <button type="button" onClick={() => { setState("shown"); void record(false); }}>{t("Show solution")}</button>}
            {cur && <button type="button" onClick={() => void next()}>{t("Next puzzle")}</button>}
          </div>
          {status && <p className="cm-small" role="status">{status}</p>}
          <p className="cm-muted cm-small">{t("A puzzle is made from a position in your games where you went wrong and the engine's best move was at least 20 points of expected score better than its second choice, so there is one clear answer.")}</p>
        </div>
        {cur && (state === "solved" || state === "shown") && (
          <div className="cm-panel">
            <h2>{t("Solution")}</h2>
            <p className="cm-small">
              {t("In the game you played {played}. The engine ({engine}, depth {depth}) prefers {best}.", { played: data.playedSan ?? "", engine: data.engine ?? "", depth: data.depth ?? "", best: data.bestSan ?? "" })}
              {data.gap !== undefined ? ` ${t("That is {n} points better than its next choice.", { n: Math.round(data.gap * 100) })}` : ""}
            </p>
            {data.lineSan && <p className="cm-small">{t("Engine line:")} {formatSanLine(cur.fen, pvToSan(cur.fen, cur.solution).san)}</p>}
            <p className="cm-muted cm-small">{t("Themes:")} {(data.themes ?? []).map((th) => (THEME[th] ? t(THEME[th]) : th)).join(", ")}.</p>
            <div className="cm-toolbar">
              <button type="button" onClick={() => {
                const parsed = importPgnTree(`[SetUp "1"]\n[FEN "${cur.fen}"]\n\n*`);
                if (parsed.ok) wb.openInAnalysis(parsed.tree);
              }}>{t("Analyse this position")}</button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
