import { useEffect, type ReactNode } from "react";
import type { ChessMindDb } from "@chessmind/storage";
import { AnalysisView } from "./AnalysisView";
import { AboutView } from "./views/AboutView";
import { LibraryView } from "./views/LibraryView";
import { ReviewView } from "./views/ReviewView";
import { TrainView } from "./views/TrainView";
import { PlayView } from "./views/PlayView";
import { CoachView } from "./views/CoachView";
import { t } from "./i18n";
import { SettingsView } from "./views/SettingsView";
import { GuidedTour } from "./GuidedTour";
import { WorkbenchProvider, useWorkbench, type EngineChoice, type ViewId } from "./workbench";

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
  const views: ViewDef[] = [
    { id: "analyse", label: t(wb.uiLang, "analyse"), render: () => <AnalysisView /> },
    { id: "review", label: t(wb.uiLang, "review"), render: () => <ReviewView /> },
    { id: "play", label: t(wb.uiLang, "play"), render: () => <PlayView /> },
    { id: "train", label: t(wb.uiLang, "train"), render: () => <TrainView /> },
    { id: "coach", label: t(wb.uiLang, "coach"), render: () => <CoachView /> },
    { id: "library", label: t(wb.uiLang, "library"), render: () => <LibraryView /> },
    { id: "settings", label: t(wb.uiLang, "settings"), render: () => <SettingsView platformSettings={platformSettings} /> },
    { id: "about", label: t(wb.uiLang, "about"), render: () => <AboutView /> },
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
        <nav className="cm-nav" aria-label="Main">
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
          <button type="button" className="cm-linkish cm-small" onClick={() => wb.setTourOpen(true)} title={t(wb.uiLang, "tour.restart")}>
            {t(wb.uiLang, "tour.open")}
          </button>
        )}
        <span className="cm-muted cm-small cm-engine-status">
          {wb.platformLabel} · {wb.engineStatus}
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
