/** Board display preferences, saved per browser. */
export interface BoardPrefs {
  theme: "brown" | "blue" | "green" | "grey" | "contrast";
  coordinates: boolean;
  legalHints: boolean;
  animate: boolean;
  arrows: boolean;
}

export const BOARD_THEMES: { id: BoardPrefs["theme"]; label: string }[] = [
  { id: "brown", label: "Brown" },
  { id: "blue", label: "Blue" },
  { id: "green", label: "Green" },
  { id: "grey", label: "Grey" },
  { id: "contrast", label: "High contrast" },
];

export const DEFAULT_BOARD_PREFS: BoardPrefs = { theme: "brown", coordinates: true, legalHints: true, animate: true, arrows: true };

export function parseBoardPrefs(raw: unknown): BoardPrefs {
  let o: Record<string, unknown> = {};
  try {
    const v = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (v && typeof v === "object") o = v as Record<string, unknown>;
  } catch {
    /* defaults */
  }
  const d = DEFAULT_BOARD_PREFS;
  const bool = (k: keyof BoardPrefs) => (typeof o[k] === "boolean" ? (o[k] as boolean) : (d[k] as boolean));
  return {
    theme: BOARD_THEMES.some((t) => t.id === o.theme) ? (o.theme as BoardPrefs["theme"]) : d.theme,
    coordinates: bool("coordinates"),
    legalHints: bool("legalHints"),
    animate: bool("animate"),
    arrows: bool("arrows"),
  };
}
