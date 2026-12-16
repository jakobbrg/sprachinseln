import { useState } from "react";
import type { Sheet } from "../types";
import { MAX_STAGE, STAGES, computeProgress, streak } from "../progress";
import { t } from "../i18n";

/** Minimalistische CEFR-Leiste (A1 → C2) */
function CefrBar({ sheet }: { sheet: Sheet }) {
  const p = computeProgress(sheet);
  return (
    <div className="ladder" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.percent}>
      {p.stages.map((st) => {
        const fill = st.assumed ? 1 : Math.min(1, st.solid / STAGES[st.stage - 1].target);
        const state = st.assumed ? "assumed" : st.done ? "done" : st.stage === p.current ? "current" : st.stage < p.current ? "done" : "locked";
        return (
          <span key={st.stage} className={`rung ${state}`} title={STAGES[st.stage - 1].cefr}>
            <i style={{ width: `${fill * 100}%` }} />
          </span>
        );
      })}
    </div>
  );
}

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      className={`cefr-chevron ${open ? "open" : ""}`}
      viewBox="0 0 16 16"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4.5 6.2 8 9.8l3.5-3.6" />
    </svg>
  );
}

/** Verlauf der grünen Sätze über die letzten 30 Tage */
function Spark({ sheet }: { sheet: Sheet }) {
  const hist = sheet.history ?? [];
  if (hist.length < 2) return null;
  const days: number[] = [];
  let last = 0;
  const byDay = new Map(hist.map((h) => [h.d, h.g]));
  const start = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
  for (const h of hist) if (h.d < start) last = h.g;
  for (let i = 29; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    if (byDay.has(d)) last = byDay.get(d)!;
    days.push(last);
  }
  const max = Math.max(1, ...days);
  const min = Math.min(...days);
  const span = Math.max(1, max - min);
  const pts = days.map((v, i) => `${(i / 29) * 200},${38 - ((v - min) / span) * 34}`).join(" ");
  return (
    <figure className="spark">
      <svg viewBox="0 0 200 40" preserveAspectRatio="none" aria-hidden="true">
        <polygon points={`0,40 ${pts} 200,40`} className="area" />
        <polyline points={pts} />
      </svg>
    </figure>
  );
}

export default function ProgressPanel({
  sheet,
  full,
}: {
  sheet: Sheet;
  /** In der Insel ein-/ausklappbar, auf der Startseite kompakt */
  full?: boolean;
  coaching?: boolean;
  onCoach?: () => void;
}) {
  const tr = t();
  const [open, setOpen] = useState(() => {
    if (!full || typeof localStorage === "undefined") return false;
    return localStorage.getItem("si-progress-open") === "1";
  });

  const toggle = () => {
    setOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("si-progress-open", next ? "1" : "0");
      } catch {
        /* ignorieren */
      }
      return next;
    });
  };

  const p = computeProgress(sheet);
  const cefr = STAGES[Math.min(MAX_STAGE, p.current) - 1].cefr;
  const days = streak(sheet);

  if (!full) {
    return (
      <section className="progress">
        <div className="progress-head compact">
          <span className="cefr-tag">{cefr}</span>
          <strong className="percent">{p.percent} %</strong>
        </div>
        <CefrBar sheet={sheet} />
      </section>
    );
  }

  return (
    <section className={`progress full ${open ? "is-open" : ""}`}>
      <button type="button" className="progress-bar-btn" onClick={toggle} aria-expanded={open}>
        <span className="cefr-tag">{cefr}</span>
        <span className="progress-inline-bar">
          <CefrBar sheet={sheet} />
        </span>
        <span className="progress-bar-right">
          <span className="percent-sm">{p.percent} %</span>
          <Chevron open={open} />
        </span>
      </button>

      {open && (
        <div className="progress-details">
          <div className="stats-inline">
            <span>
              <b>{p.greens}</b> {tr.greensLabel}
            </span>
            <span>
              <b>{p.activeWords}</b> {tr.wordsLabel}
            </span>
            <span>
              <b>{days}</b> {tr.streakLabel}
            </span>
          </div>
          <Spark sheet={sheet} />
        </div>
      )}
    </section>
  );
}

/** Banner, wenn ein neues CEFR-Niveau erreicht ist */
export function LevelUp({ sheet, onGo, onDismiss }: { sheet: Sheet; onGo: () => void; onDismiss: () => void }) {
  const p = computeProgress(sheet);
  const seen = sheet.stageSeen ?? p.base;
  if (p.current <= seen) return null;
  const tr = t();
  const cefr = STAGES[Math.min(MAX_STAGE, p.current) - 1].cefr;
  return (
    <div className="level-up" role="status">
      <div>
        <strong>{cefr}</strong>
        <span>{tr.stageNames[p.current - 1]}</span>
      </div>
      <div className="row">
        <button className="btn" onClick={onGo}>
          {tr.levelUpGo}
        </button>
        <button className="btn ghost" onClick={onDismiss}>
          {tr.levelUpOk}
        </button>
      </div>
    </div>
  );
}
