import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fenAtNode, importPgnTree, mainline, ROOT_ID, type GameTree, type Square } from "@chessmind/core";
import { recordEval, type EvalStore, type StoredEval } from "@chessmind/engine";
import {
  annotateTree,
  bestSan,
  CLASS_INFO,
  controlMap,
  mobilityMap,
  controlSummary,
  reviewGame,
  type GameReview,
  type MoveClass,
} from "@chessmind/analysis";
import { buildFacts, builtinExplanation, type Explanation, type ExplanationAudience } from "@chessmind/ai";
import { Board, type BoardArrow } from "../Board";
import { t } from "../i18n";
import { EvalGraph } from "../EvalGraph";
import { useWorkbench } from "../workbench";

const CLASSES: MoveClass[] = ["only", "best", "excellent", "good", "inaccuracy", "mistake", "blunder"];
const DEPTHS = [10, 12, 14, 16, 18];
type Heat = "none" | "control" | "mobility";

interface Source {
  tree: GameTree;
  title: string;
  gameId: number | null;
}

function pct(x: number): string {
  return `${Math.round(x * 100)}%`;
}

/** Turns review positions into an eval store for the graph (best line only, exactly as reported). */
function storeFrom(review: GameReview): EvalStore {
  let s: EvalStore = {};
  for (const p of review.positions) {
    const top = p.lines[0];
    if (!top) continue;
    const ev: StoredEval = { fen: p.fen, engineName: review.engine, depth: p.depth, scoreWhite: top.scoreWhite, ...(top.wdlWhite ? { wdlWhite: top.wdlWhite } : {}), ...(top.pv[0] ? { bestMove: top.pv[0] } : {}) };
    s = recordEval(s, ev);
  }
  return s;
}

function heatOverlay(fen: string, heat: Heat): Partial<Record<Square, { color: string; label?: string }>> | undefined {
  if (heat === "none") return undefined;
  const out: Partial<Record<Square, { color: string; label?: string }>> = {};
  if (heat === "control") {
    for (const s of controlMap(fen)) {
      const d = s.white - s.black;
      if (!s.white && !s.black) continue;
      const a = Math.min(0.55, 0.14 * Math.abs(d) + 0.08);
      out[s.square as Square] = {
        color: d > 0 ? `rgba(40, 110, 220, ${a})` : d < 0 ? `rgba(220, 70, 40, ${a})` : "rgba(150, 150, 150, 0.25)",
        label: `White ${s.white}, Black ${s.black} attackers`,
      };
    }
  } else {
    for (const m of mobilityMap(fen)) out[m.square as Square] = { color: `rgba(40, 160, 90, ${Math.min(0.6, 0.06 * m.moves + 0.1)})`, label: `${m.moves} legal moves` };
  }
  return out;
}

/**
 * The "why" for one reviewed move, from the review's own engine results (no
 * new search): the facts are built from the stored lines before and after the
 * move, and the built-in explainer words them for the chosen audience.
 */
export function moveLesson(review: GameReview, ply: number, audience: ExplanationAudience): Explanation | null {
  const m = review.moves[ply - 1];
  const before = review.positions[ply - 1];
  const after = review.positions[ply];
  if (!m || !before || !before.lines.length) return null;
  const toLines = (p: typeof before) => p.lines.filter((l) => l.pv.length && !l.scoreWhite.bound).map((l) => ({ pv: l.pv, depth: p.depth, scoreWhite: l.scoreWhite, ...(l.wdlWhite ? { wdlWhite: l.wdlWhite } : {}) }));
  try {
    const sheet = buildFacts({
      fen: before.fen,
      engineName: review.engine,
      lines: toLines(before),
      move: m.uci,
      ...(after && !after.terminal && after.lines.length ? { afterLines: toLines(after) } : {}),
    });
    return builtinExplanation({ sheet, audience, language: "en", focus: "move" });
  } catch {
    return null;
  }
}

/** Game review: whole-game engine pass, move classes, accuracy, critical moments and heatmaps. */
export function ReviewView() {
  const wb = useWorkbench();
  const { engine, db } = wb;
  const active = wb.view === "review";
  const [source, setSource] = useState<Source | null>(null);
  const [review, setReview] = useState<GameReview | null>(null);
  const [depth, setDepth] = useState(12);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState("");
  const [ply, setPly] = useState(0);
  const [heat, setHeat] = useState<Heat>("none");
  const [orientation, setOrientation] = useState<"w" | "b">("w");
  const run = useRef<{ cancelled: boolean } | null>(null);
  const sourceRef = useRef<Source | null>(null);
  sourceRef.current = source;

  // Pick the game: one sent from the library, else the game on the analysis board.
  useEffect(() => {
    if (!active) return;
    let stale = false;
    void (async () => {
      if (wb.reviewGameId !== null && db) {
        const g = await db.getGame(wb.reviewGameId);
        const r = g ? importPgnTree(g.pgn) : null;
        if (stale) return;
        if (g && r?.ok) {
          setSource({ tree: r.tree, title: `${g.white || "?"} – ${g.black || "?"}${g.result ? ` (${g.result})` : ""}`, gameId: g.id });
          const saved = await db.getReview<GameReview>(g.id);
          if (stale) return;
          setReview(saved && saved.moves?.length ? saved : null);
          setPly(0);
          if (g.myColor) setOrientation(g.myColor);
          return;
        }
      }
      const t = wb.game.tree;
      if (sourceRef.current?.tree === t) return;
      setSource({ tree: t, title: "Game on the analysis board", gameId: wb.game.libraryId ?? null });
      setReview(null);
      setPly(0);
    })();
    return () => {
      stale = true;
    };
  }, [active, wb.reviewGameId, db, wb.game.tree, wb.game.libraryId]);

  // Leaving the view stops a running review so the engine is free for live analysis.
  useEffect(() => {
    if (!active && run.current) {
      run.current.cancelled = true;
      void engine?.stop();
    }
  }, [active, engine]);

  const ids = useMemo(() => (source ? mainline(source.tree) : []), [source]);
  const nodeId = ply === 0 ? ROOT_ID : (ids[ply - 1] ?? ROOT_ID);
  const fen = source ? fenAtNode(source.tree, nodeId) : "";
  const move = review?.moves[ply - 1];
  const nextMove = review?.moves[ply];
  const store = useMemo(() => (review ? storeFrom(review) : {}), [review]);
  const beginner = wb.level === "beginner";
  const lang = wb.uiLang;
  const lesson = useMemo(() => (review && ply > 0 ? moveLesson(review, ply, beginner ? "beginner" : wb.ai.audience) : null), [review, ply, beginner, wb.ai.audience]);

  const start = useCallback(async () => {
    if (!engine || !source) return;
    const sig = { cancelled: false };
    run.current = sig;
    setError("");
    setProgress({ done: 0, total: ids.length + 1 });
    try {
      const r = await reviewGame(engine, source.tree, {
        depth,
        signal: sig,
        onProgress: (done, total) => setProgress({ done, total }),
        onPosition: (p, _line, name) => {
          const top = p.lines[0];
          if (top) wb.storeEval({ fen: p.fen, engineName: name, depth: p.depth, scoreWhite: top.scoreWhite, ...(top.wdlWhite ? { wdlWhite: top.wdlWhite } : {}), ...(top.pv[0] ? { bestMove: top.pv[0] } : {}) });
        },
      });
      if (r) {
        setReview(r);
        if (db && source.gameId !== null) {
          await db.saveReview(source.gameId, r);
          wb.libraryChanged();
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (run.current === sig) run.current = null;
      setProgress(null);
    }
  }, [engine, source, depth, ids.length, db, wb]);

  const cancel = () => {
    if (run.current) run.current.cancelled = true;
    void engine?.stop();
  };

  // Arrow keys step through the game while this view is shown.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return;
      if (e.key === "ArrowLeft") setPly((p) => Math.max(0, p - 1));
      else if (e.key === "ArrowRight") setPly((p) => Math.min(ids.length, p + 1));
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, ids.length]);

  if (!source) return <div className="cm-view cm-narrow"><section className="cm-panel"><p className="cm-muted">Loading…</p></section></div>;

  const arrows: BoardArrow[] = [];
  // At a position, show the move that was played next and the engine's choice.
  if (nextMove) {
    arrows.push({ from: nextMove.uci.slice(0, 2) as Square, to: nextMove.uci.slice(2, 4) as Square, color: "rgba(60, 110, 200, 0.85)" });
    if (nextMove.bestUci) arrows.push({ from: nextMove.bestUci.slice(0, 2) as Square, to: nextMove.bestUci.slice(2, 4) as Square, color: "rgba(30, 150, 70, 0.9)" });
  }
  const lastMove = move ? { from: move.uci.slice(0, 2) as Square, to: move.uci.slice(2, 4) as Square } : null;
  const summary = heat === "control" ? controlSummary(controlMap(fen)) : null;

  const openAnnotated = () => {
    if (!review) return;
    wb.openInAnalysis(annotateTree(source.tree, review), nodeId, source.gameId ?? undefined);
    wb.setMessage("Opened with review annotations. Save to keep them.");
  };

  return (
    <div className="cm-view">
      <div className="cm-main">
        <section className="cm-board-col" aria-label="Board">
          <Board
            fen={fen}
            orientation={orientation}
            movable="none"
            lastMove={lastMove}
            arrows={arrows}
            theme={wb.board.theme}
            showCoordinates={wb.board.coordinates}
            animate={wb.board.animate}
            overlay={heatOverlay(fen, heat)}
            label="Review board"
          />
          <div className="cm-toolbar" role="toolbar" aria-label="Navigation">
            <button type="button" onClick={() => setPly(0)} aria-label="First position" disabled={ply === 0}>⏮</button>
            <button type="button" onClick={() => setPly((p) => Math.max(0, p - 1))} aria-label="Previous move" disabled={ply === 0}>◀</button>
            <button type="button" onClick={() => setPly((p) => Math.min(ids.length, p + 1))} aria-label="Next move" disabled={ply >= ids.length}>▶</button>
            <button type="button" onClick={() => setPly(ids.length)} aria-label="Last move" disabled={ply >= ids.length}>⏭</button>
            <button type="button" onClick={() => setOrientation((o) => (o === "w" ? "b" : "w"))}>Flip</button>
            <label>
              Heatmap{" "}
              <select value={heat} onChange={(e) => setHeat(e.target.value as Heat)}>
                <option value="none">Off</option>
                <option value="control">Square control</option>
                <option value="mobility">Piece mobility</option>
              </select>
            </label>
          </div>
          {heat !== "none" && (
            <p className="cm-muted cm-small">
              {heat === "control"
                ? `Counted from the rules: blue squares have more White attackers, red more Black (pins ignored). White controls ${summary!.white}, Black ${summary!.black}, ${summary!.contested} contested.`
                : "Counted from the rules: greener pieces have more legal moves. Only the side to move has legal moves."}
            </p>
          )}
          {nextMove && (
            <p className="cm-small cm-legend">
              <span className="cm-swatch" style={{ background: "rgba(60, 110, 200, 0.85)" }} /> played {nextMove.san}
              {nextMove.bestUci && (
                <>
                  {" "}
                  <span className="cm-swatch" style={{ background: "rgba(30, 150, 70, 0.9)" }} /> engine preferred {bestSan(nextMove)}
                </>
              )}
            </p>
          )}
        </section>

        <section className="cm-side" aria-label="Review">
          <div className="cm-panel">
            <div className="cm-panel-head">
              <h2>Game review</h2>
              {progress ? (
                <>
                  <span className="cm-muted" role="status">
                    Analysing position {Math.min(progress.done + 1, progress.total)}/{progress.total} at depth {depth}…
                  </span>
                  <button type="button" onClick={cancel}>Stop</button>
                </>
              ) : (
                <>
                  <select value={depth} onChange={(e) => setDepth(Number(e.target.value))} aria-label="Review depth">
                    {DEPTHS.map((d) => (
                      <option key={d} value={d}>Depth {d}</option>
                    ))}
                  </select>
                  <button type="button" disabled={!engine || ids.length === 0} onClick={() => void start()}>
                    {review ? "Analyse again" : "Analyse game"}
                  </button>
                </>
              )}
            </div>
            <p className="cm-small">
              <strong>{source.title}</strong>, {Math.ceil(ids.length / 2)} moves.{" "}
              {wb.reviewGameId !== null && (
                <button type="button" className="cm-linkish" onClick={() => wb.setReviewGame(null)}>Review the analysis-board game instead</button>
              )}
            </p>
            {progress && <progress max={progress.total} value={progress.done} style={{ width: "100%" }} />}
            {error && <p className="cm-warn">{error}</p>}
            {!review && !progress && (
              <p className="cm-muted cm-small">
                The engine analyses every position of the main line (two best lines each), then each move is rated by how much of the mover's expected score it gave away. Depth 12 takes roughly a second per position here.
              </p>
            )}
            {review && (
              <>
                <table className="cm-table cm-review-table">
                  <thead>
                    <tr>
                      <th scope="col">Move class</th>
                      <th scope="col">White</th>
                      <th scope="col">Black</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!beginner && <tr>
                      <th scope="row">Accuracy</th>
                      <td><strong>{review.accuracy.w === null ? "–" : review.accuracy.w.toFixed(1)}</strong></td>
                      <td><strong>{review.accuracy.b === null ? "–" : review.accuracy.b.toFixed(1)}</strong></td>
                    </tr>}
                    {CLASSES.map((c) => (
                      <tr key={c} title={CLASS_INFO[c].rule}>
                        <th scope="row"><span className={`cm-cls cm-cls-${c}`}>{CLASS_INFO[c].symbol || "·"}</span> {CLASS_INFO[c].label}</th>
                        <td>{review.counts.w[c]}</td>
                        <td>{review.counts.b[c]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {beginner && <p className="cm-small">{t(lang, "simple.reviewHint")}</p>}
                <p className="cm-muted cm-small" hidden={beginner}>
                  {review.engine}, depth {review.depth}. Expected score comes from the engine's win/draw/loss output. Classes: best = engine's first choice; otherwise under 2 points lost is excellent, 2–5 good, 5–10 inaccuracy, 10–20 mistake, 20+ blunder. Accuracy uses the published Lichess curve on those losses. These are engine judgements at a fixed depth, not a verdict on how humans should play.
                </p>
                <div className="cm-toolbar">
                  <button type="button" onClick={openAnnotated}>Open annotated in analysis</button>
                </div>
              </>
            )}
          </div>

          {review && (
            <div className="cm-panel">
              <h2>Evaluation</h2>
              <EvalGraph tree={source.tree} nodeId={nodeId} store={store} onSelect={(id) => setPly(id === ROOT_ID ? 0 : ids.indexOf(id) + 1)} />
            </div>
          )}

          {review && review.critical.length > 0 && (
            <div className="cm-panel">
              <h2>Critical moments</h2>
              <ol className="cm-critical">
                {review.critical.map((p) => {
                  const m = review.moves[p - 1]!;
                  return (
                    <li key={p}>
                      <button type="button" className="cm-linkish" onClick={() => setPly(p - 1)}>
                        {Math.ceil(p / 2)}
                        {m.color === "w" ? "." : "…"} {m.san}
                      </button>{" "}
                      <span className={`cm-cls cm-cls-${m.cls}`}>{CLASS_INFO[m.cls].label}</span>
                      {beginner ? (
                        m.bestUci && <>. {t(lang, "simple.better", { move: bestSan(m) ?? "" })}</>
                      ) : (
                        <>
                          : {pct(m.before)} → {pct(m.after)} for {m.color === "w" ? "White" : "Black"}
                          {m.bestUci && <>. Engine preferred {bestSan(m)}</>}
                        </>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          )}

          {move && (
            <div className="cm-panel" aria-live="polite">
              <h2>
                {Math.ceil(move.ply / 2)}
                {move.color === "w" ? "." : "…"} {move.san} <span className={`cm-cls cm-cls-${move.cls}`}>{CLASS_INFO[move.cls].symbol} {CLASS_INFO[move.cls].label}</span>
              </h2>
              {beginner && <p className="cm-small">{move.bestUci ? t(lang, "simple.better", { move: bestSan(move) ?? "" }) : t(lang, "simple.wasBest")}</p>}
              {lesson && (
                <details className="cm-lesson" open={beginner}>
                  <summary>{t(lang, "simple.why")}</summary>
                  <p className="cm-habit">
                    <strong>{t(lang, "simple.habit")}</strong>
                    {lesson.habit.text}
                  </p>
                  <p><strong>{lesson.summary}</strong></p>
                  <ul className="cm-small">
                    {lesson.claims.map((c, i) => (
                      <li key={i}>{c.text}</li>
                    ))}
                  </ul>
                  <p className="cm-muted cm-small">From the review's engine results ({review!.engine}, depth {review!.depth}) and the rules of chess; nothing here is guessed.</p>
                </details>
              )}
              <p className="cm-small" hidden={beginner}>
                {move.color === "w" ? "White" : "Black"}'s expected score: {pct(move.before)} before (with best play), {pct(move.after)} after this move
                {move.loss >= 0.005 ? `, a loss of ${Math.round(move.loss * 100)} points` : ""}.
                {move.bestUci ? ` The engine preferred ${bestSan(move)}.` : move.cls === "only" ? " Every other move was much worse." : " This was the engine's first choice."}
              </p>
              <p className="cm-muted cm-small" hidden={beginner}>{CLASS_INFO[move.cls].rule}.</p>
            </div>
          )}

          {review && (
            <div className="cm-panel">
              <h2>Moves</h2>
              <ol className="cm-review-moves">
                {review.moves.map((m) => (
                  <li key={m.ply} className={m.color === "w" ? "cm-white" : "cm-black"}>
                    {m.color === "w" && <span className="cm-muted">{Math.ceil(m.ply / 2)}.</span>}
                    <button type="button" aria-current={ply === m.ply} className={`cm-rmove ${ply === m.ply ? "cm-current" : ""}`} onClick={() => setPly(m.ply)} title={`${CLASS_INFO[m.cls].label}, accuracy ${m.accuracy.toFixed(0)}`}>
                      {m.san}
                      <span className={`cm-cls cm-cls-${m.cls}`}>{CLASS_INFO[m.cls].symbol}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
