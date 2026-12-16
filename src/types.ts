import { detectUiLang, type UiLang } from "./i18n";

export type ProviderId = "openai-api" | "gemini-api" | "anthropic-api" | "claude-cli" | "codex-cli" | "agy-cli";
export type TtsEngine = "gemini" | "openai" | "system" | "browser";

/** 0 = noch nicht bewertet, 1 = rot, 2 = gelb, 3 = grün */
export type Rating = 0 | 1 | 2 | 3;

export interface Settings {
  setupDone: boolean;
  /** Sprache der Oberfläche */
  uiLang: UiLang;
  provider: ProviderId;
  nativeLanguage: string;
  nativeCode: string;
  claudeBin: string;
  codexBin: string;
  agyBin: string;
  cliModel: string;
  anthropicKey: string;
  anthropicModel: string;
  geminiKey: string;
  geminiModel: string;
  openaiKey: string;
  openaiModel: string;
  tts: TtsEngine;
  geminiVoice: string;
  /** Gemini-TTS-Modell (130+ Sprachen, Dialekte & Akzent-Steuerung) */
  geminiTtsModel: string;
  openaiVoice: string;
  /** OpenAI-Sprachmodell (gpt-…-tts oder gpt-audio-… verstehen Akzent-Anweisungen) */
  openaiTtsModel: string;
  /** OpenAI-Spracherkennung fürs Sprechen mit der KI */
  openaiSttModel: string;
  /** Im Interview Fragen vorlesen und Antworten per Sprache direkt senden */
  voiceInterview: boolean;
  bubblePos?: { x: number; y: number };
}

export interface Sentence {
  id: string;
  target: string;
  native: string;
  /** Umschrift für Sprachen mit anderer Schrift (z. B. Japanisch, Russisch) */
  romanized?: string;
  rating: Rating;
  /** Dateiname der Audiodatei (Desktop) bzw. Schlüssel in IndexedDB (Browser) */
  audio?: string;
  /** Schwierigkeitsstufe 1–8, mit der der Satz erzeugt wurde (siehe progress.ts) */
  stage?: number;
  /** Ins Archiv verschoben – zählt weiter fürs Können (Ampel/CEFR), wird aber ausgeblendet */
  archived?: boolean;
}

export interface Section {
  id: string;
  title: string;
  /** Gespeicherte Fokus-Zusammenfassung des Interviews – verhindert doppelte Fragen in Folge-Abschnitten */
  focus?: string;
  createdAt: string;
  sentences: Sentence[];
}

export interface ChatMsg {
  role: "user" | "assistant";
  content: string;
}

export interface Score {
  value: number;
  comment: string;
  at: string;
  /** Fingerabdruck der Bewertungen zum Zeitpunkt der Einschätzung */
  basis: string;
}

export interface Sheet {
  id: string;
  language: string;
  langCode: string;
  level: string;
  createdAt: string;
  sections: Section[];
  voice?: string;
  /** Eigene OpenAI-Stimme für diese Insel */
  openaiVoice?: string;
  /** Eigene Gemini-Stimme für diese Insel */
  geminiVoice?: string;
  score?: Score;
  tutor: ChatMsg[];
  /** Einstiegsstufe aus der Selbsteinschätzung */
  baseStage?: number;
  /** Höchste Stufe, deren Freischaltung schon gefeiert wurde */
  stageSeen?: number;
  /** Ein Eintrag pro Tag mit Bewertungen: Prozent, grüne Sätze, aktive Wörter, Stufe */
  history?: { d: string; p: number; g: number; w: number; s: number }[];
}

export interface AppData {
  version: 1;
  settings: Settings;
  /** Was die KI im Interview über die lernende Person erfahren hat */
  profile: string;
  sheets: Sheet[];
}

export const defaultSettings: Settings = {
  setupDone: false,
  uiLang: detectUiLang(),
  provider: "openai-api",
  nativeLanguage: detectUiLang() === "de" ? "Deutsch" : "Englisch",
  nativeCode: detectUiLang() === "de" ? "de" : "en",
  claudeBin: "",
  codexBin: "",
  agyBin: "",
  cliModel: "",
  anthropicKey: "",
  anthropicModel: "claude-opus-5-5",
  geminiKey: "",
  geminiModel: "gemini-4-hydrogen",
  openaiKey: "",
  openaiModel: "",
  tts: "openai",
  geminiVoice: "Kore",
  geminiTtsModel: "gemini-3.8-flash-tts",
  openaiVoice: "coral",
  openaiTtsModel: "gpt-4o-mini-tts",
  openaiSttModel: "gpt-transcribe",
  voiceInterview: true,
};

export const emptyData = (): AppData => ({
  version: 1,
  settings: { ...defaultSettings },
  profile: "",
  sheets: [],
});
