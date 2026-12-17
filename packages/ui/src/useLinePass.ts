import { useCallback, useEffect, useRef, useState } from "react";
import { fenAtNode, movesTo, statusAtNode, type GameTree } from "@chessmind/core";
import { evalFromSnapshot, lookupEval, type AnalysisHandle, type EngineProvider, type EvalStore, type StoredEval } from "@chessmind/engine";

export interface LinePassProgress {
  done: number;
  total: number;
  depth: number;
}

/**
 * Runs the engine over each position of a line to a fixed depth, one at a
 * time, and hands every result to `onEval`. Positions that already have a
 * stored evaluation at that depth or deeper are skipped; finished games are
 * skipped because they have a result, not an evaluation.
 */
export function useLinePass(engine: EngineProvider | null, onEval: (ev: StoredEval) => void) {
  const [progress, setProgress] = useState<LinePassProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cancelled = useRef(false);
  const handle = useRef<AnalysisHandle | null>(null);
  const onEvalRef = useRef(onEval);
  onEvalRef.current = onEval;

  const cancel = useCallback(() => {
    cancelled.current = true;
    handle.current?.stop();
  }, []);

  useEffect(() => cancel, [cancel, engine]);

  const start = useCallback(
    async (tree: GameTree, ids: string[], depth: number, store: EvalStore) => {
      if (!engine) return;
      const todo = ids.filter((id) => {
        const old = lookupEval(store, fenAtNode(tree, id));
        return !(old && old.depth >= depth) && !statusAtNode(tree, id).isGameOver;
      });
      cancelled.current = false;
      setError(null);
      setProgress({ done: 0, total: todo.length, depth });
      try {
        for (let k = 0; k < todo.length && !cancelled.current; k++) {
          const id = todo[k]!;
          const fen = fenAtNode(tree, id);
          const h = engine.analyze({
            fen,
            history: { startFen: tree.initialFen, moves: movesTo(tree, id).map((m) => m.uci) },
            multiPv: 1,
            limits: { depth },
          });
          handle.current = h;
          const snap = await h.done;
          handle.current = null;
          // Only cancelling stops a search early; a cancelled search's partial result is dropped.
          const ev = snap.fen === fen && !cancelled.current ? evalFromSnapshot(snap) : null;
          if (ev) onEvalRef.current(ev);
          setProgress({ done: k + 1, total: todo.length, depth });
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        handle.current = null;
        setProgress(null);
      }
    },
    [engine],
  );

  return { progress, error, start, cancel, running: progress !== null };
}
