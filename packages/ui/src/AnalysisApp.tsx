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
  describeLimit,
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
import { Board, type BoardArrow } from "./Board";
import { EvalBar } from "./EvalBar";
import { EngineLines } from "./EngineLines";
import { MoveTree } from "./MoveTree";
import { AnnotationPanel } from "./AnnotationPanel";
import { EvalGraph, graphLine } from "./EvalGraph";
import { useLinePass } from "./useLinePass";
import { useEngineAnalysis } from "./useEngineAnalysis";

export interface AnalysisAppProps {
  /** Creates the engine for this platform (WASM worker on web, native via IPC on desktop). */
  createEngine: () => EngineProvider;
  platformLabel: string;
  /** Largest hash (MB) to offer: WASM memory is limited, native engines can use more. Default 256. */
  hashCapMb?: number;
}

const SETTINGS_KEY = "chessmind.engineSettings.v1";

function loadSettings(): EngineSettings {
  try {
    return parseEngineSettings(globalThis.localStorage?.getItem(SETTINGS_KEY) ?? null);
  } catch {
    return DEFAULT_ENGINE_SETTINGS;
  }
}

const ARROW_COLORS = ["#15781b", "#1d6bd6", "#8a4baf", "#b56a00", "#6b6b6b"];

export function AnalysisApp({ createEngine, platformLabel, hashCapMb = 256 }: AnalysisAppProps) {
  // The tree and the selected node change together, so they live in one state value.
  // `past` is the undo history for edits to the tree (not for navigation).
  const [state, setState] = useState<{ tree: GameTree; nodeId: string; past: GameTree[] }>(() => ({
    tree: newTree(),
    nodeId: ROOT_ID,
    past: [],
  }));
  const { tree, nodeId, past } = state;
  const [orientation, setOrientation] = useState<Color>("w");
  const [engine, setEngine] = useState<EngineProvider | null>(null);
  const [engineStatus, setEngineStatus] = useState<string>("Loading engine…");
  const [enabled, setEnabled] = useState(true);
  const [settings, setSettings] = useState<EngineSettings>(loadSettings);
  const [showSettings, setShowSettings] = useState(false);
  // What the running engine was actually given (after clamping to its declared options).
  const [applied, setApplied] = useState<{ threads?: number; hashMb?: number }>({});
  const [restartKey, setRestartKey] = useState(0);
  const hardwareThreads = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 1 : 1;
  const [showArrows, setShowArrows] = useState(true);
  const [importText, setImportText] = useState("");
  const [message, setMessage] = useState<string>("");
  // Engine results for positions seen so far (live analysis and "Analyse line"). Kept for this session only.
  const [evals, setEvals] = useState<EvalStore>({});
  const [passDepth, setPassDepth] = useState(16);
  const storeEval = useCallback((ev: StoredEval) => setEvals((s) => recordEval(s, ev)), []);
  const pass = useLinePass(engine, storeEval);

  useEffect(() => {
    let e: EngineProvider;
    try {
      e = createEngine();
    } catch (err) {
      setEngineStatus(`Engine unavailable: ${err instanceof Error ? err.message : String(err)}`);
      return;
    }
    let alive = true;
    e.init().then(
      (id) => {
        if (!alive) return;
        setEngine(e);
        setEngineStatus(`${id.name} (${e.kind})`);
      },
      (err: unknown) => alive && setEngineStatus(`Engine failed to start: ${err instanceof Error ? err.message : String(err)}`),
    );
    return () => {
      alive = false;
      e.dispose();
      setEngine(null);
      setApplied({});
    };
  }, [createEngine]);

  const fen = fenAtNode(tree, nodeId);
  const status = useMemo(() => statusAtNode(tree, nodeId), [tree, nodeId]);
  const pathMoves = useMemo(() => movesTo(tree, nodeId), [tree, nodeId]);
  const history = useMemo(
    () => ({ startFen: tree.initialFen, moves: pathMoves.map((m) => m.uci) }),
    [tree.initialFen, pathMoves],
  );
  const { snapshot, error } = useEngineAnalysis(engine, fen, history, {
    enabled: enabled && !status.isGameOver && !pass.running,
    multiPv: settings.multiPv,
    limits: limitsFor(settings.limit),
    restartKey,
  });

  const lastMove = tree.nodes[nodeId]?.move;

  const threadOpts = useMemo(() => threadChoices(engine?.options.get("Threads"), hardwareThreads), [engine, hardwareThreads]);
  const hashOpts = useMemo(() => hashChoices(engine?.options.get("Hash"), hashCapMb), [engine, hashCapMb]);

  useEffect(() => {
    try {
      globalThis.localStorage?.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* storage unavailable (private mode): settings last for this session */
    }
  }, [settings]);

  // Apply threads and hash to the engine, clamped to what it declares. Setting an
  // option stops the current search, so the analysis is restarted afterwards.
  useEffect(() => {
    if (!engine) return;
    let alive = true;
    const threads = nearestChoice(threadOpts, settings.threads);
    const hashMb = nearestChoice(hashOpts, settings.hashMb);
    (async () => {
      let changed = false;
      if (threads !== undefined && threads !== applied.threads) {
        await engine.setOption("Threads", threads);
        changed = true;
      }
      if (hashMb !== undefined && hashMb !== applied.hashMb) {
        await engine.setOption("Hash", hashMb);
        changed = true;
      }
      if (!alive) return;
      if (changed) {
        setApplied({ threads, hashMb });
        setRestartKey((k) => k + 1);
      }
    })().catch((e: unknown) => alive && setMessage(`Engine setting failed: ${e instanceof Error ? e.message : String(e)}`));
    return () => {
      alive = false;
    };
    // `applied` is deliberately not a dependency: it is the result of this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, threadOpts, hashOpts, settings.threads, settings.hashMb]);

  const clearHash = useCallback(() => {
    if (!engine?.options.has("Clear Hash")) return;
    engine.setOption("Clear Hash", true).then(
      () => {
        setRestartKey((k) => k + 1);
        setMessage("Engine hash cleared.");
      },
      (e: unknown) => setMessage(`Could not clear hash: ${e instanceof Error ? e.message : String(e)}`),
    );
  }, [engine]);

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
  const edit = useCallback((next: GameTree, nextNode: string) => {
    setState((cur) => ({
      tree: next,
      nodeId: nextNode,
      past: next === cur.tree ? cur.past : [...cur.past.slice(-99), cur.tree],
    }));
  }, []);

  const onMove = useCallback(
    (mv: MoveInput | string) => {
      const r = addMove(tree, nodeId, mv);
      if (!r) {
        setMessage("Illegal move.");
        return false;
      }
      edit(r.tree, r.nodeId);
      const isVariation = !r.existing && tree.nodes[nodeId]!.children.length > 0;
      setMessage(`${r.move.color === "w" ? "White" : "Black"} played ${r.move.san}${isVariation ? " (new variation)" : ""}.`);
      return true;
    },
    [tree, nodeId, edit],
  );

  const select = useCallback((id: string) => setState((cur) => (cur.tree.nodes[id] ? { ...cur, nodeId: id } : cur)), []);
  const node = tree.nodes[nodeId]!;
  const parentId = node.parentId;
  const siblings = parentId ? tree.nodes[parentId]!.children : [nodeId];
  const sibIdx = siblings.indexOf(nodeId);
  const lineEnd = useMemo(() => lineFrom(tree, nodeId).at(-1) ?? nodeId, [tree, nodeId]);

  const undo = useCallback(() => {
    setState((cur) => {
      const prev = cur.past[cur.past.length - 1];
      if (!prev) return cur;
      return { tree: prev, nodeId: prev.nodes[cur.nodeId] ? cur.nodeId : ROOT_ID, past: cur.past.slice(0, -1) };
    });
    setMessage("");
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.closest(".cm-board") || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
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
  }, [select, undo, parentId, node, siblings, sibIdx, lineEnd]);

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
        setMessage(`Import failed: ${r.error}`);
        return;
      }
      edit(newTree(r.game.initialFen), ROOT_ID);
      setMessage("Position loaded from FEN.");
      return;
    }
    const r = importPgnTree(text);
    if (!r.ok) {
      setMessage(`Import failed: ${r.error}`);
      return;
    }
    const main = mainline(r.tree);
    const variations = Object.keys(r.tree.nodes).length - 1 - main.length;
    edit(r.tree, main.at(-1) ?? ROOT_ID);
    setMessage(`Game loaded: ${main.length} plies${variations ? `, ${variations} more in variations` : ""}.`);
  };

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setMessage(`${what} copied to clipboard.`);
    } catch {
      setImportText(text);
      setMessage(`${what} placed in the text box (clipboard unavailable).`);
    }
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
    ? `Checkmate. ${status.result === "1-0" ? "White" : "Black"} wins.`
    : status.isStalemate
      ? "Stalemate. Draw."
      : status.isThreefoldRepetition
        ? "Draw by threefold repetition."
        : status.isInsufficientMaterial
          ? "Draw by insufficient material."
          : status.isFiftyMoveRule
            ? "Draw by the fifty-move rule."
            : `${status.turn === "w" ? "White" : "Black"} to move${status.inCheck ? ", in check" : ""}.`;

  return (
    <div className="cm-app">
      <header className="cm-header">
        <h1>ChessMind AI</h1>
        <span className="cm-muted">{platformLabel} · {engineStatus}</span>
      </header>
      <main className="cm-main">
        <section className="cm-board-col" aria-label="Board">
          <div className="cm-board-row">
            <EvalBar line={snapshot?.fen === fen ? snapshot.lines[0] : undefined} orientation={orientation} />
            <Board
              fen={fen}
              orientation={orientation}
              lastMove={lastMove ? { from: lastMove.from, to: lastMove.to } : null}
              arrows={arrows}
              onMove={onMove}
            />
          </div>
          <div className="cm-toolbar" role="toolbar" aria-label="Navigation">
            <button type="button" onClick={() => select(ROOT_ID)} aria-label="First position" disabled={!parentId}>⏮</button>
            <button type="button" onClick={() => parentId && select(parentId)} aria-label="Previous move" disabled={!parentId}>◀</button>
            <button type="button" onClick={() => node.children[0] && select(node.children[0])} aria-label="Next move" disabled={!node.children.length}>▶</button>
            <button type="button" onClick={() => select(lineEnd)} aria-label="End of this line" disabled={lineEnd === nodeId}>⏭</button>
            <button type="button" onClick={() => setOrientation((o) => (o === "w" ? "b" : "w"))}>Flip</button>
            <button
              type="button"
              onClick={() => {
                edit(newTree(START_FEN), ROOT_ID);
                setMessage("New game.");
              }}
            >
              New game
            </button>
            <button type="button" onClick={undo} disabled={!past.length} title="Undo (Ctrl+Z)">Undo</button>
          </div>
          <p className="cm-status" role="status" aria-live="polite">
            {statusText} {message}
          </p>
        </section>

        <section className="cm-side" aria-label="Analysis">
          <div className="cm-panel">
            <div className="cm-panel-head">
              <h2>Engine</h2>
              <label>
                <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Analyse
              </label>
              <label>
                Lines{" "}
                <select value={settings.multiPv} onChange={(e) => setSettings((s) => ({ ...s, multiPv: Number(e.target.value) }))}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </label>
              <label>
                <input type="checkbox" checked={showArrows} onChange={(e) => setShowArrows(e.target.checked)} /> Arrows
              </label>
              <button type="button" aria-expanded={showSettings} onClick={() => setShowSettings((v) => !v)}>
                {showSettings ? "Hide settings" : "Settings"}
              </button>
            </div>
            <p className="cm-muted cm-small cm-engine-summary">
              Search: {describeLimit(settings.limit)}
              {applied.threads !== undefined && ` · ${applied.threads} ${applied.threads === 1 ? "thread" : "threads"}`}
              {applied.hashMb !== undefined && ` · ${applied.hashMb} MB hash`}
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
              <p className="cm-muted">Game over. Nothing to analyse.</p>
            ) : enabled ? (
              <EngineLines snapshot={snapshot?.fen === fen ? snapshot : null} onPlayMove={(uci) => onMove(uci)} />
            ) : (
              <p className="cm-muted">Analysis paused.</p>
            )}
          </div>

          <div className="cm-panel">
            <div className="cm-panel-head">
              <h2>Evaluation graph</h2>
              {pass.progress ? (
                <>
                  <span className="cm-muted">
                    Analysing {pass.progress.done}/{pass.progress.total} at depth {pass.progress.depth}…
                  </span>
                  <button type="button" onClick={pass.cancel}>Stop</button>
                </>
              ) : (
                <>
                  <label>
                    <select value={passDepth} onChange={(e) => setPassDepth(Number(e.target.value))} aria-label="Depth for analysing the line">
                      {[12, 16, 20, 24].map((d) => (
                        <option key={d} value={d}>Depth {d}</option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={!engine}
                    onClick={() => void pass.start(tree, graphLine(tree, nodeId), passDepth, evals)}
                    title="Run the engine on every position of this line that has no result at this depth yet"
                  >
                    Analyse line
                  </button>
                </>
              )}
            </div>
            {pass.error && <p className="cm-warn">{pass.error}</p>}
            <EvalGraph tree={tree} nodeId={nodeId} store={evals} onSelect={select} />
          </div>

          <div className="cm-panel">
            <h2>Moves</h2>
            <MoveTree tree={tree} currentId={nodeId} onSelect={select} />
            <p className="cm-muted cm-small">
              Playing a different move adds a variation; nothing is overwritten. ← → move along the line, ↑ ↓ switch variation.
            </p>
          </div>

          <div className="cm-panel">
            <h2>Annotate</h2>
            <AnnotationPanel
              tree={tree}
              nodeId={nodeId}
              onToggleNag={(code) => edit(toggleNag(tree, nodeId, code), nodeId)}
              onComment={(id, text) =>
                setState((cur) =>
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
                setMessage("Deleted. Press Undo to restore.");
              }}
            />
          </div>

          <div className="cm-panel">
            <h2>PGN / FEN</h2>
            <label className="cm-sr-only" htmlFor="cm-import">Paste PGN or FEN</label>
            <textarea
              id="cm-import"
              rows={4}
              placeholder="Paste a PGN or FEN, then Load"
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              spellCheck={false}
            />
            <div className="cm-toolbar">
              <button type="button" onClick={doImport}>Load</button>
              <button type="button" onClick={() => copy(fen, "FEN")}>Copy FEN</button>
              <button type="button" onClick={() => copy(exportPgnTree(tree), "PGN")}>Copy PGN</button>
              <button type="button" onClick={download}>Download PGN</button>
            </div>
            <code className="cm-fen" aria-label="Current FEN">{fen}</code>
          </div>
          <p className="cm-muted cm-small">
            Evaluations, lines and win/draw/loss figures come straight from the engine at the depth shown. ChessMind does not
            invent or adjust them.
          </p>
        </section>
      </main>
    </div>
  );
}
