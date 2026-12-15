import { t } from "../i18n";

export type VoiceOrbState =
  | "downloading"
  | "loading"
  | "idle"
  | "listening"
  | "transcribing"
  | "thinking"
  | "speaking";

const REST_HEIGHTS = [16, 26, 38, 26, 16];
const MAX_ADD_LISTEN = [44, 62, 74, 62, 44];
const MAX_ADD_SPEAK = [26, 38, 48, 38, 26];

/**
 * Minimalistische Sprechmodus-Bühne fürs Interview:
 * In der Mitte ein weißer Kreis mit schwarzer Audio-Visualisierung,
 * die sich live mit der eigenen Stimme und sanft mit der KI-Stimme bewegt.
 */
export default function VoiceStage({
  state,
  level,
  bars,
  downloadProgress,
  finished,
  error,
  onOrbClick,
  onRetry,
}: {
  state: VoiceOrbState;
  /** Aktuelle Gesamtlautstärke 0–1 */
  level: number;
  /** 5 Frequenzbänder 0–1 */
  bars: number[];
  /** 0–100 während des einmaligen Parakeet-Downloads */
  downloadProgress: number;
  finished: boolean;
  error?: string;
  onOrbClick: () => void;
  onRetry?: () => void;
}) {
  const L = t();
  const interactive = state === "idle" || state === "listening" || state === "speaking";
  const ringScale = state === "listening" ? 1 + level * 0.22 : state === "speaking" ? 1 + level * 0.13 : 1;
  const ringOpacity = state === "listening" ? 0.1 + level * 0.22 : state === "speaking" ? 0.06 + level * 0.14 : 0;

  const caption =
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

  const ariaLabel =
    state === "listening"
      ? L.voiceTapToStop
      : state === "speaking"
        ? L.voiceTapToInterrupt
        : L.voiceTapToSpeak;

  // Fortschrittsring rund um den weißen Kreis (Radius 98 auf 204×204 ViewBox)
  const r = 98;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - Math.max(0, Math.min(100, downloadProgress)) / 100);

  return (
    <div className="voice-stage">
      <div className="voice-orb-wrap">
        <div
          className="voice-halo"
          aria-hidden="true"
          style={{
            transform: `scale(${ringScale.toFixed(3)})`,
            opacity: ringOpacity.toFixed(3),
          }}
        />
        {state === "downloading" && (
          <svg className="voice-progress-ring" viewBox="0 0 204 204" aria-hidden="true">
            <circle className="track" cx="102" cy="102" r={r} />
            <circle
              className="fill"
              cx="102"
              cy="102"
              r={r}
              strokeDasharray={circ}
              strokeDashoffset={dashOffset}
            />
          </svg>
        )}
        <button
          type="button"
          className={`voice-orb ${state}`}
          onClick={interactive ? onOrbClick : undefined}
          disabled={!interactive}
          aria-label={ariaLabel}
          title={interactive ? ariaLabel : undefined}
        >
          <span className="voice-bars" aria-hidden="true">
            {REST_HEIGHTS.map((base, i) => {
              const v = bars[i] ?? 0;
              const h =
                state === "listening"
                  ? base + v * MAX_ADD_LISTEN[i]
                  : state === "speaking"
                    ? base * 0.85 + v * MAX_ADD_SPEAK[i]
                    : base;
              return (
                <i
                  key={i}
                  style={
                    state === "listening" || state === "speaking"
                      ? { height: `${Math.round(h)}px` }
                      : undefined
                  }
                />
              );
            })}
          </span>
        </button>
      </div>

      <p className={`voice-caption ${error ? "bad" : ""}`}>{error || caption}</p>
      {error && onRetry && (
        <button type="button" className="btn ghost small" onClick={onRetry}>
          {L.retry}
        </button>
      )}
    </div>
  );
}
