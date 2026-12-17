import type { ReactNode } from "react";
import { ROOT_ID, moveNumberLabel, nagName, nagSymbol, type GameTree, type TreeNode } from "@chessmind/core";
import { useT } from "./workbench";

export interface MoveTreeProps {
  tree: GameTree;
  currentId: string;
  onSelect: (id: string) => void;
}

/**
 * Shows the whole game tree. The mainline flows as text; each set of
 * alternatives to a mainline move gets its own indented block, and deeper
 * variations appear inline in parentheses (the usual book/PGN layout).
 */
export function MoveTree({ tree, currentId, onSelect }: MoveTreeProps) {
  const t = useT();
  const root = tree.nodes[ROOT_ID]!;
  if (!root.children.length && !root.comment) {
    return <p className="cm-muted">{t("No moves yet. Drag, click or use the keyboard to move.")}</p>;
  }

  const move = (node: TreeNode, forceNumber: boolean): ReactNode[] => {
    const m = node.move!;
    const label = moveNumberLabel(m.fenBefore, forceNumber || !!node.preComment);
    const current = node.id === currentId;
    const nags = node.nags.map((n) => nagSymbol(n)).join("");
    const out: ReactNode[] = [];
    if (node.preComment) out.push(<span key={`${node.id}-pre`} className="cm-comment">{node.preComment}</span>);
    out.push(
      <button
        key={node.id}
        type="button"
        className={`cm-tmove ${current ? "cm-current" : ""}`}
        aria-current={current ? "step" : undefined}
        data-node={node.id}
        onClick={() => onSelect(node.id)}
        title={node.nags.length ? node.nags.map((c) => t(nagName(c))).join(", ") : undefined}
      >
        {label && <span className="cm-tnum">{label}</span>}
        {m.san}
        {nags && <span className="cm-nag">{nags}</span>}
      </button>,
    );
    if (node.comment) out.push(<span key={`${node.id}-c`} className="cm-comment">{node.comment}</span>);
    return out;
  };

  /** A line starting at `startId`, with nested alternatives in parentheses. */
  const inlineLine = (startId: string): ReactNode[] => {
    const out: ReactNode[] = [];
    let node = tree.nodes[startId]!;
    out.push(...move(node, true));
    let force = !!node.comment;
    while (node.children.length) {
      const [mainId, ...alts] = node.children;
      const main = tree.nodes[mainId!]!;
      out.push(...move(main, force));
      for (const a of alts) {
        out.push(
          <span key={`${a}-var`} className="cm-subvar">
            ({inlineLine(a)})
          </span>,
        );
      }
      force = alts.length > 0 || !!main.comment;
      node = main;
    }
    return out;
  };

  const blocks: ReactNode[] = [];
  let run: ReactNode[] = [];
  if (root.comment) run.push(<span key="root-c" className="cm-comment">{root.comment}</span>);
  let node = root;
  let force = true;
  while (node.children.length) {
    const [mainId, ...alts] = node.children;
    const main = tree.nodes[mainId!]!;
    run.push(...move(main, force));
    force = !!main.comment;
    if (alts.length) {
      blocks.push(<div key={`run-${main.id}`} className="cm-mainrun">{run}</div>);
      run = [];
      blocks.push(
        <div key={`vars-${main.id}`} className="cm-variations">
          {alts.map((a) => (
            <div key={a} className="cm-variation">{inlineLine(a)}</div>
          ))}
        </div>,
      );
      force = true;
    }
    node = main;
  }
  if (run.length) blocks.push(<div key="run-end" className="cm-mainrun">{run}</div>);

  return (
    <div className="cm-movetree" aria-label={t("Moves and variations")}>
      {blocks}
    </div>
  );
}
