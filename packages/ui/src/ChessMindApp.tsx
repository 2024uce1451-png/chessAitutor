import { useEffect, type ReactNode } from "react";
import type { ChessMindDb } from "@chessmind/storage";
import { AnalysisView } from "./AnalysisView";
import { AboutView } from "./views/AboutView";
import { LibraryView } from "./views/LibraryView";
import { ReviewView } from "./views/ReviewView";
import { TrainView } from "./views/TrainView";
import { SettingsView } from "./views/SettingsView";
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

const KEEP_MOUNTED = new Set<ViewId>(["analyse", "review"]);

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
    { id: "analyse", label: "Analyse", render: () => <AnalysisView /> },
    { id: "review", label: "Review", render: () => <ReviewView /> },
    { id: "train", label: "Train", render: () => <TrainView /> },
    { id: "library", label: "Library", render: () => <LibraryView /> },
    { id: "settings", label: "Settings", render: () => <SettingsView platformSettings={platformSettings} /> },
    { id: "about", label: "About", render: () => <AboutView /> },
  ];
  const current = views.find((v) => v.id === wb.view) ?? views[0]!;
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
              className={v.id === current.id ? "cm-on" : ""}
              aria-current={v.id === current.id ? "page" : undefined}
              onClick={() => wb.setView(v.id)}
            >
              {v.label}
            </button>
          ))}
        </nav>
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
        {!KEEP_MOUNTED.has(current.id) && current.render()}
      </main>
    </div>
  );
}
