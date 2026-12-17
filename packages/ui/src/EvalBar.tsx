import { evalVerdict, expectedScoreWhite, formatScore, type AnalysisLine } from "@chessmind/engine";
import { verdictLabel } from "./i18n";
import type { Color } from "@chessmind/core";
import { useT } from "./workbench";

/**
 * Vertical evaluation bar. It only visualises what the engine reported:
 * with WDL it shows White's expected score (win + draw/2); without WDL it maps
 * the centipawn score through a fixed display curve. No data → neutral + "—".
 */
/** With `simple`, the number on the bar is hidden and its label is the verdict in words. */
export function EvalBar({ line, orientation = "w", simple = false, lang = "en" }: { line?: AnalysisLine; orientation?: Color; simple?: boolean; lang?: string }) {
  const t = useT();
  let whiteShare = 0.5;
  let text = "—";
  let title = t("No engine evaluation yet");
  if (line) {
    const s = line.scoreWhite;
    text = formatScore(s);
    whiteShare = expectedScoreWhite(s, line.wdlWhite).value;
    if (line.wdlWhite) {
      const { win, draw, loss } = line.wdlWhite;
      title = t("Engine: {score} · W/D/L {win}% / {draw}% / {loss}% (White) · depth {depth}", {
        score: text,
        win: (win / 10).toFixed(1),
        draw: (draw / 10).toFixed(1),
        loss: (loss / 10).toFixed(1),
        depth: line.depth,
      });
    } else {
      title = t("Engine: {score} · depth {depth}", { score: text, depth: line.depth });
    }
    if (simple) {
      title = verdictLabel(lang, evalVerdict(s, line.wdlWhite));
      text = "";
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
