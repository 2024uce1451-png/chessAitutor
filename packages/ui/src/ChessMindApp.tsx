import { useEffect, type ReactNode } from "react";
import type { ChessMindDb } from "@chessmind/storage";
import { AnalysisView } from "./AnalysisView";
import { AboutView } from "./views/AboutView";
import { LibraryView } from "./views/LibraryView";
import { ReviewView } from "./views/ReviewView";
import { TrainView } from "./views/TrainView";
import { PlayView } from "./views/PlayView";
import { CoachView } from "./views/CoachView";
import { tk } from "./i18n";
import { SettingsView } from "./views/SettingsView";
import { GuidedTour } from "./GuidedTour";
import { WorkbenchProvider, useT, useWorkbench, type EngineChoice, type ViewId } from "./workbench";

export interface ChessMindAppProps {
  engines: EngineChoice[];
  /** Opens the local SQLite library. */
  openDb?: () => Promise<ChessMindDb>;
  platformLabel: string;
  /** Largest hash (MB) to offer: WASM memory is limited, native engines can use more. */
  hashCapMb?: number;
  /** Extra settings sections supplied by the platform (e.g. the desktop Stockfish manager). */
  platformSettings?: ReactNode;
}

const MENU = {
  analyse: tk("Analyse"),
  review: tk("Review"),
  play: tk("Play"),
  train: tk("Train"),
  coach: tk("Coach"),
  library: tk("Library"),
  settings: tk("Settings"),
  about: tk("About"),
};

const KEEP_MOUNTED = new Set<ViewId>(["analyse", "review", "play"]);

interface ViewDef {
  id: ViewId;
  label: string;
  render: () => ReactNode;
}

/** The whole app: navigation plus views that share one engine and one analysis game. */
export function ChessMindApp({ engines, platformLabel, hashCapMb, platformSettings, openDb }: ChessMindAppProps) {
  return (
    <WorkbenchProvider engines={engines} platformLabel={platformLabel} hashCapMb={hashCapMb} openDb={openDb}>
      <Shell platformSettings={platformSettings} />
    </WorkbenchProvider>
  );
}

function Shell({ platformSettings }: { platformSettings?: ReactNode }) {
  const wb = useWorkbench();
  const t = useT();
  const views: ViewDef[] = [
    { id: "analyse", label: t(MENU.analyse), render: () => <AnalysisView /> },
    { id: "review", label: t(MENU.review), render: () => <ReviewView /> },
    { id: "play", label: t(MENU.play), render: () => <PlayView /> },
    { id: "train", label: t(MENU.train), render: () => <TrainView /> },
    { id: "coach", label: t(MENU.coach), render: () => <CoachView /> },
    { id: "library", label: t(MENU.library), render: () => <LibraryView /> },
    { id: "settings", label: t(MENU.settings), render: () => <SettingsView platformSettings={platformSettings} /> },
    { id: "about", label: t(MENU.about), render: () => <AboutView /> },
  ];
  const current = views.find((v) => v.id === wb.view) ?? views[0]!;
  useEffect(() => {
    document.documentElement.lang = wb.uiLang;
  }, [wb.uiLang]);
  useEffect(() => {
    document.title = current.id === "analyse" ? "ChessMind AI" : `${current.label} · ChessMind AI`;
  }, [current]);

  return (
    <div className="cm-app">
      <header className="cm-header">
        <h1>ChessMind AI</h1>
        <nav className="cm-nav" aria-label={t("Main menu")}>
          {views.map((v) => (
            <button
              key={v.id}
              type="button"
              data-tour={v.id}
              className={v.id === current.id ? "cm-on" : ""}
              aria-current={v.id === current.id ? "page" : undefined}
              onClick={() => wb.setView(v.id)}
            >
              {v.label}
            </button>
          ))}
        </nav>
        {!wb.tourOpen && (
          <button type="button" className="cm-linkish cm-small" onClick={() => wb.setTourOpen(true)} title={t("Restart the guided tour")}>
            {t("Tour")}
          </button>
        )}
        <span className="cm-muted cm-small cm-engine-status">
          {t(wb.platformLabel)} · {wb.engineStatus}
        </span>
      </header>
      <main>
        {/* Analysis and review stay mounted so their game, results and scroll survive switching views. */}
        <div hidden={current.id !== "analyse"}>
          <AnalysisView />
        </div>
        <div hidden={current.id !== "review"}>
          <ReviewView />
        </div>
        <div hidden={current.id !== "play"}>
          <PlayView />
        </div>
        {!KEEP_MOUNTED.has(current.id) && current.render()}
      </main>
      {wb.tourOpen && <GuidedTour />}
    </div>
  );
}
