import { ONLY_MOVE_GAP, THRESHOLDS, type MoveClass, type TbResult, type Weakness } from "@chessmind/analysis";
import { tk, type TFunc } from "./i18n";

/** Translated labels for values that come from the analysis packages. */
const CLASS_LABEL: Record<MoveClass, string> = {
  only: tk("Only move"),
  best: tk("Best"),
  excellent: tk("Excellent"),
  good: tk("Good"),
  inaccuracy: tk("Inaccuracy"),
  mistake: tk("Mistake"),
  blunder: tk("Blunder"),
};

export const classLabel = (c: MoveClass, t: TFunc): string => t(CLASS_LABEL[c]);

const pts = (x: number) => Math.round(x * 100);

/** The rule behind a move class, with ChessMind's thresholds. */
export function classRule(c: MoveClass, t: TFunc): string {
  switch (c) {
    case "only":
      return t("Engine's best move, and every other move loses at least {n} points of expected score", { n: pts(ONLY_MOVE_GAP) });
    case "best":
      return t("The engine's first choice");
    case "excellent":
      return t("Loses under {n} points", { n: pts(THRESHOLDS.excellent) });
    case "good":
      return t("Loses {a}–{b} points", { a: pts(THRESHOLDS.excellent), b: pts(THRESHOLDS.good) });
    case "inaccuracy":
      return t("Loses {a}–{b} points", { a: pts(THRESHOLDS.good), b: pts(THRESHOLDS.inaccuracy) });
    case "mistake":
      return t("Loses {a}–{b} points", { a: pts(THRESHOLDS.inaccuracy), b: pts(THRESHOLDS.mistake) });
    default:
      return t("Loses {n} points or more", { n: pts(THRESHOLDS.mistake) });
  }
}

/** "White" / "Black" in the interface language. */
export const sideName = (c: "w" | "b", t: TFunc): string => (c === "w" ? t("White") : t("Black"));

const PHASE: Record<string, string> = { opening: tk("opening"), middlegame: tk("middlegame"), endgame: tk("endgame") };
const PHASE_TITLE: Record<string, string> = { opening: tk("Opening play"), middlegame: tk("Middlegame play"), endgame: tk("Endgame play") };

/** Game phase name ("opening", "middlegame", "endgame") in the interface language. */
export const phaseName = (p: string, t: TFunc): string => (PHASE[p] ? t(PHASE[p]) : p);

/** Opening names from the library stay as they are, except the placeholder for a missing one. */
export const openingName = (name: string, t: TFunc): string => (name === "Unknown opening" ? t("Unknown opening") : name);

/** Title and detail of a weakness from @chessmind/analysis, worded in the interface language. */
export function weaknessText(w: Weakness, t: TFunc): { title: string; detail: string } {
  const p = w.params ?? {};
  const n = Number(p.n ?? 0);
  switch (w.id) {
    case "tactics":
      return { title: t("Missed tactics"), detail: t("{n} of your {big} mistakes and blunders came where the engine's best move was a check, capture or promotion.", p) };
    case "hanging":
      return {
        title: t("Leaving pieces undefended"),
        detail: t.n(n, "Once, a move of yours left a piece that the engine's best reply then captured for free.", "{n} times a move of yours left a piece that the engine's best reply then captured for free."),
      };
    case "opening-line":
      return {
        title: t("Trouble in {name}", { name: openingName(String(p.name), t) }),
        detail: t("Opening accuracy {accuracy} over {games} games, against {overall} overall.", p),
      };
    case "blunders":
      return { title: t("Blunders"), detail: t("{n} blunders in {games} games ({perGame} per game).", p) };
    default:
      if (w.id.startsWith("phase-")) {
        const phase = String(p.phase);
        return {
          title: PHASE_TITLE[phase] ? t(PHASE_TITLE[phase]) : w.title,
          detail: t("Accuracy {accuracy} in the {phase} over {moves} moves, against {overall} overall; {errors} inaccuracies or worse.", { ...p, phase: phaseName(phase, t) }),
        };
      }
      return { title: w.title, detail: w.detail };
  }
}

/** Endgame exercise titles and hints from @chessmind/analysis (tablebase.ts). */
export const ENDGAME_TEXT: Record<string, { title: string; hint: string }> = {
  kqk: { title: tk("Queen mate"), hint: tk("Use the queen to shrink the king's box a knight's move away, then bring your king. Watch for stalemate.") },
  krk: { title: tk("Rook mate"), hint: tk("Cut the king off with the rook, use your king to take the opposition, check on the edge.") },
  kbbk: { title: tk("Two bishops mate"), hint: tk("Bishops side by side make a wall; drive the king to a corner with your king's help.") },
  kpk: { title: tk("King and pawn: king in front"), hint: tk("With your king on the sixth rank in front of the pawn you win whoever moves; keep the opposition.") },
  "kpk-opp": { title: tk("King and pawn: defend"), hint: tk("You are Black. Keep the opposition in front of the pawn and you hold the draw.") },
  lucena: { title: tk("Lucena position"), hint: tk("Drive the black king away with a check, then build a bridge with your rook on the fourth rank.") },
  kbnk: { title: tk("Bishop and knight mate"), hint: tk("Hardest basic mate: drive the king to a corner of your bishop's colour (W manoeuvre with the knight).") },
};

export const endgameTitle = (e: { id: string; title: string }, t: TFunc): string => (ENDGAME_TEXT[e.id] ? t(ENDGAME_TEXT[e.id]!.title) : e.title);
export const endgameHint = (e: { id: string; hint: string }, t: TFunc): string => (ENDGAME_TEXT[e.id] ? t(ENDGAME_TEXT[e.id]!.hint) : e.hint);

/** A tablebase result in words, for the side to move (same logic as describeTb in @chessmind/analysis). */
export function describeTbT(r: TbResult, side: "w" | "b", t: TFunc): string {
  const s = sideName(side, t);
  if (r.checkmate) return t("{side} is checkmated.", { side: s });
  if (r.stalemate) return t("Stalemate: draw.");
  const mate = r.dtm !== null ? Math.ceil(Math.abs(r.dtm) / 2) : null;
  switch (r.category) {
    case "win":
      return mate !== null ? t("{side} to move wins (mate in {n} with best play).", { side: s, n: mate }) : t("{side} to move wins.", { side: s });
    case "loss":
      return mate !== null ? t("{side} to move loses (mate in {n} with best play).", { side: s, n: mate }) : t("{side} to move loses.", { side: s });
    case "draw":
      return t("Draw with best play.");
    case "cursed-win":
      return t("{side} wins, but only after the 50-move rule would allow a draw.", { side: s });
    case "blessed-loss":
      return t("{side} loses, but the 50-move rule saves them.", { side: s });
    default:
      return t("The tablebase does not know this position.");
  }
}
