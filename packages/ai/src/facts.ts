import { Chess, type Move, type Square } from "chess.js";
import { formatSanLine, pvToSan } from "@chessmind/core";
import { evalVerdict, expectedScoreWhite, verdictText, type EngineScore, type Wdl } from "@chessmind/engine";

/**
 * Grounding facts. Every fact is produced by code, from the rules (chess.js)
 * or from what the engine reported, never by a language model. Explanations
 * must cite these ids, and the verifier checks claims against their text.
 */
export type FactKind = "position" | "engine" | "move" | "tactic" | "threat";

export interface Fact {
  id: string;
  kind: FactKind;
  text: string;
}

/** One engine line, as reported (scores from White's point of view). */
export interface FactLine {
  pv: string[];
  depth: number;
  scoreWhite: EngineScore;
  wdlWhite?: Wdl;
}

export interface FactInput {
  /** Position the engine lines belong to (before the move under discussion, if any). */
  fen: string;
  engineName: string;
  lines: FactLine[];
  /** A move played from `fen` that the explanation is about (UCI). */
  move?: string;
  /** Engine lines in the position after `move`, if analysed (the opponent's best reply first). */
  afterLines?: FactLine[];
}

export interface FactSheet {
  fen: string;
  facts: Fact[];
  /** Every SAN move that appears in any fact, without check marks. */
  moves: Set<string>;
  /** Squares with a piece on them in the discussed positions. */
  occupied: Set<string>;
}

function uciMove(u: string): { from: string; to: string; promotion?: string } {
  return { from: u.slice(0, 2), to: u.slice(2, 4), ...(u.length > 4 ? { promotion: u[4] } : {}) };
}

const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const NAME: Record<string, string> = { p: "pawn", n: "knight", b: "bishop", r: "rook", q: "queen", k: "king" };
const SIDE = (c: "w" | "b") => (c === "w" ? "White" : "Black");

function material(c: Chess): { w: number; b: number } {
  const m = { w: 0, b: 0 };
  for (const row of c.board()) for (const p of row) if (p) m[p.color] += VALUE[p.type]!;
  return m;
}

function balanceText(d: number): string {
  return d === 0 ? "equal material" : `${d > 0 ? "White" : "Black"} is ahead by ${Math.abs(d)} point${Math.abs(d) === 1 ? "" : "s"} of material`;
}

/** Engine score in words, from White's view, with the expected score when known. */
export function scoreText(s: EngineScore, wdl?: Wdl): string {
  let t: string;
  if (s.kind === "mate") t = s.value > 0 ? `White can force mate in ${s.value}` : `Black can force mate in ${Math.abs(s.value)}`;
  else {
    const p = s.value / 100;
    t = `evaluation ${p > 0 ? "+" : p < 0 ? "-" : ""}${Math.abs(p).toFixed(2)} (pawns, White's view)`;
  }
  const e = expectedScoreWhite(s, wdl);
  if (e.fromWdl) t += `, White's expected score ${Math.round(e.value * 100)}%`;
  return t;
}

function moveNo(fen: string): string {
  const parts = fen.split(" ");
  return `${parts[5] ?? "1"}${parts[1] === "w" ? "." : "..."}`;
}

function describeMove(m: Move): string[] {
  const out: string[] = [];
  if (m.captured) out.push(`captures a ${NAME[m.captured]}`);
  if (m.promotion) out.push(`promotes to a ${NAME[m.promotion]}`);
  if (m.san.includes("#")) out.push("is checkmate");
  else if (m.san.includes("+")) out.push("gives check");
  if (m.san.startsWith("O-O")) out.push("castles");
  return out;
}

/** Pieces of `color` that are attacked and either undefended or attacked by a cheaper piece. */
function loosePieces(c: Chess, color: "w" | "b"): string[] {
  const opp = color === "w" ? "b" : "w";
  const out: string[] = [];
  for (const row of c.board())
    for (const p of row) {
      if (!p || p.color !== color || p.type === "k") continue;
      const att = c.attackers(p.square, opp);
      if (!att.length) continue;
      const def = c.attackers(p.square, color);
      const cheaper = att.filter((s) => VALUE[c.get(s)!.type]! < VALUE[p.type]!);
      if (!def.length) out.push(`The ${SIDE(color).toLowerCase()} ${NAME[p.type]} on ${p.square} is attacked by ${att.length} ${SIDE(opp)} piece${att.length > 1 ? "s" : ""} and not defended.`);
      else if (cheaper.length) {
        const a = c.get(cheaper[0]!)!;
        out.push(`The ${SIDE(color).toLowerCase()} ${NAME[p.type]} on ${p.square} is attacked by the ${SIDE(opp).toLowerCase()} ${NAME[a.type]} on ${cheaper[0]}, a less valuable piece.`);
      }
    }
  return out;
}

const DIRS: [number, number, "line" | "diag"][] = [
  [1, 0, "line"], [-1, 0, "line"], [0, 1, "line"], [0, -1, "line"],
  [1, 1, "diag"], [1, -1, "diag"], [-1, 1, "diag"], [-1, -1, "diag"],
];

/** Absolute pins: a piece that cannot leave the line between its king and an enemy slider. */
function pins(c: Chess): string[] {
  const out: string[] = [];
  for (const color of ["w", "b"] as const) {
    const king = c.findPiece({ type: "k", color })[0];
    if (!king) continue;
    const f0 = king.charCodeAt(0) - 97;
    const r0 = Number(king[1]) - 1;
    for (const [df, dr, kind] of DIRS) {
      let own: Square | null = null;
      for (let f = f0 + df, r = r0 + dr; f >= 0 && f < 8 && r >= 0 && r < 8; f += df, r += dr) {
        const sq = `${String.fromCharCode(97 + f)}${r + 1}` as Square;
        const p = c.get(sq);
        if (!p) continue;
        if (p.color === color) {
          if (own) break;
          own = sq;
          continue;
        }
        const slides = p.type === "q" || (kind === "line" ? p.type === "r" : p.type === "b");
        if (own && slides) {
          const pinned = c.get(own)!;
          out.push(`The ${SIDE(color).toLowerCase()} ${NAME[pinned.type]} on ${own} is pinned to its king by the ${SIDE(p.color).toLowerCase()} ${NAME[p.type]} on ${sq}.`);
        }
        break;
      }
    }
  }
  return out;
}

/** After a move: does the moved piece attack two or more enemy pieces worth at least as much (or the king)? */
function forkAfter(c: Chess, to: Square): string | null {
  const p = c.get(to);
  if (!p) return null;
  const opp = p.color === "w" ? "b" : "w";
  const targets: string[] = [];
  for (const row of c.board())
    for (const q of row) {
      if (!q || q.color !== opp) continue;
      if (q.type !== "k" && VALUE[q.type]! < Math.max(3, VALUE[p.type]!)) continue;
      if (c.attackers(q.square, p.color).includes(to)) targets.push(`the ${NAME[q.type]} on ${q.square}`);
    }
  return targets.length >= 2 ? `the ${NAME[p.type]} on ${to} attacks ${targets.join(" and ")} at the same time (a double attack)` : null;
}

/** What the opponent could do if it were their move now (a "null move"), from the rules only. */
function threats(c: Chess): string[] {
  if (c.inCheck()) return [];
  const parts = c.fen().split(" ");
  parts[1] = parts[1] === "w" ? "b" : "w";
  parts[3] = "-";
  let n: Chess;
  try {
    n = new Chess(parts.join(" "));
  } catch {
    return [];
  }
  const who = SIDE(n.turn());
  const out: string[] = [];
  for (const m of n.moves({ verbose: true })) {
    if (m.san.includes("#")) out.push(`If it were ${who}'s turn, ${m.san} would be checkmate: that is a threat to watch.`);
  }
  for (const m of n.moves({ verbose: true })) {
    if (out.length >= 4 || !m.captured) continue;
    const defended = n.attackers(m.to, n.turn() === "w" ? "b" : "w").length > 0;
    const gain = VALUE[m.captured]! - (defended ? VALUE[m.piece]! : 0);
    if (gain > 0) out.push(`If it were ${who}'s turn, ${m.san} would win material (captures a ${NAME[m.captured]}${defended ? "" : " that is not defended"}).`);
  }
  return out.slice(0, 4);
}

function lineFacts(prefix: string, label: string, inText: string, fen: string, lines: FactLine[], engineName: string, facts: Fact[], moves: Set<string>, occupied: Set<string>) {
  lines.forEach((l, i) => {
    const conv = pvToSan(fen, l.pv.slice(0, 10));
    if (!conv.san.length) return;
    conv.san.forEach((s) => moves.add(s.replace(/[+#]$/, "")));
    const id = `${prefix}${i + 1}`;
    facts.push({ id, kind: "engine", text: `${label} ${i + 1} (${engineName}, depth ${l.depth}): ${formatSanLine(fen, conv.san)}. ${scoreText(l.scoreWhite, l.wdlWhite)}.` });
    // The same evaluation in plain words (a coarser reading of the number above, for beginners).
    if (i === 0) facts.push({ id: `${id}:plain`, kind: "engine", text: `In plain words, ${inText} 1 means: ${verdictText(evalVerdict(l.scoreWhite, l.wdlWhite))}.` });
    // Rules facts along the line: what the first move does, and the material after it plays out.
    const c = new Chess(fen);
    const start = material(c);
    const first = c.move(uciMove(l.pv[0]!));
    const desc = describeMove(first);
    const fork = forkAfter(c, first.to);
    if (fork) desc.push(`after it ${fork}`);
    if (desc.length) facts.push({ id: `${id}:first`, kind: "tactic", text: `${moveNo(fen)} ${first.san} (first move of ${inText} ${i + 1}) ${desc.join(", ")}.` });
    // Play up to 8 plies, then keep going while the line is in the middle of captures,
    // so a half-finished exchange is never reported as won material.
    let played = 1;
    for (let k = 1; k < l.pv.length; k++) {
      try {
        c.move(uciMove(l.pv[k]!));
      } catch {
        break;
      }
      played = k + 1;
      const next = l.pv[k + 1];
      if (played >= 8 && !(next && c.get(next.slice(2, 4) as Square))) break;
    }
    for (const row of c.board()) for (const p of row) if (p) occupied.add(p.square);
    const end = material(c);
    const d0 = start.w - start.b;
    const d1 = end.w - end.b;
    if (d0 !== d1) facts.push({ id: `${id}:material`, kind: "tactic", text: `Playing out the first ${played} half-moves of ${inText} ${i + 1} changes the material from ${balanceText(d0)} to ${balanceText(d1)}.` });
  });
}

/** Builds the fact sheet for a position (and optionally a move played in it). */
export function buildFacts(input: FactInput): FactSheet {
  const facts: Fact[] = [];
  const moves = new Set<string>();
  const occupied = new Set<string>();
  const c = new Chess(input.fen);
  for (const row of c.board()) for (const p of row) if (p) occupied.add(p.square);
  const mat = material(c);

  facts.push({ id: "pos:turn", kind: "position", text: `${SIDE(c.turn())} to move${c.inCheck() ? ", and is in check" : ""}.` });
  facts.push({ id: "pos:material", kind: "position", text: `Material (pawn 1, knight 3, bishop 3, rook 5, queen 9): White ${mat.w}, Black ${mat.b}; ${balanceText(mat.w - mat.b)}.` });
  loosePieces(c, "w").concat(loosePieces(c, "b")).forEach((t, i) => facts.push({ id: `pos:loose${i + 1}`, kind: "tactic", text: t }));
  pins(c).forEach((t, i) => facts.push({ id: `pos:pin${i + 1}`, kind: "tactic", text: t }));
  threats(c).forEach((t, i) => facts.push({ id: `pos:threat${i + 1}`, kind: "threat", text: t }));
  const legal = c.moves();
  facts.push({ id: "pos:legal", kind: "position", text: `${SIDE(c.turn())} has ${legal.length} legal move${legal.length === 1 ? "" : "s"}.` });

  lineFacts("pv:", "Engine line", "engine line", input.fen, input.lines, input.engineName, facts, moves, occupied);

  if (input.move) {
    const m = new Chess(input.fen);
    const played = m.move(uciMove(input.move));
    moves.add(played.san.replace(/[+#]$/, ""));
    const mover = SIDE(played.color);
    const desc = describeMove(played);
    const fork = forkAfter(m, played.to);
    if (fork) desc.push(`after it ${fork}`);
    facts.push({ id: "move:played", kind: "move", text: `The move under discussion is ${moveNo(input.fen)} ${played.san}, played by ${mover}${desc.length ? `; it ${desc.join(", ")}` : ""}.` });
    const rank = input.lines.findIndex((l) => l.pv[0] === input.move);
    const best = input.lines[0];
    if (rank === 0) facts.push({ id: "move:rank", kind: "move", text: `${played.san} is the engine's first choice (engine line 1).` });
    else if (rank > 0) facts.push({ id: "move:rank", kind: "move", text: `${played.san} is the engine's choice number ${rank + 1} (engine line ${rank + 1}); its first choice was ${pvToSan(input.fen, best!.pv.slice(0, 1)).san[0]}.` });
    else if (best) facts.push({ id: "move:rank", kind: "move", text: `${played.san} is not among the engine's top ${input.lines.length} line${input.lines.length > 1 ? "s" : ""}; its first choice was ${pvToSan(input.fen, best.pv.slice(0, 1)).san[0]}.` });
    for (const row of m.board()) for (const p of row) if (p) occupied.add(p.square);
    if (m.isCheckmate()) facts.push({ id: "move:result", kind: "move", text: `${played.san} checkmates: ${mover} wins.` });
    else if (m.isStalemate()) facts.push({ id: "move:result", kind: "move", text: `${played.san} stalemates: the game is drawn.` });
    if (input.afterLines?.length && best) {
      lineFacts("after:", `Reply line after ${played.san}`, `reply line after ${played.san}`, m.fen(), input.afterLines, input.engineName, facts, moves, occupied);
      const sb = expectedScoreWhite(best.scoreWhite, best.wdlWhite).value;
      const sa = expectedScoreWhite(input.afterLines[0]!.scoreWhite, input.afterLines[0]!.wdlWhite).value;
      const mb = played.color === "w" ? sb : 1 - sb;
      const ma = played.color === "w" ? sa : 1 - sa;
      const loss = Math.round((mb - ma) * 100);
      facts.push({
        id: "move:cost",
        kind: "move",
        text: loss > 1 ? `By the engine's figures, ${played.san} lowers ${mover}'s expected score from ${Math.round(mb * 100)}% to ${Math.round(ma * 100)}% (${loss} points).` : `By the engine's figures, ${played.san} keeps ${mover}'s expected score at about ${Math.round(ma * 100)}% (it gives away less than 2 points).`,
      });
    }
    loosePieces(m, played.color).forEach((t, i) => facts.push({ id: `move:loose${i + 1}`, kind: "tactic", text: `After ${played.san}: ${t}` }));
  }
  return { fen: input.fen, facts, moves, occupied };
}
