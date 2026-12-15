import { useRef, useState } from "react";
import type { AppData, Sheet } from "../types";
import type { Updater } from "../store";
import SettingsForm from "./SettingsForm";
import { t } from "../i18n";

export default function SettingsPanel({ data, update, onClose }: { data: AppData; update: Updater; onClose: () => void }) {
  const [draft, setDraft] = useState(data.settings);
  const [backupMsg, setBackupMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const tr = t();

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
          {data.profile && (
            <section className="profile-box">
              <h3>{tr.profileTitle}</h3>
              <textarea
                value={data.profile}
                rows={8}
                onChange={(e) => update((d) => ({ ...d, profile: e.target.value }))}
              />
              <p className="hint small">{tr.profileHint}</p>
            </section>
          )}
          <section className="backup-box">
            <h3>{tr.backupTitle}</h3>
            <p className="hint small">{tr.backupHint}</p>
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
