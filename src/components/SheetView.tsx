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
  voicesFor,
  wait,
  bestVoice,
  previewOpenAI,
  previewGemini,
  GEMINI_VOICES,
} from "../audio";
import { OPENAI_VOICES } from "./SettingsForm";
import { audioUrl, deleteAudio, systemSay, systemVoices, type SystemVoice } from "../platform";
import { langByCode, langLabel } from "../languages";
import { t, sectionLabel } from "../i18n";
import type { AudioProgress } from "../App";
import Tutor from "./Tutor";
import ProgressPanel, { LevelUp } from "./ProgressPanel";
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
  scoring,
  rateProgress,
  onDeleted,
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
  scoring: boolean;
  rateProgress: () => void;
  onDeleted: () => void;
  onOpenSettings?: () => void;
}) {
  const [rate, setRate] = useState(() => Number(localStorage.getItem("si-rate")) || 1);
  const [pause, setPause] = useState(() => Number(localStorage.getItem("si-pause") ?? 2));
  const [scope, setScope] = useState("all");
  const [hideNative, setHideNative] = useState(false);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [current, setCurrent] = useState<string | null>(null);
  const [runningScope, setRunningScope] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [voices, setVoices] = useState<SystemVoice[]>([]);
  const [question, setQuestion] = useState<string | null>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const rateRef = useRef(rate);
  rateRef.current = rate;
  const pauseRef = useRef(pause);
  pauseRef.current = pause;

  const engine = effectiveEngine(data.settings);
  const langName = langLabel(sheet.langCode, sheet.language);
  const all = allSentences(sheet);
  const counts = useMemo(() => {
    const c = [0, 0, 0, 0];
    all.forEach((s) => c[s.rating]++);
    return c;
  }, [all]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [sheet.id]);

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

  // Menü beim Tippen außerhalb schließen
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [menu]);

  useEffect(() => {
    localStorage.setItem("si-rate", String(rate));
    localStorage.setItem("si-pause", String(pause));
  }, [rate, pause]);

  useEffect(() => {
    if (engine === "system") systemVoices().then((v) => setVoices(voicesFor(sheet.langCode, v)));
    return () => stopPlayback();
  }, [engine, sheet.langCode]);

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
    if (sc === "all") return allSentences(sh);
    if (sc === "open") return allSentences(sh).filter((s) => s.rating !== 3);
    if (sc === "red") return allSentences(sh).filter((s) => s.rating === 1);
    return sh.sections.find((x) => x.id === sc)?.sentences ?? [];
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

  const progress = computeProgress(sheet);
  const dismissLevelUp = () => update((d) => mapSheet(d, sheet.id, (sh) => ({ ...sh, stageSeen: progress.current })));

  const regenerateAudio = async (change?: { voice?: string; openaiVoice?: string; geminiVoice?: string }) => {
    stopPlayback();
    const names = all.map((s) => s.audio).filter(Boolean) as string[];
    await deleteAudio(names);
    update((d) =>
      mapSheet(d, sheet.id, (sh) => ({
        ...sh,
        ...change,
        sections: sh.sections.map((sec) => ({ ...sec, sentences: sec.sentences.map((x) => ({ ...x, audio: undefined })) })),
      })),
    );
    setTimeout(startAudioJob, 600);
  };

  // Stimme erst probehören, dann übernehmen (Neu-Erzeugen kostet bei Cloud-Stimmen ggf. Geld)
  const currentVoice =
    engine === "system"
      ? (sheet.voice ?? "")
      : engine === "gemini"
        ? (sheet.geminiVoice ?? data.settings.geminiVoice ?? "Kore")
        : (sheet.openaiVoice ?? data.settings.openaiVoice);
  const [pendingVoice, setPendingVoice] = useState<string | null>(null);
  const shownVoice = pendingVoice ?? currentVoice;
  const [previewing, setPreviewing] = useState(false);
  const previewVoice = async (voice: string) => {
    unlockAudio();
    setPreviewing(true);
    try {
      if (engine === "system") {
        const name = `${sheet.id}_probe_${Date.now()}.m4a`;
        await systemSay(all[0]?.target ?? "Hola", voice || (await bestVoice(sheet.langCode)), name);
        const a = new Audio(await audioUrl(name));
        a.onended = () => deleteAudio([name]);
        await a.play();
      } else if (engine === "gemini") {
        const url = await previewGemini(data.settings, sheet, voice);
        const a = new Audio(url);
        a.onended = () => URL.revokeObjectURL(url);
        await a.play();
      } else {
        const url = await previewOpenAI(data.settings, sheet, voice);
        const a = new Audio(url);
        a.onended = () => URL.revokeObjectURL(url);
        await a.play();
      }
    } catch (e) {
      alert(String(e).replace(/^Error: /, ""));
    } finally {
      setPreviewing(false);
    }
  };
  const applyVoice = () => {
    if (pendingVoice === null) return;
    regenerateAudio(
      engine === "system"
        ? { voice: pendingVoice }
        : engine === "gemini"
          ? { geminiVoice: pendingVoice }
          : { openaiVoice: pendingVoice },
    );
    setPendingVoice(null);
  };

  const remove = async () => {
    if (!confirm(t().confirmDelete(langName, all.length))) return;
    stopPlayback();
    await deleteAudio(all.map((s) => s.audio).filter(Boolean) as string[]);
    update((d) => ({ ...d, sheets: d.sheets.filter((x) => x.id !== sheet.id) }));
    onDeleted();
  };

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
            {all.length} {tr.sentences} · <i className="dot g" /> {counts[3]} <i className="dot y" /> {counts[2]} <i className="dot r" /> {counts[1]}
            {" "}
            · <b>{progress.percent} %</b>
          </span>
        </div>
        <div className="sheet-actions">
          <button className="btn sheet-add-btn" onClick={onAddSection}>
            <span className="label-desktop">{tr.addSentences}</span>
            <span className="label-mobile">{tr.addSentencesShort}</span>
          </button>
          <div className="menu-wrap" ref={menuRef}>
            <button className="icon-btn" onClick={() => setMenu((m) => !m)} aria-label={tr.more}>
              ⋯
            </button>
            {menu && (
              <div className="menu">
                {engine !== "browser" && (
                  <label>
                    {tr.voice}
                    <div className="row">
                      <select value={shownVoice} onChange={(e) => setPendingVoice(e.target.value)}>
                        {engine === "system" ? (
                          <>
                            <option value="">{tr.autoVoice}</option>
                            {voices.map((v) => (
                              <option key={v.name} value={v.name}>
                                {v.name} · {v.locale}
                              </option>
                            ))}
                          </>
                        ) : engine === "gemini" ? (
                          GEMINI_VOICES.map((v) => <option key={v}>{v}</option>)
                        ) : (
                          OPENAI_VOICES.map((v) => <option key={v}>{v}</option>)
                        )}
                      </select>
                      <button className="btn ghost small" disabled={previewing} onClick={() => previewVoice(shownVoice)}>
                        {previewing ? "…" : tr.preview}
                      </button>
                    </div>
                    {engine === "system" && voices.length === 0 && <p className="status bad">{tr.noVoice(langName)}</p>}
                    {pendingVoice !== null && pendingVoice !== currentVoice && (
                      <button className="btn small apply-voice" onClick={applyVoice}>
                        {tr.applyVoice}
                      </button>
                    )}
                  </label>
                )}
                {engine !== "browser" && <button onClick={() => regenerateAudio()}>{tr.regenAudio}</button>}
                <button disabled={scoring} onClick={rateProgress}>
                  {scoring ? tr.rating : tr.rateProgress}
                </button>
                <button className="danger" onClick={remove}>
                  {tr.deleteIsland}
                </button>
              </div>
            )}
          </div>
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
      <ProgressPanel sheet={sheet} full coaching={scoring} onCoach={rateProgress} />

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
              {sheet.sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {sectionLabel(s.title)}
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
        <table className="sentences">
          <colgroup>
            <col className="c-no" />
            <col className="c-audio" />
            <col className="c-target" />
            <col className="c-native" />
            <col className="c-ampel" />
            <col className="c-ask" />
          </colgroup>
          <thead>
            <tr>
              <th>#</th>
              <th>{tr.audio}</th>
              <th>{langName}</th>
              <th>{langLabel(data.settings.nativeCode, data.settings.nativeLanguage)}</th>
              <th>{tr.howWellCol}</th>
              <th />
            </tr>
          </thead>
          {sheet.sections.map((sec) => (
            <tbody key={sec.id}>
              <tr className="section-row">
                <td colSpan={6}>
                  <div className="section-head">
                    <h2>{sectionLabel(sec.title)}</h2>
                    <span>{sec.sentences.length} {tr.sentences}</span>
                    <button className={`btn ghost small ${runningScope === sec.id ? "on" : ""}`} onClick={() => playAll(sec.id)}>
                      {runningScope === sec.id ? tr.stop : tr.playSection}
                    </button>
                  </div>
                </td>
              </tr>
              {sec.sentences.map((s) => {
                rowNo++;
                const hidden = hideNative && !revealed.has(s.id);
                return (
                  <tr key={s.id} id={`row-${s.id}`} className={`sentence-row ${current === s.id ? "current" : ""} r${s.rating}`}>
                    <td className="no td-no">{rowNo}</td>
                    <td className="td-audio">
                      <button
                        className={`audio-btn ${current === s.id ? "on" : ""} ${!s.audio && engine !== "browser" ? "pending" : ""}`}
                        onClick={() => (current === s.id && !runningScope ? (stopPlayback(), setCurrent(null)) : playOne(s))}
                        aria-label={tr.listenAria}
                        title={s.audio || engine === "browser" ? tr.listen : tr.listenLater}
                      >
                        {current === s.id ? "❚❚" : "▶"}
                      </button>
                    </td>
                    <td className="target td-target" lang={sheet.langCode}>
                      {s.target}
                      {s.romanized && <small className="roman">{s.romanized}</small>}
                    </td>
                    <td
                      className={`native td-native ${hidden ? "veiled" : ""}`}
                      onClick={() => hidden && setRevealed((r) => new Set(r).add(s.id))}
                      title={hidden ? tr.reveal : undefined}
                    >
                      {s.native}
                    </td>
                    <td className="td-ampel">
                      <div className="ampel" role="radiogroup" aria-label={tr.ratingGroup}>
                        {([1, 2, 3] as Rating[]).map((r) => (
                          <button
                            key={r}
                            role="radio"
                            aria-checked={s.rating === r}
                            className={`light l${r} ${s.rating === r ? "on" : ""}`}
                            onClick={() => setRating(s, r)}
                            title={RATING_LABEL[r]}
                            aria-label={RATING_LABEL[r]}
                          />
                        ))}
                      </div>
                    </td>
                    <td className="td-ask">
                      <button
                        className="ask-btn"
                        title={tr.askTutor}
                        onClick={() => setQuestion(tr.explainSentence(s.target, s.native))}
                      >
                        ?
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
        <div className="sheet-end">
          <button className="btn big" onClick={onAddSection}>
            {tr.addSentences}
          </button>
        </div>
      </div>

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
