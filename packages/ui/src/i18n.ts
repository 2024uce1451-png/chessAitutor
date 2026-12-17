/**
 * Interface translations. English is complete; other languages may be
 * partial and fall back to English key by key. AI coach explanations follow
 * their own language setting (Settings → AI coach).
 */
const EN = {
  analyse: "Analyse",
  review: "Review",
  play: "Play",
  train: "Train",
  coach: "Coach",
  library: "Library",
  settings: "Settings",
  about: "About",
  // Skill level
  "level.title": "Skill level",
  "level.beginner": "Beginner",
  "level.intermediate": "Intermediate",
  "level.advanced": "Advanced",
  "level.beginner.desc": "Fewer numbers, more plain explanations of why. Good if you are new to chess or to engine analysis.",
  "level.intermediate.desc": "Engine numbers, with explanations that name tactics and plans.",
  "level.advanced.desc": "Every engine detail and short, concrete coaching that compares lines.",
  "level.hint": "Changes how much engine detail you see and how the coach explains. The engine and its results are the same at every level.",
  // Guided tour
  "tour.open": "Tour",
  "tour.label": "Guided tour",
  "tour.step": "Step {n} of {total}",
  "tour.next": "Next",
  "tour.back": "Back",
  "tour.skip": "Skip tour",
  "tour.done": "Start using ChessMind",
  "tour.showMe": "Show me",
  "tour.restart": "Restart the guided tour",
  "tour.welcome.title": "Welcome to ChessMind AI",
  "tour.welcome.body": "ChessMind does not just show the best move. It teaches you how to think about a position: what your opponent wants, which pieces are loose, and why one move is better than another. Pick your level to start. You can change it any time in Settings.",
  "tour.library.title": "Bring in your games",
  "tour.library.body": "In Library, type your Lichess or Chess.com username to import your recent games, or paste a PGN. Your games stay on this device.",
  "tour.review.title": "Review a game",
  "tour.review.body": "Pick a game and open Review, then press Analyse game. The engine checks every move, marks the mistakes and shows what was better. At beginner level every move also gets a short explanation of why.",
  "tour.analyse.title": "Ask the coach about a position",
  "tour.analyse.body": "On the Analyse board, press Explain position or Explain move. The coach only repeats what the engine and the rules show, and gives you one thinking habit to practise.",
  "tour.train.title": "Train on your own mistakes",
  "tour.train.body": "Train turns positions from your games into puzzles, shows your weak spots and drills endgames and openings.",
  "tour.coach.title": "Set up the AI coach (optional)",
  "tour.coach.body": "The built-in coach works with no setup. For fuller explanations, and explanations in your language, connect a model in Settings under AI coach: Ollama runs free on your own computer, or use your own OpenAI-compatible or Anthropic key.",
  // Beginner presentation
  "simple.bestMove": "Best move: {move}",
  "simple.thinking": "The engine is thinking…",
  "simple.details": "Engine details",
  "simple.habit": "Think like this",
  "simple.why": "Why?",
  "simple.better": "Better was {move}.",
  "simple.wasBest": "This was the engine's top choice.",
  "simple.reviewHint": "Step through the game with the arrows. Each move gets a short explanation from the engine's own results.",
  "side.w": "White",
  "side.b": "Black",
  "verdict.equal": "The position is about equal",
  "verdict.slight": "{side} is slightly better",
  "verdict.clear": "{side} is clearly better",
  "verdict.winning": "{side} is winning",
  "verdict.mate": "{side} can force checkmate (mate in {n})",
} as const;

export type UiKey = keyof typeof EN;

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

const DICT: Record<string, Partial<Record<UiKey, string>>> = {
  en: EN,
  hi: {
    analyse: "विश्लेषण", review: "समीक्षा", play: "खेलें", train: "अभ्यास", coach: "कोच", library: "संग्रह", settings: "सेटिंग्स", about: "परिचय",
    "level.title": "आपका स्तर",
    "level.beginner": "शुरुआती",
    "level.intermediate": "मध्यम",
    "level.advanced": "उन्नत",
    "level.beginner.desc": "कम नंबर, और आसान भाषा में \"क्यों\" की ज़्यादा व्याख्या। अगर आप शतरंज या इंजन विश्लेषण में नए हैं तो यह चुनें।",
    "level.intermediate.desc": "इंजन के नंबर, साथ में ऐसी व्याख्या जो चालबाज़ियों (टैक्टिक्स) और योजनाओं के नाम बताती है।",
    "level.advanced.desc": "इंजन की हर जानकारी, और लाइनों की तुलना करने वाली छोटी, ठोस कोचिंग।",
    "level.hint": "इससे बदलता है कि आपको इंजन की कितनी जानकारी दिखे और कोच कैसे समझाए। इंजन और उसके नतीजे हर स्तर पर एक जैसे रहते हैं।",
    "tour.open": "टूर",
    "tour.label": "गाइडेड टूर",
    "tour.step": "चरण {n} / {total}",
    "tour.next": "आगे",
    "tour.back": "पीछे",
    "tour.skip": "टूर छोड़ें",
    "tour.done": "ChessMind शुरू करें",
    "tour.showMe": "दिखाओ",
    "tour.restart": "गाइडेड टूर फिर से शुरू करें",
    "tour.welcome.title": "ChessMind AI में आपका स्वागत है",
    "tour.welcome.body": "ChessMind सिर्फ़ सबसे अच्छी चाल नहीं दिखाता। यह सिखाता है कि किसी पोज़िशन के बारे में कैसे सोचें: सामने वाला क्या चाहता है, कौन-से मोहरे असुरक्षित हैं, और एक चाल दूसरी से बेहतर क्यों है। शुरू करने के लिए अपना स्तर चुनें। इसे आप कभी भी सेटिंग्स में बदल सकते हैं।",
    "tour.library.title": "अपने गेम लाएँ",
    "tour.library.body": "संग्रह में अपना Lichess या Chess.com यूज़रनेम लिखकर हाल के गेम इम्पोर्ट करें, या PGN पेस्ट करें। आपके गेम इसी डिवाइस पर रहते हैं।",
    "tour.review.title": "गेम की समीक्षा करें",
    "tour.review.body": "कोई गेम चुनें, समीक्षा खोलें और Analyse game दबाएँ। इंजन हर चाल जाँचता है, गलतियाँ चिह्नित करता है और बताता है कि बेहतर क्या था। शुरुआती स्तर पर हर चाल के साथ \"क्यों\" की छोटी व्याख्या भी मिलती है।",
    "tour.analyse.title": "किसी पोज़िशन के बारे में कोच से पूछें",
    "tour.analyse.body": "विश्लेषण बोर्ड पर Explain position या Explain move दबाएँ। कोच वही बताता है जो इंजन और शतरंज के नियम दिखाते हैं, और अभ्यास के लिए सोचने की एक आदत देता है।",
    "tour.train.title": "अपनी गलतियों से अभ्यास करें",
    "tour.train.body": "अभ्यास में आपके गेम की पोज़िशन पहेलियाँ बन जाती हैं, आपकी कमज़ोरियाँ दिखती हैं, और एंडगेम व ओपनिंग का अभ्यास होता है।",
    "tour.coach.title": "AI कोच सेट करें (वैकल्पिक)",
    "tour.coach.body": "बिल्ट-इन कोच बिना किसी सेटअप के काम करता है। ज़्यादा विस्तार से और अपनी भाषा में व्याख्या के लिए सेटिंग्स में AI coach के अंदर कोई मॉडल जोड़ें: Ollama आपके अपने कंप्यूटर पर मुफ़्त चलता है, या अपनी OpenAI-compatible या Anthropic key इस्तेमाल करें।",
    "simple.bestMove": "सबसे अच्छी चाल: {move}",
    "simple.thinking": "इंजन सोच रहा है…",
    "simple.details": "इंजन की पूरी जानकारी",
    "simple.habit": "ऐसे सोचें",
    "simple.why": "क्यों?",
    "simple.better": "बेहतर चाल थी {move}।",
    "simple.wasBest": "यह इंजन की पहली पसंद थी।",
    "simple.reviewHint": "तीरों से गेम में आगे-पीछे जाएँ। हर चाल की छोटी व्याख्या इंजन के अपने नतीजों से बनती है।",
    "side.w": "सफ़ेद",
    "side.b": "काला",
    "verdict.equal": "पोज़िशन लगभग बराबर है",
    "verdict.slight": "{side} थोड़ा बेहतर है",
    "verdict.clear": "{side} साफ़ तौर पर बेहतर है",
    "verdict.winning": "{side} जीत की स्थिति में है",
    "verdict.mate": "{side} ज़बरदस्ती मात दे सकता है ({n} चालों में)",
  },
  es: { analyse: "Analizar", review: "Revisar", play: "Jugar", train: "Entrenar", coach: "Entrenador", library: "Biblioteca", settings: "Ajustes", about: "Acerca de" },
  fr: { analyse: "Analyser", review: "Revoir", play: "Jouer", train: "S'entraîner", coach: "Coach", library: "Bibliothèque", settings: "Réglages", about: "À propos" },
  de: { analyse: "Analyse", review: "Auswertung", play: "Spielen", train: "Training", coach: "Coach", library: "Bibliothek", settings: "Einstellungen", about: "Über" },
  pt: { analyse: "Analisar", review: "Revisar", play: "Jogar", train: "Treinar", coach: "Treinador", library: "Biblioteca", settings: "Configurações", about: "Sobre" },
  ru: { analyse: "Анализ", review: "Разбор", play: "Игра", train: "Тренировка", coach: "Тренер", library: "Библиотека", settings: "Настройки", about: "О программе" },
  zh: { analyse: "分析", review: "复盘", play: "对弈", train: "训练", coach: "教练", library: "棋谱库", settings: "设置", about: "关于" },
};

/** Translates `key`, falling back to English; `{name}` placeholders are filled from `vars`. */
export function t(lang: string, key: UiKey, vars?: Record<string, string | number>): string {
  const s: string = DICT[lang]?.[key] ?? EN[key];
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** An engine verdict (see evalVerdict in @chessmind/engine) in the interface language. */
export function verdictLabel(lang: string, v: { level: "equal" | "slight" | "clear" | "winning" | "mate"; side: "w" | "b" | null; mateIn?: number }): string {
  const side = t(lang, v.side === "b" ? "side.b" : "side.w");
  return t(lang, `verdict.${v.level}`, { side, n: v.mateIn ?? 0 });
}
