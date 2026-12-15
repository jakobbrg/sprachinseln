export interface Lang {
  code: string;
  name: string;
  /** Eigenbezeichnung */
  endonym: string;
  /** Andere Schrift → Umschrift anzeigen */
  nonLatin?: boolean;
}

export const LANGUAGES: Lang[] = [
  { code: "en", name: "Englisch", endonym: "English" },
  { code: "es", name: "Spanisch", endonym: "Español" },
  { code: "fr", name: "Französisch", endonym: "Français" },
  { code: "it", name: "Italienisch", endonym: "Italiano" },
  { code: "pt", name: "Portugiesisch", endonym: "Português" },
  { code: "nl", name: "Niederländisch", endonym: "Nederlands" },
  { code: "sv", name: "Schwedisch", endonym: "Svenska" },
  { code: "nb", name: "Norwegisch", endonym: "Norsk" },
  { code: "da", name: "Dänisch", endonym: "Dansk" },
  { code: "fi", name: "Finnisch", endonym: "Suomi" },
  { code: "pl", name: "Polnisch", endonym: "Polski" },
  { code: "cs", name: "Tschechisch", endonym: "Čeština" },
  { code: "hr", name: "Kroatisch", endonym: "Hrvatski" },
  { code: "hu", name: "Ungarisch", endonym: "Magyar" },
  { code: "ro", name: "Rumänisch", endonym: "Română" },
  { code: "tr", name: "Türkisch", endonym: "Türkçe" },
  { code: "el", name: "Griechisch", endonym: "Ελληνικά", nonLatin: true },
  { code: "ru", name: "Russisch", endonym: "Русский", nonLatin: true },
  { code: "uk", name: "Ukrainisch", endonym: "Українська", nonLatin: true },
  { code: "ar", name: "Arabisch", endonym: "العربية", nonLatin: true },
  { code: "he", name: "Hebräisch", endonym: "עברית", nonLatin: true },
  { code: "hi", name: "Hindi", endonym: "हिन्दी", nonLatin: true },
  { code: "th", name: "Thailändisch", endonym: "ไทย", nonLatin: true },
  { code: "vi", name: "Vietnamesisch", endonym: "Tiếng Việt" },
  { code: "id", name: "Indonesisch", endonym: "Bahasa Indonesia" },
  { code: "zh", name: "Chinesisch (Mandarin)", endonym: "中文", nonLatin: true },
  { code: "ja", name: "Japanisch", endonym: "日本語", nonLatin: true },
  { code: "ko", name: "Koreanisch", endonym: "한국어", nonLatin: true },
  { code: "de", name: "Deutsch", endonym: "Deutsch" },
];

export const LEVELS = [
  "Kompletter Anfänger",
  "Ein paar Wörter",
  "Grundkenntnisse (A2)",
  "Mittelstufe (B1)",
  "Fortgeschritten (B2+)",
];

export const langByCode = (code: string) => LANGUAGES.find((l) => l.code === code);

/** Bevorzugte Systemstimmen-Region je Sprache */
export const preferredLocale: Record<string, string> = {
  en: "en_US", es: "es_ES", fr: "fr_FR", pt: "pt_BR", zh: "zh_CN", nb: "nb_NO", de: "de_DE",
};
