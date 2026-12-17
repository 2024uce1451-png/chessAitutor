import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ROOT_ID, newTree, type GameTree } from "@chessmind/core";
import {
  DEFAULT_ENGINE_SETTINGS,
  evalKey,
  hashChoices,
  nearestChoice,
  parseEngineSettings,
  recordEval,
  threadChoices,
  type EngineProvider,
  type EngineSettings,
  type EvalStore,
  type StoredEval,
} from "@chessmind/engine";
import type { ChessMindDb } from "@chessmind/storage";
import { DEFAULT_BOARD_PREFS, parseBoardPrefs, type BoardPrefs } from "./boardPrefs";
import { DEFAULT_AI_PREFS, parseAiPrefs, type AiPrefs } from "./aiPrefs";
import { LEVEL_AUDIENCE, parseLevel, parseTourState, type SkillLevel } from "./level";
import { makeT, tk, translate, type Params, type TFunc } from "./i18n";

/** An engine the user can pick. Platforms register the ones they can run. */
export interface EngineChoice {
  id: string;
  label: string;
  /** One line shown under the picker, e.g. strength and threading notes. Never a rating. */
  notes?: string;
  create: () => EngineProvider;
}

export type ViewId = "analyse" | "library" | "review" | "train" | "play" | "coach" | "settings" | "about";

export interface GameState {
  tree: GameTree;
  nodeId: string;
  past: GameTree[];
  /** Library id when the game came from (or was saved to) the library. */
  libraryId?: number;
}

export interface Workbench {
  platformLabel: string;
  engines: EngineChoice[];
  engineId: string;
  setEngineId: (id: string) => void;
  /** Stops and restarts the current engine, e.g. after a new binary was installed. */
  reloadEngine: () => void;
  engine: EngineProvider | null;
  engineStatus: string;
  settings: EngineSettings;
  setSettings: (s: EngineSettings | ((s: EngineSettings) => EngineSettings)) => void;
  applied: { threads?: number; hashMb?: number };
  restartKey: number;
  threadOpts: number[];
  hashOpts: number[];
  hardwareThreads: number;
  clearHash: (() => void) | undefined;
  evals: EvalStore;
  storeEval: (ev: StoredEval) => void;
  game: GameState;
  setGame: (f: (g: GameState) => GameState) => void;
  /** Loads a game into the analysis board and switches to it. */
  openInAnalysis: (tree: GameTree, nodeId?: string, libraryId?: number) => void;
  /** The local SQLite library, once open. */
  db: ChessMindDb | null;
  dbStatus: string;
  /** Bumped after library changes so views reload. */
  libraryVersion: number;
  libraryChanged: () => void;
  /** Game selected for the review view. */
  reviewGameId: number | null;
  setReviewGame: (id: number | null) => void;
  board: BoardPrefs;
  setBoard: (p: BoardPrefs) => void;
  ai: AiPrefs;
  setAi: (p: AiPrefs) => void;
  /** Interface language (menus); see i18n.ts. */
  uiLang: string;
  setUiLang: (l: string) => void;
  /** Beginner / intermediate / advanced: how much engine detail to show (see level.ts). */
  level: SkillLevel;
  /** Sets the level and the coach's matching explanation style. */
  setLevel: (l: SkillLevel) => void;
  /** Whether the guided tour is showing. */
  tourOpen: boolean;
  setTourOpen: (open: boolean) => void;
  view: ViewId;
  setView: (v: ViewId) => void;
  message: string;
  setMessage: (m: string) => void;
}

const Ctx = createContext<Workbench | null>(null);

export function useWorkbench(): Workbench {
  const wb = useContext(Ctx);
  if (!wb) throw new Error("useWorkbench must be used inside <WorkbenchProvider>");
  return wb;
}

/** The translate function for the current interface language (see i18n.ts). */
export function useT(): TFunc {
  // Works outside the provider too (English), so shared components stay usable on their own.
  const lang = useContext(Ctx)?.uiLang ?? "en";
  return useMemo(() => makeT(lang), [lang]);
}

type Status = [en: string, params?: Params];
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Reads a JSON value from localStorage; any failure gives `fallback`. */
export function loadLocal<T>(key: string, parse: (raw: unknown) => T, fallback: T): T {
  try {
    const raw = globalThis.localStorage?.getItem(key);
    return raw == null ? fallback : parse(raw);
  } catch {
    return fallback;
  }
}

export function saveLocal(key: string, value: unknown): void {
  try {
    globalThis.localStorage?.setItem(key, typeof value === "string" ? value : JSON.stringify(value));
  } catch {
    /* storage unavailable (private mode): the value lasts for this session */
  }
}

const SETTINGS_KEY = "chessmind.engineSettings.v1";
const ENGINE_KEY = "chessmind.engineId.v1";
const BOARD_KEY = "chessmind.board.v1";
const AI_KEY = "chessmind.ai.v1";
const LANG_KEY = "chessmind.lang.v1";
const LEVEL_KEY = "chessmind.level.v1";
const TOUR_KEY = "chessmind.tour.v1";

export interface WorkbenchProviderProps {
  /** Opens the local database (platform-specific). */
  openDb?: () => Promise<ChessMindDb>;
  engines: EngineChoice[];
  platformLabel: string;
  hashCapMb?: number;
  children: ReactNode;
}

/** Holds everything the views share: the engine, its settings, stored evaluations and the analysis game. */
export function WorkbenchProvider({ engines, platformLabel, hashCapMb = 256, openDb, children }: WorkbenchProviderProps) {
  const [db, setDb] = useState<ChessMindDb | null>(null);
  const [dbStatus, setDbStatus] = useState<Status>([openDb ? tk("Opening the library…") : tk("No local library on this platform")]);
  const [libraryVersion, setLibraryVersion] = useState(0);
  const libraryChanged = useCallback(() => setLibraryVersion((v) => v + 1), []);
  const [reviewGameId, setReviewGame] = useState<number | null>(null);
  const [engineId, setEngineIdState] = useState<string>(() => {
    const saved = loadLocal(ENGINE_KEY, (r) => String(r), "");
    return engines.some((e) => e.id === saved) ? saved : (engines[0]?.id ?? "");
  });
  const [engine, setEngine] = useState<EngineProvider | null>(null);
  const [epoch, setEpoch] = useState(0);
  const reloadEngine = useCallback(() => setEpoch((n) => n + 1), []);
  const [engineStatus, setEngineStatus] = useState<Status>([tk("Loading engine…")]);
  // First run: use all cores but one (the engine clamps this to what it supports).
  const [settings, setSettings] = useState<EngineSettings>(() =>
    loadLocal(SETTINGS_KEY, parseEngineSettings, {
      ...DEFAULT_ENGINE_SETTINGS,
      threads: Math.max(1, (typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 1 : 1) - 1),
    }),
  );
  const [applied, setApplied] = useState<{ threads?: number; hashMb?: number }>({});
  const [restartKey, setRestartKey] = useState(0);
  const [evals, setEvals] = useState<EvalStore>({});
  const [game, setGame] = useState<GameState>(() => ({ tree: newTree(), nodeId: ROOT_ID, past: [] }));
  const [board, setBoardState] = useState<BoardPrefs>(() => loadLocal(BOARD_KEY, parseBoardPrefs, DEFAULT_BOARD_PREFS));
  const [ai, setAiState] = useState<AiPrefs>(() => loadLocal(AI_KEY, parseAiPrefs, DEFAULT_AI_PREFS));
  const [uiLang, setUiLangState] = useState<string>(() => loadLocal(LANG_KEY, (v) => (typeof v === "string" && /^[a-z]{2}$/.test(v) ? v : "en"), "en"));
  const [level, setLevelState] = useState<SkillLevel>(() => loadLocal(LEVEL_KEY, parseLevel, "intermediate"));
  // First visit: the tour opens by itself once; finishing or skipping it marks it done.
  const [tourOpen, setTourOpenState] = useState<boolean>(() => loadLocal(TOUR_KEY, parseTourState, "new") === "new");
  const [view, setView] = useState<ViewId>("analyse");
  const [message, setMessage] = useState("");
  const langRef = useRef(uiLang);
  langRef.current = uiLang;
  const tr = (en: string, p?: Params) => translate(langRef.current, en, p);
  const hardwareThreads = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 1 : 1;

  const setEngineId = useCallback((id: string) => {
    setEngineIdState(id);
    saveLocal(ENGINE_KEY, id);
  }, []);
  const setBoard = useCallback((p: BoardPrefs) => {
    setBoardState(p);
    saveLocal(BOARD_KEY, p);
  }, []);
  const setUiLang = useCallback((l: string) => {
    setUiLangState(l);
    saveLocal(LANG_KEY, l);
  }, []);
  const setAi = useCallback((p: AiPrefs) => {
    setAiState(p);
    saveLocal(AI_KEY, p);
  }, []);
  const setLevel = useCallback((l: SkillLevel) => {
    setLevelState(l);
    saveLocal(LEVEL_KEY, l);
    setAiState((a) => {
      const next = { ...a, audience: LEVEL_AUDIENCE[l] };
      saveLocal(AI_KEY, next);
      return next;
    });
  }, []);
  const setTourOpen = useCallback((open: boolean) => {
    setTourOpenState(open);
    if (!open) saveLocal(TOUR_KEY, "done");
  }, []);
  useEffect(() => saveLocal(SETTINGS_KEY, settings), [settings]);

  const choice = engines.find((e) => e.id === engineId) ?? engines[0];
  useEffect(() => {
    if (!choice) {
      setEngineStatus([tk("No engine available on this platform")]);
      return;
    }
    let e: EngineProvider;
    try {
      e = choice.create();
    } catch (err) {
      setEngineStatus([tk("Engine unavailable: {error}"), { error: errText(err) }]);
      return;
    }
    let alive = true;
    setEngineStatus([tk("Loading {engine}…"), { engine: choice.label }]);
    e.init().then(
      (id) => {
        if (!alive) return;
        setEngine(e);
        setEngineStatus([`${id.name} (${e.kind})`]);
      },
      (err: unknown) => alive && setEngineStatus([tk("Engine failed to start: {error}"), { error: errText(err) }]),
    );
    return () => {
      alive = false;
      e.dispose();
      setEngine(null);
      setApplied({});
    };
  }, [choice, epoch]);

  const threadOpts = useMemo(() => threadChoices(engine?.options.get("Threads"), hardwareThreads), [engine, hardwareThreads]);
  const hashOpts = useMemo(() => hashChoices(engine?.options.get("Hash"), hashCapMb), [engine, hashCapMb]);

  // Apply threads and hash, clamped to what the engine declares. Setting an
  // option stops the current search, so searches restart afterwards.
  useEffect(() => {
    if (!engine) return;
    let alive = true;
    const threads = nearestChoice(threadOpts, settings.threads);
    const hashMb = nearestChoice(hashOpts, settings.hashMb);
    (async () => {
      let changed = false;
      if (threads !== undefined && threads !== applied.threads) {
        await engine.setOption("Threads", threads);
        changed = true;
      }
      if (hashMb !== undefined && hashMb !== applied.hashMb) {
        await engine.setOption("Hash", hashMb);
        changed = true;
      }
      if (alive && changed) {
        setApplied({ threads, hashMb });
        setRestartKey((k) => k + 1);
      }
    })().catch((e: unknown) => alive && setMessage(tr("Engine setting failed: {error}", { error: errText(e) })));
    return () => {
      alive = false;
    };
    // `applied` is the result of this effect, not an input; `tr` only reads a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, threadOpts, hashOpts, settings.threads, settings.hashMb]);

  const clearHash = useMemo(() => {
    if (!engine?.options.has("Clear Hash")) return undefined;
    return () =>
      engine.setOption("Clear Hash", true).then(
        () => {
          setRestartKey((k) => k + 1);
          setMessage(tr("Engine hash cleared."));
        },
        (e: unknown) => setMessage(tr("Could not clear hash: {error}", { error: errText(e) })),
      );
  }, [engine]);

  // Open the library and load cached engine results from it.
  useEffect(() => {
    if (!openDb) return;
    let alive = true;
    openDb().then(
      async (d) => {
        if (!alive) return;
        setDb(d);
        const mem = d.storage.match(/^memory only, lost when you close the tab \((.*)\)$/);
        if (d.storage.startsWith("this browser's private storage")) setDbStatus([tk("Library stored in this browser's private storage (OPFS), kept between visits")]);
        else if (mem) setDbStatus([tk("Library kept in memory only, lost when you close the tab ({reason})"), { reason: mem[1]! }]);
        else setDbStatus([tk("Library stored in {place}"), { place: d.storage }]);
        const saved = (await d.loadEvals()) as StoredEval[];
        if (alive && saved.length) setEvals((cur) => saved.reduce((acc, ev) => recordEval(acc, ev), cur));
      },
      (e: unknown) => alive && setDbStatus([tk("Library unavailable: {error}"), { error: errText(e) }]),
    );
    return () => {
      alive = false;
    };
  }, [openDb]);

  // Engine results are written to the library's position cache in small batches.
  const pendingEvals = useRef(new Map<string, StoredEval>());
  const flushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dbRef = useRef(db);
  dbRef.current = db;
  const storeEval = useCallback((ev: StoredEval) => {
    setEvals((s) => recordEval(s, ev));
    pendingEvals.current.set(evalKey(ev.fen), ev);
    flushTimer.current ??= setTimeout(() => {
      flushTimer.current = null;
      const items = [...pendingEvals.current.entries()].map(([key, e]) => ({ key, depth: e.depth, data: e }));
      pendingEvals.current.clear();
      void dbRef.current?.saveEvals(items).catch(() => undefined);
    }, 2000);
  }, []);
  const openInAnalysis = useCallback((tree: GameTree, nodeId: string = ROOT_ID, libraryId?: number) => {
    setGame((g) => ({
      tree,
      nodeId: tree.nodes[nodeId] ? nodeId : ROOT_ID,
      past: [...g.past.slice(-99), g.tree],
      ...(libraryId !== undefined ? { libraryId } : {}),
    }));
    setView("analyse");
  }, []);

  const value: Workbench = {
    platformLabel,
    engines,
    engineId: choice?.id ?? "",
    setEngineId,
    reloadEngine,
    engine,
    engineStatus: translate(uiLang, ...engineStatus),
    settings,
    setSettings,
    applied,
    restartKey,
    threadOpts,
    hashOpts,
    hardwareThreads,
    clearHash,
    evals,
    storeEval,
    game,
    setGame,
    openInAnalysis,
    db,
    dbStatus: translate(uiLang, ...dbStatus),
    libraryVersion,
    libraryChanged,
    reviewGameId,
    setReviewGame,
    board,
    setBoard,
    ai,
    setAi,
    uiLang,
    setUiLang,
    level,
    setLevel,
    tourOpen,
    setTourOpen,
    view,
    setView,
    message,
    setMessage,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
