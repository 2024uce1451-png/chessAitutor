import { useCallback, useEffect, useRef, useState } from "react";
import { applyMove, gameStatus, sideToMove, type Square } from "@chessmind/core";
import { searchToDepth } from "@chessmind/engine";
import { ENDGAMES, probeTablebase, type EndgameExercise, type TbResult } from "@chessmind/analysis";
import { Board } from "../Board";
import { describeTbT, endgameHint, endgameTitle } from "../labels";
import { useT, useWorkbench } from "../workbench";


/**
 * Endgame practice against the engine. After every move the Lichess
 * tablebase says whether the position is still won (or still drawn when
 * defending); the defender's moves come from the tablebase when it answers,
 * otherwise from the engine.
 */
export function EndgameTrainer() {
  const wb = useWorkbench();
  const t = useT();
  const [ex, setEx] = useState<EndgameExercise>(ENDGAMES[0]!);
  const [fens, setFens] = useState<string[]>([ENDGAMES[0]!.fen]);
  const [tb, setTb] = useState<TbResult | null>(null);
  const [tbError, setTbError] = useState("");
  const [note, setNote] = useState("");
  const [thinking, setThinking] = useState(false);
  const alive = useRef(0);
  const fen = fens[fens.length - 1]!;
  const history = fens;
  const status = gameStatus(fen, history);
  const turn = sideToMove(fen);
  const userTurn = turn === ex.user;

  const reset = (e: EndgameExercise) => {
    alive.current++;
    setEx(e);
    setFens([e.fen]);
    setNote("");
    setTb(null);
  };

  // Tablebase verdict for every position.
  useEffect(() => {
    const ctl = new AbortController();
    setTbError("");
    probeTablebase(fen, { signal: ctl.signal }).then(setTb, (e: unknown) => {
      if (!ctl.signal.aborted) {
        setTb(null);
        setTbError(e instanceof Error ? e.message : String(e));
      }
    });
    return () => ctl.abort();
  }, [fen]);

  // The trainer's move.
  const reply = useCallback(async (from: string[]) => {
    const cur = from[from.length - 1]!;
    const token = ++alive.current;
    setThinking(true);
    let uci: string | null = null;
    try {
      const r = await probeTablebase(cur);
      uci = r.moves[0]?.uci ?? null;
    } catch {
      /* fall back to the engine */
    }
    if (!uci && wb.engine) {
      const s = await searchToDepth(wb.engine, { fen: cur, limits: { depth: 18 } });
      uci = s.lines[0]?.pv[0] ?? null;
    }
    if (token !== alive.current) return;
    setThinking(false);
    const m = uci ? applyMove(cur, uci) : null;
    if (m) setFens([...from, m.fenAfter]);
  }, [wb.engine]);

  useEffect(() => {
    if (!status.isGameOver && !userTurn && !thinking) void reply(fens);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fens]);

  const onMove = (m: { from: Square; to: Square; promotion?: string }) => {
    if (!userTurn || status.isGameOver || thinking) return false;
    const before = tb;
    const played = applyMove(fen, `${m.from}${m.to}${m.promotion ?? ""}`);
    if (!played) return false;
    const after = before?.moves.find((x) => x.uci === played.uci);
    if (after) {
      // `after.category` is from the opponent's point of view.
      if (ex.goal === "win" && before?.category === "win" && after.category !== "loss") setNote(t("{move} lets the win slip (tablebase). Take it back and try again.", { move: played.san }));
      else if (ex.goal === "draw" && (before?.category === "draw" || before?.category === "blessed-loss") && after.category === "win") setNote(t("{move} loses (tablebase). Take it back and find the drawing move.", { move: played.san }));
      else if (ex.goal === "win" && before?.category === "win" && before.dtm !== null && after.dtm !== null) {
        const best = before.moves[0]!;
        setNote(best.uci === played.uci ? t("{move}: the fastest win.", { move: played.san }) : t("{move} still wins. Fastest was {best}.", { move: played.san, best: best.san }));
      } else setNote("");
    } else setNote("");
    setFens([...fens, played.fenAfter]);
    return false;
  };

  const undo = () => {
    alive.current++;
    setThinking(false);
    // Back to the user's last turn.
    let n = fens.length - 1;
    while (n > 0) {
      n--;
      if (sideToMove(fens[n]!) === ex.user) break;
    }
    setFens(fens.slice(0, n + 1));
    setNote("");
  };

  const result = status.isCheckmate
    ? turn === ex.user ? t("You were checkmated.") : t("Checkmate. Well done!")
    : status.isDraw
      ? ex.goal === "draw" ? t("Draw: you held it.") : t("Draw. The win slipped away; try again.")
      : null;

  return (
    <div className="cm-main">
      <section className="cm-board-col" aria-label={t("Endgame board")}>
        <Board fen={fen} orientation={ex.user} movable={userTurn && !result ? ex.user : "none"} onMove={onMove} theme={wb.board.theme} showCoordinates={wb.board.coordinates} showLegalHints={wb.board.legalHints} animate={wb.board.animate} label={t("Endgame board")} />
        <div className="cm-toolbar">
          <button type="button" onClick={undo} disabled={fens.length < 2}>{t("Take back")}</button>
          <button type="button" onClick={() => reset(ex)}>{t("Restart")}</button>
        </div>
        <p className="cm-status" role="status" aria-live="polite">
          {result ?? (thinking ? t("Trainer is thinking…") : userTurn ? t("Your move.") : "")} {note}
        </p>
      </section>
      <section className="cm-side">
        <div className="cm-panel">
          <h2>{t("Endgame practice")}</h2>
          <label className="cm-setting">
            <span className="cm-setting-label">{t("Exercise")}</span>
            <select value={ex.id} onChange={(e) => reset(ENDGAMES.find((x) => x.id === e.target.value)!)}>
              {ENDGAMES.map((e) => <option key={e.id} value={e.id}>{endgameTitle(e, t)} ({e.goal === "win" ? t("win it") : t("hold the draw")})</option>)}
            </select>
          </label>
          <p className="cm-small">{endgameHint(ex, t)}</p>
        </div>
        <div className="cm-panel">
          <h2>{t("Tablebase")}</h2>
          {tb ? <p className="cm-small">{describeTbT(tb, turn, t)}</p> : tbError ? <p className="cm-warn cm-small">{t("Tablebase unavailable ({error}). The trainer uses the engine instead, and moves are not judged.", { error: tbError })}</p> : <p className="cm-muted cm-small">{t("Asking the tablebase…")}</p>}
          <p className="cm-muted cm-small">{t("Exact results from the Lichess tablebase (Syzygy, up to 7 pieces), fetched online for each position. Only the position is sent.")}</p>
        </div>
      </section>
    </div>
  );
}
