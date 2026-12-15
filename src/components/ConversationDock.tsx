import type { Settings } from "../types";
import { t } from "../i18n";

/** Kurzer, lesbarer Modellname für die Pill in der unteren Leiste (z. B. „Gemini“, „Opus“, „GPT-5“) */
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

export function MenuLinesIcon() {
  return (
    <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
      <line x1="4" y1="9" x2="20" y2="9" />
      <line x1="4" y1="15" x2="15" y2="15" />
    </svg>
  );
}

export function MicIcon({ off = false, size = 24 }: { off?: boolean; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <line x1="12" y1="18" x2="12" y2="21" />
      <line x1="9" y1="21" x2="15" y2="21" />
      {off && <line x1="3" y1="3" x2="21" y2="21" />}
    </svg>
  );
}

export function KeyboardIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.5" y="5.5" width="19" height="13" rx="2.5" />
      <path d="M6.5 9.5h.01M10 9.5h.01M14 9.5h.01M17.5 9.5h.01M6.5 12.5h.01M10 12.5h.01M14 12.5h.01M17.5 12.5h.01M8 15.5h8" />
    </svg>
  );
}

export function SpeakerIcon({ muted = false }: { muted?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      {muted ? (
        <>
          <line x1="22" y1="9" x2="16" y2="15" />
          <line x1="16" y1="9" x2="22" y2="15" />
        </>
      ) : (
        <>
          <path d="M15.5 8.5a5 5 0 0 1 0 7" />
          <path d="M18.8 5.8a9 9 0 0 1 0 12.4" />
        </>
      )}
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
 * Einheitliche untere Steuerleiste für Unterhaltung (Sprache) & Text-Chat:
 *  [+]  [Modell ⇅]  [Mikrofon-Kreis ODER Tastatur/Mikro-Umschalter]  [🔊]  [✕]
 */
export function ConversationDock({
  settings,
  mode,
  canVoice,
  micActive,
  micBusy,
  micLabel,
  audioMuted,
  plusTitle,
  plusActive,
  plusDisabled,
  onPlus,
  onOpenSettings,
  onMicClick,
  onModeChange,
  onSpeakerClick,
  onClose,
}: {
  settings: Settings;
  mode: "voice" | "text";
  canVoice: boolean;
  micActive: boolean;
  micBusy?: boolean;
  micLabel: string;
  audioMuted: boolean;
  plusTitle: string;
  plusActive?: boolean;
  plusDisabled?: boolean;
  onPlus: () => void;
  onOpenSettings?: () => void;
  onMicClick: () => void;
  onModeChange: (next: "voice" | "text") => void;
  onSpeakerClick: () => void;
  onClose: () => void;
}) {
  const L = t();
  const model = shortModelLabel(settings);

  return (
    <div className="conv-dock">
      <div className="conv-dock-row">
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

        <div className="conv-dock-center">
          {mode === "voice" ? (
            <button
              type="button"
              className={`conv-mic-main ${micActive ? "active" : "muted"} ${micBusy ? "busy" : ""}`}
              onClick={onMicClick}
              disabled={micBusy}
              aria-label={micLabel}
              title={micLabel}
            >
              <MicIcon off={!micActive && !micBusy} size={26} />
            </button>
          ) : (
            <div className="conv-mode-pill" role="tablist" aria-label={L.convTitleText}>
              <button
                type="button"
                role="tab"
                aria-selected="true"
                className="on"
                onClick={() => onModeChange("text")}
                aria-label={L.convTitleText}
                title={L.convTitleText}
              >
                <KeyboardIcon />
              </button>
              <button
                type="button"
                role="tab"
                aria-selected="false"
                disabled={!canVoice}
                onClick={() => onModeChange("voice")}
                aria-label={L.voiceSwitch}
                title={canVoice ? L.voiceSwitch : L.micNeedsKey}
              >
                <MicIcon off={!canVoice} size={18} />
              </button>
            </div>
          )}
        </div>

        <div className="conv-dock-side right">
          <button
            type="button"
            className={`conv-icon-plain ${audioMuted ? "is-muted" : ""}`}
            onClick={onSpeakerClick}
            title={audioMuted ? L.convAudioOff : L.convAudioOn}
            aria-label={audioMuted ? L.convAudioOff : L.convAudioOn}
          >
            <SpeakerIcon muted={audioMuted} />
          </button>
          <button
            type="button"
            className="conv-close-btn"
            onClick={onClose}
            title={L.close}
            aria-label={L.close}
          >
            ✕
          </button>
        </div>
      </div>

      <div className="conv-dock-label">{mode === "voice" ? micLabel : L.convTitleText}</div>
    </div>
  );
}
