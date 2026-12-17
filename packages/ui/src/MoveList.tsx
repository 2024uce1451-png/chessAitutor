import type { GameRecord } from "@chessmind/core";
import { useT } from "./workbench";

export function MoveList({ game, ply, onSelectPly }: { game: GameRecord; ply: number; onSelectPly: (ply: number) => void }) {
  const t = useT();
  const parts = game.initialFen.split(/\s+/);
  let moveNo = Number(parts[5] ?? 1) || 1;
  const blackFirst = parts[1] === "b";
  const rows: { no: number; white?: { san: string; ply: number }; black?: { san: string; ply: number } }[] = [];
  game.moves.forEach((m, i) => {
    const p = i + 1;
    if (m.color === "w") rows.push({ no: moveNo, white: { san: m.san, ply: p } });
    else {
      if (i === 0 && blackFirst) rows.push({ no: moveNo });
      rows[rows.length - 1]!.black = { san: m.san, ply: p };
      moveNo++;
    }
  });
  const cell = (c?: { san: string; ply: number }) =>
    c ? (
      <button type="button" className={`cm-move ${c.ply === ply ? "cm-current" : ""}`} aria-current={c.ply === ply ? "step" : undefined} onClick={() => onSelectPly(c.ply)}>
        {c.san}
      </button>
    ) : (
      <span className="cm-move cm-empty" />
    );
  if (rows.length === 0) return <p className="cm-muted">{t("No moves yet. Drag, click or use the keyboard to move.")}</p>;
  return (
    <ol className="cm-movelist" aria-label={t("Moves")}>
      {rows.map((r) => (
        <li key={r.no}>
          <span className="cm-moveno">{r.no}.</span>
          {cell(r.white)}
          {cell(r.black)}
        </li>
      ))}
    </ol>
  );
}
