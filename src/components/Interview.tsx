import { useEffect, useRef, useState } from "react";
import type { AppData, ChatMsg, Section, Sentence, Sheet } from "../types";
import { mapSheet, uid, allSentences, type Updater } from "../store";
import { complete, completeStream, extractJson } from "../llm";
import {
  DONE_MARK,
  batchThemes,
  followupOpener,
  interviewerSystem,
  profilePrompt,
  profileSystem,
  sentencesPrompt,
  sentencesSystem,
} from "../prompts";
import { LANGUAGES, LEVELS, langByCode, langLabel, levelLabel } from "../languages";
import { t, getUiLang } from "../i18n";
import { computeProgress, stageFromLevel, stagesForBatches } from "../progress";
import { canTalk, speakText, stopSpeaking, unlockSpeechAudio } from "../speech";
import { hasNativeSpeechRecognition, startStreamVoice, type StreamVoiceSession } from "../liveSpeech";
import { ensureSttModel, getSttStatus, onSttStatus, supportsParakeet, type SttStatus } from "../stt";
import VoiceStage, { type VoiceOrbState } from "./VoiceStage";
import { ConversationDock, GearIcon, MenuLinesIcon, SendPlaneIcon } from "./ConversationDock";

export type InterviewMode = { kind: "language" } | { kind: "section"; sheetId: string };

const KICKOFF: ChatMsg = {
  role: "user",
  content: "(Start: Sag kurz Hallo und stell sofort deine erste Frage. Keine Erklärung der App.)",
};
const BATCH = 50;
const ZERO_BARS = [0, 0, 0, 0, 0];

/** Schneidet fertige Sätze aus einem laufenden Text-Stream heraus, damit TTS sofort lossprechen kann */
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

export default function Interview({
  data,
  mode,
  update,
  onClose,
  onDone,
  onOpenSettings,
}: {
  data: AppData;
  mode: InterviewMode;
  update: Updater;
  onClose: () => void;
  onDone: (sheetId: string) => void;
  onOpenSettings?: () => void;
}) {
  const s = data.settings;
  const existing = mode.kind === "section" ? data.sheets.find((x) => x.id === mode.sheetId) : undefined;
  const [phase, setPhase] = useState<"setup" | "chat" | "generating">("setup");
  const [langCode, setLangCode] = useState(existing?.langCode ?? "");
  const [level, setLevel] = useState(existing?.level ?? LEVELS[0]);
  const [count, setCount] = useState(200);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const messagesRef = useRef<ChatMsg[]>([]);
  messagesRef.current = messages;
  const [streamingReply, setStreamingReply] = useState("");
  const [liveDraft, setLiveDraft] = useState("");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  busyRef.current = busy;
  const [finished, setFinished] = useState(false);
  const finishedRef = useRef(false);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState({ done: 0, total: 0, label: "" });
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const lang = langByCode(langCode);
  const language = existing?.language ?? lang?.name ?? "";
  const taken = new Set(data.sheets.map((x) => x.langCode));

  const system = () =>
    interviewerSystem({
      native: s.nativeLanguage,
      language,
      level,
      count,
      profile: data.profile,
      existingSections: existing?.sections.map((x) => ({ title: x.title, focus: x.focus })),
    });

  // ---- Sprechen, 0-MB Live-Spracherkennung & unsichtbare Barge-In-Merge-Queue
  const talk = canTalk(s);
  const [voice, setVoice] = useState(s.voiceInterview && talk);
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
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
  // Unsichtbare Merge-Queue: merkt sich die zuletzt gesendete User-Nachricht, falls der Nutzer
  // während KI-Denk-/Sprechbeginn weiterredet, damit beide Teile als EIN Satz verarbeitet werden
  const mergePrefixRef = useRef("");
  const lastTurnStartedAtRef = useRef(0);
  const assistantSpokeCharCountRef = useRef(0);
  const needsParakeet = !hasNativeSpeechRecognition() && supportsParakeet(s.nativeCode);

  // Satz-für-Satz TTS-Warteschlange (startet sofort beim ersten fertigen Satz im Stream)
  const ttsQueueRef = useRef<string[]>([]);
  const ttsRunningRef = useRef(false);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages, streamingReply, liveDraft, busy]);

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
    const clean = sentence.replace(DONE_MARK, "").trim();
    if (!clean || audioMutedRef.current || !voiceRef.current) return;
    ttsQueueRef.current.push(clean);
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

  /**
   * Unsichtbares Barge-In:
   * Wenn der Nutzer weiterspricht, während die KI noch denkt oder erst kurz begonnen hat zu antworten,
   * stoppt die KI sofort, nimmt die halbe Antwort zurück und hängt den neuen Satzteil an die
   * vorherige Nutzer-Nachricht an – alles als EIN zusammenhängender Gedanke.
   */
  const handleUserSpeechInterrupt = () => {
    const inFlight = busyRef.current || speakingRef.current;
    if (!inFlight) return;

    const justStarted = Date.now() - lastTurnStartedAtRef.current < 9000;
    const barelySpoken = assistantSpokeCharCountRef.current < 90;

    // KI & Audio sofort stoppen
    turnTokenRef.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    stopTtsQueue();
    setBusy(false);
    setStreamingReply("");

    // Wenn der Nutzer nach kurzer Denkpause einfach weiterredet → vorherige User-Nachricht wieder öffnen & mergen
    if (justStarted || barelySpoken) {
      const cur = messagesRef.current;
      // Falls die letzte Nachricht eine gerade abgeschlossene, aber unterbrochene Assistant-Antwort war, zurücknehmen
      const trimmed =
        cur.length >= 2 && cur[cur.length - 1].role === "assistant" && cur[cur.length - 2].role === "user" && barelySpoken
          ? cur.slice(0, -1)
          : cur;
      const last = trimmed[trimmed.length - 1];
      if (last?.role === "user") {
        mergePrefixRef.current = last.content;
        setMessages(trimmed.slice(0, -1));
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
        onSpeechStart: () => {
          if (!mountedRef.current) return;
          handleUserSpeechInterrupt();
        },
        onLiveText: (txt, isFinal) => {
          if (!mountedRef.current) return;
          if (!isFinal && (busyRef.current || speakingRef.current)) {
            handleUserSpeechInterrupt();
          }
          const combined = [mergePrefixRef.current, txt].filter(Boolean).join(" ").trim();
          setLiveDraft(combined);
        },
        onUtteranceDone: (txt) => {
          if (!mountedRef.current) return;
          const combined = [mergePrefixRef.current, txt].filter(Boolean).join(" ").trim();
          mergePrefixRef.current = "";
          setLiveDraft("");
          if (combined) sendMessage(combined);
        },
        onLevel: (lvl) => {
          if (mountedRef.current) setAudioLevel(lvl);
        },
        onSpectrum: (bars) => {
          if (mountedRef.current) setAudioBars(bars);
        },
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
    // Schaltet NUR das Mikrofon aus – laufende KI-Antwort & Sprachausgabe arbeiten einfach weiter!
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
    if (combined) sendMessage(combined);
  };

  const ask = async (history: ChatMsg[]) => {
    const my = ++turnTokenRef.current;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    stopTtsQueue();
    lastTurnStartedAtRef.current = Date.now();
    assistantSpokeCharCountRef.current = 0;

    setBusy(true);
    setError("");
    setMicErr("");
    setStreamingReply("");

    let sentenceBuf = "";
    try {
      const promptHistory = existing ? history : [KICKOFF, ...history];
      let reply = await completeStream(
        s,
        system(),
        promptHistory,
        (delta, full) => {
          if (!mountedRef.current || my !== turnTokenRef.current) return;
          setStreamingReply(full.replace(DONE_MARK, "").trimStart());
          sentenceBuf += delta;
          const { ready, rest } = pullCompleteSentences(sentenceBuf);
          sentenceBuf = rest;
          for (const sent of ready) enqueueTts(sent, my);
        },
        ctrl.signal,
      );
      if (!mountedRef.current || my !== turnTokenRef.current || ctrl.signal.aborted) return;

      if (reply.includes(DONE_MARK)) {
        reply = reply.replace(DONE_MARK, "").trim();
        setFinished(true);
        finishedRef.current = true;
      }
      // Restlichen Text (falls letzter Satz ohne Punkt endete) noch vorlesen
      const leftover = sentenceBuf.replace(DONE_MARK, "").trim();
      if (leftover) enqueueTts(leftover, my);

      setStreamingReply("");
      setMessages([...history, { role: "assistant", content: reply }]);
      setBusy(false);
    } catch (e) {
      if (!mountedRef.current || my !== turnTokenRef.current || ctrl.signal.aborted) return;
      setStreamingReply("");
      setError(String(e).replace(/^Error: /, ""));
      setBusy(false);
    }
  };

  const sendMessage = (spoken?: string) => {
    const text = (spoken ?? input).trim();
    if (!text) return;
    // Falls noch ein älterer Stream lief, abbrechen
    abortRef.current?.abort();
    stopTtsQueue();
    mergePrefixRef.current = "";
    setLiveDraft("");
    const next = [...messagesRef.current, { role: "user" as const, content: text }];
    setMessages(next);
    setInput("");
    ask(next);
  };

  const start = () => {
    unlockSpeechAudio();
    setPhase("chat");
    if (voiceRef.current && needsParakeet) {
      ensureSttModel(true).catch(() => {});
    }
    if (existing) {
      // Folge-Abschnitt: sofortige, natürliche Frage ohne Wartezeit!
      const opener = followupOpener(langLabel(existing.langCode, existing.language), s.nativeCode);
      const initial: ChatMsg[] = [{ role: "assistant", content: opener }];
      setMessages(initial);
      const my = ++turnTokenRef.current;
      if (voiceRef.current) {
        enqueueTts(opener, my);
        startMicLoop();
      }
    } else {
      ask([]);
      if (voiceRef.current) {
        startMicLoop();
      }
    }
  };

  const toggleVoice = (on: boolean) => {
    if (on) unlockSpeechAudio();
    setVoice(on);
    voiceRef.current = on;
    setMicErr("");
    update((d) => ({ ...d, settings: { ...d.settings, voiceInterview: on } }));
    if (on) {
      startMicLoop();
    } else {
      pauseMicLoop();
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  };

  const handleMicClick = () => {
    unlockSpeechAudio();
    if (!voice) {
      toggleVoice(true);
      return;
    }
    if (micActive) {
      pauseMicLoop();
    } else {
      startMicLoop();
    }
  };

  const handleSpeakerClick = () => {
    const nextMuted = !audioMuted;
    setAudioMuted(nextMuted);
    if (nextMuted) {
      stopTtsQueue();
    } else {
      const last = [...messagesRef.current].reverse().find((m) => m.role === "assistant")?.content;
      if (last) {
        unlockSpeechAudio();
        const my = turnTokenRef.current;
        enqueueTts(last, my);
      }
    }
  };

  const answers = messages.filter((m) => m.role === "user").length;
  // Bereits ab 1 echten Antwort darf man Sätze erstellen (kein Zwang zu 3+ Runden!)
  const canCreate = !busy && answers >= 1;

  const generate = async () => {
    stopAllVoice();
    setPhase("generating");
    setError("");
    const parts = Math.ceil(count / BATCH);
    setProgress({ done: 0, total: parts + 1, label: t().summarizing });
    try {
      const transcript = messagesRef.current
        .map((m) => `${m.role === "user" ? "Lernende Person" : "Interviewer"}: ${m.content}`)
        .join("\n");
      const sectionNo = (existing?.sections.length ?? 0) + 1;
      const prof = extractJson<{ profile: string; focus: string; title: string }>(
        await complete(s, profileSystem(s.nativeLanguage), [
          { role: "user", content: profilePrompt(data.profile, transcript, language, sectionNo) },
        ]),
      );
      let done = 1;
      setProgress({ done, total: parts + 1, label: t().writing(0, parts) });

      const avoid = existing ? allSentences(existing).map((x) => x.target) : [];
      const themes = batchThemes(language, !existing, parts);
      const baseStage = existing?.baseStage ?? stageFromLevel(level);
      const startStage = existing ? computeProgress(existing).current : baseStage;
      const stages = stagesForBatches(startStage, parts, avoid.length);
      const runBatch = async (i: number): Promise<Sentence[]> => {
        const size = Math.min(BATCH, count - i * BATCH);
        const prompt = sentencesPrompt({
          language,
          native: s.nativeLanguage,
          level,
          profile: prof.profile,
          focus: prof.focus,
          theme: themes[i],
          stage: stages[i],
          existingCount: avoid.length,
          count: size,
          avoid,
          nonLatin: !!(lang ?? langByCode(existing?.langCode ?? ""))?.nonLatin,
        });
        let lastErr: unknown;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const raw = extractJson<{ t: string; n: string; r?: string }[]>(
              await complete(s, sentencesSystem(language, s.nativeLanguage), [{ role: "user", content: prompt }]),
            );
            const out = raw
              .filter((x) => x && typeof x.t === "string" && typeof x.n === "string" && x.t.trim())
              .map((x) => ({
                id: uid(),
                target: x.t.trim(),
                native: x.n.trim(),
                romanized: x.r?.trim() || undefined,
                rating: 0 as const,
                stage: stages[i],
              }));
            done++;
            setProgress({ done, total: parts + 1, label: t().writing(done - 1, parts) });
            return out;
          } catch (e) {
            lastErr = e;
          }
        }
        throw lastErr;
      };
      const batches = await Promise.all(Array.from({ length: parts }, (_, i) => runBatch(i)));

      const seen = new Set(avoid.map(norm));
      const sentences: Sentence[] = [];
      const addUnique = (list: Sentence[]) => {
        for (const x of list) {
          if (sentences.length >= count) break;
          const k = norm(x.target);
          if (!k || seen.has(k)) continue;
          seen.add(k);
          sentences.push(x);
        }
      };
      addUnique(batches.flat());

      // Falls Batches weniger als gewünscht oder Duplikate geliefert haben: fehlende Sätze gezielt auffüllen,
      // damit bei 50 / 100 / 200 wirklich EXAKT so viele Sätze entstehen!
      const topStage = stages[stages.length - 1] ?? startStage;
      for (let fillAttempt = 0; fillAttempt < 3 && sentences.length < count; fillAttempt++) {
        const missing = count - sentences.length;
        try {
          const fillPrompt = sentencesPrompt({
            language,
            native: s.nativeLanguage,
            level,
            profile: prof.profile,
            focus: prof.focus,
            theme: themes[fillAttempt % themes.length],
            stage: topStage,
            existingCount: avoid.length + sentences.length,
            count: missing,
            avoid: [...avoid, ...sentences.map((x) => x.target)],
            nonLatin: !!(lang ?? langByCode(existing?.langCode ?? ""))?.nonLatin,
          });
          const raw = extractJson<{ t: string; n: string; r?: string }[]>(
            await complete(s, sentencesSystem(language, s.nativeLanguage), [{ role: "user", content: fillPrompt }]),
          );
          addUnique(
            raw
              .filter((x) => x && typeof x.t === "string" && typeof x.n === "string" && x.t.trim())
              .map((x) => ({
                id: uid(),
                target: x.t.trim(),
                native: x.n.trim(),
                romanized: x.r?.trim() || undefined,
                rating: 0 as const,
                stage: topStage,
              })),
          );
        } catch {
          /* nächsten Auffüll-Versuch probieren */
        }
      }
      const section: Section = {
        id: uid(),
        title: t().sectionTitle(sectionNo, prof.title || t().aboutMe),
        focus: prof.focus?.trim() || undefined,
        createdAt: new Date().toISOString(),
        sentences,
      };

      let sheetId = existing?.id ?? "";
      if (existing) {
        update((d) => ({
          ...mapSheet(d, existing.id, (sh) => ({ ...sh, sections: [...sh.sections, section] })),
          profile: prof.profile || d.profile,
        }));
      } else {
        const sheet: Sheet = {
          id: uid(),
          language,
          langCode,
          level,
          createdAt: new Date().toISOString(),
          sections: [section],
          tutor: [],
          baseStage,
          stageSeen: baseStage,
        };
        sheetId = sheet.id;
        update((d) => ({ ...d, sheets: [...d.sheets, sheet], profile: prof.profile || d.profile }));
      }
      onDone(sheetId);
    } catch (e) {
      setError(String(e).replace(/^Error: /, ""));
      setPhase("chat");
    }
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

  const closeAll = () => {
    stopAllVoice();
    onClose();
  };

  const L = t();
  const micDockLabel = micActive
    ? L.convMicActive
    : speaking
      ? L.voiceSpeaking
      : busy
        ? L.voiceThinking
        : L.convMuted;

  if (phase === "chat") {
    return (
      <div className="modal-backdrop conv-backdrop">
        <div className={`conv-shell conv-stream ${voice ? "mode-voice" : "mode-text"}`}>
          <header className="conv-head">
            <button
              type="button"
              className="conv-head-btn"
              onClick={() => talk && toggleVoice(!voice)}
              disabled={!talk}
              title={voice ? L.textSwitch : L.voiceSwitch}
              aria-label={voice ? L.textSwitch : L.voiceSwitch}
            >
              <MenuLinesIcon />
            </button>
            <div className="conv-head-title">
              <span>{voice ? L.convTitleVoice : L.convTitleText}</span>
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

          <div className="conv-body">
            {/* Linke Hauptspalte (auf Mobil volle Breite): Live-Welle oben + scrollbarer WhatsApp-Chat */}
            <div className="conv-chat-col">
              {voice && (
                <div className="conv-wave-mobile">
                  <VoiceStage
                    compact
                    state={orbState}
                    level={audioLevel}
                    bars={audioBars}
                    downloadProgress={stt.progress}
                    error={micErr}
                    onWaveClick={handleMicClick}
                    onRetry={() => startMicLoop()}
                  />
                </div>
              )}

              <div className="conv-chat-list" ref={listRef}>
                {messages.map((m, i) => (
                  <div key={i} className={`conv-bubble ${m.role}`}>
                    {m.role === "assistant" && <strong className="conv-speaker">{L.interviewerPrefix} </strong>}
                    <span>{m.content}</span>
                    {talk && m.role === "assistant" && (
                      <button
                        type="button"
                        className="conv-replay"
                        onClick={() => {
                          unlockSpeechAudio();
                          stopTtsQueue();
                          const my = turnTokenRef.current;
                          enqueueTts(m.content, my);
                        }}
                        title={L.replay}
                        aria-label={L.replay}
                      >
                        ▶
                      </button>
                    )}
                  </div>
                ))}

                {streamingReply && (
                  <div className="conv-bubble assistant streaming">
                    <strong className="conv-speaker">{L.interviewerPrefix} </strong>
                    <span>{streamingReply}</span>
                    <span className="conv-cursor" aria-hidden="true" />
                  </div>
                )}

                {busy && !streamingReply && <div className="conv-bubble assistant typing">…</div>}

                {liveDraft && (
                  <div className="conv-bubble user live">
                    <span>{liveDraft}</span>
                    <span className="conv-cursor" aria-hidden="true" />
                  </div>
                )}

                {error && (
                  <div className="conv-error">
                    <span>{error}</span>
                    <button
                      type="button"
                      className="conv-retry-btn"
                      onClick={() => (messages.length && messages.at(-1)!.role === "assistant" ? generate() : ask(messages))}
                    >
                      {L.retry}
                    </button>
                  </div>
                )}
              </div>

              {/* Eingabefeld: im Textmodus immer da, auf Desktop auch im Sprachmodus zum direkten Mittippen */}
              <div className={`conv-input-wrap ${voice ? "desktop-only-input" : ""}`}>
                <div className="conv-input-pill">
                  <button
                    type="button"
                    className="conv-input-plus"
                    onClick={() => (canCreate ? generate() : inputRef.current?.focus())}
                    title={canCreate ? L.createN(count) : L.addMore}
                    aria-label={canCreate ? L.createN(count) : L.addMore}
                  >
                    +
                  </button>
                  <textarea
                    ref={inputRef}
                    rows={1}
                    value={input}
                    placeholder={finished ? L.addMore : L.convInputPh}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        sendMessage();
                      }
                    }}
                    disabled={busy}
                  />
                  <button
                    type="button"
                    className="conv-send-btn"
                    onClick={() => sendMessage()}
                    disabled={busy || !input.trim()}
                    aria-label={L.send}
                    title={L.send}
                  >
                    <SendPlaneIcon />
                  </button>
                </div>
              </div>
            </div>

            {/* Rechte Desktop-Spalte: ruhige Welle + Sätze-erstellen-CTA */}
            <aside className="conv-side-col">
              <VoiceStage
                state={orbState}
                level={audioLevel}
                bars={audioBars}
                downloadProgress={stt.progress}
                error={micErr}
                onWaveClick={handleMicClick}
                onRetry={() => startMicLoop()}
              />
              {answers >= 1 && (
                <button
                  type="button"
                  className={`conv-create-btn side ${finished ? "pulse" : ""}`}
                  disabled={!canCreate}
                  onClick={generate}
                >
                  {L.createN(count)}
                </button>
              )}
            </aside>
          </div>

          {answers >= 1 && (
            <div className="conv-ready-bar mobile-only-bar">
              <span className="conv-ready-hint">{finished ? L.knowsEnough : `${answers}`}</span>
              <button
                type="button"
                className={`conv-create-btn ${finished ? "pulse" : ""}`}
                disabled={!canCreate}
                onClick={generate}
              >
                {L.createN(count)}
              </button>
            </div>
          )}

          <ConversationDock
            settings={s}
            mode={voice ? "voice" : "text"}
            canVoice={talk}
            micActive={micActive}
            micBusy={busy && !micActive}
            micLabel={micDockLabel}
            audioMuted={audioMuted}
            plusTitle={L.createN(count)}
            plusActive={finished || canCreate}
            plusDisabled={!canCreate}
            onPlus={generate}
            onOpenSettings={onOpenSettings}
            onMicClick={handleMicClick}
            onModeChange={(next) => toggleVoice(next === "voice")}
            onSpeakerClick={handleSpeakerClick}
            onClose={closeAll}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="modal-backdrop">
      <div className={`modal interview ${phase}`}>
        <header className="modal-head">
          <h2>{existing ? L.newSentencesFor(langLabel(existing.langCode, existing.language)) : L.newIsland}</h2>
          <div className="modal-head-actions">
            {phase !== "generating" && (
              <button className="icon-btn" onClick={closeAll} aria-label={L.close}>
                ✕
              </button>
            )}
          </div>
        </header>

        {phase === "setup" && (
          <div className="modal-body">
            {!existing && (
              <>
                <h3>{L.whichLanguage}</h3>
                <div className="lang-grid">
                  {LANGUAGES.filter((l) => l.code !== s.nativeCode).map((l) => (
                    <button
                      key={l.code}
                      disabled={taken.has(l.code)}
                      className={`lang-pick ${langCode === l.code ? "active" : ""}`}
                      onClick={() => setLangCode(l.code)}
                    >
                      <b>{l.endonym}</b>
                      <span>{getUiLang() === "en" ? l.en : l.name}</span>
                    </button>
                  ))}
                </div>
                <h3>{L.howWell}</h3>
                <div className="chips">
                  {LEVELS.map((l) => (
                    <button key={l} className={`chip ${level === l ? "active" : ""}`} onClick={() => setLevel(l)}>
                      {levelLabel(l)}
                    </button>
                  ))}
                </div>
              </>
            )}
            {existing && <p className="lead">{L.sectionIntro}</p>}
            <h3>{L.howMany}</h3>
            <div className="chips">
              {[50, 100, 200].map((n) => (
                <button key={n} className={`chip ${count === n ? "active" : ""}`} onClick={() => setCount(n)}>
                  {n}
                </button>
              ))}
            </div>
            <footer className="modal-foot inline">
              <button className="btn big" disabled={!existing && !langCode} onClick={start}>
                {L.startInterview}
              </button>
            </footer>
          </div>
        )}

        {phase === "generating" && (
          <div className="modal-body generating">
            <div className="wave" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <p className="lead">{progress.label}</p>
            <div className="skill-bar big">
              <div style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
            </div>
            <p className="hint">{L.takesMinutes}</p>
          </div>
        )}
      </div>
    </div>
  );
}

const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
