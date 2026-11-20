import type { AppLanguage } from "../types/dock";

export interface LanguageOption {
  id: AppLanguage;
  code: string;
  label: string;
  nativeName: string;
}

export const LANGUAGE_OPTIONS: ReadonlyArray<LanguageOption> = [
  { id: "en", code: "EN", label: "English", nativeName: "English" },
  { id: "tr", code: "TR", label: "Turkish", nativeName: "Türkçe" },
  { id: "es", code: "ES", label: "Spanish", nativeName: "Español" },
  { id: "de", code: "DE", label: "German", nativeName: "Deutsch" },
];

export function normalizeLanguage(raw?: string | null): AppLanguage {
  if (raw === "tr" || raw === "es" || raw === "de" || raw === "en") {
    return raw;
  }
  return "en";
}

export function localeForLanguage(lang: AppLanguage): string {
  switch (lang) {
    case "tr":
      return "tr-TR";
    case "es":
      return "es-ES";
    case "de":
      return "de-DE";
    default:
      return "en-US";
  }
}
