import { useCallback, useEffect, useMemo, useState } from "react";
import { ENDGAMES, weaknessReport, type GameReview, type ReviewedGame, type Weakness, type WeaknessReport } from "@chessmind/analysis";
import { intlLocale, makeT, tk, type Params, type TFunc } from "../i18n";
import { endgameTitle, weaknessText } from "../labels";
import { useT, useWorkbench, type ViewId } from "../workbench";

interface Task {
  id: string;
  /** English text, as made; kept so plans saved before translation still show. */
  text: string;
  why: string;
  view: ViewId;
  /** How to word the task in any language: an English key and its numbers. */
  msg?: [string, Params?];
  /** Either a key with numbers, or the weakness the task comes from. */
  whyMsg?: [string, Params?];
  weakness?: Pick<Weakness, "id" | "title" | "detail" | "params" | "score" | "train">;
}

const EN = makeT("en");

/** The task in the interface language (plans saved before translation keep their English text). */
export function taskText(task: Task, t: TFunc): { text: string; why: string } {
  let params = task.msg?.[1];
  // The endgame task names exercises by id; their titles are translated.
  if (task.id === "endgame" && params) {
    const title = (id: unknown) => {
      const e = ENDGAMES.find((x) => x.id === id);
      return e ? endgameTitle(e, t) : String(id);
    };
    params = { first: title(params.first), second: title(params.second) };
  }
  return {
    text: task.msg ? t(task.msg[0], params) : task.text,
    why: task.weakness ? weaknessText(task.weakness, t).detail : task.whyMsg ? t(task.whyMsg[0], task.whyMsg[1]) : task.why,
  };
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
  const add = (id: string, view: ViewId, msg: [string, Params?], why: [string, Params?] | Weakness) => {
    const task: Task = { id, view, msg, text: "", why: "" };
    task.text = taskText(task, EN).text;
    if (Array.isArray(why)) {
      task.whyMsg = why;
      task.why = EN(why[0], why[1]);
    } else {
      task.weakness = { id: why.id, title: why.title, detail: why.detail, params: why.params, score: why.score, train: why.train };
      task.why = why.detail;
    }
    tasks.push(task);
  };
  if (unreviewed > 0)
    add("review", "train", [tk("Review {n} of your unreviewed games"), { n: Math.min(unreviewed, 10) }], [
      unreviewed === 1
        ? tk("1 game in your library has no review yet; every other number here depends on reviews.")
        : tk("{n} games in your library have no review yet; every other number here depends on reviews."),
      { n: unreviewed },
    ]);
  for (const w of r.weaknesses.slice(0, 3)) {
    if (w.id === "tactics" || w.id === "hanging")
      add(`puzzles-${w.id}`, "train", puzzlesDue > 0 ? [tk("Solve your {n} due puzzles"), { n: Math.min(puzzlesDue, 15) }] : [tk("Find puzzles in your reviewed games and solve them")], w);
    else if (w.id === "phase-endgame") {
      const ex = ENDGAMES.find((e) => e.id === "krk")!;
      add("endgame", "train", [tk("Practise the endgame exercises, starting with \"{first}\" and \"{second}\""), { first: ex.id, second: "kpk" }], w);
    } else if (w.id === "phase-opening" || w.id === "opening-line")
      add("openings", "train", repertoires ? [tk("Drill your repertoire twice this week")] : [tk("Build a repertoire for the openings you play and drill it")], w);
    else if (w.id === "phase-middlegame")
      add("middlegame", "play", [tk("Play one slow game (15 + 10) against the engine, then review it and read the coach's explanation of your worst move")], w);
    else if (w.id === "blunders")
      add("blunders", "play", [tk("Before every move in your next games, ask: what does my opponent's last move attack, and what does my move leave undefended?")], w);
  }
  if (r.games > 0) add("explain", "review", [tk("Pick one critical moment from a reviewed game and ask the coach to explain it at your level")], [tk("Understanding why a move fails sticks better than knowing the best move.")]);
  if (!tasks.length) add("start", "library", [tk("Import your games in the Library (Lichess or Chess.com username)")], [tk("The plan is built from your own games.")]);
  return tasks;
}

/** Coaching plan and progress. */
export function CoachView() {
  const wb = useWorkbench();
  const t = useT();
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

  if (!db) return <div className="cm-view cm-narrow"><section className="cm-panel"><p className="cm-muted">{wb.dbStatus || t("Opening the local library…")}</p></section></div>;
  if (!data) return <div className="cm-view cm-narrow"><section className="cm-panel"><p className="cm-muted">{t("Loading…")}</p></section></div>;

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
          <h2>{t("Your training plan")}</h2>
          <button type="button" onClick={() => void savePlan({ createdAt: new Date().toISOString(), tasks: fresh, done: [] })}>{plan ? t("Make a new plan from my latest data") : t("Start this plan")}</button>
        </div>
        {plan && <p className="cm-muted cm-small">{t("Plan made {date}. {done} of {total} done.", { date: new Date(plan.createdAt).toLocaleDateString(intlLocale(t.lang)), done: plan.done.length, total: plan.tasks.length })}</p>}
        <ol className="cm-plan">
          {tasks.map((task) => {
            const tt = taskText(task, t);
            return (
              <li key={task.id}>
                {plan && (
                  <input
                    type="checkbox"
                    aria-label={t("Done: {task}", { task: tt.text })}
                    checked={plan.done.includes(task.id)}
                    onChange={(e) => void savePlan({ ...plan, done: e.target.checked ? [...plan.done, task.id] : plan.done.filter((x) => x !== task.id) })}
                  />
                )}{" "}
                <strong>{tt.text}</strong>{" "}
                <button type="button" className="cm-linkish" onClick={() => wb.setView(task.view)}>{t("Go →")}</button>
                <div className="cm-muted cm-small">{t("Why: {reason}", { reason: tt.why })}</div>
              </li>
            );
          })}
        </ol>
        <p className="cm-muted cm-small">{t("The plan follows fixed rules from your reviewed games (see My weaknesses under Train), so you can always see why a task is there.")}</p>
      </section>

      <section className="cm-panel">
        <h2>{t("Progress")}</h2>
        <table className="cm-table">
          <tbody>
            <tr><th scope="row">{t("Reviewed games")}</th><td>{t("{n} ({m} not reviewed)", { n: r.games, m: data.unreviewed })}</td></tr>
            <tr><th scope="row">{t("Accuracy, all reviewed games")}</th><td>{r.accuracy?.toFixed(1) ?? "–"}</td></tr>
            <tr><th scope="row">{t("Accuracy, last 5 games")}</th><td>{ra?.toFixed(1) ?? "–"}{ra !== null && ba !== null ? ` (${t("previous 5: {n}", { n: ba.toFixed(1) })}, ${ra >= ba ? "+" : ""}${(ra - ba).toFixed(1)})` : ""}</td></tr>
            <tr><th scope="row">{t("Blunders per game")}</th><td>{r.games ? (r.counts.blunder / r.games).toFixed(2) : "–"}</td></tr>
            <tr><th scope="row">{t("Puzzles")}</th><td>{t("{total} in your set, {due} due; {solved} solved of {attempts} attempts", { total: data.puzzles.total, due: data.due, solved: data.puzzles.solved, attempts: data.puzzles.attempts })}{data.puzzles.attempts ? ` (${Math.round((data.puzzles.solved / data.puzzles.attempts) * 100)}%)` : ""}</td></tr>
            <tr><th scope="row">{t("Repertoires")}</th><td>{data.reps}</td></tr>
          </tbody>
        </table>
        <p className="cm-muted cm-small">{t("Accuracy depends on the engine depth used for each review; compare games reviewed at similar depths.")}</p>
      </section>
    </div>
  );
}
