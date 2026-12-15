import { useEffect, useState } from "react";
import { t } from "../i18n";

export type VoiceOrbState =
  | "downloading"
  | "loading"
  | "idle"
  | "listening"
  | "transcribing"
  | "thinking"
  | "speaking";

const DOTS = [
  0.14, 0.2, 0.34, 0.22, 0.16, 0.28, 0.56, 0.32, 0.18, 0.24, 0.16, 0.2, 0.18, 0.26, 0.2, 0.16, 0.24, 0.18, 0.16, 0.22,
  0.38, 0.24, 0.16, 0.22, 0.14,
];

/** Baut einen geschmeidigen, an den Rändern weich auslaufenden Sinus-Pfad für die Live-Welle. */
function buildWavePath(phase: number, level: number, bars: number[], active: boolean): string {
  const width = 360;
  const mid = 54;
  const steps = 90;
  const b0 = bars[0] ?? 0;
  const b1 = bars[1] ?? 0;
  const b2 = bars[2] ?? 0;
  const b3 = bars[3] ?? 0;
  const b4 = bars[4] ?? 0;
  const energy = active ? Math.max(0.22, Math.min(1.15, level * 1.15 + (b1 + b2 + b3) * 0.28)) : 0.08;
  let d = "";
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const x = u * width;
    // Glockenförmige Hüllkurve: links & rechts ruhig flach, in der Mitte lebendig
    const env = Math.pow(Math.sin(Math.PI * u), 1.85);
    const w1 = Math.sin(u * Math.PI * 6.5 - phase) * (16 + b2 * 24);
    const w2 = Math.sin(u * Math.PI * 11.5 + phase * 1.45) * (9 + (b1 + b3) * 10);
    const w3 = Math.cos(u * Math.PI * 4.2 - phase * 0.7) * (5 + (b0 + b4) * 7);
    const y = mid + env * energy * (w1 + w2 + w3) * 0.78;
    d += i === 0 ? `M ${x.toFixed(1)} ${y.toFixed(1)}` : ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return d;
}

/**
 * Minimalistische, dunkle Gesprächsbühne (Mobil & Desktop):
 *  - Aktiv: leuchtend blaue Live-Wellenlinie, die auf Sprache & KI-Stimme reagiert
 *  - Pausiert: ruhige gepunktete Ruhelinie
 *  - Darunter fette Überschrift, Status-Untertitel und Live-Mitschrift
 */
export default function VoiceStage({
  state,
  level,
  bars,
  downloadProgress,
  headline,
  liveText,
  lastAssistant,
  finished,
  error,
  onWaveClick,
  onRetry,
}: {
  state: VoiceOrbState;
  /** Aktuelle Gesamtlautstärke 0–1 */
  level: number;
  /** 5 Frequenzbänder 0–1 */
  bars: number[];
  /** 0–100 während des einmaligen Parakeet-Downloads */
  downloadProgress: number;
  /** Hauptüberschrift in der Mitte */
  headline?: string;
  /** Live erkannter Text während des Sprechens */
  liveText?: string;
  /** Letzte Nachricht der KI als dezenter Kontext */
  lastAssistant?: string;
  finished: boolean;
  error?: string;
  onWaveClick?: () => void;
  onRetry?: () => void;
}) {
  const L = t();
  const isWaveActive =
    state === "listening" || state === "speaking" || state === "thinking" || state === "transcribing";
  const [phase, setPhase] = useState(0);

  useEffect(() => {
    if (!isWaveActive) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(50, now - last) / 1000;
      last = now;
      const speed = state === "listening" ? 4.4 : state === "speaking" ? 3.4 : 2.3;
      setPhase((p) => (p + dt * speed) % (Math.PI * 200));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isWaveActive, state]);

  const subtitle =
    state === "downloading"
      ? L.sttDownloading(downloadProgress)
      : state === "loading"
        ? L.sttLoading
        : state === "listening"
          ? L.voiceListening
          : state === "transcribing"
            ? L.voiceTranscribing
            : state === "thinking"
              ? L.voiceThinking
              : state === "speaking"
                ? L.voiceSpeaking
                : finished
                  ? L.voiceDoneHint
                  : L.voiceTapToSpeak;

  const wavePath = isWaveActive
    ? buildWavePath(
        phase,
        state === "thinking" || state === "transcribing" ? 0.32 : level,
        bars,
        true,
      )
    : "";

  const interactive = state === "idle" || state === "listening" || state === "speaking";

  return (
    <div className="conv-stage">
      <div className="conv-stage-main">
        <button
          type="button"
          className={`conv-wave-wrap ${isWaveActive ? "active" : "paused"} ${state}`}
          onClick={interactive ? onWaveClick : undefined}
          disabled={!interactive || !onWaveClick}
          aria-label={state === "listening" ? L.voiceTapToStop : L.voiceTapToSpeak}
        >
          {isWaveActive ? (
            <svg className="conv-wave-svg" viewBox="0 0 360 108" preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <linearGradient id="convWaveGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#5cc3ff" stopOpacity="0" />
                  <stop offset="16%" stopColor="#5cc3ff" stopOpacity="0.55" />
                  <stop offset="50%" stopColor="#86d6ff" stopOpacity="1" />
                  <stop offset="84%" stopColor="#5cc3ff" stopOpacity="0.55" />
                  <stop offset="100%" stopColor="#5cc3ff" stopOpacity="0" />
                </linearGradient>
                <filter id="convWaveGlow" x="-10%" y="-40%" width="120%" height="180%">
                  <feGaussianBlur stdDeviation="4" result="blur" />
                  <feMerge>
                    <feMergeNode in="blur" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>
              <path d={wavePath} className="conv-wave-glow" stroke="url(#convWaveGrad)" filter="url(#convWaveGlow)" />
              <path d={wavePath} className="conv-wave-line" stroke="url(#convWaveGrad)" />
            </svg>
          ) : (
            <div className="conv-wave-rest" aria-hidden="true">
              {DOTS.map((h, i) => (
                <span key={i} style={{ height: `${Math.round(h * 26)}px` }} />
              ))}
            </div>
          )}
        </button>

        {state === "downloading" && (
          <div className="conv-dl-bar" role="progressbar" aria-valuenow={Math.round(downloadProgress)} aria-valuemin={0} aria-valuemax={100}>
            <div style={{ width: `${Math.max(4, Math.min(100, downloadProgress))}%` }} />
          </div>
        )}

        <h1 className="conv-hero-title">{headline || L.convReadyTitle}</h1>
        <p className={`conv-hero-sub ${error ? "bad" : ""}`}>{error || subtitle}</p>

        {error && onRetry && (
          <button type="button" className="conv-retry-btn" onClick={onRetry}>
            {L.retry}
          </button>
        )}
      </div>

      <div className="conv-live-strip" aria-live="polite">
        {liveText ? (
          <p className="conv-live-text">
            <span className="conv-live-prefix">{L.convYouSay}</span>{" "}
            <span className="conv-live-quote">„{liveText}“</span>{" "}
            <span className="conv-live-badge">• {L.convLive}</span>
          </p>
        ) : lastAssistant && state !== "idle" ? (
          <p className="conv-live-context">{lastAssistant}</p>
        ) : null}
      </div>
    </div>
  );
}
