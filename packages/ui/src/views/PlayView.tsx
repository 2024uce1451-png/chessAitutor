import { useCallback, useEffect, useRef, useState } from "react";
import { addMove, exportPgnTree, fenAtNode, mainline, newTree, ROOT_ID, statusAtNode, type GameTree, type Square } from "@chessmind/core";
import type { EngineProvider, EngineScore } from "@chessmind/engine";
import {
  STRENGTHS,
  TIME_CONTROLS,
  canMate,
  engineThinkMs,
  flagged,
  formatClock,
  newClock,
  pressClock,
  startClock,
  stopClock,
  timeLeft,
  type ClockState,
} from "@chessmind/analysis";
import { Board } from "../Board";
import { tk } from "../i18n";
import { loadLocal, saveLocal, useT, useWorkbench } from "../workbench";

/** Labels from @chessmind/analysis (play.ts), listed so they get translated. */
const TC_LABEL: Record<string, string> = {
  none: tk("No clock"), "1+0": tk("1 min (bullet)"), "3+2": tk("3 + 2 (blitz)"), "5+0": tk("5 min (blitz)"),
  "10+5": tk("10 + 5 (rapid)"), "15+10": tk("15 + 10 (rapid)"), "30+0": tk("30 min (classical)"),
};
const STRENGTH_LABEL: Record<string, string> = { "1320": tk("1320 (weakest Stockfish allows)"), full: tk("Full strength") };
const REASON: Record<string, string> = {
  checkmate: tk("checkmate"), stalemate: tk("stalemate"), "threefold repetition": tk("threefold repetition"),
  "insufficient material": tk("insufficient material"), "fifty-move rule": tk("fifty-move rule"), time: tk("time"),
  "time, but the opponent cannot mate": tk("time, but the opponent cannot mate"), resignation: tk("resignation"), agreement: tk("agreement"),
};

interface PlayPrefs {
  color: "w" | "b" | "random";
  strength: string;
  tc: string;
}
const PREFS_KEY = "chessmind.play.v1";
const parsePrefs = (raw: unknown): PlayPrefs => {
  const o = (typeof raw === "string" ? JSON.parse(raw) : raw) as Partial<PlayPrefs> | null;
  return {
    color: o?.color === "w" || o?.color === "b" || o?.color === "random" ? o.color : "w",
    strength: STRENGTHS.some((s) => s.id === o?.strength) ? o!.strength! : "1500",
    tc: TIME_CONTROLS.some((t) => t.id === o?.tc) ? o!.tc! : "10+5",
  };
};

interface Game {
  tree: GameTree;
  nodeId: string;
  user: "w" | "b";
  strength: string;
  tc: string;
  clock: ClockState | null;
  result: string | null;
  reason: string;
}

/** Play a game against the engine at a chosen strength, with a chess clock. */
export function PlayView() {
  const wb = useWorkbench();
  const t = useT();
  const [prefs, setPrefsState] = useState<PlayPrefs>(() => loadLocal(PREFS_KEY, parsePrefs, parsePrefs(null)));
  const setPrefs = (p: PlayPrefs) => {
    setPrefsState(p);
    saveLocal(PREFS_KEY, p);
  };
  const [game, setGame] = useState<Game | null>(null);
  const [engine, setEngine] = useState<EngineProvider | null>(null);
  const [thinking, setThinking] = useState(false);
  const [msg, setMsg] = useState("");
  const [, tick] = useState(0);
  const lastScore = useRef<EngineScore | null>(null);
  const token = useRef(0);
  const active = wb.view === "play";

  // The game engine is a separate instance, so strength limits never touch analysis.
  useEffect(() => () => engine?.dispose(), [engine]);

  const start = async () => {
    const choice = wb.engines.find((e) => e.id === wb.engineId) ?? wb.engines[0];
    if (!choice) return;
    engine?.dispose();
    const e = choice.create();
    setMsg(t("Starting the engine…"));
    await e.init();
    const st = STRENGTHS.find((s) => s.id === prefs.strength)!;
    if (e.options.has("UCI_LimitStrength")) await e.setOption("UCI_LimitStrength", st.elo !== null);
    if (st.elo !== null && e.options.has("UCI_Elo")) await e.setOption("UCI_Elo", st.elo);
    setEngine(e);
    setMsg("");
    const user = prefs.color === "random" ? (Math.random() < 0.5 ? "w" : "b") : prefs.color;
    const tc = TIME_CONTROLS.find((x) => x.id === prefs.tc)!;
    const tree = newTree();
    const d = new Date();
    tree.headers = {
      Event: "ChessMind game vs engine",
      Date: `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`,
      White: user === "w" ? "You" : `Stockfish (${st.elo ?? "full strength"})`,
      Black: user === "b" ? "You" : `Stockfish (${st.elo ?? "full strength"})`,
      ...(tc.baseMs !== null ? { TimeControl: `${tc.baseMs / 1000}+${tc.incMs / 1000}` } : {}),
    };
    lastScore.current = null;
    token.current++;
    setGame({ tree, nodeId: ROOT_ID, user, strength: st.id, tc: tc.id, clock: newClock(tc), result: null, reason: "" });
  };

  const finish = useCallback((g: Game, result: string, reason: string): Game => {
    const now = performance.now();
    return { ...g, clock: g.clock ? stopClock(g.clock, now) : null, result, reason, tree: { ...g.tree, headers: { ...g.tree.headers, Result: result } } };
  }, []);

  /** Applies a move, presses the clock and checks for the end of the game. */
  const play = useCallback(
    (g: Game, uci: string): Game | null => {
      const r = addMove(g.tree, g.nodeId, uci);
      if (!r) return null;
      const mover = r.tree.nodes[r.nodeId]!.move!.color;
      const now = performance.now();
      let clock = g.clock;
      if (clock) clock = clock.running ? pressClock(clock, mover, now) : mainline(r.tree).length >= 2 ? startClock(clock, mover === "w" ? "b" : "w", now) : clock;
      let next: Game = { ...g, tree: r.tree, nodeId: r.nodeId, clock };
      const st = statusAtNode(r.tree, r.nodeId);
      if (st.isCheckmate) next = finish(next, mover === "w" ? "1-0" : "0-1", "checkmate");
      else if (st.isDraw)
        next = finish(next, "1/2-1/2", st.isStalemate ? "stalemate" : st.isThreefoldRepetition ? "threefold repetition" : st.isInsufficientMaterial ? "insufficient material" : "fifty-move rule");
      return next;
    },
    [finish],
  );

  const gameRef = useRef(game);
  gameRef.current = game;

  // Engine's turn.
  useEffect(() => {
    const game = gameRef.current;
    if (!game || !engine || game.result) return;
    const fen = fenAtNode(game.tree, game.nodeId);
    const turn = fen.split(" ")[1] as "w" | "b";
    if (turn === game.user) return;
    const my = ++token.current;
    setThinking(true);
    const ply = mainline(game.tree).length;
    const left = game.clock ? timeLeft(game.clock, turn, performance.now()) : null;
    const ms = engineThinkMs(left, game.clock?.incMs ?? 0, ply);
    const ids = mainline(game.tree);
    const h = engine.analyze({ fen, history: { startFen: game.tree.initialFen, moves: ids.map((id) => game.tree.nodes[id]!.move!.uci) }, limits: { movetimeMs: Math.round(ms) } });
    void h.done.then((s) => {
      if (my !== token.current) return;
      setThinking(false);
      if (s.lines[0]) lastScore.current = s.lines[0].scoreWhite;
      const best = s.bestMove ?? s.lines[0]?.pv[0];
      if (!best) return;
      setGame((g) => (g && g.nodeId === game.nodeId ? (play(g, best) ?? g) : g));
    });
    return () => {
      h.stop();
    };
  }, [game?.nodeId, game?.result, game?.tree.initialFen, game?.user, engine, play]);

  // Clock ticks and flag fall.
  useEffect(() => {
    if (!game?.clock?.running || game.result || !active) return;
    const timer = setInterval(() => {
      tick((n) => n + 1);
      setGame((g) => {
        if (!g?.clock || g.result) return g;
        const f = flagged(g.clock, performance.now());
        if (!f) return g;
        token.current++;
        const fen = fenAtNode(g.tree, g.nodeId);
        const winner = f === "w" ? "b" : "w";
        return finish(g, canMate(fen, winner) ? (winner === "w" ? "1-0" : "0-1") : "1/2-1/2", canMate(fen, winner) ? "time" : "time, but the opponent cannot mate");
      });
    }, 100);
    return () => clearInterval(timer);
  }, [game?.clock?.running, game?.result, active, finish]);

  const onMove = (m: { from: Square; to: Square; promotion?: string }) => {
    if (!game || game.result || thinking) return false;
    const fen = fenAtNode(game.tree, game.nodeId);
    if (fen.split(" ")[1] !== game.user) return false;
    const next = play(game, `${m.from}${m.to}${m.promotion ?? ""}`);
    if (next) setGame(next);
    return false;
  };

  const resign = () => {
    if (!game || game.result) return;
    token.current++;
    setMsg("");
    setGame(finish(game, game.user === "w" ? "0-1" : "1-0", "resignation"));
  };
  const offerDraw = () => {
    if (!game || game.result) return;
    const s = lastScore.current;
    const ply = mainline(game.tree).length;
    // The engine accepts only a level position, from its own last evaluation, after move 20.
    const level = s && s.kind === "cp" && Math.abs(s.value) <= 30;
    if (ply >= 40 && level) {
      token.current++;
      setMsg("");
      setGame(finish(game, "1/2-1/2", "agreement"));
    }
    else setMsg(ply < 40 ? t("The engine declines draws before move 20.") : t("The engine declines: by its evaluation the position is not level."));
  };

  const saveAndReview = async () => {
    if (!game || !wb.db) return;
    const r = await wb.db.addGame({ pgn: exportPgnTree(game.tree), source: "manual", tags: ["vs engine"] });
    if ("error" in r) return setMsg(r.error);
    wb.libraryChanged();
    wb.setReviewGame(r.id);
    wb.setView("review");
  };

  const now = performance.now();
  const fen = game ? fenAtNode(game.tree, game.nodeId) : newTree().initialFen;
  const last = game ? game.tree.nodes[game.nodeId]?.move : undefined;
  const clockFor = (side: "w" | "b") =>
    game?.clock ? (
      <div className={`cm-clock${game.clock.running === side ? " cm-clock-on" : ""}${timeLeft(game.clock, side, now) < 20_000 ? " cm-clock-low" : ""}`} aria-label={side === "w" ? t("White clock") : t("Black clock")}>
        {side === game.user ? t("You") : t("Engine")} · {formatClock(timeLeft(game.clock, side, now))}
      </div>
    ) : null;
  const top = game ? (game.user === "w" ? "b" : "w") : "b";

  return (
    <div className="cm-view">
      <div className="cm-main">
        <section className="cm-board-col" aria-label={t("Game board")}>
          {clockFor(top)}
          <Board
            fen={fen}
            orientation={game?.user ?? (prefs.color === "b" ? "b" : "w")}
            movable={game && !game.result && !thinking ? game.user : "none"}
            onMove={onMove}
            lastMove={last ? { from: last.from, to: last.to } : null}
            theme={wb.board.theme}
            showCoordinates={wb.board.coordinates}
            showLegalHints={wb.board.legalHints}
            animate={wb.board.animate}
            label={t("Game board")}
          />
          {clockFor(top === "w" ? "b" : "w")}
          <p className="cm-status" role="status" aria-live="polite">
            {!game
              ? t("Choose your settings and start a game.")
              : game.result
                ? t("Game over: {result} ({reason}).", { result: game.result, reason: t(REASON[game.reason] ?? game.reason) })
                : thinking
                  ? t("Engine is thinking…")
                  : t("Your move.")}{" "}
            {msg}
          </p>
          {game && !game.result && (
            <div className="cm-toolbar">
              <button type="button" onClick={offerDraw}>{t("Offer draw")}</button>
              <button type="button" onClick={resign}>{t("Resign")}</button>
            </div>
          )}
          {game?.result && (
            <div className="cm-toolbar">
              <button type="button" onClick={() => void saveAndReview()} disabled={!wb.db}>{t("Save and review")}</button>
              <button type="button" onClick={() => wb.openInAnalysis(game.tree, game.nodeId)}>{t("Open in analysis")}</button>
              <button type="button" onClick={() => void start()}>{t("Play again")}</button>
            </div>
          )}
        </section>
        <section className="cm-side">
          <div className="cm-panel">
            <h2>{t("Play the engine")}</h2>
            <div className="cm-settings">
              <label className="cm-setting">
                <span className="cm-setting-label">{t("You play")}</span>
                <select value={prefs.color} onChange={(e) => setPrefs({ ...prefs, color: e.target.value as PlayPrefs["color"] })}>
                  <option value="w">{t("White")}</option>
                  <option value="b">{t("Black")}</option>
                  <option value="random">{t("Random")}</option>
                </select>
              </label>
              <label className="cm-setting">
                <span className="cm-setting-label">{t("Engine strength (Stockfish Elo)")}</span>
                <select value={prefs.strength} onChange={(e) => setPrefs({ ...prefs, strength: e.target.value })}>
                  {STRENGTHS.map((s) => <option key={s.id} value={s.id}>{STRENGTH_LABEL[s.id] ? t(STRENGTH_LABEL[s.id]!) : s.label}</option>)}
                </select>
              </label>
              <label className="cm-setting">
                <span className="cm-setting-label">{t("Time control")}</span>
                <select value={prefs.tc} onChange={(e) => setPrefs({ ...prefs, tc: e.target.value })}>
                  {TIME_CONTROLS.map((x) => <option key={x.id} value={x.id}>{TC_LABEL[x.id] ? t(TC_LABEL[x.id]!) : x.label}</option>)}
                </select>
              </label>
              <div className="cm-toolbar">
                <button type="button" onClick={() => void start()} disabled={thinking}>{game && !game.result ? t("Restart") : t("Start game")}</button>
              </div>
              <p className="cm-muted cm-small">
                {t("Strength uses Stockfish's UCI_Elo setting, which Stockfish calibrates against engines at its own time controls; it is not a FIDE or online rating. The clock starts after both sides have moved. The engine plays on its own engine instance, so your analysis settings are untouched.")}
              </p>
            </div>
          </div>
          {game && (
            <div className="cm-panel">
              <h2>{t("Moves")}</h2>
              <p className="cm-small cm-pgn">{exportPgnTree(game.tree).split("\n\n").slice(1).join(" ") || t("No moves yet.")}</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
