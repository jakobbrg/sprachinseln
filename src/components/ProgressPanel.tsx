import type { Sheet } from "../types";
import { MAX_STAGE, STAGES, computeProgress, gainSince, stagesForBatches, streak } from "../progress";
import { t } from "../i18n";

/** Acht Stufen nebeneinander – jede so voll, wie sie zum Prozentwert beiträgt */
function Ladder({ sheet }: { sheet: Sheet }) {
  const p = computeProgress(sheet);
  const tr = t();
  return (
    <div className="ladder" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.percent}>
      {p.stages.map((st) => {
        const fill = st.assumed ? 1 : Math.min(1, st.solid / STAGES[st.stage - 1].target);
        const state = st.assumed ? "assumed" : st.done ? "done" : st.stage === p.current ? "current" : st.stage < p.current ? "done" : "locked";
        const tip = st.assumed
          ? tr.assumedTip(st.stage)
          : st.total
            ? tr.stageTip(st.stage, Math.round(st.share * 100), st.total)
            : tr.lockedTip(st.stage);
        return (
          <span key={st.stage} className={`rung ${state}`} title={`${tip} · ${tr.stageNames[st.stage - 1]}`}>
            <i style={{ width: `${fill * 100}%` }} />
          </span>
        );
      })}
    </div>
  );
}

/** Verlauf der grünen Sätze über die letzten 30 Tage */
function Spark({ sheet }: { sheet: Sheet }) {
  const hist = sheet.history ?? [];
  if (hist.length < 2) return null;
  const days: number[] = [];
  let last = 0;
  const byDay = new Map(hist.map((h) => [h.d, h.g]));
  // Startwert: letzter bekannter Stand vor dem Fenster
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
      <figcaption>{t().historyTitle}</figcaption>
    </figure>
  );
}

export default function ProgressPanel({
  sheet,
  full,
  coaching,
  onCoach,
}: {
  sheet: Sheet;
  /** Große Ansicht in der Insel, sonst kompakt auf der Startseite */
  full?: boolean;
  coaching?: boolean;
  onCoach?: () => void;
}) {
  const tr = t();
  const p = computeProgress(sheet);
  const rated = sheet.sections.some((s) => s.sentences.some((x) => x.rating));
  const week = gainSince(sheet, 7);
  const days = streak(sheet);
  const [a, b] = (() => {
    const st = stagesForBatches(p.current, 4);
    return [st[0], st[st.length - 1]];
  })();

  const next =
    p.current >= MAX_STAGE && p.stages[MAX_STAGE - 1].done
      ? tr.maxStage
      : p.needsSentences
        ? tr.needsSentences(p.current)
        : tr.toNext(p.toNext, p.current + 1);

  return (
    <section className={`progress ${full ? "full" : ""}`}>
      <div className="progress-head">
        <div>
          <span className="stage-badge">{tr.stageOf(p.current, MAX_STAGE)}</span>
          <strong className="stage-name">
            {tr.stageNames[p.current - 1]} <small>≈ {STAGES[p.current - 1].cefr}</small>
          </strong>
        </div>
        <strong className="percent">{p.percent} %</strong>
      </div>

      <Ladder sheet={sheet} />

      <p className="progress-next">{rated || p.base > 1 ? next : tr.rateHint}</p>

      {full && (
        <>
          <div className="stats">
            <div>
              <b>{p.greens}</b>
              <span>{tr.greensLabel}</span>
            </div>
            <div>
              <b>{p.activeWords}</b>
              <span>{tr.wordsLabel}</span>
            </div>
            <div>
              <b className={week > 0 ? "up" : ""}>{week > 0 ? `+${week}` : week}</b>
              <span>{tr.weekLabel}</span>
            </div>
            <div>
              <b>{days}</b>
              <span>{tr.streakLabel}</span>
            </div>
          </div>
          <Spark sheet={sheet} />
          <p className="progress-rule">
            {tr.progressRule} {tr.nextSentences(a, b)}.
          </p>
        </>
      )}

      {(sheet.score?.comment || coaching) && (
        <div className="coach">
          <span>{coaching ? tr.rating : `${tr.coachHint}: ${sheet.score?.comment}`}</span>
          {onCoach && !coaching && (
            <button className="link" onClick={onCoach}>
              {tr.reRate}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

/** Banner, wenn eine Stufe neu geschafft wurde */
export function LevelUp({ sheet, onGo, onDismiss }: { sheet: Sheet; onGo: () => void; onDismiss: () => void }) {
  const p = computeProgress(sheet);
  const seen = sheet.stageSeen ?? p.base;
  if (p.current <= seen) return null;
  const tr = t();
  return (
    <div className="level-up" role="status">
      <div>
        <strong>{tr.levelUpTitle(p.current - 1)}</strong>
        <span>{tr.levelUp(p.current, tr.stageNames[p.current - 1])}</span>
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
