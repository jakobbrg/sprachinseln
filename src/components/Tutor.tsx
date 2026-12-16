import { useEffect, useRef, useState } from "react";
import type { AppData, ChatMsg, Sheet } from "../types";
import { mapSheet, type Updater } from "../store";
import { completeStream } from "../llm";
import { tutorSystem } from "../prompts";
import Markdown from "./Markdown";
import { t } from "../i18n";
import { canTalk, speakText, stopSpeaking, unlockSpeechAudio } from "../speech";
import { hasNativeSpeechRecognition, startStreamVoice, type StreamVoiceSession } from "../liveSpeech";
import { ensureSttModel, getSttStatus, onSttStatus, supportsParakeet, type SttStatus } from "../stt";
import { langLabel } from "../languages";
import VoiceStage, { type VoiceOrbState } from "./VoiceStage";
import { ConversationDock, GearIcon, MenuLinesIcon, SendPlaneIcon } from "./ConversationDock";

const bubbleSize = () => (typeof window !== "undefined" && window.innerWidth <= 700 ? 54 : 64);
const ZERO_BARS = [0, 0, 0, 0, 0];

function pullCompleteSentences(buffer: string): { ready: string[]; rest: string } {
  const ready: string[] = [];
  let rest = buffer;
  const re = /^(.*?[.!?…]+(?:\s+|$))([\s\S]*)$/;
  for (;;) {
    const m = rest.match(re);
    if (!m) break;
    const piece = m[1].trim();
    if (piece.length >= 4) ready.push(piece);
    rest = m[2];
  }
  return { ready, rest };
}

/** Verschiebbare Sprechblase → Sprachlehrer mit WhatsApp-Live-Stream, 0-MB-Sprache & unsichtbarer Merge-Queue */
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
  const [streamingReply, setStreamingReply] = useState("");
  const [liveDraft, setLiveDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  busyRef.current = busy;
  const [error, setError] = useState("");
  const [audioMuted, setAudioMuted] = useState(false);
  const audioMutedRef = useRef(false);
  audioMutedRef.current = audioMuted;
  const [micActive, setMicActive] = useState(false);
  const micActiveRef = useRef(false);
  micActiveRef.current = micActive;
  const [speaking, setSpeaking] = useState(false);
  const speakingRef = useRef(false);
  speakingRef.current = speaking;
  const [micErr, setMicErr] = useState("");
  const [audioLevel, setAudioLevel] = useState(0);
  const [audioBars, setAudioBars] = useState<number[]>(ZERO_BARS);
  const [stt, setStt] = useState<SttStatus>({ state: "missing", progress: 0, downloadedBytes: 0, totalBytes: 0 });
  const sttRef = useRef(stt);
  sttRef.current = stt;

  const streamSessRef = useRef<StreamVoiceSession | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const turnTokenRef = useRef(0);
  const mountedRef = useRef(true);
  const mergePrefixRef = useRef("");
  const lastTurnStartedAtRef = useRef(0);
  const assistantSpokeCharCountRef = useRef(0);
  const ttsQueueRef = useRef<string[]>([]);
  const ttsRunningRef = useRef(false);

  const talk = canTalk(s);
  const needsParakeet = !hasNativeSpeechRecognition() && supportsParakeet(s.nativeCode);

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
      abortRef.current?.abort();
      streamSessRef.current?.stop();
      streamSessRef.current = null;
      ttsQueueRef.current = [];
      stopSpeaking();
    };
  }, [needsParakeet]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [sheet.tutor.length, streamingReply, liveDraft, busy, open, mode]);

  const stopTtsQueue = () => {
    ttsQueueRef.current = [];
    ttsRunningRef.current = false;
    stopSpeaking();
    setSpeaking(false);
  };

  const pumpTtsQueue = async (myToken: number) => {
    if (ttsRunningRef.current) return;
    ttsRunningRef.current = true;
    setSpeaking(true);
    try {
      while (ttsQueueRef.current.length && mountedRef.current && myToken === turnTokenRef.current && !audioMutedRef.current) {
        const sentence = ttsQueueRef.current.shift()!;
        assistantSpokeCharCountRef.current += sentence.length;
        try {
          await speakText(s, sentence, s.nativeCode, s.nativeLanguage, (lvl, bars) => {
            if (mountedRef.current && myToken === turnTokenRef.current && !micActiveRef.current) {
              setAudioLevel(lvl);
              setAudioBars(bars);
            }
          });
        } catch (e) {
          if (mountedRef.current && myToken === turnTokenRef.current) {
            setMicErr(String(e).replace(/^Error: /, ""));
          }
          break;
        }
      }
    } finally {
      ttsRunningRef.current = false;
      if (mountedRef.current && myToken === turnTokenRef.current) {
        setSpeaking(false);
        if (!micActiveRef.current) {
          setAudioLevel(0);
          setAudioBars(ZERO_BARS);
        }
      }
    }
  };

  const enqueueTts = (sentence: string, myToken: number) => {
    const plain = sentence.replace(/[*_`#]+/g, "").replace(/\s+/g, " ").trim();
    if (!plain || audioMutedRef.current || modeRef.current !== "voice") return;
    ttsQueueRef.current.push(plain);
    pumpTtsQueue(myToken);
  };

  const stopAllVoice = () => {
    turnTokenRef.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    streamSessRef.current?.stop();
    streamSessRef.current = null;
    stopTtsQueue();
    setMicActive(false);
    setLiveDraft("");
    setStreamingReply("");
    setBusy(false);
    setAudioLevel(0);
    setAudioBars(ZERO_BARS);
    mergePrefixRef.current = "";
  };

  const prepareFallbackModel = async (): Promise<boolean> => {
    if (!needsParakeet || sttRef.current.state === "unsupported") return true;
    try {
      const st = await ensureSttModel(true);
      if (mountedRef.current) setStt(st);
      if (st.state === "unsupported") return !!(s.openaiKey.trim() || s.geminiKey.trim());
      return true;
    } catch (e) {
      if (s.openaiKey.trim() || s.geminiKey.trim()) return true;
      setMicErr(String(e).replace(/^Error: /, ""));
      return false;
    }
  };

  const handleUserSpeechInterrupt = () => {
    const inFlight = busyRef.current || speakingRef.current;
    if (!inFlight) return;
    const justStarted = Date.now() - lastTurnStartedAtRef.current < 9000;
    const barelySpoken = assistantSpokeCharCountRef.current < 90;

    turnTokenRef.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    stopTtsQueue();
    setBusy(false);
    setStreamingReply("");

    if (justStarted || barelySpoken) {
      const cur = sheetRef.current.tutor;
      const trimmed =
        cur.length >= 2 && cur[cur.length - 1].role === "assistant" && cur[cur.length - 2].role === "user" && barelySpoken
          ? cur.slice(0, -1)
          : cur;
      const last = trimmed[trimmed.length - 1];
      if (last?.role === "user") {
        mergePrefixRef.current = last.content;
        update((d) => mapSheet(d, sheet.id, (sh) => ({ ...sh, tutor: trimmed.slice(0, -1) })));
        setLiveDraft(last.content);
      }
    }
  };

  const startMicLoop = async () => {
    if (streamSessRef.current) return;
    setMicErr("");
    setError("");
    const ok = await prepareFallbackModel();
    if (!ok || !mountedRef.current) return;
    try {
      const sess = await startStreamVoice({
        settings: s,
        lang: s.nativeCode,
        pauseMs: 2000,
        onSpeechStart: () => mountedRef.current && handleUserSpeechInterrupt(),
        onLiveText: (txt, isFinal) => {
          if (!mountedRef.current) return;
          if (!isFinal && (busyRef.current || speakingRef.current)) handleUserSpeechInterrupt();
          setLiveDraft([mergePrefixRef.current, txt].filter(Boolean).join(" ").trim());
        },
        onUtteranceDone: (txt) => {
          if (!mountedRef.current) return;
          const combined = [mergePrefixRef.current, txt].filter(Boolean).join(" ").trim();
          mergePrefixRef.current = "";
          setLiveDraft("");
          if (combined) send(combined);
        },
        onLevel: (lvl) => mountedRef.current && setAudioLevel(lvl),
        onSpectrum: (bars) => mountedRef.current && setAudioBars(bars),
      });
      if (!mountedRef.current) {
        sess.stop();
        return;
      }
      streamSessRef.current = sess;
      setMicActive(true);
    } catch (e) {
      if (mountedRef.current) {
        setMicActive(false);
        setMicErr(String(e).replace(/^Error: /, ""));
      }
    }
  };

  const pauseMicLoop = () => {
    // Schaltet NUR das Mikrofon aus – laufende Tutor-Antwort & Sprachausgabe laufen weiter
    const aiWorking = busyRef.current || speakingRef.current;
    const flushed = aiWorking ? "" : (streamSessRef.current?.flush() ?? "");
    streamSessRef.current?.stop();
    streamSessRef.current = null;
    setMicActive(false);
    if (!speakingRef.current) {
      setAudioLevel(0);
      setAudioBars(ZERO_BARS);
    }
    const combined = aiWorking ? "" : [mergePrefixRef.current, flushed].filter(Boolean).join(" ").trim();
    mergePrefixRef.current = "";
    setLiveDraft("");
    if (combined) send(combined);
  };

  const send = async (text: string) => {
    const content = text.trim();
    if (!content) return;
    const my = ++turnTokenRef.current;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    stopTtsQueue();
    lastTurnStartedAtRef.current = Date.now();
    assistantSpokeCharCountRef.current = 0;

    mergePrefixRef.current = "";
    setLiveDraft("");
    setInput("");
    setError("");
    setMicErr("");
    setStreamingReply("");

    const history: ChatMsg[] = [...sheetRef.current.tutor, { role: "user", content }];
    update((d) => mapSheet(d, sheet.id, (sh) => ({ ...sh, tutor: history })));
    setBusy(true);

    let sentenceBuf = "";
    try {
      const reply = await completeStream(
        s,
        tutorSystem(sheetRef.current, s.nativeLanguage, data.profile),
        history.slice(-20),
        (delta, full) => {
          if (!mountedRef.current || my !== turnTokenRef.current) return;
          setStreamingReply(full);
          sentenceBuf += delta;
          const { ready, rest } = pullCompleteSentences(sentenceBuf);
          sentenceBuf = rest;
          for (const sent of ready) enqueueTts(sent, my);
        },
        ctrl.signal,
      );
      if (!mountedRef.current || my !== turnTokenRef.current || ctrl.signal.aborted) return;
      if (sentenceBuf.trim()) enqueueTts(sentenceBuf.trim(), my);
      setStreamingReply("");
      update((d) => mapSheet(d, sheet.id, (sh) => ({ ...sh, tutor: [...sh.tutor, { role: "assistant", content: reply }] })));
      setBusy(false);
    } catch (e) {
      if (!mountedRef.current || my !== turnTokenRef.current || ctrl.signal.aborted) return;
      setStreamingReply("");
      setError(String(e).replace(/^Error: /, ""));
      setBusy(false);
    }
  };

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
    setMode(next);
    modeRef.current = next;
    setMicErr("");
    if (next === "voice") {
      startMicLoop();
    } else {
      pauseMicLoop();
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  };

  const closePanel = () => {
    stopAllVoice();
    setOpen(false);
  };

  const clearChat = () => {
    stopAllVoice();
    update((d) => mapSheet(d, sheet.id, (sh) => ({ ...sh, tutor: [] })));
    setError("");
    setMicErr("");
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
    else setOpen((o) => (o ? (stopAllVoice(), false) : true));
  };

  const orbState: VoiceOrbState =
    micActive
      ? "listening"
      : speaking
        ? "speaking"
        : busy
          ? "thinking"
          : needsParakeet && stt.state === "downloading"
            ? "downloading"
            : needsParakeet && stt.state === "loading"
              ? "loading"
              : "idle";

  const handleMicToggle = () => {
    unlockSpeechAudio();
    if (mode !== "voice") {
      switchMode("voice");
      return;
    }
    if (micActive) pauseMicLoop();
    else startMicLoop();
  };

  const handleSpeakerClick = () => {
    const nextMuted = !audioMuted;
    setAudioMuted(nextMuted);
    if (nextMuted) {
      stopTtsQueue();
    } else {
      const last = [...sheetRef.current.tutor].reverse().find((m) => m.role === "assistant")?.content;
      if (last) {
        unlockSpeechAudio();
        const my = turnTokenRef.current;
        const plain = last.replace(/[*_`#]+/g, "").replace(/\s+/g, " ").trim();
        ttsQueueRef.current.push(plain);
        pumpTtsQueue(my);
      }
    }
  };

  const L = t();
  const micDockLabel = micActive
    ? L.convMicActive
    : speaking
      ? L.voiceSpeaking
      : busy
        ? L.voiceThinking
        : L.convMuted;

  const panelW = Math.min(450, window.innerWidth - 32);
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

          {mode === "voice" && (
            <VoiceStage
              compact
              state={orbState}
              level={audioLevel}
              bars={audioBars}
              downloadProgress={stt.progress}
              error={micErr}
              onWaveClick={handleMicToggle}
              onRetry={() => startMicLoop()}
            />
          )}

          <div className="conv-chat-list" ref={listRef}>
            {sheet.tutor.length === 0 && !streamingReply && !liveDraft && (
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
                        onClick={() => {
                          unlockSpeechAudio();
                          stopTtsQueue();
                          const plain = m.content.replace(/[*_`#]+/g, "").replace(/\s+/g, " ").trim();
                          ttsQueueRef.current.push(plain);
                          pumpTtsQueue(turnTokenRef.current);
                        }}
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

            {streamingReply && (
              <div className="conv-bubble assistant streaming">
                <div className="conv-bubble-md">
                  <strong className="conv-speaker">{L.tutorPrefix} </strong>
                  <Markdown text={streamingReply} />
                  <span className="conv-cursor" aria-hidden="true" />
                </div>
              </div>
            )}

            {busy && !streamingReply && <div className="conv-bubble assistant typing">…</div>}

            {liveDraft && (
              <div className="conv-bubble user live">
                <span>{liveDraft}</span>
                <span className="conv-cursor" aria-hidden="true" />
              </div>
            )}

            {error && <div className="conv-error">{error}</div>}
          </div>

          {mode === "text" && (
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
            </div>
          )}

          <ConversationDock
            settings={s}
            mode={mode}
            canVoice={talk}
            micActive={micActive}
            micBusy={busy && !micActive}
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
