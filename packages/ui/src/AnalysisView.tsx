import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ROOT_ID,
  START_FEN,
  addMove,
  deleteFrom,
  exportPgnTree,
  fenAtNode,
  importFen,
  importPgnTree,
  lineFrom,
  mainline,
  makeMainline,
  movesTo,
  newTree,
  parseUciMove,
  promoteVariation,
  setComment,
  statusAtNode,
  toggleNag,
  type Color,
  type GameTree,
  type MoveInput,
} from "@chessmind/core";
import {
  DEFAULT_ENGINE_SETTINGS,

  evalFromSnapshot,
  hashChoices,
  limitsFor,
  nearestChoice,
  parseEngineSettings,
  recordEval,
  threadChoices,
  type EngineProvider,
  type EngineSettings,
  type EvalStore,
  type StoredEval,
} from "@chessmind/engine";
import { EngineSettingsPanel } from "./EngineSettingsPanel";
import { useT, useWorkbench, type GameState } from "./workbench";
import { describeLimitT } from "./EngineSettingsPanel";
import { Board, type BoardArrow } from "./Board";
import { EvalBar } from "./EvalBar";
import { EngineLines } from "./EngineLines";
import { MoveTree } from "./MoveTree";
import { AnnotationPanel } from "./AnnotationPanel";
import { EvalGraph, graphLine } from "./EvalGraph";
import { useLinePass } from "./useLinePass";
import { useEngineAnalysis } from "./useEngineAnalysis";
import { TutorPanel } from "./TutorPanel";

const ARROW_COLORS = ["#15781b", "#1d6bd6", "#8a4baf", "#b56a00", "#6b6b6b"];

/** The analysis board: game tree, engine lines, evaluation graph, annotations and PGN/FEN. */
export function AnalysisView() {
  const wb = useWorkbench();
  const beginner = wb.level === "beginner";
  const t = useT();
  const {
    engine,
    settings,
    setSettings,
    applied,
    restartKey,
    threadOpts,
    hashOpts,
    hardwareThreads,
    clearHash,
    evals,
    storeEval,
    board,
    setBoard,
    message,
    setMessage,
  } = wb;
  const { tree, nodeId, past } = wb.game;
  const setState = wb.setGame;
  const showArrows = board.arrows;
  const setShowArrows = (v: boolean) => setBoard({ ...board, arrows: v });
  const [orientation, setOrientation] = useState<Color>("w");
  const [enabled, setEnabled] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [importText, setImportText] = useState("");
  const [passDepth, setPassDepth] = useState(16);
  const pass = useLinePass(engine, storeEval);
  const [coachBusy, setCoachBusy] = useState(false);
  const active = wb.view === "analyse";

  const fen = fenAtNode(tree, nodeId);
  const status = useMemo(() => statusAtNode(tree, nodeId), [tree, nodeId]);
  const pathMoves = useMemo(() => movesTo(tree, nodeId), [tree, nodeId]);
  const history = useMemo(
    () => ({ startFen: tree.initialFen, moves: pathMoves.map((m) => m.uci) }),
    [tree.initialFen, pathMoves],
  );
  const { snapshot, error } = useEngineAnalysis(engine, fen, history, {
    enabled: active && enabled && !status.isGameOver && !pass.running && !coachBusy,
    multiPv: settings.multiPv,
    limits: limitsFor(settings.limit),
    restartKey,
  });

  const lastMove = tree.nodes[nodeId]?.move;

  // Live analysis results are stored as they deepen, so the graph fills in as you browse.
  useEffect(() => {
    if (!snapshot || snapshot.fen !== fen) return;
    const ev = evalFromSnapshot(snapshot);
    if (ev) storeEval(ev);
  }, [snapshot, fen, storeEval]);

  const arrows: BoardArrow[] = useMemo(() => {
    if (!showArrows || !snapshot || snapshot.fen !== fen) return [];
    return snapshot.lines.flatMap((l, i) => {
      const m = l.pv[0] ? parseUciMove(l.pv[0]) : null;
      return m ? [{ from: m.from, to: m.to, color: ARROW_COLORS[i % ARROW_COLORS.length], weight: i === 0 ? 1 : 0.45 }] : [];
    });
  }, [showArrows, snapshot, fen]);

  /** Applies an edit to the tree, remembering the old tree for undo. */
  /** `detach`: the result is a different game, no longer linked to its library entry. */
  const edit = useCallback((next: GameTree, nextNode: string, detach = false) => {
    setState((cur: GameState) => ({
      tree: next,
      nodeId: nextNode,
      past: next === cur.tree ? cur.past : [...cur.past.slice(-99), cur.tree],
      ...(!detach && cur.libraryId !== undefined ? { libraryId: cur.libraryId } : {}),
    }));
  }, []);

  const onMove = useCallback(
    (mv: MoveInput | string) => {
      const r = addMove(tree, nodeId, mv);
      if (!r) {
        setMessage(t("Illegal move."));
        return false;
      }
      edit(r.tree, r.nodeId);
      const isVariation = !r.existing && tree.nodes[nodeId]!.children.length > 0;
      const params = { move: r.move.san };
      setMessage(
        r.move.color === "w"
          ? isVariation ? t("White played {move} (new variation).", params) : t("White played {move}.", params)
          : isVariation ? t("Black played {move} (new variation).", params) : t("Black played {move}.", params),
      );
      return true;
    },
    [tree, nodeId, edit, t],
  );

  const select = useCallback((id: string) => setState((cur: GameState) => (cur.tree.nodes[id] ? { ...cur, nodeId: id } : cur)), []);
  const node = tree.nodes[nodeId]!;
  const parentId = node.parentId;
  const siblings = parentId ? tree.nodes[parentId]!.children : [nodeId];
  const sibIdx = siblings.indexOf(nodeId);
  const lineEnd = useMemo(() => lineFrom(tree, nodeId).at(-1) ?? nodeId, [tree, nodeId]);

  const undo = useCallback(() => {
    setState((cur: GameState) => {
      const prev = cur.past[cur.past.length - 1];
      if (!prev) return cur;
      return { ...cur, tree: prev, nodeId: prev.nodes[cur.nodeId] ? cur.nodeId : ROOT_ID, past: cur.past.slice(0, -1) };
    });
    setMessage("");
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!active) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.closest(".cm-board") || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") undo();
      else if (e.ctrlKey || e.metaKey || e.altKey) return;
      else if (e.key === "ArrowLeft") parentId && select(parentId);
      else if (e.key === "ArrowRight") node.children[0] && select(node.children[0]);
      else if (e.key === "ArrowUp") sibIdx > 0 && select(siblings[sibIdx - 1]!);
      else if (e.key === "ArrowDown") sibIdx < siblings.length - 1 && select(siblings[sibIdx + 1]!);
      else if (e.key === "Home") select(ROOT_ID);
      else if (e.key === "End") select(lineEnd);
      else if (e.key === "f") setOrientation((o) => (o === "w" ? "b" : "w"));
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, select, undo, parentId, node, siblings, sibIdx, lineEnd]);

  // Keep the selected move visible in the move list.
  useEffect(() => {
    document.querySelector(`.cm-movetree [data-node="${nodeId}"]`)?.scrollIntoView({ block: "nearest" });
  }, [nodeId]);

  const doImport = () => {
    const text = importText.trim();
    if (!text) return;
    const looksLikeFen = /^[rnbqkpRNBQKP1-8]+(\/[rnbqkpRNBQKP1-8]+){7}\s/.test(text);
    if (looksLikeFen) {
      const r = importFen(text);
      if (!r.ok) {
        setMessage(t("Import failed: {error}", { error: r.error }));
        return;
      }
      edit(newTree(r.game.initialFen), ROOT_ID, true);
      setMessage(t("Position loaded from FEN."));
      return;
    }
    const r = importPgnTree(text);
    if (!r.ok) {
      setMessage(t("Import failed: {error}", { error: r.error }));
      return;
    }
    const main = mainline(r.tree);
    const variations = Object.keys(r.tree.nodes).length - 1 - main.length;
    edit(r.tree, main.at(-1) ?? ROOT_ID, true);
    setMessage(
      variations
        ? t("Game loaded: {plies} half-moves, {more} more in variations.", { plies: main.length, more: variations })
        : t("Game loaded: {plies} half-moves.", { plies: main.length }),
    );
  };

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setMessage(t("{what} copied to clipboard.", { what }));
    } catch {
      setImportText(text);
      setMessage(t("{what} placed in the text box (clipboard unavailable).", { what }));
    }
  };

  const saveToLibrary = async () => {
    const db = wb.db;
    if (!db) return;
    const pgn = exportPgnTree(tree);
    const id = wb.game.libraryId;
    if (id !== undefined && (await db.getGame(id))) {
      const r = await db.updateGamePgn(id, pgn);
      setMessage("error" in r ? t("Could not save: {error}", { error: r.error }) : t("Saved to the library (game updated)."));
    } else {
      const r = await db.addGame({ pgn, source: "manual" });
      if ("error" in r) setMessage(t("Could not save: {error}", { error: r.error }));
      else {
        setState((cur: GameState) => ({ ...cur, libraryId: r.id }));
        setMessage(t("Saved to the library."));
      }
    }
    wb.libraryChanged();
  };

  const download = () => {
    const blob = new Blob([exportPgnTree(tree)], { type: "application/x-chess-pgn" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "chessmind-game.pgn";
    a.click();
    URL.revokeObjectURL(url);
  };

  const statusText = status.isCheckmate
    ? status.result === "1-0" ? t("Checkmate. White wins.") : t("Checkmate. Black wins.")
    : status.isStalemate
      ? t("Stalemate. Draw.")
      : status.isThreefoldRepetition
        ? t("Draw by threefold repetition.")
        : status.isInsufficientMaterial
          ? t("Draw by insufficient material.")
          : status.isFiftyMoveRule
            ? t("Draw by the fifty-move rule.")
            : status.turn === "w"
              ? status.inCheck ? t("White to move, in check.") : t("White to move.")
              : status.inCheck ? t("Black to move, in check.") : t("Black to move.");

  return (
    <div className="cm-view">
      <div className="cm-main">
        <section className="cm-board-col" aria-label={t("Board")}>
          <div className="cm-board-row">
            <EvalBar line={snapshot?.fen === fen ? snapshot.lines[0] : undefined} orientation={orientation} simple={beginner} lang={wb.uiLang} />
            <Board
              fen={fen}
              orientation={orientation}
              lastMove={lastMove ? { from: lastMove.from, to: lastMove.to } : null}
              theme={board.theme}
              showCoordinates={board.coordinates}
              showLegalHints={board.legalHints}
              animate={board.animate}
              arrows={arrows}
              onMove={onMove}
            />
          </div>
          <div className="cm-toolbar" role="toolbar" aria-label={t("Navigation")}>
            <button type="button" onClick={() => select(ROOT_ID)} aria-label={t("First position")} disabled={!parentId}>⏮</button>
            <button type="button" onClick={() => parentId && select(parentId)} aria-label={t("Previous move")} disabled={!parentId}>◀</button>
            <button type="button" onClick={() => node.children[0] && select(node.children[0])} aria-label={t("Next move")} disabled={!node.children.length}>▶</button>
            <button type="button" onClick={() => select(lineEnd)} aria-label={t("End of this line")} disabled={lineEnd === nodeId}>⏭</button>
            <button type="button" onClick={() => setOrientation((o) => (o === "w" ? "b" : "w"))}>{t("Flip")}</button>
            <button
              type="button"
              onClick={() => {
                edit(newTree(START_FEN), ROOT_ID, true);
                setMessage(t("New game."));
              }}
            >
              {t("New game")}
            </button>
            <button type="button" onClick={undo} disabled={!past.length} title={t("Undo (Ctrl+Z)")}>{t("Undo")}</button>
          </div>
          <p className="cm-status" role="status" aria-live="polite">
            {statusText} {message}
          </p>
        </section>

        <section className="cm-side" aria-label={t("Analysis")}>
          <div className="cm-panel">
            <div className="cm-panel-head">
              <h2>{t("Engine")}</h2>
              <label>
                <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> {t("Analyse")}
              </label>
              <label>
                {t("Lines")}{" "}
                <select value={settings.multiPv} onChange={(e) => setSettings((s: EngineSettings) => ({ ...s, multiPv: Number(e.target.value) }))}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </label>
              <label>
                <input type="checkbox" checked={showArrows} onChange={(e) => setShowArrows(e.target.checked)} /> {t("Arrows")}
              </label>
              <button type="button" aria-expanded={showSettings} onClick={() => setShowSettings((v) => !v)}>
                {showSettings ? t("Hide settings") : t("Settings")}
              </button>
            </div>
            <p className="cm-muted cm-small cm-engine-summary">
              {t("Search: {limit}", { limit: describeLimitT(settings.limit, t) })}
              {applied.threads !== undefined && ` · ${t.n(applied.threads, "{n} thread", "{n} threads")}`}
              {applied.hashMb !== undefined && ` · ${t("{mb} MB hash", { mb: applied.hashMb })}`}
            </p>
            {showSettings && (
              <EngineSettingsPanel
                settings={settings}
                onChange={setSettings}
                engineName={engine?.identity?.name ?? null}
                engineKind={engine?.kind ?? null}
                threadOptions={threadOpts}
                hashOptions={hashOpts}
                applied={applied}
                hardwareThreads={hardwareThreads}
                {...(engine?.options.has("Clear Hash") ? { onClearHash: clearHash } : {})}
              />
            )}
            {error && <p className="cm-warn">{error}</p>}
            {status.isGameOver ? (
              <p className="cm-muted">{t("Game over. Nothing to analyse.")}</p>
            ) : enabled ? (
              <EngineLines snapshot={snapshot?.fen === fen ? snapshot : null} onPlayMove={(uci) => onMove(uci)} simple={beginner} lang={wb.uiLang} />
            ) : (
              <p className="cm-muted">{t("Analysis paused.")}</p>
            )}
          </div>

          <div className="cm-panel">
            <h2>{t("Coach")}</h2>
            <TutorPanel
              engine={engine}
              fen={fen}
              history={history}
              lastMove={lastMove ? { uci: lastMove.uci, san: lastMove.san, fenBefore: lastMove.fenBefore } : null}
              gameOver={status.isGameOver}
              onBusy={setCoachBusy}
            />
          </div>

          <div className="cm-panel">
            <div className="cm-panel-head">
              <h2>{t("Evaluation graph")}</h2>
              {pass.progress ? (
                <>
                  <span className="cm-muted">
                    {t("Analysing {done}/{total} at depth {depth}…", { done: pass.progress.done, total: pass.progress.total, depth: pass.progress.depth })}
                  </span>
                  <button type="button" onClick={pass.cancel}>{t("Stop")}</button>
                </>
              ) : (
                <>
                  <label>
                    <select value={passDepth} onChange={(e) => setPassDepth(Number(e.target.value))} aria-label={t("Depth for analysing the line")}>
                      {[12, 16, 20, 24].map((d) => (
                        <option key={d} value={d}>{t("Depth {depth}", { depth: d })}</option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={!engine}
                    onClick={() => void pass.start(tree, graphLine(tree, nodeId), passDepth, evals)}
                    title={t("Run the engine on every position of this line that has no result at this depth yet")}
                  >
                    {t("Analyse line")}
                  </button>
                </>
              )}
            </div>
            {pass.error && <p className="cm-warn">{pass.error}</p>}
            <EvalGraph tree={tree} nodeId={nodeId} store={evals} onSelect={select} />
          </div>

          <div className="cm-panel">
            <h2>{t("Moves")}</h2>
            <MoveTree tree={tree} currentId={nodeId} onSelect={select} />
            <p className="cm-muted cm-small">
              {t("Playing a different move adds a variation; nothing is overwritten. ← → move along the line, ↑ ↓ switch variation.")}
            </p>
          </div>

          <div className="cm-panel">
            <h2>{t("Annotate")}</h2>
            <AnnotationPanel
              tree={tree}
              nodeId={nodeId}
              onToggleNag={(code) => edit(toggleNag(tree, nodeId, code), nodeId)}
              onComment={(id, text) =>
                setState((cur: GameState) =>
                  cur.tree.nodes[id]
                    ? { ...cur, tree: setComment(cur.tree, id, text), past: [...cur.past.slice(-99), cur.tree] }
                    : cur,
                )
              }
              onPromote={() => edit(promoteVariation(tree, nodeId), nodeId)}
              onMakeMainline={() => edit(makeMainline(tree, nodeId), nodeId)}
              onDelete={() => {
                const r = deleteFrom(tree, nodeId);
                edit(r.tree, r.nodeId);
                setMessage(t("Deleted. Press Undo to restore."));
              }}
            />
          </div>

          <div className="cm-panel">
            <h2>PGN / FEN</h2>
            <label className="cm-sr-only" htmlFor="cm-import">{t("Paste PGN or FEN")}</label>
            <textarea
              id="cm-import"
              rows={4}
              placeholder={t("Paste a PGN or FEN, then Load")}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              spellCheck={false}
            />
            <div className="cm-toolbar">
              <button type="button" onClick={doImport}>{t("Load")}</button>
              <button type="button" onClick={() => copy(fen, "FEN")}>{t("Copy FEN")}</button>
              <button type="button" onClick={() => copy(exportPgnTree(tree), "PGN")}>{t("Copy PGN")}</button>
              <button type="button" onClick={download}>{t("Download PGN")}</button>
              {wb.db && (
                <button type="button" onClick={() => void saveToLibrary()}>
                  {wb.game.libraryId !== undefined ? t("Save changes to library") : t("Save to library")}
                </button>
              )}
            </div>
            <code className="cm-fen" aria-label={t("Current FEN")}>{fen}</code>
          </div>
          <p className="cm-muted cm-small">
            {t("Evaluations, lines and win/draw/loss figures come straight from the engine at the depth shown. ChessMind does not invent or adjust them.")}
          </p>
        </section>
      </div>
    </div>
  );
}
