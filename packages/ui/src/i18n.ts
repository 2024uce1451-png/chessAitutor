/**
 * Interface translations.
 *
 * Every string the interface shows is written in English at the call site,
 * wrapped in a t() call. The English text is the key; each locale file maps
 * it to a translation. Placeholders look like `{name}` and are filled from
 * the params object. A missing translation falls back to English, and a test
 * (packages/ui/test/i18n.test.ts) checks that Hindi has every key.
 *
 * Chess notation (SAN like Nf3, squares like e4, FEN, PGN) is never
 * translated: it stays the same in every language.
 */
import { hi } from "./locales/hi";
import { de } from "./locales/de";
import { es } from "./locales/es";
import { fr } from "./locales/fr";
import { pt } from "./locales/pt";
import { ru } from "./locales/ru";
import { zh } from "./locales/zh";

export type Params = Record<string, string | number>;

export const UI_LANGS: { id: string; label: string }[] = [
  { id: "en", label: "English" },
  { id: "hi", label: "हिन्दी" },
  { id: "es", label: "Español" },
  { id: "fr", label: "Français" },
  { id: "de", label: "Deutsch" },
  { id: "pt", label: "Português" },
  { id: "ru", label: "Русский" },
  { id: "zh", label: "中文" },
];

const LOCALES: Record<string, Record<string, string>> = { hi, es, fr, de, pt, ru, zh };

/** Registers (or replaces) a locale; used by locale files loaded later and by tests. */
export function registerLocale(lang: string, dict: Record<string, string>): void {
  LOCALES[lang] = dict;
}

export function localeDict(lang: string): Record<string, string> | undefined {
  return LOCALES[lang];
}

function fill(s: string, p?: Params): string {
  if (!p) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in p ? String(p[k]) : m));
}

/** Translates one English string into `lang`, filling `{placeholders}` from `params`. */
export function translate(lang: string, en: string, params?: Params): string {
  return fill(LOCALES[lang]?.[en] ?? en, params);
}

export interface TFunc {
  (en: string, params?: Params): string;
  /** Count-dependent text: `one` when count is 1, otherwise `other`; `{n}` is the count. */
  n: (count: number, one: string, other: string, params?: Params) => string;
  lang: string;
}

export function makeT(lang: string): TFunc {
  const f = ((en: string, params?: Params) => translate(lang, en, params)) as TFunc;
  f.n = (count, one, other, params) => translate(lang, count === 1 ? one : other, { n: count, ...params });
  f.lang = lang;
  return f;
}

/** Locale code for number and date formatting (Hindi uses Western digits, as Indian chess sites do). */
export function intlLocale(lang: string): string {
  return lang === "hi" ? "hi-IN-u-nu-latn" : lang;
}

/** Marks an English string for translation where it is translated later (the i18n test finds it). */
export const tk = (en: string): string => en;

/**
 * Named keys used by the beginner mode and the guided tour. Each maps to its
 * English text, which is the translation key like everywhere else.
 */
const KEYED = {
  analyse: tk("Analyse"),
  review: tk("Review"),
  play: tk("Play"),
  train: tk("Train"),
  coach: tk("Coach"),
  library: tk("Library"),
  settings: tk("Settings"),
  about: tk("About"),
  "level.title": tk("Skill level"),
  "level.beginner": tk("Beginner"),
  "level.intermediate": tk("Intermediate"),
  "level.advanced": tk("Advanced"),
  "level.beginner.desc": tk("Fewer numbers, more plain explanations of why. Good if you are new to chess or to engine analysis."),
  "level.intermediate.desc": tk("Engine numbers, with explanations that name tactics and plans."),
  "level.advanced.desc": tk("Every engine detail and short, concrete coaching that compares lines."),
  "level.hint": tk("Changes how much engine detail you see and how the coach explains. The engine and its results are the same at every level."),
  "tour.open": tk("Tour"),
  "tour.label": tk("Guided tour"),
  "tour.step": tk("Step {n} of {total}"),
  "tour.next": tk("Next"),
  "tour.back": tk("Back"),
  "tour.skip": tk("Skip tour"),
  "tour.done": tk("Start using ChessMind"),
  "tour.showMe": tk("Show me"),
  "tour.restart": tk("Restart the guided tour"),
  "tour.welcome.title": tk("Welcome to ChessMind AI"),
  "tour.welcome.body": tk("ChessMind does not just show the best move. It teaches you how to think about a position: what your opponent wants, which pieces are loose, and why one move is better than another. Pick your level to start. You can change it any time in Settings."),
  "tour.library.title": tk("Bring in your games"),
  "tour.library.body": tk("In Library, type your Lichess or Chess.com username to import your recent games, or paste a PGN. Your games stay on this device."),
  "tour.review.title": tk("Review a game"),
  "tour.review.body": tk("Pick a game and open Review, then press Analyse game. The engine checks every move, marks the mistakes and shows what was better. At beginner level every move also gets a short explanation of why."),
  "tour.analyse.title": tk("Ask the coach about a position"),
  "tour.analyse.body": tk("On the Analyse board, press Explain position or Explain move. The coach only repeats what the engine and the rules show, and gives you one thinking habit to practise."),
  "tour.train.title": tk("Train on your own mistakes"),
  "tour.train.body": tk("Train turns positions from your games into puzzles, shows your weak spots and drills endgames and openings."),
  "tour.coach.title": tk("Set up the AI coach (optional)"),
  "tour.coach.body": tk("The built-in coach works with no setup. For fuller explanations, and explanations in your language, connect a model in Settings under AI coach: Ollama runs free on your own computer, or use your own OpenAI-compatible or Anthropic key."),
  "simple.bestMove": tk("Best move: {move}"),
  "simple.thinking": tk("The engine is thinking…"),
  "simple.details": tk("Engine details"),
  "simple.habit": tk("Think like this"),
  "simple.why": tk("Why?"),
  "simple.better": tk("Better was {move}."),
  "simple.wasBest": tk("This was the engine's top choice."),
  "simple.reviewHint": tk("Step through the game with the arrows. Each move gets a short explanation from the engine's own results."),
  "side.w": tk("White"),
  "side.b": tk("Black"),
  "verdict.equal": tk("The position is about equal"),
  "verdict.slight": tk("{side} is slightly better"),
  "verdict.clear": tk("{side} is clearly better"),
  "verdict.winning": tk("{side} is winning"),
  "verdict.mate": tk("{side} can force checkmate (mate in {n})"),
} as const;

export type UiKey = keyof typeof KEYED;

/** Translates a named key (see KEYED), falling back to English. */
export function tKey(lang: string, key: UiKey, vars?: Params): string {
  return translate(lang, KEYED[key], vars);
}

/** An engine verdict (see evalVerdict in @chessmind/engine) in the interface language. */
export function verdictLabel(lang: string, v: { level: "equal" | "slight" | "clear" | "winning" | "mate"; side: "w" | "b" | null; mateIn?: number }): string {
  const side = tKey(lang, v.side === "b" ? "side.b" : "side.w");
  return tKey(lang, `verdict.${v.level}`, { side, n: v.mateIn ?? 0 });
}
