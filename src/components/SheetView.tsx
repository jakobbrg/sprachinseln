import { useEffect, useMemo, useRef, useState } from "react";
import type { AppData, Rating, Sentence, Sheet } from "../types";
import { allSentences, mapSentence, mapSheet, type Updater } from "../store";
import {
  effectiveEngine,
  isRunActive,
  newRun,
  playSentence,
  stopPlayback,
  unlockAudio,
  wait,
} from "../audio";
import { langByCode, langLabel } from "../languages";
import { t, sectionLabel } from "../i18n";
import type { AudioProgress } from "../App";
import Tutor from "./Tutor";
import ProgressPanel, { LevelUp } from "./ProgressPanel";
import SwipeSentenceRow from "./SwipeSentenceRow";
import { GearIcon } from "./ConversationDock";
import { computeProgress, withHistory } from "../progress";

const RATES = [0.5, 0.6, 0.75, 0.9, 1, 1.15, 1.3, 1.5];
const PAUSES = [0, 1, 2, 3, 5, 8];

export default function SheetView({
  data,
  sheet,
  update,
  onBack,
  onAddSection,
  ensureAudio,
  audioJob,
  startAudioJob,
  onOpenSettings,
}: {
  data: AppData;
  sheet: Sheet;
  update: Updater;
  onBack: () => void;
  onAddSection: () => void;
  ensureAudio: (s: Sentence) => Promise<string | undefined>;
  audioJob?: AudioProgress;
  startAudioJob: () => void;
  onOpenSettings?: () => void;
}) {
  const [rate, setRate] = useState(() => Number(localStorage.getItem("si-rate")) || 1);
  const [pause, setPause] = useState(() => Number(localStorage.getItem("si-pause") ?? 2));
  const [scope, setScope] = useState("all");
  const [hideNative, setHideNative] = useState(false);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [current, setCurrent] = useState<string | null>(null);
  const [runningScope, setRunningScope] = useState<string | null>(null);
  const [question, setQuestion] = useState<string | null>(null);
  const [view, setView] = useState<"active" | "archive">("active");
  const [toast, setToast] = useState<{ id: string; archived: boolean } | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLElement>(null);
  const sheetListRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const rateRef = useRef(rate);
  rateRef.current = rate;
  const pauseRef = useRef(pause);
  pauseRef.current = pause;

  const engine = effectiveEngine(data.settings);
  const langName = langLabel(sheet.langCode, sheet.language);
  const all = allSentences(sheet);
  const activeCount = useMemo(() => all.filter((s) => !s.archived).length, [all]);
  const archivedCount = all.length - activeCount;
  const counts = useMemo(() => {
    const c = [0, 0, 0, 0];
    all.forEach((s) => c[s.rating]++);
    return c;
  }, [all]);

  useEffect(() => {
    window.scrollTo(0, 0);
    setView("active");
    setToast(null);
  }, [sheet.id]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Hover-Aktionen (z. B. Archiv-Button) beim schnellen Scrollen nicht aufflackern lassen
  useEffect(() => {
    let timer: number | null = null;
    const onScroll = () => {
      const el = sheetListRef.current;
      if (!el) return;
      if (!el.classList.contains("is-scrolling")) el.classList.add("is-scrolling");
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        el.classList.remove("is-scrolling");
        timer = null;
      }, 140);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, []);

  // Exakte Höhe der fixierten Kopfzeile messen, damit die Abspielleiste nie abgeschnitten wird
  useEffect(() => {
    const top = topRef.current;
    const view = viewRef.current;
    if (!top || !view) return;
    const sync = () => {
      const h = Math.ceil(top.getBoundingClientRect().height);
      view.style.setProperty("--sheet-top-h", `${h}px`);
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(top);
    window.addEventListener("resize", sync);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, []);

  useEffect(() => {
    localStorage.setItem("si-rate", String(rate));
    localStorage.setItem("si-pause", String(pause));
  }, [rate, pause]);

  useEffect(() => () => stopPlayback(), []);

  const fresh = (id: string) => allSentences(sheetRef.current).find((s) => s.id === id);

  const playOne = async (s: Sentence) => {
    unlockAudio();
    setRunningScope(null);
    setCurrent(s.id);
    try {
      await playSentence(sheetRef.current, fresh(s.id) ?? s, rateRef.current, ensureAudio);
    } finally {
      setCurrent((c) => (c === s.id ? null : c));
    }
  };

  const listFor = (sc: string): Sentence[] => {
    const sh = sheetRef.current;
    const pool = allSentences(sh).filter((s) => (view === "archive" ? !!s.archived : !s.archived));
    if (sc === "all") return pool;
    if (sc === "open") return pool.filter((s) => s.rating !== 3);
    if (sc === "red") return pool.filter((s) => s.rating === 1);
    return (sh.sections.find((x) => x.id === sc)?.sentences ?? []).filter((s) => (view === "archive" ? !!s.archived : !s.archived));
  };

  const playAll = async (sc: string) => {
    if (runningScope === sc) {
      stopPlayback();
      setRunningScope(null);
      setCurrent(null);
      return;
    }
    unlockAudio();
    const t = newRun();
    setRunningScope(sc);
    for (const s of listFor(sc)) {
      if (!isRunActive(t)) break;
      setCurrent(s.id);
      document.getElementById(`row-${s.id}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
      try {
        await playSentence(sheetRef.current, fresh(s.id) ?? s, rateRef.current, ensureAudio, t);
      } catch (e) {
        console.error(e);
      }
      if (!isRunActive(t)) break;
      await wait(pauseRef.current * 1000, t);
    }
    if (isRunActive(t)) {
      setRunningScope(null);
      setCurrent(null);
    }
  };

  const setRating = (s: Sentence, r: Rating) =>
    update((d) =>
      mapSheet(
        mapSentence(d, sheet.id, s.id, (x) => ({ ...x, rating: x.rating === r ? 0 : r })),
        sheet.id,
        withHistory,
      ),
    );

  const setArchived = (id: string, archived: boolean, showUndo = true) => {
    if (current === id) {
      stopPlayback();
      setCurrent(null);
      setRunningScope(null);
    }
    update((d) => mapSentence(d, sheet.id, id, (x) => ({ ...x, archived: archived || undefined })));
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    if (showUndo) {
      setToast({ id, archived });
      toastTimerRef.current = window.setTimeout(() => setToast(null), 4000);
    } else {
      setToast(null);
    }
  };

  const progress = computeProgress(sheet);
  const dismissLevelUp = () => update((d) => mapSheet(d, sheet.id, (sh) => ({ ...sh, stageSeen: progress.current })));

  const lang = langByCode(sheet.langCode);
  const tr = t();
  const RATING_LABEL = ["", tr.rate1, tr.rate2, tr.rate3];
  let rowNo = 0;

  return (
    <div className="sheet-view" ref={viewRef}>
      <header className="sheet-top" ref={topRef}>
        <button className="btn ghost sheet-back" onClick={onBack}>
          {tr.back}
        </button>
        <div className="sheet-title">
          <h1>{lang?.endonym ?? sheet.language}</h1>
          <span>
            <span className="label-desktop">{langName} · </span>
            {all.length} {tr.sentences}
            <span className="label-desktop">
              {" "}
              · <i className="dot g" /> {counts[3]} <i className="dot y" /> {counts[2]} <i className="dot r" /> {counts[1]}
            </span>
            {" · "}
            <b>{progress.percent} %</b>
          </span>
        </div>
        <div className="sheet-actions">
          <button className="btn sheet-add-btn" onClick={onAddSection}>
            <span className="label-desktop">{tr.addSentences}</span>
            <span className="label-mobile">{tr.addSentencesShort}</span>
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={onOpenSettings}
            disabled={!onOpenSettings}
            title={tr.settings}
            aria-label={tr.settings}
          >
            <GearIcon />
          </button>
        </div>
      </header>

      <LevelUp
        sheet={sheet}
        onGo={() => {
          dismissLevelUp();
          onAddSection();
        }}
        onDismiss={dismissLevelUp}
      />
      <ProgressPanel sheet={sheet} full />

      <div className="playbar-dock">
        <div className="playbar">
          <button className={`play-main ${runningScope ? "on" : ""}`} onClick={() => playAll(scope)}>
            {runningScope ? tr.stop : tr.playAll}
          </button>
          <label className="pb-scope">
            <span>{tr.scope}</span>
            <select value={scope} onChange={(e) => setScope(e.target.value)} aria-label={tr.scope}>
              <option value="all">{tr.allSentences}</option>
              <option value="open">{tr.notGreen}</option>
              <option value="red">{tr.onlyRed}</option>
              {sheet.sections.length > 1 &&
                sheet.sections.map((s, idx) => (
                  <option key={s.id} value={s.id}>
                    {sectionLabel(s.title, idx === 0)}
                  </option>
                ))}
            </select>
          </label>
          <label className="pb-tempo">
            <span>{tr.tempo}</span>
            <select value={rate} onChange={(e) => setRate(Number(e.target.value))} aria-label={tr.tempo}>
              {RATES.map((r) => (
                <option key={r} value={r}>
                  {r.toLocaleString("de-DE")}×
                </option>
              ))}
            </select>
          </label>
          <label className="pb-pause">
            <span>{tr.pause}</span>
            <select value={pause} onChange={(e) => setPause(Number(e.target.value))} aria-label={tr.pause}>
              {PAUSES.map((p) => (
                <option key={p} value={p}>
                  {p} s
                </option>
              ))}
            </select>
          </label>
          <label className="toggle pb-hide">
            <input type="checkbox" checked={hideNative} onChange={(e) => (setHideNative(e.target.checked), setRevealed(new Set()))} />
            <span>{tr.hideTranslation}</span>
          </label>
          {audioJob && (
            <span className={`audio-job ${audioJob.error ? "bad" : ""}`} title={audioJob.error}>
              {audioJob.error ? (
                <>
                  {tr.audioError}: {audioJob.error.replace(/^Error: /, "")} <button className="link" onClick={startAudioJob}>{tr.again}</button>
                </>
              ) : (
                tr.generatingAudio(audioJob.done, audioJob.total)
              )}
            </span>
          )}
        </div>
      </div>

      <div className="table-wrap">
        <div className="sheet-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={view === "active"}
            className={`sheet-tab ${view === "active" ? "active" : ""}`}
            onClick={() => {
              stopPlayback();
              setRunningScope(null);
              setCurrent(null);
              setView("active");
            }}
          >
            <span>{tr.myIslands}</span>
            <span className="sheet-tab-count">{activeCount}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "archive"}
            className={`sheet-tab ${view === "archive" ? "active" : ""}`}
            onClick={() => {
              stopPlayback();
              setRunningScope(null);
              setCurrent(null);
              setView("archive");
            }}
          >
            <span>{tr.archive}</span>
            <span className="sheet-tab-count">{archivedCount}</span>
          </button>
        </div>

        <div className="sentences-sheet" ref={sheetListRef}>
          <div className="sentences-head" aria-hidden="true">
            <div className="cell">#</div>
            <div className="cell">{tr.audio}</div>
            <div className="cell">{langName}</div>
            <div className="cell">{langLabel(data.settings.nativeCode, data.settings.nativeLanguage)}</div>
            <div className="cell">{tr.howWellCol}</div>
            <div className="cell" />
          </div>

          {view === "archive" ? (
            archivedCount === 0 ? (
              <div className="sheet-empty">{tr.archiveEmpty}</div>
            ) : (
              <div className="sheet-group">
                {all
                  .filter((s) => s.archived)
                  .map((s) => {
                    rowNo++;
                    const hidden = hideNative && !revealed.has(s.id);
                    return (
                      <SwipeSentenceRow
                        key={s.id}
                        sentence={s}
                        rowNo={rowNo}
                        langCode={sheet.langCode}
                        isCurrent={current === s.id}
                        audioPending={!s.audio && engine !== "browser"}
                        hiddenNative={hidden}
                        archivedMode
                        ratingLabels={RATING_LABEL}
                        onPlay={() => (current === s.id && !runningScope ? (stopPlayback(), setCurrent(null)) : playOne(s))}
                        onReveal={() => setRevealed((r) => new Set(r).add(s.id))}
                        onRate={(r) => setRating(s, r)}
                        onAsk={() => setQuestion(tr.explainSentence(s.target, s.native))}
                        onToggleArchive={() => setArchived(s.id, false)}
                      />
                    );
                  })}
              </div>
            )
          ) : activeCount === 0 ? (
            <div className="sheet-empty">{tr.allArchived}</div>
          ) : (
            sheet.sections.map((sec, idx) => {
              const visible = sec.sentences.filter((s) => !s.archived);
              if (visible.length === 0) return null;
              return (
                <div key={sec.id} className="sheet-group">
                  {sheet.sections.length > 1 && (
                    <div className="section-row">
                      <div className="section-head">
                        <h2>{sectionLabel(sec.title, idx === 0)}</h2>
                        <span>
                          {visible.length} {tr.sentences}
                        </span>
                        <button
                          type="button"
                          className={`btn ghost small section-play-btn ${runningScope === sec.id ? "on" : ""}`}
                          onClick={() => playAll(sec.id)}
                          aria-label={runningScope === sec.id ? tr.stop : tr.playSection}
                          title={runningScope === sec.id ? tr.stop : tr.playSection}
                        >
                          <span className="label-desktop">{runningScope === sec.id ? tr.stop : tr.playSection}</span>
                          <span className="label-mobile">{runningScope === sec.id ? "■" : "▶"}</span>
                        </button>
                      </div>
                    </div>
                  )}
                  {visible.map((s) => {
                    rowNo++;
                    const hidden = hideNative && !revealed.has(s.id);
                    return (
                      <SwipeSentenceRow
                        key={s.id}
                        sentence={s}
                        rowNo={rowNo}
                        langCode={sheet.langCode}
                        isCurrent={current === s.id}
                        audioPending={!s.audio && engine !== "browser"}
                        hiddenNative={hidden}
                        archivedMode={false}
                        ratingLabels={RATING_LABEL}
                        onPlay={() => (current === s.id && !runningScope ? (stopPlayback(), setCurrent(null)) : playOne(s))}
                        onReveal={() => setRevealed((r) => new Set(r).add(s.id))}
                        onRate={(r) => setRating(s, r)}
                        onAsk={() => setQuestion(tr.explainSentence(s.target, s.native))}
                        onToggleArchive={() => setArchived(s.id, true)}
                      />
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        {view === "active" && (
          <div className="sheet-end">
            <button className="btn big" onClick={onAddSection}>
              {tr.addSentences}
            </button>
          </div>
        )}
      </div>

      {toast && (
        <div className="undo-toast" role="status">
          <span>{toast.archived ? tr.archivedToast : tr.restoredToast}</span>
          <button type="button" onClick={() => setArchived(toast.id, !toast.archived, false)}>
            {tr.undo}
          </button>
        </div>
      )}

      <Tutor
        data={data}
        sheet={sheet}
        update={update}
        question={question}
        onQuestionTaken={() => setQuestion(null)}
        onOpenSettings={onOpenSettings}
      />
    </div>
  );
}
