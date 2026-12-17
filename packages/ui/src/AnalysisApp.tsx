import { useCallback, useEffect, useMemo, useState } from "react";
import {
  START_FEN,
  exportPgn,
  fenAt,
  importFen,
  importPgn,
  newGame,
  parseUciMove,
  playMove,
  statusAt,
  type Color,
  type GameRecord,
  type MoveInput,
} from "@chessmind/core";
import type { EngineProvider } from "@chessmind/engine";
import { Board, type BoardArrow } from "./Board";
import { EvalBar } from "./EvalBar";
import { EngineLines } from "./EngineLines";
import { MoveList } from "./MoveList";
import { useEngineAnalysis } from "./useEngineAnalysis";

export interface AnalysisAppProps {
  /** Creates the engine for this platform (WASM worker on web, native via IPC on desktop). */
  createEngine: () => EngineProvider;
  platformLabel: string;
}

const ARROW_COLORS = ["#15781b", "#1d6bd6", "#8a4baf", "#b56a00", "#6b6b6b"];
const DEPTH_CHOICES = [
  { label: "Infinite", value: 0 },
  { label: "Depth 16", value: 16 },
  { label: "Depth 22", value: 22 },
  { label: "Depth 30", value: 30 },
];

export function AnalysisApp({ createEngine, platformLabel }: AnalysisAppProps) {
  const [game, setGame] = useState<GameRecord>(() => newGame());
  const [ply, setPly] = useState(0);
  const [orientation, setOrientation] = useState<Color>("w");
  const [engine, setEngine] = useState<EngineProvider | null>(null);
  const [engineStatus, setEngineStatus] = useState<string>("Loading engine…");
  const [enabled, setEnabled] = useState(true);
  const [multiPv, setMultiPv] = useState(3);
  const [depth, setDepth] = useState(0);
  const [showArrows, setShowArrows] = useState(true);
  const [importText, setImportText] = useState("");
  const [message, setMessage] = useState<string>("");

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
    };
  }, [createEngine]);

  const fen = fenAt(game, ply);
  const status = useMemo(() => statusAt(game, ply), [game, ply]);
  const history = useMemo(
    () => ({ startFen: game.initialFen, moves: game.moves.slice(0, ply).map((m) => m.uci) }),
    [game, ply],
  );
  const { snapshot, error } = useEngineAnalysis(engine, fen, history, {
    enabled: enabled && !status.isGameOver,
    multiPv,
    ...(depth ? { depth } : {}),
  });

  const lastMove = ply > 0 ? game.moves[ply - 1] : undefined;

  const arrows: BoardArrow[] = useMemo(() => {
    if (!showArrows || !snapshot || snapshot.fen !== fen) return [];
    return snapshot.lines.flatMap((l, i) => {
      const m = l.pv[0] ? parseUciMove(l.pv[0]) : null;
      return m ? [{ from: m.from, to: m.to, color: ARROW_COLORS[i % ARROW_COLORS.length], weight: i === 0 ? 1 : 0.45 }] : [];
    });
  }, [showArrows, snapshot, fen]);

  const onMove = useCallback(
    (mv: MoveInput | string) => {
      const r = playMove(game, ply, mv);
      if (!r) {
        setMessage("Illegal move.");
        return false;
      }
      setGame(r.game);
      setPly(r.ply);
      setMessage(`${r.move.color === "w" ? "White" : "Black"} played ${r.move.san}.`);
      return true;
    },
    [game, ply],
  );

  const goto = useCallback((p: number) => setPly(Math.max(0, Math.min(game.moves.length, p))), [game.moves.length]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.closest(".cm-board") || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      if (e.key === "ArrowLeft") goto(ply - 1);
      else if (e.key === "ArrowRight") goto(ply + 1);
      else if (e.key === "Home") goto(0);
      else if (e.key === "End") goto(game.moves.length);
      else if (e.key === "f") setOrientation((o) => (o === "w" ? "b" : "w"));
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goto, ply, game.moves.length]);

  const doImport = () => {
    const text = importText.trim();
    if (!text) return;
    const looksLikeFen = /^[rnbqkpRNBQKP1-8]+(\/[rnbqkpRNBQKP1-8]+){7}\s/.test(text);
    const r = looksLikeFen ? importFen(text) : importPgn(text);
    if (!r.ok) {
      setMessage(`Import failed: ${r.error}`);
      return;
    }
    setGame(r.game);
    setPly(looksLikeFen ? 0 : r.game.moves.length);
    setMessage(looksLikeFen ? "Position loaded from FEN." : `Game loaded: ${r.game.moves.length} plies.`);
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
    const blob = new Blob([exportPgn(game)], { type: "application/x-chess-pgn" });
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
            <button type="button" onClick={() => goto(0)} aria-label="First position" disabled={ply === 0}>⏮</button>
            <button type="button" onClick={() => goto(ply - 1)} aria-label="Previous move" disabled={ply === 0}>◀</button>
            <button type="button" onClick={() => goto(ply + 1)} aria-label="Next move" disabled={ply >= game.moves.length}>▶</button>
            <button type="button" onClick={() => goto(game.moves.length)} aria-label="Last position" disabled={ply >= game.moves.length}>⏭</button>
            <button type="button" onClick={() => setOrientation((o) => (o === "w" ? "b" : "w"))}>Flip</button>
            <button
              type="button"
              onClick={() => {
                setGame(newGame(START_FEN));
                setPly(0);
                setMessage("New game.");
              }}
            >
              New game
            </button>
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
                <select value={multiPv} onChange={(e) => setMultiPv(Number(e.target.value))}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>{n}</option>
                  ))}
                </select>
              </label>
              <label>
                <select value={depth} onChange={(e) => setDepth(Number(e.target.value))} aria-label="Search limit">
                  {DEPTH_CHOICES.map((d) => (
                    <option key={d.value} value={d.value}>{d.label}</option>
                  ))}
                </select>
              </label>
              <label>
                <input type="checkbox" checked={showArrows} onChange={(e) => setShowArrows(e.target.checked)} /> Arrows
              </label>
            </div>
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
            <h2>Moves</h2>
            <MoveList game={game} ply={ply} onSelectPly={goto} />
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
              <button type="button" onClick={() => copy(exportPgn(game), "PGN")}>Copy PGN</button>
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
