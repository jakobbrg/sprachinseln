import { useState } from "react";
import type { AppData } from "../types";
import type { Updater } from "../store";
import SettingsForm from "./SettingsForm";
import { t } from "../i18n";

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
          <h2>{t().settings}</h2>
          <button className="icon-btn" onClick={onClose} aria-label={t().close}>
            ✕
          </button>
        </header>
        <div className="modal-body">
          <SettingsForm value={draft} onChange={setDraft} />
          {data.profile && (
            <section className="profile-box">
              <h3>{t().profileTitle}</h3>
              <textarea
                value={data.profile}
                rows={8}
                onChange={(e) => update((d) => ({ ...d, profile: e.target.value }))}
              />
              <p className="hint small">{t().profileHint}</p>
            </section>
          )}
        </div>
        <footer className="modal-foot">
          <button className="btn ghost" onClick={onClose}>
            {t().cancel}
          </button>
          <button className="btn" onClick={save}>
            {t().save}
          </button>
        </footer>
      </div>
    </div>
  );
}
