import { START_FEN, applyMove, applySan, gameStatus, validateFen } from "./position";
import type { GameResult, GameStatus, MoveInput, PlayedMove } from "./types";

/**
 * Game tree: the mainline plus any number of nested variations, with comments
 * and NAGs (Numeric Annotation Glyphs) on every move.
 *
 * The tree is immutable: every edit returns a new `GameTree` and leaves the
 * old one untouched, so React state and undo are cheap and safe.
 *
 * Child order matters: `children[0]` is the main continuation, the rest are
 * alternatives (variations) in display order.
 */
export const ROOT_ID = "root";

export interface TreeNode {
  id: string;
  /** null only for the root (the starting position). */
  parentId: string | null;
  /** The move that leads to this node. Undefined only for the root. */
  move?: PlayedMove;
  children: string[];
  /** Comment shown after the move (PGN `{...}` after the SAN). On the root: comment before the first move. */
  comment?: string;
  /** Comment shown before the move, e.g. at the start of a variation. */
  preComment?: string;
  /** NAG codes, e.g. 1 = "!", 2 = "?", 16 = "±". Kept sorted ascending. */
  nags: number[];
}

export interface GameTree {
  initialFen: string;
  headers: Record<string, string>;
  nodes: Readonly<Record<string, TreeNode>>;
  /** Counter for new node ids; ids are never reused within a tree. */
  nextId: number;
}

export function newTree(fen: string = START_FEN): GameTree {
  const v = validateFen(fen);
  if (!v.ok) throw new Error(`Invalid FEN: ${v.error}`);
  const headers: Record<string, string> = {};
  const f = fen.trim();
  if (f !== START_FEN) {
    headers.SetUp = "1";
    headers.FEN = f;
  }
  return { initialFen: f, headers, nodes: { [ROOT_ID]: { id: ROOT_ID, parentId: null, children: [], nags: [] } }, nextId: 1 };
}

export function getNode(tree: GameTree, id: string): TreeNode {
  const n = tree.nodes[id];
  if (!n) throw new Error(`Unknown node ${id}`);
  return n;
}

export function hasNode(tree: GameTree, id: string): boolean {
  return id in tree.nodes;
}

/** Node ids from the first move to `id` (the root is not included). */
export function pathTo(tree: GameTree, id: string): string[] {
  const out: string[] = [];
  let cur: TreeNode | undefined = tree.nodes[id];
  while (cur && cur.parentId !== null) {
    out.push(cur.id);
    cur = tree.nodes[cur.parentId];
  }
  return out.reverse();
}

/** Moves from the start to `id`, in order. */
export function movesTo(tree: GameTree, id: string): PlayedMove[] {
  return pathTo(tree, id).map((n) => tree.nodes[n]!.move!);
}

export function fenAtNode(tree: GameTree, id: string): string {
  return getNode(tree, id).move?.fenAfter ?? tree.initialFen;
}

/** FENs from the start position up to and including the position at `id`. */
export function fenHistoryAt(tree: GameTree, id: string): string[] {
  return [tree.initialFen, ...movesTo(tree, id).map((m) => m.fenAfter)];
}

export function statusAtNode(tree: GameTree, id: string): GameStatus {
  return gameStatus(fenAtNode(tree, id), fenHistoryAt(tree, id));
}

/** Number of half-moves from the start to `id` (0 for the root). */
export function plyOf(tree: GameTree, id: string): number {
  return pathTo(tree, id).length;
}

/** Follows the main continuation (first child) from `id`, not including `id`. */
export function lineFrom(tree: GameTree, id: string): string[] {
  const out: string[] = [];
  let cur = getNode(tree, id);
  while (cur.children.length) {
    cur = tree.nodes[cur.children[0]!]!;
    out.push(cur.id);
  }
  return out;
}

/** The mainline of the whole game. */
export function mainline(tree: GameTree): string[] {
  return lineFrom(tree, ROOT_ID);
}

export function isMainline(tree: GameTree, id: string): boolean {
  let cur = getNode(tree, id);
  while (cur.parentId !== null) {
    const parent = tree.nodes[cur.parentId]!;
    if (parent.children[0] !== cur.id) return false;
    cur = parent;
  }
  return true;
}

function withNodes(tree: GameTree, changed: Record<string, TreeNode>, removed: string[] = [], nextId = tree.nextId): GameTree {
  const nodes: Record<string, TreeNode> = { ...tree.nodes, ...changed };
  for (const id of removed) delete nodes[id];
  return { ...tree, nodes, nextId };
}

export interface TreeMoveResult {
  tree: GameTree;
  /** The node reached by the move (new or existing). */
  nodeId: string;
  move: PlayedMove;
  /** True if the move already existed in the tree and nothing changed. */
  existing: boolean;
}

/**
 * Plays a move from the position at `parentId`. If that move already exists
 * there, the tree is unchanged and the existing node is returned. Otherwise the
 * move is added: as the main continuation if the position had none, or as a
 * new variation after the existing ones. Nothing is ever discarded.
 * Returns null if the move is illegal or the game is over at `parentId`.
 */
export function addMove(tree: GameTree, parentId: string, input: MoveInput | string): TreeMoveResult | null {
  if (statusAtNode(tree, parentId).isGameOver) return null;
  const move = applyMove(fenAtNode(tree, parentId), input);
  if (!move) return null;
  return attach(tree, parentId, move);
}

function attach(tree: GameTree, parentId: string, move: PlayedMove): TreeMoveResult {
  const parent = getNode(tree, parentId);
  for (const c of parent.children) {
    const child = tree.nodes[c]!;
    if (child.move!.uci === move.uci) return { tree, nodeId: c, move: child.move!, existing: true };
  }
  const id = `n${tree.nextId}`;
  const node: TreeNode = { id, parentId, move, children: [], nags: [] };
  return {
    tree: withNodes(tree, { [id]: node, [parentId]: { ...parent, children: [...parent.children, id] } }, [], tree.nextId + 1),
    nodeId: id,
    move,
    existing: false,
  };
}

function subtreeIds(tree: GameTree, id: string): string[] {
  const out: string[] = [];
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    out.push(cur);
    stack.push(...tree.nodes[cur]!.children);
  }
  return out;
}

/**
 * Deletes `id` and everything after it. Returns the new tree and the node to
 * select (the parent). Deleting the root is not allowed.
 */
export function deleteFrom(tree: GameTree, id: string): { tree: GameTree; nodeId: string } {
  const node = getNode(tree, id);
  if (node.parentId === null) throw new Error("Cannot delete the starting position");
  const parent = tree.nodes[node.parentId]!;
  return {
    tree: withNodes(tree, { [parent.id]: { ...parent, children: parent.children.filter((c) => c !== id) } }, subtreeIds(tree, id)),
    nodeId: parent.id,
  };
}

/** Moves the variation containing `id` one place up among its siblings (to mainline if it is second). */
export function promoteVariation(tree: GameTree, id: string): GameTree {
  // Find the nearest ancestor-or-self that is not its parent's first child.
  let cur = getNode(tree, id);
  while (cur.parentId !== null) {
    const parent = tree.nodes[cur.parentId]!;
    const idx = parent.children.indexOf(cur.id);
    if (idx > 0) {
      const children = [...parent.children];
      [children[idx - 1], children[idx]] = [children[idx]!, children[idx - 1]!];
      return withNodes(tree, { [parent.id]: { ...parent, children } });
    }
    cur = parent;
  }
  return tree;
}

/** Makes the line through `id` the game's mainline. */
export function makeMainline(tree: GameTree, id: string): GameTree {
  const changed: Record<string, TreeNode> = {};
  let cur = getNode(tree, id);
  while (cur.parentId !== null) {
    const parent = tree.nodes[cur.parentId]!;
    if (parent.children[0] !== cur.id) {
      changed[parent.id] = { ...parent, children: [cur.id, ...parent.children.filter((c) => c !== cur.id)] };
    }
    cur = parent;
  }
  return Object.keys(changed).length ? withNodes(tree, changed) : tree;
}

export function setComment(tree: GameTree, id: string, comment: string, where: "after" | "before" = "after"): GameTree {
  const node = getNode(tree, id);
  const key = where === "after" ? "comment" : "preComment";
  const clean = sanitizeComment(comment);
  const next: TreeNode = { ...node };
  if (clean) next[key] = clean;
  else delete next[key];
  return withNodes(tree, { [id]: next });
}

/** PGN comments cannot contain "}"; we replace it rather than silently truncate. */
export function sanitizeComment(c: string): string {
  return c.replace(/}/g, ")").trim();
}

// ---------------------------------------------------------------------------
// NAGs

export interface NagInfo {
  code: number;
  symbol: string;
  name: string;
  group: "move" | "position" | "other";
}

/** The NAGs ChessMind offers in the editor. Codes follow the PGN standard (section 10). */
export const NAGS: readonly NagInfo[] = [
  { code: 1, symbol: "!", name: "Good move", group: "move" },
  { code: 2, symbol: "?", name: "Mistake", group: "move" },
  { code: 3, symbol: "!!", name: "Brilliant move", group: "move" },
  { code: 4, symbol: "??", name: "Blunder", group: "move" },
  { code: 5, symbol: "!?", name: "Interesting move", group: "move" },
  { code: 6, symbol: "?!", name: "Dubious move", group: "move" },
  { code: 7, symbol: "□", name: "Only move", group: "move" },
  { code: 10, symbol: "=", name: "Equal position", group: "position" },
  { code: 13, symbol: "∞", name: "Unclear position", group: "position" },
  { code: 14, symbol: "⩲", name: "White is slightly better", group: "position" },
  { code: 15, symbol: "⩱", name: "Black is slightly better", group: "position" },
  { code: 16, symbol: "±", name: "White is better", group: "position" },
  { code: 17, symbol: "∓", name: "Black is better", group: "position" },
  { code: 18, symbol: "+−", name: "White is winning", group: "position" },
  { code: 19, symbol: "−+", name: "Black is winning", group: "position" },
  { code: 22, symbol: "⨀", name: "Zugzwang", group: "other" },
  { code: 32, symbol: "⟳", name: "Development advantage", group: "other" },
  { code: 36, symbol: "↑", name: "Initiative", group: "other" },
  { code: 40, symbol: "→", name: "Attack", group: "other" },
  { code: 132, symbol: "⇆", name: "Counterplay", group: "other" },
  { code: 138, symbol: "⊕", name: "Time trouble", group: "other" },
  { code: 146, symbol: "N", name: "Novelty", group: "other" },
];

const NAG_BY_CODE = new Map(NAGS.map((n) => [n.code, n]));
/** Codes 1-9 assess the move, 10-21 the position: one of each at most. */
function nagGroup(code: number): "move" | "position" | "other" {
  if (code >= 1 && code <= 9) return "move";
  if (code >= 10 && code <= 21) return "position";
  return "other";
}

export function nagSymbol(code: number): string {
  return NAG_BY_CODE.get(code)?.symbol ?? `$${code}`;
}

export function nagName(code: number): string {
  return NAG_BY_CODE.get(code)?.name ?? `NAG ${code}`;
}

/**
 * Toggles a NAG on a move. Move-assessment NAGs (1-9) replace each other, as
 * do position NAGs (10-21); other NAGs combine freely.
 */
export function toggleNag(tree: GameTree, id: string, code: number): GameTree {
  const node = getNode(tree, id);
  if (!node.move) return tree;
  let nags: number[];
  if (node.nags.includes(code)) nags = node.nags.filter((n) => n !== code);
  else {
    const g = nagGroup(code);
    nags = [...node.nags.filter((n) => g === "other" || nagGroup(n) !== g), code];
  }
  nags.sort((a, b) => a - b);
  return withNodes(tree, { [id]: { ...node, nags } });
}

const SUFFIX_NAG: Record<string, number> = { "!": 1, "?": 2, "!!": 3, "??": 4, "!?": 5, "?!": 6 };

// ---------------------------------------------------------------------------
// PGN import (with variations, comments and NAGs)

export type TreeImportResult = { ok: true; tree: GameTree } | { ok: false; error: string };

type Token =
  | { t: "tag"; key: string; value: string }
  | { t: "comment"; text: string }
  | { t: "open" }
  | { t: "close" }
  | { t: "nag"; code: number }
  | { t: "result"; value: GameResult }
  | { t: "san"; san: string; nags: number[] };

function tokenize(pgn: string): Token[] | string {
  const out: Token[] = [];
  const s = pgn.replace(/^\uFEFF/, "");
  let i = 0;
  let lineStart = true;
  while (i < s.length) {
    const c = s[i]!;
    if (c === "\n") {
      lineStart = true;
      i++;
      continue;
    }
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (lineStart && c === "%") {
      // Escape line (PGN 6): ignore to end of line.
      while (i < s.length && s[i] !== "\n") i++;
      continue;
    }
    lineStart = false;
    if (c === "[") {
      const m = /^\[\s*([A-Za-z0-9_]+)\s+"((?:[^"\\]|\\.)*)"\s*\]/.exec(s.slice(i));
      if (!m) return `Malformed tag near "${s.slice(i, i + 30)}"`;
      out.push({ t: "tag", key: m[1]!, value: m[2]!.replace(/\\(.)/g, "$1") });
      i += m[0].length;
    } else if (c === "{") {
      const end = s.indexOf("}", i + 1);
      if (end < 0) return "Unterminated comment";
      out.push({ t: "comment", text: s.slice(i + 1, end).replace(/\s+/g, " ").trim() });
      i = end + 1;
    } else if (c === ";") {
      let end = s.indexOf("\n", i);
      if (end < 0) end = s.length;
      out.push({ t: "comment", text: s.slice(i + 1, end).trim() });
      i = end;
    } else if (c === "(") {
      out.push({ t: "open" });
      i++;
    } else if (c === ")") {
      out.push({ t: "close" });
      i++;
    } else if (c === "$") {
      const m = /^\$(\d+)/.exec(s.slice(i));
      if (!m) return `Malformed NAG near "${s.slice(i, i + 10)}"`;
      out.push({ t: "nag", code: Number(m[1]) });
      i += m[0].length;
    } else {
      const m = /^[^\s{}();$[\]]+/.exec(s.slice(i))!;
      i += m[0].length;
      let word = m[0];
      if (word === "1-0" || word === "0-1" || word === "1/2-1/2" || word === "*") {
        out.push({ t: "result", value: word });
        continue;
      }
      // Strip move numbers like "12." / "12..." (possibly glued to the move: "12.e4").
      word = word.replace(/^\d+\.+/, "");
      if (!word) continue;
      if (/^\d+$/.test(word)) continue; // bare move number without dots
      const nags: number[] = [];
      const suffix = /(!!|\?\?|!\?|\?!|!|\?)$/.exec(word);
      if (suffix) {
        nags.push(SUFFIX_NAG[suffix[1]!]!);
        word = word.slice(0, -suffix[1]!.length);
      }
      word = word.replace(/e\.p\.$/, "").replace(/^0-0-0/, "O-O-O").replace(/^0-0/, "O-O");
      if (word === "--" || word === "Z0") return "Null moves are not supported";
      out.push({ t: "san", san: word, nags });
    }
  }
  return out;
}

/**
 * Imports the first game of a PGN, including variations, comments and NAGs.
 * Every move (in every variation) is validated against the rules.
 */
export function importPgnTree(pgn: string): TreeImportResult {
  const tokens = tokenize(pgn);
  if (typeof tokens === "string") return { ok: false, error: tokens };

  const headers: Record<string, string> = {};
  let i = 0;
  while (i < tokens.length && tokens[i]!.t === "tag") {
    const tok = tokens[i] as Extract<Token, { t: "tag" }>;
    headers[tok.key] = tok.value;
    i++;
  }
  const startFen = headers.FEN && headers.SetUp !== "0" ? headers.FEN : START_FEN;
  const v = validateFen(startFen);
  if (!v.ok) return { ok: false, error: `Invalid FEN header: ${v.error}` };
  let tree = newTree(startFen);
  tree = { ...tree, headers: { ...tree.headers, ...headers } };

  // `parent` is where the next move attaches; `last` is the last move played in this line.
  let parent = ROOT_ID;
  let last: string | null = null;
  let pendingPre: string[] = [];
  const stack: { parent: string; last: string | null }[] = [];
  let moveCount = 0;

  const addComment = (id: string, text: string, where: "after" | "before") => {
    const node = tree.nodes[id]!;
    const prev = where === "after" ? node.comment : node.preComment;
    tree = setComment(tree, id, prev ? `${prev} ${text}` : text, where);
  };

  for (; i < tokens.length; i++) {
    const tok = tokens[i]!;
    if (tok.t === "tag") break; // next game begins
    if (tok.t === "result") {
      if (stack.length === 0) break;
      continue; // a result inside a variation is unusual but harmless
    }
    if (tok.t === "comment") {
      if (!tok.text) continue;
      if (last) addComment(last, tok.text, "after");
      else if (stack.length === 0 && parent === ROOT_ID) addComment(ROOT_ID, tok.text, "after");
      else pendingPre.push(tok.text);
    } else if (tok.t === "nag") {
      if (last) tree = addNagRaw(tree, last, tok.code);
    } else if (tok.t === "open") {
      if (!last) return { ok: false, error: "Variation opened before any move" };
      stack.push({ parent, last });
      // A variation is an alternative to the last move: it starts from that move's parent.
      parent = tree.nodes[last]!.parentId!;
      last = null;
      pendingPre = [];
    } else if (tok.t === "close") {
      const top = stack.pop();
      if (!top) return { ok: false, error: "Unbalanced ')' in PGN" };
      ({ parent, last } = top);
      pendingPre = [];
    } else {
      const fen = fenAtNode(tree, parent);
      const move = statusAtNode(tree, parent).isCheckmate ? null : applySan(fen, tok.san);
      if (!move) {
        return { ok: false, error: `Illegal or unreadable move "${tok.san}" after ${describe(tree, parent)}` };
      }
      const r = attach(tree, parent, move);
      tree = r.tree;
      for (const code of tok.nags) tree = addNagRaw(tree, r.nodeId, code);
      if (pendingPre.length) {
        addComment(r.nodeId, pendingPre.join(" "), "before");
        pendingPre = [];
      }
      parent = r.nodeId;
      last = r.nodeId;
      moveCount++;
    }
  }
  if (stack.length) return { ok: false, error: "Unclosed '(' in PGN" };
  if (moveCount === 0 && Object.keys(headers).length === 0) return { ok: false, error: "No PGN moves or tags found" };
  return { ok: true, tree };
}

function addNagRaw(tree: GameTree, id: string, code: number): GameTree {
  const node = tree.nodes[id]!;
  if (node.nags.includes(code)) return tree;
  return withNodes(tree, { [id]: { ...node, nags: [...node.nags, code].sort((a, b) => a - b) } });
}

function describe(tree: GameTree, id: string): string {
  const m = tree.nodes[id]?.move;
  return m ? `${moveNumberLabel(m.fenBefore, true)} ${m.san}` : "the start position";
}

// ---------------------------------------------------------------------------
// PGN export

/** "12." for White, "12..." for Black (when `forceBlack` or it is White's move). */
export function moveNumberLabel(fenBefore: string, forceBlack = false): string {
  const parts = fenBefore.trim().split(/\s+/);
  const n = Number(parts[5] ?? 1) || 1;
  if (parts[1] === "b") return forceBlack ? `${n}...` : "";
  return `${n}.`;
}

function commentToken(c: string): string {
  return `{${sanitizeComment(c)}}`;
}

/** Tokens for the whole tree in PGN movetext order (without the result). */
export function movetextTokens(tree: GameTree): string[] {
  const out: string[] = [];
  const root = tree.nodes[ROOT_ID]!;
  if (root.comment) out.push(commentToken(root.comment));
  const emitMove = (node: TreeNode, forceNumber: boolean) => {
    if (node.preComment) out.push(commentToken(node.preComment));
    const label = moveNumberLabel(node.move!.fenBefore, forceNumber || !!node.preComment);
    if (label) out.push(label);
    out.push(node.move!.san);
    for (const n of node.nags) out.push(`$${n}`);
    if (node.comment) out.push(commentToken(node.comment));
  };
  // Iterative over the "continue from" points to avoid deep recursion on long games.
  const emitFrom = (startId: string, startForce: boolean) => {
    let id = startId;
    let force = startForce;
    for (;;) {
      const kids = tree.nodes[id]!.children;
      if (!kids.length) return;
      const main = tree.nodes[kids[0]!]!;
      emitMove(main, force);
      for (const v of kids.slice(1)) {
        const vn = tree.nodes[v]!;
        out.push("(");
        emitMove(vn, true);
        emitFrom(v, !!vn.comment);
        out.push(")");
      }
      force = kids.length > 1 || !!main.comment;
      id = main.id;
    }
  };
  emitFrom(ROOT_ID, true);
  return out;
}

const SEVEN_TAG_ROSTER = ["Event", "Site", "Date", "Round", "White", "Black", "Result"] as const;

/** Exports the full tree as PGN: mainline, variations, comments and NAGs. */
export function exportPgnTree(tree: GameTree): string {
  const main = mainline(tree);
  const endId = main.length ? main[main.length - 1]! : ROOT_ID;
  const status = statusAtNode(tree, endId);
  const result = tree.headers.Result && tree.headers.Result !== "*" ? tree.headers.Result : status.result;
  const defaults: Record<string, string> = {
    Event: "ChessMind analysis",
    Site: "ChessMind AI",
    Date: "????.??.??",
    Round: "-",
    White: "?",
    Black: "?",
  };
  const headers: Record<string, string> = { ...defaults, ...tree.headers, Result: result };
  const lines: string[] = [];
  for (const k of SEVEN_TAG_ROSTER) lines.push(`[${k} "${escapeTag(headers[k]!)}"]`);
  for (const [k, v] of Object.entries(headers)) {
    if ((SEVEN_TAG_ROSTER as readonly string[]).includes(k)) continue;
    lines.push(`[${k} "${escapeTag(v)}"]`);
  }
  // Glue parentheses to their neighbours ("(1. d4" and "d5)") so lines wrap like other PGN tools.
  const words: string[] = [];
  let glueNext = false;
  for (const tok of [...movetextTokens(tree), result]) {
    if (tok === ")" && words.length) words[words.length - 1] += ")";
    else if (glueNext) words[words.length - 1] += tok;
    else words.push(tok);
    glueNext = tok === "(";
  }
  return `${lines.join("\n")}\n\n${wrap(words, 80)}\n`;
}

function escapeTag(v: string): string {
  return v.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function wrap(words: string[], width: number): string {
  const out: string[] = [];
  let line = "";
  for (const word of words.flatMap((w) => w.split(" "))) {
    if (line && line.length + 1 + word.length > width) {
      out.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out.join("\n");
}
