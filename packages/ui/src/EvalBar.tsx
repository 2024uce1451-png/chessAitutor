import { formatScore, type AnalysisLine } from "@chessmind/engine";
import type { Color } from "@chessmind/core";

/**
 * Vertical evaluation bar. It only visualises what the engine reported:
 * with WDL it shows White's expected score (win + draw/2); without WDL it maps
 * the centipawn score through a fixed display curve. No data → neutral + "—".
 */
export function EvalBar({ line, orientation = "w" }: { line?: AnalysisLine; orientation?: Color }) {
  let whiteShare = 0.5;
  let text = "—";
  let title = "No engine evaluation yet";
  if (line) {
    const s = line.scoreWhite;
    text = formatScore(s);
    if (line.wdlWhite) {
      const { win, draw, loss } = line.wdlWhite;
      whiteShare = (win + draw / 2) / (win + draw + loss);
      title = `Engine: ${text} · W/D/L ${(win / 10).toFixed(1)}% / ${(draw / 10).toFixed(1)}% / ${(loss / 10).toFixed(1)}% (White) · depth ${line.depth}`;
    } else if (s.kind === "mate") {
      whiteShare = s.value > 0 ? 1 : s.value < 0 ? 0 : 0.5;
      title = `Engine: ${text} · depth ${line.depth}`;
    } else {
      whiteShare = 1 / (1 + Math.exp(-s.value / 250));
      title = `Engine: ${text} · depth ${line.depth}`;
    }
  }
  const pct = Math.round(whiteShare * 1000) / 10;
  const whiteOnBottom = orientation === "w";
  return (
    <div className="cm-evalbar" role="img" aria-label={title} title={title}>
      <div
        className="cm-evalbar-white"
        style={{ height: `${pct}%`, [whiteOnBottom ? "bottom" : "top"]: 0 } as React.CSSProperties}
      />
      <span className={`cm-evalbar-text ${whiteShare >= 0.5 === whiteOnBottom ? "cm-bottom" : "cm-top"}`}>{text}</span>
    </div>
  );
}
