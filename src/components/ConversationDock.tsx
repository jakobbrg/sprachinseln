import type { Settings } from "../types";
import { t } from "../i18n";

/** Kurzer, lesbarer Modellname für die Pill in der unteren Leiste (z. B. „Hydrogen“, „Opus“, „GPT-5“) */
export function shortModelLabel(s: Settings): string {
  switch (s.provider) {
    case "gemini-api": {
      const m = s.geminiModel || "gemini-4-hydrogen";
      if (/neon/i.test(m)) return "Neon";
      if (/carbon/i.test(m)) return "Carbon";
      if (/hydrogen/i.test(m)) return "Hydrogen";
      if (/lite/i.test(m)) return "Flash-Lite";
      return "Gemini";
    }
    case "anthropic-api": {
      const m = s.anthropicModel || "claude-opus";
      if (/opus/i.test(m)) return "Opus";
      if (/sonnet/i.test(m)) return "Sonnet";
      if (/haiku/i.test(m)) return "Haiku";
      return "Claude";
    }
    case "openai-api": {
      const m = s.openaiModel || "GPT-5";
      return m.replace(/^gpt-/i, "GPT-").slice(0, 10);
    }
    case "agy-cli":
      return s.cliModel ? s.cliModel.slice(0, 10) : "Agy";
    case "claude-cli":
      return s.cliModel ? s.cliModel.slice(0, 10) : "Opus";
    case "codex-cli":
      return s.cliModel ? s.cliModel.slice(0, 10) : "Codex";
  }
}

export function GearIcon() {
  return (
    <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

/** Klassischer iPhone-Zurück-Pfeil (iOS chevron.left) */
export function BackChevronIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 5 8 12l7 7" />
    </svg>
  );
}

/** Blauer Soundwave-Knopf (4 weiße abgerundete Balken) für den Sprechmodus */
export function VoiceWaveIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
      <rect x="4.5" y="9.4" width="2.4" height="5.2" rx="1.2" />
      <rect x="9.1" y="5.2" width="2.4" height="13.6" rx="1.2" />
      <rect x="13.7" y="7.1" width="2.4" height="9.8" rx="1.2" />
      <rect x="18.3" y="9.8" width="2.4" height="4.4" rx="1.2" />
    </svg>
  );
}

export function SendPlaneIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
      <path d="M3.4 20.4 21 12 3.4 3.6 3 10.2l11 1.8-11 1.8z" />
    </svg>
  );
}

/**
 * Minimalistische untere Steuerleiste:
 *  Links:  [+]  [Modell ⇅]
 *  Rechts: Blauer Soundwave-Knopf (startet Sprechmodus) → wird im Sprechmodus zum weißen [✕] (beendet nur Sprechmodus)
 */
export function ConversationDock({
  settings,
  mode,
  canVoice,
  plusTitle,
  plusActive,
  plusDisabled,
  onPlus,
  onOpenSettings,
  onModeChange,
}: {
  settings: Settings;
  mode: "voice" | "text";
  canVoice: boolean;
  plusTitle: string;
  plusActive?: boolean;
  plusDisabled?: boolean;
  onPlus: () => void;
  onOpenSettings?: () => void;
  onModeChange: (next: "voice" | "text") => void;
}) {
  const L = t();
  const model = shortModelLabel(settings);

  return (
    <div className="conv-dock">
      <div className="conv-dock-row simple">
        <div className="conv-dock-side left">
          <button
            type="button"
            className={`conv-circle ${plusActive ? "accent" : ""}`}
            onClick={onPlus}
            disabled={plusDisabled}
            title={plusTitle}
            aria-label={plusTitle}
          >
            +
          </button>
          <button
            type="button"
            className="conv-model-pill"
            onClick={onOpenSettings}
            disabled={!onOpenSettings}
            title={L.convSwitchModel}
          >
            <span>{model}</span>
            <span className="conv-arrows" aria-hidden="true">⇅</span>
          </button>
        </div>

        <div className="conv-dock-side right">
          {mode === "voice" ? (
            <button
              type="button"
              className="conv-close-btn"
              onClick={() => onModeChange("text")}
              title={L.textSwitch}
              aria-label={L.textSwitch}
            >
              ✕
            </button>
          ) : (
            <button
              type="button"
              className="conv-voice-btn"
              disabled={!canVoice}
              onClick={() => onModeChange("voice")}
              title={canVoice ? L.voiceSwitch : L.micNeedsKey}
              aria-label={L.voiceSwitch}
            >
              <VoiceWaveIcon />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
