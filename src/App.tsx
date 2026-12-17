import { useCallback, useEffect, useRef, useState } from "react";
import type { AppData, Sentence, Sheet } from "./types";
import { deleteAudio, isTauri, loadData, osName, saveData } from "./platform";
import { ensureSttModel } from "./stt";
import { mapSentence, allSentences, type Updater } from "./store";
import { generateAudio, setOs, effectiveEngine, stopPlayback } from "./audio";
import { setUiLang, t } from "./i18n";
import Home from "./components/Home";
import SheetView from "./components/SheetView";
import Interview, { type InterviewMode } from "./components/Interview";
import SettingsPanel from "./components/SettingsPanel";
import Welcome from "./components/Welcome";
import UpdateBanner from "./components/UpdateBanner";

export interface AudioProgress {
  done: number;
  total: number;
  error?: string;
}

export default function App() {
  const [data, setData] = useState<AppData | null>(null);
  const [openSheet, setOpenSheet] = useState<string | null>(null);
  const [interview, setInterview] = useState<InterviewMode | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [audioJobs, setAudioJobs] = useState<Record<string, AudioProgress>>({});
  const dataRef = useRef<AppData | null>(null);
  dataRef.current = data;
  const running = useRef(new Set<string>());

  useEffect(() => {
    osName().then(setOs);
    loadData().then(setData);
    // Lokales Sprachmodell (Parakeet TDT 0.6B v3) beim ersten Start im Hintergrund einmalig laden
    if (isTauri) {
      ensureSttModel(false).catch((e) => console.info("Sprachmodell-Download übersprungen:", e));
    }
  }, []);

  // Gesammelt speichern (entprellt)
  useEffect(() => {
    if (!data) return;
    const t = setTimeout(() => saveData(data).catch(console.error), 400);
    return () => clearTimeout(t);
  }, [data]);

  const update: Updater = useCallback((fn) => setData((d) => (d ? fn(d) : d)), []);

  /** Einen einzelnen Satz vertonen und speichern */
  const ensureAudio = useCallback(
    async (sheetId: string, sentence: Sentence): Promise<string | undefined> => {
      const d = dataRef.current;
      const sheet = d?.sheets.find((s) => s.id === sheetId);
      if (!d || !sheet) return undefined;
      const name = await generateAudio(d.settings, sheet, sentence);
      if (name) update((x) => mapSentence(x, sheetId, sentence.id, (s) => ({ ...s, audio: name })));
      return name;
    },
    [update],
  );

  /** Alle fehlenden Audiodateien einer Insel im Hintergrund erzeugen */
  const startAudioJob = useCallback(
    async (sheetId: string) => {
      const d = dataRef.current;
      if (!d || running.current.has(sheetId) || effectiveEngine(d.settings) === "browser") return;
      const sheet = d.sheets.find((s) => s.id === sheetId);
      if (!sheet) return;
      const todo = allSentences(sheet).filter((s) => !s.audio);
      if (!todo.length) return;
      running.current.add(sheetId);
      let done = 0;
      let error: string | undefined;
      setAudioJobs((j) => ({ ...j, [sheetId]: { done, total: todo.length } }));
      const queue = [...todo];
      const worker = async () => {
        while (queue.length && !error) {
          const s = queue.shift()!;
          try {
            await ensureAudio(sheetId, s);
          } catch (e) {
            error = String(e);
          }
          done++;
          setAudioJobs((j) => ({ ...j, [sheetId]: { done, total: todo.length, error } }));
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      running.current.delete(sheetId);
      setAudioJobs((j) => {
        const next = { ...j };
        if (error) next[sheetId] = { done, total: todo.length, error };
        else delete next[sheetId];
        return next;
      });
    },
    [ensureAudio],
  );

  const closeSheet = () => setOpenSheet(null);

  /** Eine gesamte Sprachinsel inkl. gespeicherter Audiodateien löschen */
  const deleteSheet = useCallback(
    async (sheetId: string) => {
      const target = dataRef.current?.sheets.find((s) => s.id === sheetId);
      stopPlayback();
      if (target) {
        const audioNames = allSentences(target)
          .map((s) => s.audio)
          .filter(Boolean) as string[];
        try {
          await deleteAudio(audioNames);
        } catch (e) {
          console.error(e);
        }
      }
      update((d) => ({ ...d, sheets: d.sheets.filter((x) => x.id !== sheetId) }));
      setOpenSheet((cur) => (cur === sheetId ? null : cur));
      setAudioJobs((j) => {
        if (!(sheetId in j)) return j;
        const next = { ...j };
        delete next[sheetId];
        return next;
      });
    },
    [update],
  );

  // Nach dem Interview erst starten, wenn der neue Abschnitt im Zustand angekommen ist
  const [afterInterview, setAfterInterview] = useState<string | null>(null);
  useEffect(() => {
    if (!afterInterview || !data) return;
    const sheet = data.sheets.find((s) => s.id === afterInterview);
    if (!sheet) return;
    setAfterInterview(null);
    startAudioJob(sheet.id);
  }, [afterInterview, data, startAudioJob]);

  const onInterviewDone = (sheetId: string) => {
    setInterview(null);
    setOpenSheet(sheetId);
    setAfterInterview(sheetId);
  };

  if (!data) return <div className="loading">{t().loading}</div>;
  setUiLang(data.settings.uiLang);
  document.documentElement.lang = data.settings.uiLang;

  if (!data.settings.setupDone) {
    return <Welcome data={data} update={update} />;
  }

  const sheet: Sheet | undefined = data.sheets.find((s) => s.id === openSheet);

  return (
    <>
      {sheet ? (
        <SheetView
          data={data}
          sheet={sheet}
          update={update}
          onBack={closeSheet}
          onAddSection={() => setInterview({ kind: "section", sheetId: sheet.id })}
          ensureAudio={(s) => ensureAudio(sheet.id, s)}
          audioJob={audioJobs[sheet.id]}
          startAudioJob={() => startAudioJob(sheet.id)}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      ) : (
        <Home
          data={data}
          onOpen={(id) => {
            setOpenSheet(id);
            startAudioJob(id);
          }}
          onNew={() => setInterview({ kind: "language" })}
          onDelete={deleteSheet}
          onSettings={() => setSettingsOpen(true)}
        />
      )}
      {interview && (
        <Interview
          data={data}
          mode={interview}
          update={update}
          onClose={() => setInterview(null)}
          onDone={onInterviewDone}
          onOpenSettings={() => setSettingsOpen(true)}
        />
      )}
      {settingsOpen && (
        <SettingsPanel
          data={data}
          sheet={sheet}
          update={update}
          onStartAudioJob={startAudioJob}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      <UpdateBanner
        beforeInstall={async () => {
          // Noch nicht gespeicherte Änderungen (Entprellung) vor dem Neustart sichern
          if (dataRef.current) await saveData(dataRef.current);
        }}
      />
    </>
  );
}
