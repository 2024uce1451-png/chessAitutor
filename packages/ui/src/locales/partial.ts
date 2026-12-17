/**
 * Languages that are not fully translated yet: the main menu only. Anything
 * missing falls back to English.
 */
const MENU_KEYS = ["Analyse", "Review", "Play", "Train", "Coach", "Library", "Settings", "About"] as const;
const menu = (words: string[]): Record<string, string> => Object.fromEntries(MENU_KEYS.map((k, i) => [k, words[i]!]));

export const PARTIAL: Record<string, Record<string, string>> = {
  es: menu(["Analizar", "Revisar", "Jugar", "Entrenar", "Entrenador", "Biblioteca", "Ajustes", "Acerca de"]),
  fr: menu(["Analyser", "Revoir", "Jouer", "S'entraîner", "Coach", "Bibliothèque", "Réglages", "À propos"]),
  de: menu(["Analyse", "Auswertung", "Spielen", "Training", "Coach", "Bibliothek", "Einstellungen", "Über"]),
  pt: menu(["Analisar", "Revisar", "Jogar", "Treinar", "Treinador", "Biblioteca", "Configurações", "Sobre"]),
  ru: menu(["Анализ", "Разбор", "Игра", "Тренировка", "Тренер", "Библиотека", "Настройки", "О программе"]),
  zh: menu(["分析", "复盘", "对弈", "训练", "教练", "棋谱库", "设置", "关于"]),
};
