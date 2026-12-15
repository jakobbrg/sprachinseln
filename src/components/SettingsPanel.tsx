import { useState } from "react";
import type { AppData } from "../types";
import type { Updater } from "../store";
import SettingsForm from "./SettingsForm";

export default function SettingsPanel({ data, update, onClose }: { data: AppData; update: Updater; onClose: () => void }) {
  const [draft, setDraft] = useState(data.settings);
  const save = () => {
    update((d) => ({ ...d, settings: draft }));
    onClose();
  };
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal wide">
        <header className="modal-head">
          <h2>Einstellungen</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Schließen">
            ✕
          </button>
        </header>
        <div className="modal-body">
          <SettingsForm value={draft} onChange={setDraft} />
          {data.profile && (
            <section className="profile-box">
              <h3>Was die KI über dich weiß</h3>
              <textarea
                value={data.profile}
                rows={8}
                onChange={(e) => update((d) => ({ ...d, profile: e.target.value }))}
              />
              <p className="hint small">Du kannst dein Profil hier direkt korrigieren. Es fließt in neue Sätze und den Sprachlehrer ein.</p>
            </section>
          )}
        </div>
        <footer className="modal-foot">
          <button className="btn ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn" onClick={save}>
            Speichern
          </button>
        </footer>
      </div>
    </div>
  );
}
