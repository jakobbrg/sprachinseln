import { getUiLang } from "./i18n";

export interface Lang {
  code: string;
  /** Deutscher Name – wird in den KI-Anweisungen verwendet */
  name: string;
  /** Englischer Name – für die englische Oberfläche */
  en: string;
  /** Eigenbezeichnung */
  endonym: string;
  /** Region/Varietät für die Aussprache (BCP 47) */
  locale: string;
  /** So soll die Stimme klingen (für die OpenAI-Sprachausgabe) */
  accent: string;
  /** Andere Schrift → Umschrift anzeigen */
  nonLatin?: boolean;
}

export const LANGUAGES: Lang[] = [
  { code: "en", name: "Englisch", en: "English", endonym: "English", locale: "en-US", accent: "General American English" },
  { code: "es", name: "Spanisch", en: "Spanish", endonym: "Español", locale: "es-ES", accent: "Castilian Spanish from Madrid, Spain" },
  { code: "fr", name: "Französisch", en: "French", endonym: "Français", locale: "fr-FR", accent: "standard Parisian French" },
  { code: "it", name: "Italienisch", en: "Italian", endonym: "Italiano", locale: "it-IT", accent: "standard Italian" },
  { code: "pt", name: "Portugiesisch", en: "Portuguese", endonym: "Português", locale: "pt-BR", accent: "Brazilian Portuguese from São Paulo" },
  { code: "nl", name: "Niederländisch", en: "Dutch", endonym: "Nederlands", locale: "nl-NL", accent: "standard Dutch from the Netherlands" },
  { code: "sv", name: "Schwedisch", en: "Swedish", endonym: "Svenska", locale: "sv-SE", accent: "standard Swedish from Stockholm" },
  { code: "nb", name: "Norwegisch", en: "Norwegian", endonym: "Norsk", locale: "nb-NO", accent: "Norwegian Bokmål as spoken in Oslo" },
  { code: "da", name: "Dänisch", en: "Danish", endonym: "Dansk", locale: "da-DK", accent: "standard Danish from Copenhagen" },
  { code: "fi", name: "Finnisch", en: "Finnish", endonym: "Suomi", locale: "fi-FI", accent: "standard Finnish" },
  { code: "pl", name: "Polnisch", en: "Polish", endonym: "Polski", locale: "pl-PL", accent: "standard Polish" },
  { code: "cs", name: "Tschechisch", en: "Czech", endonym: "Čeština", locale: "cs-CZ", accent: "standard Czech from Prague" },
  { code: "hr", name: "Kroatisch", en: "Croatian", endonym: "Hrvatski", locale: "hr-HR", accent: "standard Croatian from Zagreb" },
  { code: "hu", name: "Ungarisch", en: "Hungarian", endonym: "Magyar", locale: "hu-HU", accent: "standard Hungarian from Budapest" },
  { code: "ro", name: "Rumänisch", en: "Romanian", endonym: "Română", locale: "ro-RO", accent: "standard Romanian from Bucharest" },
  { code: "tr", name: "Türkisch", en: "Turkish", endonym: "Türkçe", locale: "tr-TR", accent: "standard Istanbul Turkish" },
  { code: "el", name: "Griechisch", en: "Greek", endonym: "Ελληνικά", locale: "el-GR", accent: "standard Modern Greek from Athens", nonLatin: true },
  { code: "ru", name: "Russisch", en: "Russian", endonym: "Русский", locale: "ru-RU", accent: "standard Moscow Russian", nonLatin: true },
  { code: "uk", name: "Ukrainisch", en: "Ukrainian", endonym: "Українська", locale: "uk-UA", accent: "standard Ukrainian from Kyiv", nonLatin: true },
  { code: "ar", name: "Arabisch", en: "Arabic", endonym: "العربية", locale: "ar-SA", accent: "Modern Standard Arabic", nonLatin: true },
  { code: "he", name: "Hebräisch", en: "Hebrew", endonym: "עברית", locale: "he-IL", accent: "standard Israeli Hebrew", nonLatin: true },
  { code: "hi", name: "Hindi", en: "Hindi", endonym: "हिन्दी", locale: "hi-IN", accent: "standard Hindi from Delhi", nonLatin: true },
  { code: "th", name: "Thailändisch", en: "Thai", endonym: "ไทย", locale: "th-TH", accent: "standard Central Thai from Bangkok, with correct tones", nonLatin: true },
  { code: "vi", name: "Vietnamesisch", en: "Vietnamese", endonym: "Tiếng Việt", locale: "vi-VN", accent: "Northern Vietnamese from Hanoi, with correct tones" },
  { code: "id", name: "Indonesisch", en: "Indonesian", endonym: "Bahasa Indonesia", locale: "id-ID", accent: "standard Indonesian from Jakarta" },
  { code: "zh", name: "Chinesisch (Mandarin)", en: "Chinese (Mandarin)", endonym: "中文", locale: "zh-CN", accent: "standard Mandarin Chinese (Putonghua) from Beijing, with correct tones", nonLatin: true },
  { code: "ja", name: "Japanisch", en: "Japanese", endonym: "日本語", locale: "ja-JP", accent: "standard Tokyo Japanese with correct pitch accent", nonLatin: true },
  { code: "ko", name: "Koreanisch", en: "Korean", endonym: "한국어", locale: "ko-KR", accent: "standard Seoul Korean", nonLatin: true },
  { code: "de", name: "Deutsch", en: "German", endonym: "Deutsch", locale: "de-DE", accent: "standard High German" },
];

/** Gespeicherte Werte (deutsch, für die KI) – Anzeige über levelLabel() */
export const LEVELS = [
  "Kompletter Anfänger",
  "Ein paar Wörter",
  "Grundkenntnisse (A2)",
  "Mittelstufe (B1)",
  "Fortgeschritten (B2+)",
];
const LEVELS_EN = ["Complete beginner", "A few words", "Basics (A2)", "Intermediate (B1)", "Advanced (B2+)"];

export const levelLabel = (level: string) => {
  const i = LEVELS.indexOf(level);
  return getUiLang() === "en" && i >= 0 ? LEVELS_EN[i] : level;
};

export const langByCode = (code: string) => LANGUAGES.find((l) => l.code === code);

/** Name einer Sprache in der Sprache der Oberfläche */
export const langLabel = (code: string, fallback = "") => {
  const l = langByCode(code);
  if (!l) return fallback;
  return getUiLang() === "en" ? l.en : l.name;
};
