import { useEffect, useRef, useState } from "react";
import type { Settings } from "../types";
import { startRecording, transcribe, stopSpeaking, type Recording } from "../speech";
import { t } from "../i18n";

export type MicState = "idle" | "recording" | "transcribing";

/**
 * Mikrofon-Knopf: einmal klicken = Aufnahme starten, nochmal klicken = beenden.
 * Das Gesprochene wird über OpenAI in Text umgewandelt und an `onText` gegeben.
 */
export default function MicButton({
  settings,
  lang,
  disabled,
  onText,
  onStatus,
}: {
  settings: Settings;
  /** Sprache, in der gesprochen wird (verbessert die Erkennung); leer = automatisch */
  lang?: string;
  disabled?: boolean;
  onText: (text: string) => void;
  /** Hinweistext für unter dem Eingabefeld ("" = keiner), `bad` = Fehler */
  onStatus: (msg: string, bad?: boolean) => void;
}) {
  const [state, setState] = useState<MicState>("idle");
  const rec = useRef<Recording | null>(null);
  // Immer die neueste Version der Rückruffunktion verwenden (Aufnahme kann länger dauern)
  const onTextRef = useRef(onText);
  onTextRef.current = onText;

  // Aufnahme beim Schließen sauber beenden
  useEffect(() => () => rec.current?.cancel(), []);

  const toggle = async () => {
    if (state === "transcribing") return;
    if (state === "idle") {
      stopSpeaking();
      try {
        rec.current = await startRecording();
        setState("recording");
        onStatus(t().micListening);
      } catch (e) {
        onStatus(String(e).replace(/^Error: /, ""), true);
      }
      return;
    }
    // Aufnahme beenden → Text
    const r = rec.current;
    rec.current = null;
    if (!r) return;
    setState("transcribing");
    onStatus(t().micTranscribing);
    try {
      const text = await transcribe(settings, await r.stop(), lang);
      if (!text) onStatus(t().micEmpty, true);
      else {
        onStatus("");
        onTextRef.current(text);
      }
    } catch (e) {
      onStatus(String(e).replace(/^Error: /, ""), true);
    } finally {
      setState("idle");
    }
  };

  const label = state === "recording" ? t().micStop : t().micStart;
  return (
    <button
      type="button"
      className={`mic-btn ${state === "recording" ? "rec" : ""} ${state === "transcribing" ? "busy" : ""}`}
      onClick={toggle}
      disabled={disabled && state === "idle"}
      title={label}
      aria-label={label}
      aria-pressed={state === "recording"}
    >
      {state === "recording" ? (
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <rect x="3" y="3" width="10" height="10" rx="2" fill="currentColor" />
        </svg>
      ) : (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
        </svg>
      )}
    </button>
  );
}
