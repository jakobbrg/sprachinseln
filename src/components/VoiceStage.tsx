import { useEffect, useId, useRef, useState } from "react";
import { t } from "../i18n";

export type VoiceOrbState =
  | "downloading"
  | "loading"
  | "idle"
  | "listening"
  | "transcribing"
  | "thinking"
  | "speaking";

/**
 * Lebendige Nebel-/Rauch-Kugel (ersetzt im Sprechmodus das Eingabefeld):
 * - Im Inneren ziehen sichtbare, weiche Nebel- und Rauchschwaden langsam umher
 * - Beim Reden pulsiert der Kreis sanft und langsam mit der Stimme mit
 * - Antippen schaltet das Mikrofon stumm / wieder aktiv (ohne die KI zu stoppen)
 */
export default function VoiceStage({
  state,
  level,
  downloadProgress,
  error,
  onWaveClick,
  onRetry,
}: {
  state: VoiceOrbState;
  level: number;
  bars?: number[];
  downloadProgress: number;
  compact?: boolean;
  error?: string;
  onWaveClick?: () => void;
  onRetry?: () => void;
}) {
  const L = t();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const filterId = `mistFog-${uid}`;
  const clipId = `mistClip-${uid}`;
  const isActive =
    state === "listening" || state === "speaking" || state === "thinking" || state === "transcribing";
  const isMuted = state === "idle";

  const targetLevelRef = useRef(0);
  targetLevelRef.current =
    state === "listening" || state === "speaking"
      ? Math.min(1, level)
      : state === "thinking" || state === "transcribing"
        ? 0.25
        : 0;

  const [pulse, setPulse] = useState(0);

  // Langsames, organisches Nachführen der Sprachlautstärke (weiches Atmen statt Zappeln)
  useEffect(() => {
    let raf = 0;
    let smooth = 0;
    let t0 = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - t0) / 1000);
      t0 = now;
      const target = targetLevelRef.current;
      const rate = target > smooth ? 3.8 : 1.8;
      smooth += (target - smooth) * Math.min(1, dt * rate);
      setPulse(smooth);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const scale = 1 + pulse * 0.14;
  const haloScale = 1 + pulse * 0.28;
  const haloOpacity = isMuted ? 0.34 : 0.45 + pulse * 0.42;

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

  const interactive = state === "idle" || state === "listening" || state === "speaking" || state === "thinking";

  return (
    <div className={`conv-orb-zone ${isActive ? "active" : "muted"} ${state}`}>
      <button
        type="button"
        className={`mist-orb-btn ${isMuted ? "is-muted" : ""} ${state}`}
        onClick={interactive ? onWaveClick : undefined}
        disabled={!interactive || !onWaveClick}
        aria-label={statusText}
        title={statusText}
      >
        <span
          className="mist-halo"
          aria-hidden="true"
          style={{ transform: `scale(${haloScale.toFixed(3)})`, opacity: haloOpacity.toFixed(3) }}
        />
        <span
          className="mist-orb"
          aria-hidden="true"
          style={{ transform: `scale(${scale.toFixed(3)})` }}
        >
          {/* SVG-Nebeltextur + organische Rauchschwaden */}
          <svg className="mist-svg" viewBox="0 0 120 120" aria-hidden="true">
            <defs>
              <filter id={filterId} x="-30%" y="-30%" width="160%" height="160%">
                <feTurbulence type="fractalNoise" baseFrequency="0.028 0.042" numOctaves="3" seed="7" result="noise" />
                <feDisplacementMap in="SourceGraphic" in2="noise" scale="18" xChannelSelector="R" yChannelSelector="G" />
                <feGaussianBlur stdDeviation="2.6" />
              </filter>
              <clipPath id={clipId}>
                <circle cx="60" cy="60" r="58" />
              </clipPath>
            </defs>
            <g clipPath={`url(#${clipId})`} filter={`url(#${filterId})`}>
              <g className="mist-wisp w1">
                <path
                  d="M -10 74 C 16 42, 46 34, 72 52 C 94 67, 110 56, 132 34 L 132 104 L -10 104 Z"
                  fill="rgba(147, 197, 253, 0.52)"
                />
              </g>
              <g className="mist-wisp w2">
                <path
                  d="M -14 48 C 18 24, 52 72, 84 44 C 102 28, 118 46, 134 62 L 134 114 L -14 114 Z"
                  fill="rgba(226, 240, 255, 0.46)"
                />
              </g>
              <g className="mist-wisp w3">
                <ellipse cx="44" cy="44" rx="34" ry="18" fill="rgba(255, 255, 255, 0.44)" />
                <ellipse cx="82" cy="76" rx="30" ry="16" fill="rgba(96, 165, 250, 0.56)" />
              </g>
            </g>
          </svg>

          <span className="mist-layer m1" />
          <span className="mist-layer m2" />
          <span className="mist-core" style={{ opacity: (0.4 + pulse * 0.48).toFixed(2) }} />
          <span className="mist-sheen" />
        </span>
      </button>

      {state === "downloading" && (
        <div className="conv-dl-bar" role="progressbar" aria-valuenow={Math.round(downloadProgress)} aria-valuemin={0} aria-valuemax={100}>
          <div style={{ width: `${Math.max(4, Math.min(100, downloadProgress))}%` }} />
        </div>
      )}

      {error && (
        <div className="conv-wave-pill bad">
          {error}
          {onRetry && (
            <button type="button" className="conv-inline-retry" onClick={onRetry}>
              {L.retry}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
