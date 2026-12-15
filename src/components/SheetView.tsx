import { useEffect, useMemo, useRef, useState } from "react";
import type { AppData, Rating, Sentence, Sheet } from "../types";
import { allSentences, mapSentence, mapSheet, type Updater } from "../store";
import { effectiveEngine, isRunActive, newRun, playSentence, stopPlayback, voicesFor, wait, bestVoice } from "../audio";
import { audioUrl, deleteAudio, systemSay, systemVoices, type SystemVoice } from "../platform";
import { langByCode } from "../languages";
import type { AudioProgress } from "../App";
import Tutor from "./Tutor";

const RATES = [0.5, 0.6, 0.75, 0.9, 1, 1.15, 1.3, 1.5];
const PAUSES = [0, 1, 2, 3, 5, 8];
const RATING_LABEL = ["", "Kann ich noch nicht", "Fast", "Sitzt"];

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
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;
  const rateRef = useRef(rate);
  rateRef.current = rate;
  const pauseRef = useRef(pause);
  pauseRef.current = pause;

  const engine = effectiveEngine(data.settings);
  const all = allSentences(sheet);
  const counts = useMemo(() => {
    const c = [0, 0, 0, 0];
    all.forEach((s) => c[s.rating]++);
    return c;
  }, [all]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [sheet.id]);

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
    update((d) => mapSentence(d, sheet.id, s.id, (x) => ({ ...x, rating: x.rating === r ? 0 : r })));

  const regenerateAudio = async (voice?: string) => {
    stopPlayback();
    const names = all.map((s) => s.audio).filter(Boolean) as string[];
    await deleteAudio(names);
    update((d) =>
      mapSheet(d, sheet.id, (sh) => ({
        ...sh,
        voice: voice ?? sh.voice,
        sections: sh.sections.map((sec) => ({ ...sec, sentences: sec.sentences.map((x) => ({ ...x, audio: undefined })) })),
      })),
    );
    setTimeout(startAudioJob, 600);
  };

  const previewVoice = async (voice: string) => {
    const name = `${sheet.id}_probe_${Date.now()}.m4a`;
    await systemSay(all[0]?.target ?? "Hola", voice || (await bestVoice(sheet.langCode)), name);
    const a = new Audio(await audioUrl(name));
    a.play();
    a.onended = () => deleteAudio([name]);
  };

  const remove = async () => {
    if (!confirm(`Die Insel „${sheet.language}“ mit allen ${all.length} Sätzen wirklich löschen? Das lässt sich nicht rückgängig machen.`)) return;
    stopPlayback();
    await deleteAudio(all.map((s) => s.audio).filter(Boolean) as string[]);
    update((d) => ({ ...d, sheets: d.sheets.filter((x) => x.id !== sheet.id) }));
    onDeleted();
  };

  const lang = langByCode(sheet.langCode);
  let rowNo = 0;

  return (
    <div className="sheet-view">
      <header className="sheet-top">
        <button className="btn ghost" onClick={onBack}>
          ← Inseln
        </button>
        <div className="sheet-title">
          <h1>{lang?.endonym ?? sheet.language}</h1>
          <span>
            {sheet.language} · {all.length} Sätze · <i className="dot g" /> {counts[3]} <i className="dot y" /> {counts[2]} <i className="dot r" /> {counts[1]}
            {sheet.score && (
              <>
                {" "}
                · <b>{sheet.score.value} %</b>
              </>
            )}
          </span>
        </div>
        <div className="sheet-actions">
          <button className="btn" onClick={onAddSection}>
            + Neue Sätze hinzufügen
          </button>
          <div className="menu-wrap">
            <button className="icon-btn" onClick={() => setMenu((m) => !m)} aria-label="Mehr">
              ⋯
            </button>
            {menu && (
              <div className="menu" onMouseLeave={() => setMenu(false)}>
                {engine === "system" && (
                  <label>
                    Stimme
                    <div className="row">
                      <select value={sheet.voice ?? ""} onChange={(e) => regenerateAudio(e.target.value)}>
                        <option value="">Automatisch (beste Stimme)</option>
                        {voices.map((v) => (
                          <option key={v.name} value={v.name}>
                            {v.name} · {v.locale}
                          </option>
                        ))}
                      </select>
                      <button className="btn ghost small" onClick={() => previewVoice(sheet.voice ?? "")}>
                        Probe
                      </button>
                    </div>
                  </label>
                )}
                {engine !== "browser" && <button onClick={() => regenerateAudio()}>Aussprache neu erzeugen</button>}
                <button disabled={scoring} onClick={rateProgress}>
                  {scoring ? "KI schätzt ein …" : "Fortschritt einschätzen lassen"}
                </button>
                <button className="danger" onClick={remove}>
                  Insel löschen
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="playbar">
        <button className={`play-main ${runningScope ? "on" : ""}`} onClick={() => playAll(scope)}>
          {runningScope ? "■ Stopp" : "▶ Alle abspielen"}
        </button>
        <label>
          Umfang
          <select value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="all">Alle Sätze</option>
            <option value="open">Alles außer Grün</option>
            <option value="red">Nur Rot</option>
            {sheet.sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </label>
        <label>
          Tempo
          <select value={rate} onChange={(e) => setRate(Number(e.target.value))}>
            {RATES.map((r) => (
              <option key={r} value={r}>
                {r.toLocaleString("de-DE")}×
              </option>
            ))}
          </select>
        </label>
        <label>
          Pause
          <select value={pause} onChange={(e) => setPause(Number(e.target.value))}>
            {PAUSES.map((p) => (
              <option key={p} value={p}>
                {p} s
              </option>
            ))}
          </select>
        </label>
        <label className="toggle">
          <input type="checkbox" checked={hideNative} onChange={(e) => (setHideNative(e.target.checked), setRevealed(new Set()))} />
          Übersetzung verdecken
        </label>
        {audioJob && (
          <span className={`audio-job ${audioJob.error ? "bad" : ""}`} title={audioJob.error}>
            {audioJob.error ? (
              <>
                Aussprache-Fehler <button className="link" onClick={startAudioJob}>erneut</button>
              </>
            ) : (
              `Aussprache wird erzeugt … ${audioJob.done}/${audioJob.total}`
            )}
          </span>
        )}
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
              <th>Audio</th>
              <th>{sheet.language}</th>
              <th>{data.settings.nativeLanguage}</th>
              <th>Wie gut?</th>
              <th />
            </tr>
          </thead>
          {sheet.sections.map((sec) => (
            <tbody key={sec.id}>
              <tr className="section-row">
                <td colSpan={6}>
                  <div className="section-head">
                    <h2>{sec.title}</h2>
                    <span>{sec.sentences.length} Sätze</span>
                    <button className={`btn ghost small ${runningScope === sec.id ? "on" : ""}`} onClick={() => playAll(sec.id)}>
                      {runningScope === sec.id ? "■ Stopp" : "▶ Abschnitt abspielen"}
                    </button>
                  </div>
                </td>
              </tr>
              {sec.sentences.map((s) => {
                rowNo++;
                const hidden = hideNative && !revealed.has(s.id);
                return (
                  <tr key={s.id} id={`row-${s.id}`} className={`${current === s.id ? "current" : ""} r${s.rating}`}>
                    <td className="no">{rowNo}</td>
                    <td>
                      <button
                        className={`audio-btn ${current === s.id ? "on" : ""} ${!s.audio && engine !== "browser" ? "pending" : ""}`}
                        onClick={() => (current === s.id && !runningScope ? (stopPlayback(), setCurrent(null)) : playOne(s))}
                        aria-label="Satz anhören"
                        title={s.audio || engine === "browser" ? "Anhören" : "Wird beim Anklicken erzeugt"}
                      >
                        {current === s.id ? "❚❚" : "▶"}
                      </button>
                    </td>
                    <td className="target" lang={sheet.langCode}>
                      {s.target}
                      {s.romanized && <small className="roman">{s.romanized}</small>}
                    </td>
                    <td
                      className={`native ${hidden ? "veiled" : ""}`}
                      onClick={() => hidden && setRevealed((r) => new Set(r).add(s.id))}
                      title={hidden ? "Zum Aufdecken klicken" : undefined}
                    >
                      {s.native}
                    </td>
                    <td>
                      <div className="ampel" role="radiogroup" aria-label="Wie gut kannst du den Satz?">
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
                    <td>
                      <button
                        className="ask-btn"
                        title="Den Sprachlehrer zu diesem Satz fragen"
                        onClick={() => setQuestion(`Erklär mir bitte diesen Satz Wort für Wort und die Grammatik dahinter: „${s.target}“ (${s.native})`)}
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
            + Neue Sätze hinzufügen
          </button>
        </div>
      </div>

      <Tutor data={data} sheet={sheet} update={update} question={question} onQuestionTaken={() => setQuestion(null)} />
    </div>
  );
}
