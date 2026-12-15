import { useState } from "react";
import type { AppData } from "../types";
import type { Updater } from "../store";
import { isTauri } from "../platform";
import SettingsForm from "./SettingsForm";
import Logo from "./Logo";

export default function Welcome({ data, update }: { data: AppData; update: Updater }) {
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState(() =>
    isTauri ? data.settings : { ...data.settings, provider: "anthropic-api" as const, tts: "browser" as const },
  );

  if (step === 0) {
    return (
      <div className="welcome">
        <div className="welcome-card">
          <Logo size={88} />
          <h1>Sprachinseln</h1>
          <p className="lead">
            Lerne eine Sprache mit Sätzen, die <em>nur von dir</em> handeln.
          </p>
          <ol className="steps">
            <li>
              <b>Interview</b> – deine KI lernt dich in einem kurzen Gespräch kennen.
            </li>
            <li>
              <b>200 Sätze</b> – über dein Leben, deine Arbeit, deine Pläne. In der neuen Sprache, mit Übersetzung und Aussprache.
            </li>
            <li>
              <b>Sprechen</b> – du lernst genau das, was du in echten Gesprächen über dich sagen willst.
            </li>
          </ol>
          <button className="btn big" onClick={() => setStep(1)}>
            Los geht’s
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="welcome">
      <div className="welcome-card wide">
        <h2>Verbinde deine KI</h2>
        <SettingsForm value={draft} onChange={setDraft} />
        <div className="welcome-actions">
          <button className="btn ghost" onClick={() => setStep(0)}>
            Zurück
          </button>
          <button className="btn big" onClick={() => update((d) => ({ ...d, settings: { ...draft, setupDone: true } }))}>
            Weiter zu meinen Inseln
          </button>
        </div>
      </div>
    </div>
  );
}
