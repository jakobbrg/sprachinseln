export type ProviderId = "claude-cli" | "codex-cli" | "anthropic-api" | "openai-api";
export type TtsEngine = "system" | "openai" | "browser";

/** 0 = noch nicht bewertet, 1 = rot, 2 = gelb, 3 = grün */
export type Rating = 0 | 1 | 2 | 3;

export interface Settings {
  setupDone: boolean;
  provider: ProviderId;
  nativeLanguage: string;
  nativeCode: string;
  claudeBin: string;
  codexBin: string;
  cliModel: string;
  anthropicKey: string;
  anthropicModel: string;
  openaiKey: string;
  openaiModel: string;
  tts: TtsEngine;
  openaiVoice: string;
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
}

export interface Section {
  id: string;
  title: string;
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
  score?: Score;
  tutor: ChatMsg[];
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
  provider: "claude-cli",
  nativeLanguage: "Deutsch",
  nativeCode: "de",
  claudeBin: "",
  codexBin: "",
  cliModel: "",
  anthropicKey: "",
  anthropicModel: "claude-opus-5-5",
  openaiKey: "",
  openaiModel: "gpt-5",
  tts: "system",
  openaiVoice: "coral",
};

export const emptyData = (): AppData => ({
  version: 1,
  settings: { ...defaultSettings },
  profile: "",
  sheets: [],
});
