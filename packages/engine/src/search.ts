import type { AnalysisRequest, AnalysisSnapshot, EngineProvider } from "./types";

/**
 * Runs a fixed-depth search and makes sure it actually finished. A search can
 * be pre-empted by something else using the engine (an option change, or
 * another search: the engine is "latest wins"); if that happens before the
 * requested depth and the caller has not given up, the search is started
 * again, up to `attempts` times. Returns the last snapshot either way.
 */
export async function searchToDepth(engine: EngineProvider, req: AnalysisRequest, givenUp: () => boolean = () => false, attempts = 4): Promise<AnalysisSnapshot> {
  const want = req.limits?.depth;
  let snap!: AnalysisSnapshot;
  for (let i = 0; i < attempts; i++) {
    snap = await engine.analyze(req).done;
    if (givenUp()) return snap;
    const complete = snap.lines.length > 0 && (want === undefined || snap.depth >= want || snap.bestMove === null);
    if (complete || snap.bestMove === null) return snap;
    await new Promise((r) => setTimeout(r, 100 * (i + 1)));
  }
  return snap;
}
