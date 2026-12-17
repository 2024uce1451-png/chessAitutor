import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  boardFromFen,
  gameStatus,
  isPromotionMove,
  legalDestinations,
  sideToMove,
  type Color,
  type PromotionPiece,
  type Square,
} from "@chessmind/core";
import { pieceUrl } from "./pieces";
import { tk } from "./i18n";
import { useT } from "./workbench";

const PIECE_LABEL: Record<string, string> = {
  wk: tk("white king"), wq: tk("white queen"), wr: tk("white rook"), wb: tk("white bishop"), wn: tk("white knight"), wp: tk("white pawn"),
  bk: tk("black king"), bq: tk("black queen"), br: tk("black rook"), bb: tk("black bishop"), bn: tk("black knight"), bp: tk("black pawn"),
};
const PROMO_LABEL: Record<string, string> = { q: tk("Promote to queen"), r: tk("Promote to rook"), b: tk("Promote to bishop"), n: tk("Promote to knight") };

export interface BoardArrow {
  from: Square;
  to: Square;
  /** CSS color. */
  color?: string;
  /** 0..1 relative thickness/opacity, e.g. to fade lower-ranked engine lines. */
  weight?: number;
  label?: string;
}

export interface BoardProps {
  fen: string;
  orientation?: Color;
  /** Which side(s) the user may move. "both" for analysis. */
  movable?: Color | "both" | "none";
  lastMove?: { from: Square; to: Square } | null;
  arrows?: BoardArrow[];
  showCoordinates?: boolean;
  onMove?: (move: { from: Square; to: Square; promotion?: PromotionPiece }) => boolean | void;
  /** Accessible label for the whole board. */
  label?: string;
  /** Show dots on legal destinations of the selected piece. Default true. */
  showLegalHints?: boolean;
  /** Slide the last move's piece into place. Default true; off for reduced motion. */
  animate?: boolean;
  /** Colour theme, see styles.css (.cm-theme-*). */
  theme?: string;
  /** Per-square tint, e.g. a heatmap: CSS colour plus an accessible description. */
  overlay?: Partial<Record<Square, { color: string; label?: string }>>;
}

const FILES = ["a", "b", "c", "d", "e", "f", "g", "h"];

function squareAt(row: number, col: number, orientation: Color): Square {
  // row/col are visual (0,0 = top-left)
  const file = orientation === "w" ? col : 7 - col;
  const rank = orientation === "w" ? 8 - row : row + 1;
  return `${FILES[file]}${rank}`;
}

function visualPos(sq: Square, orientation: Color): { row: number; col: number } {
  const file = FILES.indexOf(sq[0]!);
  const rank = Number(sq[1]);
  return orientation === "w" ? { row: 8 - rank, col: file } : { row: rank - 1, col: 7 - file };
}

/**
 * Interactive, accessible chessboard. Legality is enforced via @chessmind/core
 * (chess.js): only legal destinations are offered and accepted.
 *
 * Input: click-to-move, drag-and-drop (pointer events: mouse, pen, touch) and
 * keyboard (arrow keys move focus, Enter/Space selects and moves, Esc cancels).
 */
export function Board({
  fen,
  orientation = "w",
  movable = "both",
  lastMove,
  arrows = [],
  showCoordinates = true,
  onMove,
  label,
  showLegalHints = true,
  animate = true,
  theme = "brown",
  overlay,
}: BoardProps) {
  const t = useT();
  const board = useMemo(() => boardFromFen(fen), [fen]);
  const turn = sideToMove(fen);
  const status = useMemo(() => gameStatus(fen), [fen]);
  const [selected, setSelected] = useState<Square | null>(null);
  const [focusSq, setFocusSq] = useState<Square>(orientation === "w" ? "e2" : "e7");
  const [promotion, setPromotion] = useState<{ from: Square; to: Square } | null>(null);
  const [drag, setDrag] = useState<{ from: Square; x: number; y: number; pieceKey: string } | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const squareRefs = useRef(new Map<Square, HTMLButtonElement>());

  useEffect(() => {
    setSelected(null);
    setPromotion(null);
  }, [fen]);

  // Move animation: when the last move changes (and it wasn't dragged into place), slide the piece.
  const draggedMove = useRef<string | null>(null);
  const [anim, setAnim] = useState<{ key: string; from: Square; to: Square; piece: string; go: boolean } | null>(null);
  const lastKey = lastMove ? `${fen}|${lastMove.from}${lastMove.to}` : null;
  const prevKey = useRef<string | null>(lastKey);
  useEffect(() => {
    const prev = prevKey.current;
    prevKey.current = lastKey;
    if (!animate || !lastMove || !lastKey || prev === lastKey) return;
    const reduce = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || draggedMove.current === `${lastMove.from}${lastMove.to}`) {
      draggedMove.current = null;
      return;
    }
    const { row, col } = visualPos(lastMove.to, "w");
    const p = board[row]?.[col];
    if (!p) return;
    const a = { key: lastKey, from: lastMove.from, to: lastMove.to, piece: p.color + p.type, go: false };
    setAnim(a);
    const r1 = requestAnimationFrame(() => requestAnimationFrame(() => setAnim((cur) => (cur && cur.key === a.key ? { ...cur, go: true } : cur))));
    const t = setTimeout(() => setAnim((cur) => (cur && cur.key === a.key ? null : cur)), 220);
    return () => {
      cancelAnimationFrame(r1);
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastKey, animate]);

  const canMoveSide = movable === "both" || movable === turn;
  const pieceOn = useCallback(
    (sq: Square) => {
      const { row, col } = visualPos(sq, "w");
      return board[row]?.[col] ?? null;
    },
    [board],
  );
  const targets = useMemo(
    () => (selected && !status.isGameOver ? new Set(legalDestinations(fen, selected)) : new Set<Square>()),
    [fen, selected, status.isGameOver],
  );
  const checkSquare = useMemo(() => {
    if (!status.inCheck) return null;
    for (let r = 0; r < 8; r++)
      for (let c = 0; c < 8; c++) {
        const p = board[r]![c];
        if (p && p.type === "k" && p.color === turn) return `${FILES[c]}${8 - r}`;
      }
    return null;
  }, [board, status.inCheck, turn]);

  const selectable = (sq: Square) => {
    const p = pieceOn(sq);
    return !!p && p.color === turn && canMoveSide && !status.isGameOver && legalDestinations(fen, sq).length > 0;
  };

  const attempt = (from: Square, to: Square) => {
    if (!legalDestinations(fen, from).includes(to)) return false;
    if (isPromotionMove(fen, { from, to })) {
      setPromotion({ from, to });
      return true;
    }
    onMove?.({ from, to });
    setSelected(null);
    return true;
  };

  const activate = (sq: Square) => {
    if (pressSelected.current === sq) {
      // This click completes the press that just selected the piece.
      pressSelected.current = null;
      return;
    }
    pressSelected.current = null;
    if (selected && sq !== selected && targets.has(sq)) {
      attempt(selected, sq);
      return;
    }
    if (selected === sq) setSelected(null);
    else if (selectable(sq)) setSelected(sq);
    else setSelected(null);
  };

  // ---- pointer drag
  const squareFromPoint = (x: number, y: number): Square | null => {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const col = Math.floor(((x - rect.left) / rect.width) * 8);
    const row = Math.floor(((y - rect.top) / rect.height) * 8);
    if (col < 0 || col > 7 || row < 0 || row > 7) return null;
    return squareAt(row, col, orientation);
  };

  const pressSelected = useRef<Square | null>(null);
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const attemptRef = useRef(attempt);
  attemptRef.current = attempt;

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>, sq: Square) => {
    if (e.button !== 0 || !selectable(sq)) return;
    const p = pieceOn(sq)!;
    pressSelected.current = selected === sq ? null : sq;
    setSelected(sq);
    setDrag({ from: sq, x: e.clientX, y: e.clientY, pieceKey: p.color + p.type });
  };

  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const move = (e: globalThis.PointerEvent) => {
      const d = dragRef.current;
      if (d) setDrag({ ...d, x: e.clientX, y: e.clientY });
    };
    const up = (e: globalThis.PointerEvent) => {
      const d = dragRef.current;
      setDrag(null);
      if (!d) return;
      const to = squareFromPoint(e.clientX, e.clientY);
      // Dropping on the origin keeps the piece selected so click-to-move still works.
      if (to && to !== d.from) {
        draggedMove.current = `${d.from}${to}`;
        if (!attemptRef.current(d.from, to)) setSelected(null);
      }
    };
    const cancel = () => setDrag(null);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragging, orientation]);

  // ---- keyboard
  const onKeyDown = (e: KeyboardEvent, sq: Square) => {
    const { row, col } = visualPos(sq, orientation);
    const moves: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    const d = moves[e.key];
    if (d) {
      e.preventDefault();
      const nr = Math.min(7, Math.max(0, row + d[0]));
      const nc = Math.min(7, Math.max(0, col + d[1]));
      const next = squareAt(nr, nc, orientation);
      setFocusSq(next);
      squareRefs.current.get(next)?.focus();
    } else if (e.key === "Escape") {
      setSelected(null);
      setPromotion(null);
    }
  };

  const squares: React.ReactElement[] = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const sq = squareAt(row, col, orientation);
      const piece = pieceOn(sq);
      const light = (FILES.indexOf(sq[0]!) + Number(sq[1])) % 2 === 1;
      const isTarget = targets.has(sq);
      const classes = [
        "cm-square",
        light ? "cm-light" : "cm-dark",
        selected === sq ? "cm-selected" : "",
        lastMove && (lastMove.from === sq || lastMove.to === sq) ? "cm-last" : "",
        checkSquare === sq ? "cm-check" : "",
        isTarget && showLegalHints ? (piece ? "cm-target-capture" : "cm-target") : "",
      ]
        .filter(Boolean)
        .join(" ");
      const desc = piece ? t(PIECE_LABEL[piece.color + piece.type]!) : t("empty");
      const ov = overlay?.[sq];
      squares.push(
        <button
          type="button"
          key={sq}
          ref={(el) => {
            if (el) squareRefs.current.set(sq, el);
            else squareRefs.current.delete(sq);
          }}
          className={classes}
          role="gridcell"
          aria-label={[sq, desc, isTarget && t("legal destination"), selected === sq && t("selected"), ov?.label].filter(Boolean).join(", ")}
          aria-selected={selected === sq}
          tabIndex={focusSq === sq ? 0 : -1}
          onFocus={() => setFocusSq(sq)}
          onClick={() => activate(sq)}
          onPointerDown={(e) => onPointerDown(e, sq)}
          onKeyDown={(e) => onKeyDown(e, sq)}
          data-square={sq}
        >
          {ov && <span className="cm-overlay" style={{ background: ov.color }} />}
          {piece && !(drag && drag.from === sq) && !(anim && anim.to === sq) && (
            <img className="cm-piece" src={pieceUrl(piece.color + piece.type)} alt="" draggable={false} />
          )}
          {showCoordinates && col === 0 && <span className="cm-coord cm-rank">{sq[1]}</span>}
          {showCoordinates && row === 7 && <span className="cm-coord cm-file">{sq[0]}</span>}
        </button>,
      );
    }
  }

  const dragStyle = (() => {
    if (!drag || !boardRef.current) return undefined;
    const rect = boardRef.current.getBoundingClientRect();
    const size = rect.width / 8;
    return { width: size, height: size, left: drag.x - rect.left - size / 2, top: drag.y - rect.top - size / 2 };
  })();

  return (
    <div className={`cm-board-wrap cm-theme-${theme}`}>
      <div
        ref={boardRef}
        className="cm-board"
        role="grid"
        aria-label={`${label ?? t("Chess board")}. ${turn === "w" ? t("White to move.") : t("Black to move.")}`}
      >
        {Array.from({ length: 8 }, (_, r) => (
          <div role="row" key={r} className="cm-row">
            {squares.slice(r * 8, r * 8 + 8)}
          </div>
        ))}
        <ArrowLayer arrows={arrows} orientation={orientation} />
        {anim && (
          <img
            className="cm-piece cm-anim"
            src={pieceUrl(anim.piece)}
            alt=""
            draggable={false}
            style={(() => {
              const sq = anim.go ? anim.to : anim.from;
              const { row, col } = visualPos(sq, orientation);
              return { left: `${col * 12.5}%`, top: `${row * 12.5}%` };
            })()}
          />
        )}
        {drag && dragStyle && (
          <img className="cm-piece cm-drag" style={dragStyle} src={pieceUrl(drag.pieceKey)} alt="" draggable={false} />
        )}
        {promotion && (
          <PromotionPicker
            color={turn}
            onPick={(p) => {
              onMove?.({ ...promotion, promotion: p });
              setPromotion(null);
              setSelected(null);
            }}
            onCancel={() => setPromotion(null)}
          />
        )}
      </div>
    </div>
  );
}

function PromotionPicker({
  color,
  onPick,
  onCancel,
}: {
  color: Color;
  onPick: (p: PromotionPiece) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <div className="cm-promo" role="dialog" aria-modal="true" aria-label={t("Choose promotion piece")} onKeyDown={(e) => e.key === "Escape" && onCancel()}>
      <div className="cm-promo-inner">
        {(["q", "r", "b", "n"] as const).map((p, i) => (
          <button key={p} ref={i === 0 ? first : undefined} type="button" onClick={() => onPick(p)} aria-label={t(PROMO_LABEL[p]!)}>
            <img src={pieceUrl(color + p)} alt="" />
          </button>
        ))}
        <button type="button" className="cm-promo-cancel" onClick={onCancel}>
          {t("Cancel")}
        </button>
      </div>
    </div>
  );
}

function ArrowLayer({ arrows, orientation }: { arrows: BoardArrow[]; orientation: Color }) {
  if (arrows.length === 0) return null;
  return (
    <svg className="cm-arrows" viewBox="0 0 8 8" aria-hidden="true">
      {arrows.map((a, i) => {
        const f = visualPos(a.from, orientation);
        const t = visualPos(a.to, orientation);
        const x1 = f.col + 0.5,
          y1 = f.row + 0.5,
          x2 = t.col + 0.5,
          y2 = t.row + 0.5;
        const len = Math.hypot(x2 - x1, y2 - y1);
        if (len === 0) return null;
        const w = a.weight ?? 1;
        const stroke = 0.08 + 0.1 * w;
        const head = 0.32;
        const ux = (x2 - x1) / len,
          uy = (y2 - y1) / len;
        const bx = x2 - ux * head,
          by = y2 - uy * head;
        const px = -uy * head * 0.6,
          py = ux * head * 0.6;
        const color = a.color ?? "#15781b";
        return (
          <g key={`${a.from}${a.to}${i}`} opacity={0.35 + 0.5 * w}>
            <line x1={x1 + ux * 0.2} y1={y1 + uy * 0.2} x2={bx} y2={by} stroke={color} strokeWidth={stroke} strokeLinecap="round" />
            <polygon points={`${x2},${y2} ${bx + px},${by + py} ${bx - px},${by - py}`} fill={color} />
            {a.label && (
              <text x={bx} y={by} fontSize={0.22} textAnchor="middle" dominantBaseline="middle" fill="#fff" fontWeight={700}>
                {a.label}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
