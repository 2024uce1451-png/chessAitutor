import type { ReactNode } from "react";
import { EngineSettingsPanel } from "../EngineSettingsPanel";
import { BOARD_THEMES, type BoardPrefs } from "../boardPrefs";
import { UI_LANGS, tKey, tk } from "../i18n";
import { SKILL_LEVELS } from "../level";
import { useT, useWorkbench } from "../workbench";

const THEME_LABEL: Record<string, string> = { brown: tk("Brown"), blue: tk("Blue"), green: tk("Green"), grey: tk("Grey"), contrast: tk("High contrast") };
import { BenchmarkPanel } from "./BenchmarkPanel";
import { AiSettingsPanel } from "./AiSettingsPanel";

/** All settings in one place: engine, board and platform extras. */
export function SettingsView({ platformSettings, children }: { platformSettings?: ReactNode; children?: ReactNode }) {
  const wb = useWorkbench();
  const t = useT();
  const b = wb.board;
  const setB = (patch: Partial<BoardPrefs>) => wb.setBoard({ ...b, ...patch });
  const choice = wb.engines.find((e) => e.id === wb.engineId);
  const lang = wb.uiLang;
  return (
    <div className="cm-view cm-narrow">
      <section className="cm-panel">
        <h2>{tKey(lang, "level.title")}</h2>
        <div className="cm-level-pick" role="radiogroup" aria-label={tKey(lang, "level.title")}>
          {SKILL_LEVELS.map((l) => (
            <button key={l} type="button" role="radio" aria-checked={wb.level === l} className={wb.level === l ? "cm-on" : ""} onClick={() => wb.setLevel(l)}>
              <strong>{tKey(lang, `level.${l}`)}</strong>
              <span className="cm-small">{tKey(lang, `level.${l}.desc`)}</span>
            </button>
          ))}
        </div>
        <p className="cm-muted cm-small">{tKey(lang, "level.hint")}</p>
        <button type="button" onClick={() => wb.setTourOpen(true)}>{tKey(lang, "tour.restart")}</button>
      </section>
      <section className="cm-panel">
        <h2>{t("Engine")}</h2>
        {wb.engines.length > 1 && (
          <label className="cm-setting">
            <span className="cm-setting-label">{t("Engine")}</span>
            <select value={wb.engineId} onChange={(e) => wb.setEngineId(e.target.value)}>
              {wb.engines.map((e) => (
                <option key={e.id} value={e.id}>{e.label}</option>
              ))}
            </select>
          </label>
        )}
        {choice?.notes && <p className="cm-muted cm-small">{t(choice.notes)}</p>}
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
        <h2>{t("Language")}</h2>
        <div className="cm-settings">
          <label className="cm-setting">
            <span className="cm-setting-label">{t("Interface language")}</span>
            <select value={wb.uiLang} onChange={(e) => wb.setUiLang(e.target.value)}>
              {UI_LANGS.map((l) => (
                <option key={l.id} value={l.id}>{l.label}</option>
              ))}
            </select>
          </label>
          <p className="cm-muted cm-small">{t("Chess notation (moves like Nf3, squares like e4, FEN and PGN) stays the same in every language.")}</p>
        </div>
      </section>
      <section className="cm-panel">
        <h2>{t("Board")}</h2>
        <div className="cm-settings">
          <label className="cm-setting">
            <span className="cm-setting-label">{t("Theme")}</span>
            <select value={b.theme} onChange={(e) => setB({ theme: e.target.value as BoardPrefs["theme"] })}>
              {BOARD_THEMES.map((th) => (
                <option key={th.id} value={th.id}>{t(THEME_LABEL[th.id] ?? th.label)}</option>
              ))}
            </select>
          </label>
          {(
            [
              ["coordinates", tk("Show coordinates")],
              ["legalHints", tk("Show legal moves for the selected piece")],
              ["animate", tk("Animate moves (off when your system asks for reduced motion)")],
              ["arrows", tk("Show engine arrows")],
            ] as const
          ).map(([k, label]) => (
            <label key={k} className="cm-check-row">
              <input type="checkbox" checked={b[k]} onChange={(e) => setB({ [k]: e.target.checked })} /> {t(label)}
            </label>
          ))}
          <p className="cm-muted cm-small">
            {t("Pieces: cburnett (the only piece set bundled, for licence reasons). High contrast uses stronger square, highlight and focus colours.")}
          </p>
        </div>
      </section>
      {children}
    </div>
  );
}
