import { describe, expect, it } from "vitest";
import {
  ROOT_ID,
  addMove,
  deleteFrom,
  exportPgnTree,
  fenAtNode,
  importPgnTree,
  isMainline,
  lineFrom,
  mainline,
  makeMainline,
  newTree,
  pathTo,
  promoteVariation,
  setComment,
  statusAtNode,
  toggleNag,
  type GameTree,
} from "../src";

function play(tree: GameTree, from: string, ...moves: string[]): { tree: GameTree; id: string } {
  let id = from;
  for (const m of moves) {
    const r = addMove(tree, id, m);
    if (!r) throw new Error(`illegal ${m}`);
    tree = r.tree;
    id = r.nodeId;
  }
  return { tree, id };
}

const sans = (t: GameTree, ids: string[]) => ids.map((id) => t.nodes[id]!.move!.san);

describe("game tree editing", () => {
  it("adds variations instead of discarding moves", () => {
    let { tree, id: e5 } = play(newTree(), ROOT_ID, "e2e4", "e7e5", "g1f3");
    e5 = tree.nodes[e5]!.parentId!;
    const e4 = tree.nodes[e5]!.parentId!;
    const r = addMove(tree, e4, "c7c5")!;
    expect(r.existing).toBe(false);
    tree = r.tree;
    expect(sans(tree, mainline(tree))).toEqual(["e4", "e5", "Nf3"]);
    expect(tree.nodes[e4]!.children).toHaveLength(2);
    expect(isMainline(tree, r.nodeId)).toBe(false);
    // Playing an existing move just navigates.
    const again = addMove(tree, e4, "e7e5")!;
    expect(again.existing).toBe(true);
    expect(again.tree).toBe(tree);
    expect(again.nodeId).toBe(e5);
  });

  it("promotes, makes mainline and deletes", () => {
    let { tree } = play(newTree(), ROOT_ID, "e2e4", "e7e5", "g1f3");
    const e4 = mainline(tree)[0]!;
    let r = play(tree, e4, "c7c5", "g1f3", "d7d6");
    tree = r.tree;
    const d6 = r.id;
    r = play(tree, e4, "e7e6");
    tree = r.tree;
    const e6 = r.id;
    expect(sans(tree, tree.nodes[e4]!.children)).toEqual(["e5", "c5", "e6"]);
    tree = promoteVariation(tree, e6);
    expect(sans(tree, tree.nodes[e4]!.children)).toEqual(["e5", "e6", "c5"]);
    tree = makeMainline(tree, d6);
    expect(sans(tree, mainline(tree))).toEqual(["e4", "c5", "Nf3", "d6"]);
    expect(isMainline(tree, d6)).toBe(true);
    const c5 = pathTo(tree, d6)[1]!;
    const del = deleteFrom(tree, c5);
    expect(del.nodeId).toBe(e4);
    expect(sans(del.tree, mainline(del.tree))).toEqual(["e4", "e5", "Nf3"]);
    expect(del.tree.nodes[d6]).toBeUndefined();
    expect(() => deleteFrom(tree, ROOT_ID)).toThrow();
  });

  it("keeps one move NAG and one position NAG at a time", () => {
    let { tree, id } = play(newTree(), ROOT_ID, "e2e4");
    tree = toggleNag(tree, id, 1);
    tree = toggleNag(tree, id, 3);
    tree = toggleNag(tree, id, 16);
    tree = toggleNag(tree, id, 146);
    tree = toggleNag(tree, id, 14);
    expect(tree.nodes[id]!.nags).toEqual([3, 14, 146]);
    tree = toggleNag(tree, id, 3);
    expect(tree.nodes[id]!.nags).toEqual([14, 146]);
    expect(toggleNag(tree, ROOT_ID, 1)).toBe(tree);
  });

  it("detects repetition along the current line only", () => {
    const { tree, id } = play(newTree(), ROOT_ID, "g1f3", "g8f6", "f3g1", "f6g8", "g1f3", "g8f6", "f3g1", "f6g8");
    expect(statusAtNode(tree, id).isThreefoldRepetition).toBe(true);
    expect(addMove(tree, id, "e2e4")).toBeNull();
  });
});

const ANNOTATED = `[Event "Test"]
[Site "?"]
[Date "2026.12.17"]
[Round "1"]
[White "A"]
[Black "B"]
[Result "*"]

{Opening comment} 1. e4 $1 {King's pawn} (1. d4 d5 (1... Nf6 2. c4) 2. c4 $5) 1... c5!? 2. Nf3
(2. c3 {Alapin} d5 3. exd5 Qxd5 ; rest of line comment
) 2... d6 (2... Nc6) 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6?? *`;

describe("PGN with variations", () => {
  it("imports variations, nested variations, comments and NAGs", () => {
    const r = importPgnTree(ANNOTATED);
    if (!r.ok) throw new Error(r.error);
    const t = r.tree;
    expect(t.headers.White).toBe("A");
    expect(t.nodes[ROOT_ID]!.comment).toBe("Opening comment");
    const main = mainline(t);
    expect(sans(t, main)).toEqual(["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "a6"]);
    const e4 = t.nodes[main[0]!]!;
    expect(e4.nags).toEqual([1]);
    expect(e4.comment).toBe("King's pawn");
    expect(t.nodes[main[1]!]!.nags).toEqual([5]);
    expect(t.nodes[main[9]!]!.nags).toEqual([4]);
    const root = t.nodes[ROOT_ID]!;
    expect(root.children).toHaveLength(2);
    const d4 = root.children[1]!;
    expect(sans(t, [d4, ...lineFrom(t, d4)])).toEqual(["d4", "d5", "c4"]);
    expect(t.nodes[lineFrom(t, d4)[1]!]!.nags).toEqual([5]);
    // Nested: 1... Nf6 2. c4 as an alternative to 1... d5
    expect(sans(t, t.nodes[d4]!.children)).toEqual(["d5", "Nf6"]);
    const c3 = t.nodes[main[1]!]!.children[1]!;
    expect(t.nodes[c3]!.comment).toBe("Alapin");
    expect(sans(t, lineFrom(t, c3))).toEqual(["d5", "exd5", "Qxd5"]);
    expect(t.nodes[lineFrom(t, c3)[2]!]!.comment).toBe("rest of line comment");
  });

  it("round-trips through export", () => {
    const r = importPgnTree(ANNOTATED);
    if (!r.ok) throw new Error(r.error);
    const pgn = exportPgnTree(r.tree);
    const flat = pgn.replace(/\n/g, " ");
    expect(flat).toContain("{Opening comment} 1. e4 $1 {King's pawn} (1. d4 d5 (1... Nf6 2. c4) 2. c4 $5) 1... c5 $5");
    expect(flat).toContain("(2. c3 {Alapin} 2... d5 3. exd5 Qxd5 {rest of line comment}) 2... d6 (2... Nc6) 3. d4");
    const back = importPgnTree(pgn);
    if (!back.ok) throw new Error(back.error);
    expect(exportPgnTree(back.tree)).toBe(pgn);
    expect(Object.keys(back.tree.nodes)).toHaveLength(Object.keys(r.tree.nodes).length);
  });

  it("validates moves inside variations", () => {
    const r = importPgnTree("1. e4 (1. d4 Ke7) e5 *");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("Ke7");
    expect(importPgnTree("1. e4 (1. d4 e5 *").ok).toBe(false);
    expect(importPgnTree("1. e4 ) e5 *").ok).toBe(false);
    expect(importPgnTree("( 1. e4 ) *").ok).toBe(false);
  });

  it("handles custom FEN, black to move, castling as zeros and only the first game", () => {
    const pgn = `[SetUp "1"]
[FEN "r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 20"]

20... 0-0 (20... O-O-O 21. O-O) 21. 0-0-0 *

[Event "Second game"]

1. e4 *`;
    const r = importPgnTree(pgn);
    if (!r.ok) throw new Error(r.error);
    expect(sans(r.tree, mainline(r.tree))).toEqual(["O-O", "O-O-O"]);
    const out = exportPgnTree(r.tree);
    expect(out).toContain("20... O-O (20... O-O-O 21. O-O) 21. O-O-O *");
    expect(out).not.toContain("Second game");
  });

  it("escapes closing braces in comments", () => {
    let { tree, id } = play(newTree(), ROOT_ID, "e2e4");
    tree = setComment(tree, id, "a } tricky comment");
    const pgn = exportPgnTree(tree);
    expect(pgn).toContain("{a ) tricky comment}");
    expect(importPgnTree(pgn).ok).toBe(true);
    tree = setComment(tree, id, "   ");
    expect(tree.nodes[id]!.comment).toBeUndefined();
  });

  it("imports a checkmate game and gives the result", () => {
    const r = importPgnTree("1. f3 e5 2. g4 Qh4# 0-1");
    if (!r.ok) throw new Error(r.error);
    const end = mainline(r.tree).at(-1)!;
    expect(statusAtNode(r.tree, end).isCheckmate).toBe(true);
    expect(fenAtNode(r.tree, end)).toContain(" w ");
    expect(exportPgnTree(r.tree)).toMatch(/2\. g4 Qh4# 0-1\n$/);
  });
});
