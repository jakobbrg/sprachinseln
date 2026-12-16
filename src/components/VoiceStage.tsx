import { useEffect, useId, useState } from "react";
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

function buildWavePath(phase: number, level: number, bars: number[], active: boolean): string {
  const width = 360;
  const mid = 36;
  const steps = 88;
  const b0 = bars[0] ?? 0;
  const b1 = bars[1] ?? 0;
  const b2 = bars[2] ?? 0;
  const b3 = bars[3] ?? 0;
  const b4 = bars[4] ?? 0;
  const energy = active ? Math.max(0.24, Math.min(1.15, level * 1.15 + (b1 + b2 + b3) * 0.28)) : 0.08;
  let d = "";
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const x = u * width;
    const env = Math.pow(Math.sin(Math.PI * u), 1.85);
    const w1 = Math.sin(u * Math.PI * 6.5 - phase) * (12 + b2 * 18);
    const w2 = Math.sin(u * Math.PI * 11.5 + phase * 1.45) * (6 + (b1 + b3) * 8);
    const w3 = Math.cos(u * Math.PI * 4.2 - phase * 0.7) * (4 + (b0 + b4) * 5);
    const y = mid + env * energy * (w1 + w2 + w3) * 0.72;
    d += i === 0 ? `M ${x.toFixed(1)} ${y.toFixed(1)}` : ` L ${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return d;
}

/**
 * Kompakte, ruhige Audio-Welle (ohne Erklärungstext):
 *  - Aktiv: leuchtend blaue Live-Welle
 *  - Pausiert: ruhige gepunktete Linie
 */
export default function VoiceStage({
  state,
  level,
  bars,
  downloadProgress,
  compact = false,
  error,
  onWaveClick,
  onRetry,
}: {
  state: VoiceOrbState;
  level: number;
  bars: number[];
  downloadProgress: number;
  compact?: boolean;
  error?: string;
  onWaveClick?: () => void;
  onRetry?: () => void;
}) {
  const L = t();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const gradId = `convWaveGrad-${uid}`;
  const glowId = `convWaveGlow-${uid}`;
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
      const speed = state === "listening" ? 4.4 : state === "speaking" ? 3.3 : 2.2;
      setPhase((p) => (p + dt * speed) % (Math.PI * 200));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isWaveActive, state]);

  const statusText =
    state === "downloading"
      ? L.sttDownloading(downloadProgress)
      : state === "loading"
        ? L.sttLoading
        : state === "listening"
          ? L.convMicActive
          : state === "speaking"
            ? L.voiceSpeaking
            : state === "thinking"
              ? L.voiceThinking
              : state === "transcribing"
                ? L.voiceTranscribing
                : L.convMicOff;

  const wavePath = isWaveActive
    ? buildWavePath(phase, state === "thinking" || state === "transcribing" ? 0.3 : level, bars, true)
    : "";

  const interactive = state === "idle" || state === "listening" || state === "speaking";

  return (
    <div className={`conv-wave-strip ${compact ? "compact" : ""} ${isWaveActive ? "active" : "paused"}`}>
      <button
        type="button"
        className={`conv-wave-wrap ${isWaveActive ? "active" : "paused"}`}
        onClick={interactive ? onWaveClick : undefined}
        disabled={!interactive || !onWaveClick}
        aria-label={state === "listening" ? L.voiceTapToStop : L.voiceTapToSpeak}
      >
        {isWaveActive ? (
          <svg className="conv-wave-svg" viewBox="0 0 360 72" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#5cc3ff" stopOpacity="0" />
                <stop offset="16%" stopColor="#5cc3ff" stopOpacity="0.55" />
                <stop offset="50%" stopColor="#86d6ff" stopOpacity="1" />
                <stop offset="84%" stopColor="#5cc3ff" stopOpacity="0.55" />
                <stop offset="100%" stopColor="#5cc3ff" stopOpacity="0" />
              </linearGradient>
              <filter id={glowId} x="-10%" y="-40%" width="120%" height="180%">
                <feGaussianBlur stdDeviation="3.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>
            <path d={wavePath} className="conv-wave-glow" stroke={`url(#${gradId})`} filter={`url(#${glowId})`} />
            <path d={wavePath} className="conv-wave-line" stroke={`url(#${gradId})`} />
          </svg>
        ) : (
          <div className="conv-wave-rest" aria-hidden="true">
            {DOTS.map((h, i) => (
              <span key={i} style={{ height: `${Math.round(h * 24)}px` }} />
            ))}
          </div>
        )}
      </button>

      {state === "downloading" && (
        <div className="conv-dl-bar" role="progressbar" aria-valuenow={Math.round(downloadProgress)} aria-valuemin={0} aria-valuemax={100}>
          <div style={{ width: `${Math.max(4, Math.min(100, downloadProgress))}%` }} />
        </div>
      )}

      <div className={`conv-wave-pill ${error ? "bad" : isWaveActive ? "live" : ""}`}>
        {error || statusText}
        {error && onRetry && (
          <button type="button" className="conv-inline-retry" onClick={onRetry}>
            {L.retry}
          </button>
        )}
      </div>
    </div>
  );
}
