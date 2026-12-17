import { useEffect, useRef, useState } from "react";
import { tKey as t, type UiKey } from "./i18n";
import { SKILL_LEVELS } from "./level";
import { useWorkbench, type ViewId } from "./workbench";

interface TourStep {
  id: string;
  title: UiKey;
  body: UiKey;
  /** The screen this step is about: its menu button is highlighted and "Show me" opens it. */
  view?: ViewId;
}

export const TOUR_STEPS: TourStep[] = [
  { id: "welcome", title: "tour.welcome.title", body: "tour.welcome.body" },
  { id: "library", title: "tour.library.title", body: "tour.library.body", view: "library" },
  { id: "review", title: "tour.review.title", body: "tour.review.body", view: "review" },
  { id: "analyse", title: "tour.analyse.title", body: "tour.analyse.body", view: "analyse" },
  { id: "train", title: "tour.train.title", body: "tour.train.body", view: "train" },
  { id: "coach", title: "tour.coach.title", body: "tour.coach.body", view: "settings" },
];

/**
 * First-visit guided tour: a small card that walks through importing,
 * reviewing, asking the coach, training and the AI coach setup. It never
 * blocks the page; the step's menu button is highlighted, and Escape or
 * "Skip tour" closes it for good (Settings can restart it).
 */
export function GuidedTour() {
  const wb = useWorkbench();
  const lang = wb.uiLang;
  const [i, setI] = useState(0);
  const step = TOUR_STEPS[i]!;
  const last = i === TOUR_STEPS.length - 1;
  const titleRef = useRef<HTMLHeadingElement>(null);

  // Highlight the menu button for this step.
  useEffect(() => {
    if (!step.view) return;
    const el = document.querySelector<HTMLElement>(`[data-tour="${step.view}"]`);
    el?.classList.add("cm-tour-target");
    return () => el?.classList.remove("cm-tour-target");
  }, [step.view]);

  // Move focus to the step title so screen readers announce each step.
  useEffect(() => titleRef.current?.focus(), [i]);

  const close = () => wb.setTourOpen(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="cm-tour" role="dialog" aria-modal="false" aria-labelledby="cm-tour-title">
      <p className="cm-muted cm-small">
        {t(lang, "tour.label")} · {t(lang, "tour.step", { n: i + 1, total: TOUR_STEPS.length })}
      </p>
      <h2 id="cm-tour-title" ref={titleRef} tabIndex={-1}>
        {t(lang, step.title)}
      </h2>
      <p>{t(lang, step.body)}</p>
      {step.id === "welcome" && (
        <div className="cm-level-pick" role="radiogroup" aria-label={t(lang, "level.title")}>
          {SKILL_LEVELS.map((l) => (
            <button key={l} type="button" role="radio" aria-checked={wb.level === l} className={wb.level === l ? "cm-on" : ""} onClick={() => wb.setLevel(l)}>
              <strong>{t(lang, `level.${l}`)}</strong>
              <span className="cm-small">{t(lang, `level.${l}.desc`)}</span>
            </button>
          ))}
        </div>
      )}
      <div className="cm-toolbar">
        <button type="button" className="cm-linkish" onClick={close}>{t(lang, "tour.skip")}</button>
        <span className="cm-spacer" />
        {step.view && wb.view !== step.view && (
          <button type="button" onClick={() => wb.setView(step.view!)}>{t(lang, "tour.showMe")}</button>
        )}
        {i > 0 && <button type="button" onClick={() => setI(i - 1)}>{t(lang, "tour.back")}</button>}
        {last ? (
          <button type="button" className="cm-primary" onClick={close}>{t(lang, "tour.done")}</button>
        ) : (
          <button type="button" className="cm-primary" onClick={() => setI(i + 1)}>{t(lang, "tour.next")}</button>
        )}
      </div>
    </div>
  );
}
