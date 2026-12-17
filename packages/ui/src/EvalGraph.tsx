import { useEffect, useMemo, useRef, useState } from "react";
import { ROOT_ID, fenAtNode, lineFrom, moveNumberLabel, pathTo, statusAtNode, type GameTree } from "@chessmind/core";
import { expectedScoreWhite, formatScore, lookupEval, type EvalStore, type StoredEval } from "@chessmind/engine";

export interface EvalGraphProps {
  tree: GameTree;
  nodeId: string;
  store: EvalStore;
  onSelect: (id: string) => void;
}

interface Point {
  id: string;
  label: string;
  /** White's expected score 0..1, or null if this position has no stored evaluation. */
  value: number | null;
  ev?: StoredEval;
  /** Set for a finished game (checkmate / draw), taken from the rules, not the engine. */
  result?: string;
}

const HEIGHT = 120;
const PAD_X = 6;
const PAD_Y = 6;

/** The line being viewed: from the start, through the selected move, to the end of its continuation. */
export function graphLine(tree: GameTree, nodeId: string): string[] {
  return [ROOT_ID, ...pathTo(tree, nodeId), ...lineFrom(tree, nodeId)];
}

/**
 * Evaluation across the line being viewed, drawn only from stored engine
 * results. Positions without a stored result are left as gaps: nothing is
 * interpolated or estimated.
 */
export function EvalGraph({ tree, nodeId, store, onSelect }: EvalGraphProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(200, el.clientWidth)));
    ro.observe(el);
    setWidth(Math.max(200, el.clientWidth));
    return () => ro.disconnect();
  }, []);

  const ids = useMemo(() => graphLine(tree, nodeId), [tree, nodeId]);
  const points: Point[] = useMemo(() => {
    const pts = ids.map((id): Point => {
      const node = tree.nodes[id]!;
      const label = node.move ? `${moveNumberLabel(node.move.fenBefore, true)} ${node.move.san}` : "Start";
      const ev = lookupEval(store, fenAtNode(tree, id));
      return ev ? { id, label, value: expectedScoreWhite(ev.scoreWhite, ev.wdlWhite).value, ev } : { id, label, value: null };
    });
    // A game can only be over at the end of the line; that point shows the result.
    const last = pts[pts.length - 1]!;
    const status = statusAtNode(tree, last.id);
    if (status.isGameOver) {
      last.value = status.result === "1-0" ? 1 : status.result === "0-1" ? 0 : 0.5;
      last.result = status.isCheckmate ? `Checkmate, ${status.result}` : `Draw, ${status.result}`;
      delete last.ev;
    }
    return pts;
  }, [ids, tree, store]);

  const n = points.length;
  const innerW = width - PAD_X * 2;
  const x = (i: number) => PAD_X + (n <= 1 ? innerW / 2 : (i / (n - 1)) * innerW);
  const y = (v: number) => PAD_Y + (1 - v) * (HEIGHT - PAD_Y * 2);
  const mid = y(0.5);

  // Contiguous runs of known values become path segments; unknown positions break the line.
  const segments: { i: number; v: number }[][] = [];
  let run: { i: number; v: number }[] = [];
  points.forEach((p, i) => {
    if (p.value === null) {
      if (run.length) segments.push(run);
      run = [];
    } else run.push({ i, v: p.value });
  });
  if (run.length) segments.push(run);

  const known = points.filter((p) => p.ev).length;
  const evaluable = points.filter((p) => !p.result).length;
  const current = ids.indexOf(nodeId);
  const indexAt = (clientX: number) => {
    const rect = wrap.current!.getBoundingClientRect();
    const rel = (clientX - rect.left - PAD_X) / innerW;
    return Math.max(0, Math.min(n - 1, Math.round(rel * (n - 1))));
  };
  const hp = hover !== null ? points[hover] : undefined;
  const anyWdl = points.some((p) => p.ev?.wdlWhite);
  const anyCp = points.some((p) => p.ev && !p.ev.wdlWhite);

  return (
    <div className="cm-graph">
      <div
        ref={wrap}
        className="cm-graph-plot"
        onMouseMove={(e) => setHover(indexAt(e.clientX))}
        onMouseLeave={() => setHover(null)}
        onClick={(e) => onSelect(points[indexAt(e.clientX)]!.id)}
        role="img"
        aria-label={`Evaluation graph: ${known} of ${evaluable} positions on this line have an engine evaluation.`}
      >
        <svg width={width} height={HEIGHT} aria-hidden="true">
          <line x1={PAD_X} x2={width - PAD_X} y1={mid} y2={mid} className="cm-graph-mid" />
          {segments.map((seg) => {
            const d = seg.map((p, k) => `${k ? "L" : "M"}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
            const area =
              seg.length > 1 ? `${d}L${x(seg[seg.length - 1]!.i).toFixed(1)},${mid}L${x(seg[0]!.i).toFixed(1)},${mid}Z` : "";
            return (
              <g key={seg[0]!.i}>
                {area && <path d={area} className="cm-graph-area" />}
                {seg.length > 1 && <path d={d} className="cm-graph-line" />}
              </g>
            );
          })}
          {points.map((p, i) =>
            p.value === null ? null : (
              <circle key={p.id} cx={x(i)} cy={y(p.value)} r={p.result ? 4 : 2.5} className={p.result ? "cm-graph-result" : "cm-graph-dot"} />
            ),
          )}
          {current >= 0 && <line x1={x(current)} x2={x(current)} y1={0} y2={HEIGHT} className="cm-graph-cursor" />}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={HEIGHT} className="cm-graph-hover" />}
        </svg>
        {hp && (
          <div className={`cm-graph-tip ${hover! > n / 2 ? "cm-left" : ""}`} style={{ left: x(hover!) }}>
            <strong>{hp.label}</strong>
            <br />
            {hp.result ? (
              <>{hp.result} (from the rules)</>
            ) : hp.ev ? (
              <>
                {formatScore(hp.ev.scoreWhite)}
                {hp.ev.wdlWhite &&
                  ` · W/D/L ${(hp.ev.wdlWhite.win / 10).toFixed(0)}/${(hp.ev.wdlWhite.draw / 10).toFixed(0)}/${(hp.ev.wdlWhite.loss / 10).toFixed(0)}%`}
                <br />
                depth {hp.ev.depth} · {hp.ev.engineName}
              </>
            ) : (
              <>Not analysed yet</>
            )}
          </div>
        )}
      </div>
      <p className="cm-muted cm-small">
        {known} of {evaluable} positions analysed{points[n - 1]!.result ? `; the last point is the game result (${points[n - 1]!.result})` : ""}. Top is White winning, bottom Black winning. Gaps are positions the engine has
        not analysed; nothing is filled in.{" "}
        {anyWdl && "Height is White's expected score from the engine's win/draw/loss figures. "}
        {anyCp && "Where the engine gave no win/draw/loss figures, centipawns are drawn on a fixed display curve."}
      </p>
      <table className="cm-sr-only">
        <caption>Engine evaluations on this line</caption>
        <thead>
          <tr>
            <th>Move</th>
            <th>Evaluation (White)</th>
            <th>Depth</th>
          </tr>
        </thead>
        <tbody>
          {points.map((p) => (
            <tr key={p.id}>
              <td>{p.label}</td>
              <td>{p.result ?? (p.ev ? formatScore(p.ev.scoreWhite) : "not analysed")}</td>
              <td>{p.ev?.depth ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
