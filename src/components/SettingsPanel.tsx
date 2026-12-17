import { useEffect, useRef, useState } from "react";
import type { AppData, Sheet } from "../types";
import { allSentences, mapSheet, type Updater } from "../store";
import {
  bestVoice,
  effectiveEngine,
  GEMINI_VOICES,
  previewGemini,
  previewOpenAI,
  stopPlayback,
  unlockAudio,
  voicesFor,
} from "../audio";
import { audioUrl, deleteAudio, systemSay, systemVoices, type SystemVoice } from "../platform";
import { langLabel } from "../languages";
import SettingsForm, { OPENAI_VOICES } from "./SettingsForm";
import { t } from "../i18n";

export default function SettingsPanel({
  data,
  sheet,
  update,
  onStartAudioJob,
  onClose,
}: {
  data: AppData;
  sheet?: Sheet;
  update: Updater;
  onStartAudioJob?: (sheetId: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(data.settings);
  const [backupMsg, setBackupMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [voices, setVoices] = useState<SystemVoice[]>([]);
  const [pendingVoice, setPendingVoice] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const tr = t();

  const engine = effectiveEngine(draft);
  const langName = sheet ? langLabel(sheet.langCode, sheet.language) : "";

  useEffect(() => {
    setPendingVoice(null);
  }, [engine, sheet?.id]);

  useEffect(() => {
    if (sheet && engine === "system") {
      systemVoices().then((v) => setVoices(voicesFor(sheet.langCode, v)));
    }
  }, [engine, sheet?.langCode]);

  const currentVoice = !sheet
    ? ""
    : engine === "system"
      ? (sheet.voice ?? "")
      : engine === "gemini"
        ? (sheet.geminiVoice ?? draft.geminiVoice ?? "Kore")
        : (sheet.openaiVoice ?? draft.openaiVoice);
  const shownVoice = pendingVoice ?? currentVoice;

  const previewVoice = async (voice: string) => {
    if (!sheet) return;
    unlockAudio();
    setPreviewing(true);
    try {
      const sample = allSentences(sheet)[0]?.target ?? "Hola";
      if (engine === "system") {
        const name = `${sheet.id}_probe_${Date.now()}.m4a`;
        await systemSay(sample, voice || (await bestVoice(sheet.langCode)), name);
        const a = new Audio(await audioUrl(name));
        a.onended = () => deleteAudio([name]);
        await a.play();
      } else if (engine === "gemini") {
        const url = await previewGemini(draft, sheet, voice);
        const a = new Audio(url);
        a.onended = () => URL.revokeObjectURL(url);
        await a.play();
      } else {
        const url = await previewOpenAI(draft, sheet, voice);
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

  const regenerateAudio = async (change?: { voice?: string; openaiVoice?: string; geminiVoice?: string }) => {
    if (!sheet) return;
    stopPlayback();
    const names = allSentences(sheet)
      .map((s) => s.audio)
      .filter(Boolean) as string[];
    await deleteAudio(names);
    update((d) =>
      mapSheet({ ...d, settings: draft }, sheet.id, (sh) => ({
        ...sh,
        ...change,
        sections: sh.sections.map((sec) => ({ ...sec, sentences: sec.sentences.map((x) => ({ ...x, audio: undefined })) })),
      })),
    );
    setPendingVoice(null);
    if (onStartAudioJob) setTimeout(() => onStartAudioJob(sheet.id), 600);
    onClose();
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
  };

  const save = () => {
    update((d) => ({ ...d, settings: draft }));
    onClose();
  };

  const exportBackup = () => {
    // Audiodateinamen beim Export entfernen, damit das Zielgerät (z. B. iPhone) fehlende Dateien sauber erzeugt
    const cleanSheets: Sheet[] = data.sheets.map((sh) => ({
      ...sh,
      sections: sh.sections.map((sec) => ({
        ...sec,
        sentences: sec.sentences.map(({ audio: _audio, ...rest }) => rest),
      })),
    }));
    const payload = { version: 1, exportedAt: new Date().toISOString(), profile: data.profile, sheets: cleanSheets };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sprachinseln-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const importBackup = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as { profile?: string; sheets?: Sheet[] };
      if (!Array.isArray(parsed.sheets)) throw new Error("invalid");
      const imported = parsed.sheets.filter((sh) => sh && typeof sh.id === "string" && Array.isArray(sh.sections));
      update((d) => {
        const byId = new Map(d.sheets.map((s) => [s.id, s]));
        for (const sh of imported) {
          byId.set(sh.id, {
            ...sh,
            tutor: Array.isArray(sh.tutor) ? sh.tutor : [],
            sections: sh.sections.map((sec) => ({
              ...sec,
              sentences: sec.sentences.map(({ audio: _audio, ...rest }) => rest),
            })),
          });
        }
        return {
          ...d,
          profile: parsed.profile && !d.profile ? parsed.profile : parsed.profile || d.profile,
          sheets: [...byId.values()],
        };
      });
      setBackupMsg({ ok: true, text: tr.backupImported(imported.length) });
    } catch {
      setBackupMsg({ ok: false, text: tr.backupInvalid });
    }
  };

  return (
    <div className="modal-backdrop settings-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide">
        <header className="modal-head">
          <h2>{tr.settings}</h2>
          <button className="icon-btn" onClick={onClose} aria-label={tr.close}>
            ✕
          </button>
        </header>
        <div className="modal-body">
          <SettingsForm value={draft} onChange={setDraft} />
          {sheet && engine !== "browser" && (
            <section className="sheet-audio-box">
              <h3>
                {tr.pronunciation} · {langName}
              </h3>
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
                  <button type="button" className="btn ghost small" disabled={previewing} onClick={() => previewVoice(shownVoice)}>
                    {previewing ? "…" : tr.preview}
                  </button>
                </div>
                {engine === "system" && voices.length === 0 && <p className="status bad">{tr.noVoice(langName)}</p>}
              </label>
              <div className="row sheet-audio-actions">
                {pendingVoice !== null && pendingVoice !== currentVoice && (
                  <button type="button" className="btn small apply-voice" onClick={applyVoice}>
                    {tr.applyVoice}
                  </button>
                )}
                <button type="button" className="btn ghost small" onClick={() => regenerateAudio()}>
                  {tr.regenAudio}
                </button>
              </div>
            </section>
          )}
          {data.profile && (
            <section className="profile-box">
              <h3>{tr.profileTitle}</h3>
              <textarea
                value={data.profile}
                rows={5}
                onChange={(e) => update((d) => ({ ...d, profile: e.target.value }))}
              />
            </section>
          )}
          <section className="backup-box">
            <div className="backup-row">
              <h3>{tr.backupTitle}</h3>
              <div className="row backup-actions">
                <button type="button" className="btn ghost small" onClick={exportBackup} disabled={data.sheets.length === 0}>
                  {tr.backupExport}
                </button>
                <button type="button" className="btn ghost small" onClick={() => fileRef.current?.click()}>
                  {tr.backupImport}
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="application/json,.json"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) importBackup(f);
                    e.target.value = "";
                  }}
                />
              </div>
            </div>
            {backupMsg && <p className={`status ${backupMsg.ok ? "ok" : "bad"}`}>{backupMsg.text}</p>}
          </section>
        </div>
        <footer className="modal-foot">
          <button className="btn ghost" onClick={onClose}>
            {tr.cancel}
          </button>
          <button className="btn" onClick={save}>
            {tr.save}
          </button>
        </footer>
      </div>
    </div>
  );
}
