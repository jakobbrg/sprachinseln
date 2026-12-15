import { useEffect, useRef, useState } from "react";
import type { AppData, ChatMsg, Sheet } from "../types";
import { mapSheet, type Updater } from "../store";
import { complete } from "../llm";
import { tutorSystem } from "../prompts";
import Markdown from "./Markdown";
import { t } from "../i18n";
import { canTalk, speakText, stopSpeaking, unlockSpeechAudio } from "../speech";
import { startLive, type LiveSession } from "../live";
import { ensureSttModel, getSttStatus, onSttStatus, supportsParakeet, type SttStatus } from "../stt";
import { langLabel } from "../languages";
import VoiceStage, { type VoiceOrbState } from "./VoiceStage";
import { ConversationDock, GearIcon, MenuLinesIcon, MicIcon, SendPlaneIcon } from "./ConversationDock";

const bubbleSize = () => (typeof window !== "undefined" && window.innerWidth <= 700 ? 54 : 64);
const ZERO_BARS = [0, 0, 0, 0, 0];

/** Verschiebbare Sprechblase → Sprachlehrer mit Unterhaltung (Sprache) & Text-Chat */
export default function Tutor({
  data,
  sheet,
  update,
  question,
  onQuestionTaken,
  onOpenSettings,
}: {
  data: AppData;
  sheet: Sheet;
  update: Updater;
  question: string | null;
  onQuestionTaken: () => void;
  onOpenSettings?: () => void;
}) {
  const s = data.settings;
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"text" | "voice">("text");
  const modeRef = useRef<"text" | "voice">("text");
  modeRef.current = mode;
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  busyRef.current = busy;
  const [error, setError] = useState("");
  const [audioMuted, setAudioMuted] = useState(false);
  const audioMutedRef = useRef(false);
  audioMutedRef.current = audioMuted;
  const [mic, setMic] = useState<{ msg: string; bad?: boolean }>({ msg: "" });
  const [voiceActivity, setVoiceActivity] = useState<"idle" | "listening" | "transcribing" | "speaking">("idle");
  const [audioLevel, setAudioLevel] = useState(0);
  const [audioBars, setAudioBars] = useState<number[]>(ZERO_BARS);
  const [liveText, setLiveText] = useState("");
  const [stt, setStt] = useState<SttStatus>({ state: "missing", progress: 0, downloadedBytes: 0, totalBytes: 0 });
  const sttRef = useRef(stt);
  sttRef.current = stt;

  const liveRef = useRef<LiveSession | null>(null);
  const turnTokenRef = useRef(0);
  const mountedRef = useRef(true);
  const talk = canTalk(s);
  const needsParakeet = supportsParakeet(s.nativeCode);

  const [size, setSize] = useState(bubbleSize);
  const [pos, setPos] = useState(() => {
    const b = bubbleSize();
    return s.bubblePos ?? { x: window.innerWidth - b - 20, y: window.innerHeight - b - 24 };
  });
  const drag = useRef<{ dx: number; dy: number; moved: boolean } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const sheetRef = useRef(sheet);
  sheetRef.current = sheet;

  // Im Fenster halten
  const clamp = (p: { x: number; y: number }, b = size) => ({
    x: Math.min(Math.max(8, p.x), window.innerWidth - b - 8),
    y: Math.min(Math.max(8, p.y), window.innerHeight - b - 16),
  });
  useEffect(() => {
    const onResize = () => {
      const b = bubbleSize();
      setSize(b);
      setPos((p) => clamp(p, b));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    let unlisten: (() => void) | null = null;
    if (needsParakeet) {
      getSttStatus().then((st) => mountedRef.current && setStt(st)).catch(() => {});
      onSttStatus((st) => mountedRef.current && setStt(st)).then((fn) => {
        if (mountedRef.current) unlisten = fn;
        else fn();
      });
    }
    return () => {
      mountedRef.current = false;
      turnTokenRef.current++;
      unlisten?.();
      liveRef.current?.cancel();
      liveRef.current = null;
      stopSpeaking();
    };
  }, [needsParakeet]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [sheet.tutor.length, busy, open, mode]);

  const stopVoiceSession = () => {
    turnTokenRef.current++;
    liveRef.current?.cancel();
    liveRef.current = null;
    stopSpeaking();
    setVoiceActivity("idle");
    setAudioLevel(0);
    setAudioBars(ZERO_BARS);
    setLiveText("");
  };

  const prepareModel = async (): Promise<boolean> => {
    if (!needsParakeet || sttRef.current.state === "unsupported") return true;
    try {
      const st = await ensureSttModel(true);
      if (mountedRef.current) setStt(st);
      if (st.state === "unsupported") return !!(s.openaiKey.trim() || s.geminiKey.trim());
      return true;
    } catch (e) {
      if (s.openaiKey.trim() || s.geminiKey.trim()) return true;
      setMic({ msg: String(e).replace(/^Error: /, ""), bad: true });
      return false;
    }
  };

  const readAloud = async (text: string, onAudio?: (lvl: number, bars: number[]) => void) => {
    try {
      // Markdown-Sternchen fürs saubere Vorlesen entfernen
      const plain = text.replace(/[*_`#]+/g, "").replace(/\s+/g, " ").trim();
      await speakText(s, plain, s.nativeCode, s.nativeLanguage, onAudio);
    } catch (e) {
      setMic({ msg: String(e).replace(/^Error: /, ""), bad: true });
    }
  };

  const finishListening = async () => {
    const sess = liveRef.current;
    liveRef.current = null;
    if (!sess) return;
    const my = turnTokenRef.current;
    setVoiceActivity("transcribing");
    setAudioLevel(0);
    setAudioBars(ZERO_BARS);
    try {
      const text = (await sess.stop()).trim();
      if (!mountedRef.current || my !== turnTokenRef.current) return;
      if (!text) {
        setVoiceActivity("idle");
        setLiveText("");
        setMic({ msg: t().micEmpty, bad: true });
        return;
      }
      setLiveText(text);
      setMic({ msg: "" });
      setVoiceActivity("idle");
      send(text);
    } catch (e) {
      if (!mountedRef.current || my !== turnTokenRef.current) return;
      setVoiceActivity("idle");
      setLiveText("");
      setMic({ msg: String(e).replace(/^Error: /, ""), bad: true });
    }
  };

  const startListening = async () => {
    if (modeRef.current !== "voice" || busyRef.current) return;
    stopSpeaking();
    liveRef.current?.cancel();
    liveRef.current = null;
    const my = ++turnTokenRef.current;
    setMic({ msg: "" });
    setError("");
    setLiveText("");

    const ok = await prepareModel();
    if (!ok || !mountedRef.current || my !== turnTokenRef.current || modeRef.current !== "voice") return;

    setVoiceActivity("listening");
    try {
      const sess = await startLive({
        settings: s,
        lang: s.nativeCode,
        onText: (txt) => {
          if (mountedRef.current && my === turnTokenRef.current) setLiveText(txt);
        },
        onLevel: (lvl) => {
          if (mountedRef.current && my === turnTokenRef.current) setAudioLevel(lvl);
        },
        onSpectrum: (bars) => {
          if (mountedRef.current && my === turnTokenRef.current) setAudioBars(bars);
        },
        onPause: () => {
          if (mountedRef.current && my === turnTokenRef.current) finishListening();
        },
      });
      if (!mountedRef.current || my !== turnTokenRef.current || modeRef.current !== "voice") {
        sess.cancel();
        return;
      }
      liveRef.current = sess;
    } catch (e) {
      if (!mountedRef.current || my !== turnTokenRef.current) return;
      setVoiceActivity("idle");
      setMic({ msg: String(e).replace(/^Error: /, ""), bad: true });
    }
  };

  const send = async (text: string) => {
    const content = text.trim();
    if (!content || busyRef.current) return;
    const my = ++turnTokenRef.current;
    stopSpeaking();
    setInput("");
    setError("");
    setMic({ msg: "" });
    const history: ChatMsg[] = [...sheetRef.current.tutor, { role: "user", content }];
    update((d) => mapSheet(d, sheet.id, (sh) => ({ ...sh, tutor: history })));
    setBusy(true);
    try {
      const reply = await complete(s, tutorSystem(sheetRef.current, s.nativeLanguage, data.profile), history.slice(-20));
      if (!mountedRef.current || my !== turnTokenRef.current) return;
      update((d) => mapSheet(d, sheet.id, (sh) => ({ ...sh, tutor: [...sh.tutor, { role: "assistant", content: reply }] })));
      setBusy(false);
      setLiveText("");
      if (modeRef.current === "voice") {
        if (!audioMutedRef.current) {
          setVoiceActivity("speaking");
          await readAloud(reply, (lvl, bars) => {
            if (mountedRef.current && my === turnTokenRef.current) {
              setAudioLevel(lvl);
              setAudioBars(bars);
            }
          });
          if (!mountedRef.current || my !== turnTokenRef.current) return;
          setVoiceActivity("idle");
          setAudioLevel(0);
          setAudioBars(ZERO_BARS);
        }
        if (modeRef.current === "voice") {
          startListening();
        }
      }
    } catch (e) {
      if (!mountedRef.current || my !== turnTokenRef.current) return;
      setError(String(e).replace(/^Error: /, ""));
      setBusy(false);
      setVoiceActivity("idle");
    }
  };

  // Frage aus einer Tabellenzeile übernehmen
  useEffect(() => {
    if (question) {
      setOpen(true);
      setMode("text");
      modeRef.current = "text";
      send(question);
      onQuestionTaken();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question]);

  const switchMode = (next: "text" | "voice") => {
    if (next === "voice" && !talk) return;
    if (next === "voice") unlockSpeechAudio();
    stopVoiceSession();
    setMode(next);
    modeRef.current = next;
    setMic({ msg: "" });
    if (next === "voice" && !busyRef.current) {
      startListening();
    }
  };

  const closePanel = () => {
    stopVoiceSession();
    setOpen(false);
  };

  const clearChat = () => {
    stopVoiceSession();
    update((d) => mapSheet(d, sheet.id, (sh) => ({ ...sh, tutor: [] })));
    setError("");
    setMic({ msg: "" });
  };

  const onPointerDown = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y, moved: false };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const next = clamp({ x: e.clientX - d.dx, y: e.clientY - d.dy });
    if (Math.abs(next.x - pos.x) + Math.abs(next.y - pos.y) > 3) d.moved = true;
    if (d.moved) setPos(next);
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.moved) update((x) => ({ ...x, settings: { ...x.settings, bubblePos: pos } }));
    else setOpen((o) => (o ? (stopVoiceSession(), false) : true));
  };

  const orbState: VoiceOrbState =
    voiceActivity === "speaking" || voiceActivity === "listening" || voiceActivity === "transcribing"
      ? voiceActivity
      : busy
        ? "thinking"
        : needsParakeet && stt.state === "downloading"
          ? "downloading"
          : needsParakeet && stt.state === "loading"
            ? "loading"
            : "idle";

  const isMicActive = orbState === "listening";
  const isMicBusy =
    orbState === "transcribing" || orbState === "thinking" || orbState === "downloading" || orbState === "loading";
  const lastAssistantMsg = [...sheet.tutor].reverse().find((m) => m.role === "assistant")?.content;
  const L = t();

  const handleMicToggle = () => {
    unlockSpeechAudio();
    if (orbState === "listening") {
      if (liveText.trim()) finishListening();
      else stopVoiceSession();
    } else if (orbState === "speaking" || orbState === "idle") {
      startListening();
    }
  };

  const handleSpeakerClick = () => {
    if (mode === "voice") {
      const nextMuted = !audioMuted;
      setAudioMuted(nextMuted);
      if (nextMuted) stopSpeaking();
      else if (lastAssistantMsg && orbState === "idle") {
        unlockSpeechAudio();
        readAloud(lastAssistantMsg);
      }
    } else if (lastAssistantMsg) {
      unlockSpeechAudio();
      readAloud(lastAssistantMsg);
    }
  };

  const micDockLabel =
    orbState === "listening"
      ? L.convMicActive
      : orbState === "speaking"
        ? L.voiceSpeaking
        : orbState === "transcribing"
          ? L.voiceTranscribing
          : orbState === "thinking"
            ? L.voiceThinking
            : L.convMuted;

  // Panel je nach Position der Blase links/rechts bzw. oben/unten öffnen (auf Mobil Vollbild über CSS)
  const panelW = Math.min(440, window.innerWidth - 32);
  const panelH = Math.min(680, window.innerHeight - 96);
  const left = pos.x + size / 2 > window.innerWidth / 2 ? pos.x + size - panelW : pos.x;
  const top = pos.y > window.innerHeight / 2 ? pos.y - panelH - 12 : pos.y + size + 12;
  const langName = langLabel(sheet.langCode, sheet.language);

  return (
    <>
      {open && (
        <section
          className={`tutor-panel conv-shell tutor-conv ${mode === "voice" ? "mode-voice" : "mode-text"}`}
          style={{
            width: panelW,
            height: panelH,
            left: Math.min(Math.max(16, left), window.innerWidth - panelW - 16),
            top: Math.min(Math.max(16, top), window.innerHeight - panelH - 16),
          }}
        >
          <header className="conv-head">
            <button
              type="button"
              className="conv-head-btn"
              onClick={() => talk && switchMode(mode === "voice" ? "text" : "voice")}
              disabled={!talk}
              title={mode === "voice" ? L.textSwitch : L.voiceSwitch}
              aria-label={mode === "voice" ? L.textSwitch : L.voiceSwitch}
            >
              <MenuLinesIcon />
            </button>
            <div className="conv-head-title">
              <span>{mode === "voice" ? L.convTitleVoice : L.convTitleText}</span>
            </div>
            <button
              type="button"
              className="conv-head-btn"
              onClick={onOpenSettings}
              disabled={!onOpenSettings}
              title={L.settings}
              aria-label={L.settings}
            >
              <GearIcon />
            </button>
          </header>

          {mode === "voice" && orbState === "idle" && (
            <div className="conv-status-bar">
              <MicIcon off size={14} />
              <span>{L.convMicOff}</span>
            </div>
          )}

          {mode === "voice" ? (
            <VoiceStage
              state={orbState}
              level={audioLevel}
              bars={audioBars}
              downloadProgress={stt.progress}
              headline={L.convReadyTitle}
              liveText={liveText}
              lastAssistant={lastAssistantMsg}
              finished={false}
              error={error || (mic.bad ? mic.msg : "")}
              onWaveClick={handleMicToggle}
              onRetry={() => startListening()}
            />
          ) : (
            <>
              <div className="conv-chat-list" ref={listRef}>
                {sheet.tutor.length === 0 && (
                  <div className="conv-empty">
                    <p>{L.askMe(langName)}</p>
                    {[L.tutorQ1, L.tutorQ2, L.tutorQ3(langName)].map((q) => (
                      <button key={q} type="button" className="conv-chip" onClick={() => send(q)}>
                        {q}
                      </button>
                    ))}
                  </div>
                )}
                {sheet.tutor.map((m, i) => (
                  <div key={i} className={`conv-bubble ${m.role}`}>
                    {m.role === "assistant" ? (
                      <div className="conv-bubble-md">
                        <strong className="conv-speaker">{L.tutorPrefix} </strong>
                        <Markdown text={m.content} />
                        {talk && (
                          <button
                            type="button"
                            className="conv-replay"
                            onClick={() => (unlockSpeechAudio(), readAloud(m.content))}
                            title={L.replay}
                            aria-label={L.replay}
                          >
                            ▶
                          </button>
                        )}
                      </div>
                    ) : (
                      m.content
                    )}
                  </div>
                ))}
                {busy && <div className="conv-bubble assistant typing">…</div>}
                {error && <div className="conv-error">{error}</div>}
              </div>

              <div className="conv-input-wrap">
                <div className="conv-input-pill">
                  <button
                    type="button"
                    className="conv-input-plus"
                    onClick={clearChat}
                    title={L.convNewTopic}
                    aria-label={L.convNewTopic}
                  >
                    +
                  </button>
                  <textarea
                    ref={inputRef}
                    rows={1}
                    value={input}
                    placeholder={L.convInputPh}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        send(input);
                      }
                    }}
                    disabled={busy}
                  />
                  <button
                    type="button"
                    className="conv-send-btn"
                    onClick={() => send(input)}
                    disabled={busy || !input.trim()}
                    aria-label={L.send}
                    title={L.send}
                  >
                    <SendPlaneIcon />
                  </button>
                </div>
                {mic.msg && <div className={`conv-mic-note ${mic.bad ? "bad" : ""}`}>{mic.msg}</div>}
              </div>
            </>
          )}

          <ConversationDock
            settings={s}
            mode={mode}
            canVoice={talk}
            micActive={isMicActive}
            micBusy={isMicBusy}
            micLabel={micDockLabel}
            audioMuted={audioMuted}
            plusTitle={L.convNewTopic}
            onPlus={clearChat}
            onOpenSettings={onOpenSettings}
            onMicClick={handleMicToggle}
            onModeChange={switchMode}
            onSpeakerClick={handleSpeakerClick}
            onClose={closePanel}
          />
        </section>
      )}
      <button
        className={`tutor-bubble ${open ? "open" : ""}`}
        style={{ left: pos.x, top: pos.y, width: size, height: size }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        title={L.tutorBubble}
        aria-label={L.tutorOpen}
      >
        <svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true">
          <path d="M8 10h32a4 4 0 0 1 4 4v16a4 4 0 0 1-4 4H22l-9 8v-8H8a4 4 0 0 1-4-4V14a4 4 0 0 1 4-4z" fill="currentColor" />
          <circle cx="16" cy="22" r="2.6" fill="var(--bubble-dots)" />
          <circle cx="24" cy="22" r="2.6" fill="var(--bubble-dots)" />
          <circle cx="32" cy="22" r="2.6" fill="var(--bubble-dots)" />
        </svg>
      </button>
    </>
  );
}
