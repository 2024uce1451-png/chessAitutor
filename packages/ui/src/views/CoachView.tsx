import { useCallback, useEffect, useMemo, useState } from "react";
import { ENDGAMES, weaknessReport, type GameReview, type ReviewedGame, type WeaknessReport } from "@chessmind/analysis";
import { useWorkbench, type ViewId } from "../workbench";

interface Task {
  id: string;
  text: string;
  why: string;
  view: ViewId;
}

interface StoredPlan {
  createdAt: string;
  tasks: Task[];
  done: string[];
}

const PLAN_KEY = "coach.plan";

/**
 * A training plan built by fixed rules from the weakness report: each task
 * says which numbers it comes from. No AI model is involved, so the plan is
 * the same for the same data.
 */
export function buildPlan(r: WeaknessReport, unreviewed: number, puzzlesDue: number, repertoires: number): Task[] {
  const tasks: Task[] = [];
  if (unreviewed > 0) tasks.push({ id: "review", text: `Review ${Math.min(unreviewed, 10)} of your unreviewed games`, why: `${unreviewed} game${unreviewed === 1 ? "" : "s"} in your library ${unreviewed === 1 ? "has" : "have"} no review yet; every other number here depends on reviews.`, view: "train" });
  for (const w of r.weaknesses.slice(0, 3)) {
    if (w.id === "tactics" || w.id === "hanging")
      tasks.push({ id: `puzzles-${w.id}`, text: puzzlesDue > 0 ? `Solve your ${Math.min(puzzlesDue, 15)} due puzzles` : "Find puzzles in your reviewed games and solve them", why: w.detail, view: "train" });
    else if (w.id === "phase-endgame") {
      const ex = ENDGAMES.find((e) => e.id === "krk")!;
      tasks.push({ id: "endgame", text: `Practise the endgame exercises, starting with "${ex.title}" and "King and pawn"`, why: w.detail, view: "train" });
    } else if (w.id === "phase-opening" || w.id === "opening-line")
      tasks.push({ id: "openings", text: repertoires ? "Drill your repertoire twice this week" : "Build a repertoire for the openings you play and drill it", why: w.detail, view: "train" });
    else if (w.id === "phase-middlegame")
      tasks.push({ id: "middlegame", text: "Play one slow game (15 + 10) against the engine, then review it and read the coach's explanation of your worst move", why: w.detail, view: "play" });
    else if (w.id === "blunders")
      tasks.push({ id: "blunders", text: "Before every move in your next games, ask: what does my opponent's last move attack, and what does my move leave undefended?", why: w.detail, view: "play" });
  }
  if (r.games > 0) tasks.push({ id: "explain", text: "Pick one critical moment from a reviewed game and ask the coach to explain it at your level", why: "Understanding why a move fails sticks better than knowing the best move.", view: "review" });
  if (!tasks.length) tasks.push({ id: "start", text: "Import your games in the Library (Lichess or Chess.com username)", why: "The plan is built from your own games.", view: "library" });
  return tasks;
}

/** Coaching plan and progress. */
export function CoachView() {
  const wb = useWorkbench();
  const db = wb.db;
  const [data, setData] = useState<{ report: WeaknessReport; unreviewed: number; due: number; puzzles: { attempts: number; solved: number; total: number }; reps: number } | null>(null);
  const [plan, setPlan] = useState<StoredPlan | null>(null);

  const load = useCallback(async () => {
    if (!db) return;
    const { games } = await db.listGames({ limit: 100000 });
    const reviews = new Map((await db.allReviews<GameReview>()).map((r) => [r.gameId, r.data]));
    const reviewed: ReviewedGame[] = [];
    for (const g of games) {
      const r = reviews.get(g.id);
      if (r && Array.isArray(r.moves)) reviewed.push({ gameId: g.id, date: g.date || r.createdAt, myColor: g.myColor, opening: g.opening || g.eco, review: r });
    }
    const all = await db.allPuzzles();
    const due = (await db.duePuzzles(1000)).length;
    const reps = (await db.listRepertoires()).length;
    setData({
      report: weaknessReport(reviewed),
      unreviewed: games.length - reviewed.length,
      due,
      puzzles: { attempts: all.reduce((a, p) => a + p.attempts, 0), solved: all.reduce((a, p) => a + p.solved, 0), total: all.length },
      reps,
    });
    setPlan(await db.getKv<StoredPlan>(PLAN_KEY));
  }, [db]);

  useEffect(() => {
    void load();
  }, [load, wb.libraryVersion]);

  const fresh = useMemo(() => (data ? buildPlan(data.report, data.unreviewed, data.due, data.reps) : []), [data]);

  const savePlan = async (p: StoredPlan) => {
    setPlan(p);
    await db?.setKv(PLAN_KEY, p);
  };

  if (!db) return <div className="cm-view cm-narrow"><section className="cm-panel"><p className="cm-muted">{wb.dbStatus || "Opening the local library…"}</p></section></div>;
  if (!data) return <div className="cm-view cm-narrow"><section className="cm-panel"><p className="cm-muted">Loading…</p></section></div>;

  const r = data.report;
  const trend = r.trend;
  const recent = trend.slice(-5);
  const before = trend.slice(-10, -5);
  const avg = (xs: { accuracy: number }[]) => (xs.length ? xs.reduce((a, b) => a + b.accuracy, 0) / xs.length : null);
  const ra = avg(recent);
  const ba = avg(before);
  const tasks = plan?.tasks ?? fresh;

  return (
    <div className="cm-view cm-wide">
      <section className="cm-panel">
        <div className="cm-panel-head">
          <h2>Your training plan</h2>
          <button type="button" onClick={() => void savePlan({ createdAt: new Date().toISOString(), tasks: fresh, done: [] })}>{plan ? "Make a new plan from my latest data" : "Start this plan"}</button>
        </div>
        {plan && <p className="cm-muted cm-small">Plan made {new Date(plan.createdAt).toLocaleDateString()}. {plan.done.length} of {plan.tasks.length} done.</p>}
        <ol className="cm-plan">
          {tasks.map((t) => (
            <li key={t.id}>
              {plan && (
                <input
                  type="checkbox"
                  aria-label={`Done: ${t.text}`}
                  checked={plan.done.includes(t.id)}
                  onChange={(e) => void savePlan({ ...plan, done: e.target.checked ? [...plan.done, t.id] : plan.done.filter((x) => x !== t.id) })}
                />
              )}{" "}
              <strong>{t.text}</strong>{" "}
              <button type="button" className="cm-linkish" onClick={() => wb.setView(t.view)}>Go →</button>
              <div className="cm-muted cm-small">Why: {t.why}</div>
            </li>
          ))}
        </ol>
        <p className="cm-muted cm-small">The plan follows fixed rules from your reviewed games (see My weaknesses under Train), so you can always see why a task is there.</p>
      </section>

      <section className="cm-panel">
        <h2>Progress</h2>
        <table className="cm-table">
          <tbody>
            <tr><th scope="row">Reviewed games</th><td>{r.games} ({data.unreviewed} not reviewed)</td></tr>
            <tr><th scope="row">Accuracy, all reviewed games</th><td>{r.accuracy?.toFixed(1) ?? "–"}</td></tr>
            <tr><th scope="row">Accuracy, last 5 games</th><td>{ra?.toFixed(1) ?? "–"}{ra !== null && ba !== null ? ` (previous 5: ${ba.toFixed(1)}, ${ra >= ba ? "+" : ""}${(ra - ba).toFixed(1)})` : ""}</td></tr>
            <tr><th scope="row">Blunders per game</th><td>{r.games ? (r.counts.blunder / r.games).toFixed(2) : "–"}</td></tr>
            <tr><th scope="row">Puzzles</th><td>{data.puzzles.total} in your set, {data.due} due; {data.puzzles.solved} solved of {data.puzzles.attempts} attempts{data.puzzles.attempts ? ` (${Math.round((data.puzzles.solved / data.puzzles.attempts) * 100)}%)` : ""}</td></tr>
            <tr><th scope="row">Repertoires</th><td>{data.reps}</td></tr>
          </tbody>
        </table>
        <p className="cm-muted cm-small">Accuracy depends on the engine depth used for each review; compare games reviewed at similar depths.</p>
      </section>
    </div>
  );
}
