import { useEffect, useRef, useState } from "react";
import type { Settings } from "../types";
import { stopSpeaking } from "../speech";
import { startLive, type LiveSession } from "../live";
import { t } from "../i18n";

export type MicState = "idle" | "recording" | "finishing";

/**
 * Mikrofon-Knopf mit Live-Mitschrift.
 * Klicken = zuhören; während man spricht, erscheint der Text sofort (`onLive`).
 * Nochmal klicken – oder im Gesprächsmodus einfach eine Pause machen – beendet die Aufnahme;
 * der endgültige Text geht an `onText`.
 */
export default function MicButton({
  settings,
  lang,
  disabled,
  autoSend,
  listenSignal,
  onLive,
  onText,
  onStatus,
  onState,
}: {
  settings: Settings;
  /** Sprache, in der gesprochen wird (verbessert die Erkennung); leer = automatisch */
  lang?: string;
  disabled?: boolean;
  /** Bei einer Sprechpause automatisch beenden (Gesprächsmodus) */
  autoSend?: boolean;
  /** Jede Erhöhung startet das Zuhören (z. B. nachdem die KI fertig gesprochen hat) */
  listenSignal?: number;
  /** Zwischenstand während des Sprechens */
  onLive: (text: string) => void;
  /** Endgültiger Text */
  onText: (text: string) => void;
  /** Hinweistext für unter dem Eingabefeld ("" = keiner), `bad` = Fehler */
  onStatus: (msg: string, bad?: boolean) => void;
  onState?: (s: MicState) => void;
}) {
  const [state, setStateRaw] = useState<MicState>("idle");
  const [level, setLevel] = useState(0);
  const session = useRef<LiveSession | null>(null);
  const stateRef = useRef<MicState>("idle");
  // Immer die neuesten Rückruffunktionen verwenden (eine Aufnahme kann länger dauern)
  const cb = useRef({ onLive, onText, onStatus, onState });
  cb.current = { onLive, onText, onStatus, onState };

  const setState = (s: MicState) => {
    stateRef.current = s;
    setStateRaw(s);
    cb.current.onState?.(s);
  };

  // Aufnahme beim Schließen sauber beenden
  useEffect(() => () => session.current?.cancel(), []);

  const finish = async () => {
    const live = session.current;
    session.current = null;
    if (!live || stateRef.current !== "recording") return;
    setState("finishing");
    setLevel(0);
    try {
      const text = await live.stop();
      if (!text) cb.current.onStatus(t().micEmpty, true);
      else {
        cb.current.onStatus("");
        cb.current.onText(text);
      }
    } catch (e) {
      cb.current.onStatus(String(e).replace(/^Error: /, ""), true);
    } finally {
      setState("idle");
    }
  };

  const start = async () => {
    if (stateRef.current !== "idle") return;
    stopSpeaking();
    setState("recording");
    cb.current.onStatus(autoSend ? t().micListeningAuto : t().micListening);
    let raf = 0;
    try {
      session.current = await startLive({
        settings,
        lang,
        onText: (text) => cb.current.onLive(text),
        onLevel: (l) => {
          // Höchstens einmal pro Bild neu zeichnen
          if (!raf)
            raf = requestAnimationFrame(() => {
              raf = 0;
              setLevel(l);
            });
        },
        onPause: autoSend ? () => finish() : undefined,
      });
    } catch (e) {
      setState("idle");
      cb.current.onStatus(String(e).replace(/^Error: /, ""), true);
    }
  };

  // Von außen ausgelöstes Zuhören (Gesprächsmodus)
  const firstSignal = useRef(listenSignal);
  useEffect(() => {
    if (listenSignal === undefined || listenSignal === firstSignal.current) return;
    if (!disabled) start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listenSignal]);

  const toggle = () => (state === "idle" ? start() : state === "recording" ? finish() : undefined);
  const label = state === "recording" ? t().micStop : t().micStart;
  const ring = state === "recording" ? 3 + level * 14 : 0;

  return (
    <button
      type="button"
      className={`mic-btn ${state === "recording" ? "rec" : ""} ${state === "finishing" ? "busy" : ""}`}
      style={state === "recording" ? { boxShadow: `0 0 0 ${ring.toFixed(1)}px rgba(200, 71, 75, 0.25)` } : undefined}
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
      ) : state === "finishing" ? (
        <span className="mic-dots" aria-hidden="true">
          …
        </span>
      ) : (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
        </svg>
      )}
    </button>
  );
}
