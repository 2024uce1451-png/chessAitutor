import { ROOT_ID, sideToMove, fenAtNode, type GameTree } from "@chessmind/core";

/**
 * Repertoire drill over a game tree: the trainer plays the opponent's moves
 * (any move stored in the repertoire), the user must find their own.
 */
export interface DrillStep {
  nodeId: string;
  /** Whose turn it is at this node. */
  turn: "w" | "b";
  /** Repertoire moves from here (node ids). Empty = end of the prepared line. */
  options: string[];
}

export function drillStep(tree: GameTree, nodeId: string): DrillStep {
  return { nodeId, turn: sideToMove(fenAtNode(tree, nodeId)), options: tree.nodes[nodeId]?.children ?? [] };
}

/** The repertoire move matching a UCI move at this node, if any. */
export function matchRepertoireMove(tree: GameTree, nodeId: string, uci: string): string | null {
  for (const c of tree.nodes[nodeId]?.children ?? []) if (tree.nodes[c]!.move!.uci === uci) return c;
  return null;
}

/** Picks an opponent reply, uniformly among the stored ones (`rand` in [0,1)). */
export function pickReply(tree: GameTree, nodeId: string, rand: number): string | null {
  const ch = tree.nodes[nodeId]?.children ?? [];
  return ch.length ? ch[Math.min(ch.length - 1, Math.floor(rand * ch.length))]! : null;
}

/** Counts positions where the repertoire side must move: the size of the drill. */
export function repertoireSize(tree: GameTree, color: "w" | "b"): number {
  let n = 0;
  const walk = (id: string) => {
    const node = tree.nodes[id]!;
    if (node.children.length && sideToMove(fenAtNode(tree, id)) === color) n++;
    node.children.forEach(walk);
  };
  walk(ROOT_ID);
  return n;
}
