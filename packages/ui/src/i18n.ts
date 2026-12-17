/**
 * Interface translations. Partial on purpose: the main menu and screen names
 * are translated; the rest of the interface is English for now. AI coach
 * explanations follow their own language setting (Settings → AI coach).
 */
export type UiKey = "analyse" | "review" | "play" | "train" | "coach" | "library" | "settings" | "about";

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

const DICT: Record<string, Record<UiKey, string>> = {
  en: { analyse: "Analyse", review: "Review", play: "Play", train: "Train", coach: "Coach", library: "Library", settings: "Settings", about: "About" },
  hi: { analyse: "विश्लेषण", review: "समीक्षा", play: "खेलें", train: "अभ्यास", coach: "कोच", library: "संग्रह", settings: "सेटिंग्स", about: "परिचय" },
  es: { analyse: "Analizar", review: "Revisar", play: "Jugar", train: "Entrenar", coach: "Entrenador", library: "Biblioteca", settings: "Ajustes", about: "Acerca de" },
  fr: { analyse: "Analyser", review: "Revoir", play: "Jouer", train: "S'entraîner", coach: "Coach", library: "Bibliothèque", settings: "Réglages", about: "À propos" },
  de: { analyse: "Analyse", review: "Auswertung", play: "Spielen", train: "Training", coach: "Coach", library: "Bibliothek", settings: "Einstellungen", about: "Über" },
  pt: { analyse: "Analisar", review: "Revisar", play: "Jogar", train: "Treinar", coach: "Treinador", library: "Biblioteca", settings: "Configurações", about: "Sobre" },
  ru: { analyse: "Анализ", review: "Разбор", play: "Игра", train: "Тренировка", coach: "Тренер", library: "Библиотека", settings: "Настройки", about: "О программе" },
  zh: { analyse: "分析", review: "复盘", play: "对弈", train: "训练", coach: "教练", library: "棋谱库", settings: "设置", about: "关于" },
};

export function t(lang: string, key: UiKey): string {
  return DICT[lang]?.[key] ?? DICT.en![key];
}
