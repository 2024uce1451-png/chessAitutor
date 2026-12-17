import { useEffect, useMemo, useState } from "react";
import { exportPgnTree, fenAtNode, importPgnTree, mainline, ROOT_ID, type GameTree, type Square } from "@chessmind/core";
import { drillStep, matchRepertoireMove, pickReply, repertoireSize } from "@chessmind/analysis";
import type { RepertoireRow } from "@chessmind/storage";
import { Board } from "../Board";
import { useWorkbench } from "../workbench";

/** Repertoires: save the analysis board as an opening repertoire, then drill it. */
export function RepertoireTrainer() {
  const wb = useWorkbench();
  const db = wb.db!;
  const [list, setList] = useState<RepertoireRow[]>([]);
  const [name, setName] = useState("");
  const [color, setColor] = useState<"w" | "b">("w");
  const [drill, setDrill] = useState<{ rep: RepertoireRow; tree: GameTree } | null>(null);
  const [msg, setMsg] = useState("");

  const reload = async () => setList(await db.listRepertoires());
  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db]);

  const saveFromBoard = async (id?: number, existing?: RepertoireRow) => {
    const tree = wb.game.tree;
    if (!mainline(tree).length) return setMsg("The analysis board has no moves. Enter your lines there first (variations included).");
    const n = existing?.name ?? name.trim();
    if (!n) return setMsg("Give the repertoire a name.");
    await db.saveRepertoire({ ...(id ? { id } : {}), name: n, color: existing?.color ?? color, pgn: exportPgnTree(tree) });
    setMsg(`Saved "${n}".`);
    setName("");
    await reload();
  };

  const open = (r: RepertoireRow) => {
    const t = importPgnTree(r.pgn);
    if (t.ok) wb.openInAnalysis(t.tree);
  };

  if (drill) return <Drill rep={drill.rep} tree={drill.tree} onClose={() => setDrill(null)} />;

  return (
    <section className="cm-panel">
      <h2>Opening repertoire</h2>
      <p className="cm-small">Build your lines on the analysis board (add the replies you expect as variations), then save them here. The drill plays the stored replies and asks for your moves.</p>
      <div className="cm-toolbar">
        <input className="cm-input" placeholder="Name, e.g. Italian as White" value={name} onChange={(e) => setName(e.target.value)} aria-label="Repertoire name" />
        <select value={color} onChange={(e) => setColor(e.target.value as "w" | "b")} aria-label="Your colour">
          <option value="w">I play White</option>
          <option value="b">I play Black</option>
        </select>
        <button type="button" onClick={() => void saveFromBoard()}>Save analysis board as repertoire</button>
      </div>
      {msg && <p className="cm-small" role="status">{msg}</p>}
      {list.length === 0 ? (
        <p className="cm-muted">No repertoires yet.</p>
      ) : (
        <table className="cm-table">
          <thead><tr><th scope="col">Name</th><th scope="col">Side</th><th scope="col">Your decisions</th><th scope="col"><span className="cm-sr-only">Actions</span></th></tr></thead>
          <tbody>
            {list.map((r) => {
              const t = importPgnTree(r.pgn);
              return (
                <tr key={r.id}>
                  <td>{r.name}</td>
                  <td>{r.color === "w" ? "White" : "Black"}</td>
                  <td>{t.ok ? repertoireSize(t.tree, r.color) : "invalid"}</td>
                  <td className="cm-actions">
                    <button type="button" disabled={!t.ok} onClick={() => t.ok && setDrill({ rep: r, tree: t.tree })}>Drill</button>
                    <button type="button" onClick={() => open(r)}>Edit on board</button>
                    <button type="button" onClick={() => void saveFromBoard(r.id, r)} title="Replace with the game on the analysis board">Update from board</button>
                    <button type="button" onClick={() => void db.deleteRepertoire(r.id).then(reload)}>Delete</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Drill({ rep, tree, onClose }: { rep: RepertoireRow; tree: GameTree; onClose: () => void }) {
  const wb = useWorkbench();
  const [node, setNode] = useState(ROOT_ID);
  const [score, setScore] = useState({ right: 0, wrong: 0, lines: 0 });
  const [note, setNote] = useState("");
  const step = useMemo(() => drillStep(tree, node), [tree, node]);
  const fen = fenAtNode(tree, node);
  const done = step.options.length === 0;

  // Opponent's turn: play one of the stored replies.
  useEffect(() => {
    if (done || step.turn === rep.color) return;
    const t = setTimeout(() => {
      const next = pickReply(tree, node, Math.random());
      if (next) setNode(next);
    }, 450);
    return () => clearTimeout(t);
  }, [node, done, step.turn, rep.color, tree]);

  useEffect(() => {
    if (done && node !== ROOT_ID) setScore((s) => ({ ...s, lines: s.lines + 1 }));
  }, [done, node]);

  const onMove = (m: { from: Square; to: Square; promotion?: string }) => {
    const id = matchRepertoireMove(tree, node, `${m.from}${m.to}${m.promotion ?? ""}`);
    if (id) {
      setScore((s) => ({ ...s, right: s.right + 1 }));
      setNote("");
      setNode(id);
    } else {
      setScore((s) => ({ ...s, wrong: s.wrong + 1 }));
      setNote(`Not in your repertoire. Here you play ${step.options.map((o) => tree.nodes[o]!.move!.san).join(" or ")}.`);
    }
    return false;
  };

  const last = tree.nodes[node]?.move;
  return (
    <div className="cm-main">
      <section className="cm-board-col" aria-label="Drill board">
        <Board fen={fen} orientation={rep.color} movable={!done && step.turn === rep.color ? rep.color : "none"} onMove={onMove} lastMove={last ? { from: last.from, to: last.to } : null} theme={wb.board.theme} showCoordinates={wb.board.coordinates} showLegalHints={wb.board.legalHints} animate={wb.board.animate} label="Repertoire drill board" />
        <p className="cm-status" role="status" aria-live="polite">
          {done ? "End of this line. " : step.turn === rep.color ? "Your move. " : "Opponent is choosing a reply… "}
          {note}
        </p>
        <div className="cm-toolbar">
          <button type="button" onClick={() => { setNode(ROOT_ID); setNote(""); }}>{done ? "Next line" : "Restart"}</button>
          <button type="button" onClick={onClose}>Back to repertoires</button>
        </div>
      </section>
      <section className="cm-side">
        <div className="cm-panel">
          <h2>Drill: {rep.name}</h2>
          <p className="cm-small">Correct moves {score.right}, mistakes {score.wrong}, lines finished {score.lines}.</p>
          <p className="cm-muted cm-small">The trainer picks the opponent's replies at random from your stored variations, so repeated drills cover the whole tree.</p>
        </div>
      </section>
    </div>
  );
}
