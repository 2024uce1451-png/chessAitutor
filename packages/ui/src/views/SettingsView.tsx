import type { ReactNode } from "react";
import { EngineSettingsPanel } from "../EngineSettingsPanel";
import { BOARD_THEMES, type BoardPrefs } from "../boardPrefs";
import { UI_LANGS } from "../i18n";
import { useWorkbench } from "../workbench";
import { BenchmarkPanel } from "./BenchmarkPanel";
import { AiSettingsPanel } from "./AiSettingsPanel";

/** All settings in one place: engine, board and platform extras. */
export function SettingsView({ platformSettings, children }: { platformSettings?: ReactNode; children?: ReactNode }) {
  const wb = useWorkbench();
  const b = wb.board;
  const setB = (patch: Partial<BoardPrefs>) => wb.setBoard({ ...b, ...patch });
  const choice = wb.engines.find((e) => e.id === wb.engineId);
  return (
    <div className="cm-view cm-narrow">
      <section className="cm-panel">
        <h2>Engine</h2>
        {wb.engines.length > 1 && (
          <label className="cm-setting">
            <span className="cm-setting-label">Engine</span>
            <select value={wb.engineId} onChange={(e) => wb.setEngineId(e.target.value)}>
              {wb.engines.map((e) => (
                <option key={e.id} value={e.id}>{e.label}</option>
              ))}
            </select>
          </label>
        )}
        {choice?.notes && <p className="cm-muted cm-small">{choice.notes}</p>}
        <EngineSettingsPanel
          settings={wb.settings}
          onChange={wb.setSettings}
          engineName={wb.engine?.identity?.name ?? null}
          engineKind={wb.engine?.kind ?? null}
          threadOptions={wb.threadOpts}
          hashOptions={wb.hashOpts}
          applied={wb.applied}
          hardwareThreads={wb.hardwareThreads}
          {...(wb.clearHash ? { onClearHash: wb.clearHash } : {})}
        />
      </section>
      {platformSettings}
      <AiSettingsPanel />
      <BenchmarkPanel />
      <section className="cm-panel">
        <h2>Language</h2>
        <div className="cm-settings">
          <label className="cm-setting">
            <span className="cm-setting-label">Interface language</span>
            <select value={wb.uiLang} onChange={(e) => wb.setUiLang(e.target.value)}>
              {UI_LANGS.map((l) => (
                <option key={l.id} value={l.id}>{l.label}</option>
              ))}
            </select>
          </label>
          <p className="cm-muted cm-small">Only the main menu is translated so far; screens are in English. The AI coach can explain in any of these languages (AI coach section above, needs an AI model).</p>
        </div>
      </section>
      <section className="cm-panel">
        <h2>Board</h2>
        <div className="cm-settings">
          <label className="cm-setting">
            <span className="cm-setting-label">Theme</span>
            <select value={b.theme} onChange={(e) => setB({ theme: e.target.value as BoardPrefs["theme"] })}>
              {BOARD_THEMES.map((t) => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
            </select>
          </label>
          {(
            [
              ["coordinates", "Show coordinates"],
              ["legalHints", "Show legal moves for the selected piece"],
              ["animate", "Animate moves (off when your system asks for reduced motion)"],
              ["arrows", "Show engine arrows"],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="cm-check-row">
              <input type="checkbox" checked={b[k]} onChange={(e) => setB({ [k]: e.target.checked })} /> {label}
            </label>
          ))}
          <p className="cm-muted cm-small">
            Pieces: cburnett (the only piece set bundled, for licence reasons). High contrast uses stronger square, highlight and focus colours.
          </p>
        </div>
      </section>
      {children}
    </div>
  );
}
