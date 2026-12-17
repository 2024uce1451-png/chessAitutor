import { useEffect, useState } from "react";
import { NAGS, ROOT_ID, isMainline, type GameTree } from "@chessmind/core";
import { tk } from "./i18n";
import { useT } from "./workbench";

/** NAG names from @chessmind/core, listed so they get translated. */
export const NAG_NAMES = [
  tk("Good move"), tk("Mistake"), tk("Brilliant move"), tk("Blunder"), tk("Interesting move"), tk("Dubious move"), tk("Only move"),
  tk("Equal position"), tk("Unclear position"), tk("White is slightly better"), tk("Black is slightly better"), tk("White is better"),
  tk("Black is better"), tk("White is winning"), tk("Black is winning"), tk("Zugzwang"), tk("Development advantage"), tk("Initiative"),
  tk("Attack"), tk("Counterplay"),
];
const GROUP_LABEL = { move: tk("Move annotations"), position: tk("Position annotations"), other: tk("Other annotations") };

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
  const t = useT();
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
            <div key={group} className="cm-nags" role="group" aria-label={t(GROUP_LABEL[group])}>
              {NAGS.filter((n) => n.group === group).map((n) => {
                const on = node.nags.includes(n.code);
                return (
                  <button
                    key={n.code}
                    type="button"
                    className={`cm-nagbtn ${on ? "cm-on" : ""}`}
                    aria-pressed={on}
                    title={t(n.name)}
                    aria-label={t(n.name)}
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
        {isRoot ? t("Comment before the first move") : t("Comment after {move}", { move: node.move!.san })}
      </label>
      <textarea
        id="cm-comment"
        rows={2}
        value={draft}
        placeholder={t("Add a comment")}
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
          <button type="button" onClick={onPromote} disabled={onMain}>{t("Promote variation")}</button>
          <button type="button" onClick={onMakeMainline} disabled={onMain}>{t("Make main line")}</button>
          <button type="button" onClick={onDelete}>{t("Delete from here")}</button>
        </div>
      )}
    </div>
  );
}
