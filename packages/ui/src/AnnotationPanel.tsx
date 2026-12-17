import { useEffect, useState } from "react";
import { NAGS, ROOT_ID, isMainline, type GameTree } from "@chessmind/core";

export interface AnnotationPanelProps {
  tree: GameTree;
  nodeId: string;
  onToggleNag: (code: number) => void;
  onComment: (id: string, text: string) => void;
  onPromote: () => void;
  onMakeMainline: () => void;
  onDelete: () => void;
}

/** Edits the annotations of the selected move: NAGs, comment, and the variation's place in the tree. */
export function AnnotationPanel({ tree, nodeId, onToggleNag, onComment, onPromote, onMakeMainline, onDelete }: AnnotationPanelProps) {
  const node = tree.nodes[nodeId]!;
  const [draft, setDraft] = useState(node.comment ?? "");
  // Reset the draft when another move is selected or the comment changes elsewhere (undo, import).
  useEffect(() => setDraft(node.comment ?? ""), [nodeId, node.comment]);

  const isRoot = nodeId === ROOT_ID;
  const onMain = isMainline(tree, nodeId);
  const commit = () => {
    if ((node.comment ?? "") !== draft.trim()) onComment(nodeId, draft);
  };

  return (
    <div className="cm-annot">
      {!isRoot && (
        <>
          {(["move", "position", "other"] as const).map((group) => (
            <div key={group} className="cm-nags" role="group" aria-label={`${group} annotations`}>
              {NAGS.filter((n) => n.group === group).map((n) => {
                const on = node.nags.includes(n.code);
                return (
                  <button
                    key={n.code}
                    type="button"
                    className={`cm-nagbtn ${on ? "cm-on" : ""}`}
                    aria-pressed={on}
                    title={n.name}
                    aria-label={n.name}
                    onClick={() => onToggleNag(n.code)}
                  >
                    {n.symbol}
                  </button>
                );
              })}
            </div>
          ))}
        </>
      )}
      <label className="cm-small cm-muted" htmlFor="cm-comment">
        {isRoot ? "Comment before the first move" : `Comment after ${node.move!.san}`}
      </label>
      <textarea
        id="cm-comment"
        rows={2}
        value={draft}
        placeholder="Add a comment"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            commit();
          }
        }}
      />
      {!isRoot && (
        <div className="cm-toolbar">
          <button type="button" onClick={onPromote} disabled={onMain}>Promote variation</button>
          <button type="button" onClick={onMakeMainline} disabled={onMain}>Make main line</button>
          <button type="button" onClick={onDelete}>Delete from here</button>
        </div>
      )}
    </div>
  );
}
