import { useEffect, useMemo, useState } from "react";
import { dockBridge } from "../bridge/dockBridge";
import type { AppLanguage } from "../types/dock";
import {
  TRANSLATIONS,
  type TranslationKey,
} from "./translations";
import { localeForLanguage, normalizeLanguage } from "./types";

export type TranslateFn = (
  key: TranslationKey,
  vars?: Record<string, string | number>
) => string;

export function createTranslator(language: AppLanguage): TranslateFn {
  const dict = TRANSLATIONS[language] ?? TRANSLATIONS.en;
  return (key, vars) => {
    let text: string = dict[key] ?? TRANSLATIONS.en[key] ?? key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        text = text.split(`{${k}}`).join(String(v));
      }
    }
    return text;
  };
}

export function useI18n(explicitLang?: AppLanguage | string | null) {
  const [syncedLang, setSyncedLang] = useState<AppLanguage>(() => {
    if (explicitLang) return normalizeLanguage(explicitLang);
    if (typeof document !== "undefined" && document.documentElement.lang) {
      return normalizeLanguage(document.documentElement.lang);
    }
    return "en";
  });

  useEffect(() => {
    if (explicitLang) {
      const norm = normalizeLanguage(explicitLang);
      setSyncedLang(norm);
      if (typeof document !== "undefined") {
        document.documentElement.lang = norm;
      }
      return;
    }

    let alive = true;
    dockBridge
      .getSettings()
      .then((s) => {
        if (!alive) return;
        const norm = normalizeLanguage(s.language);
        setSyncedLang(norm);
        if (typeof document !== "undefined") {
          document.documentElement.lang = norm;
        }
      })
      .catch(() => {});

    let unlisten: (() => void) | null = null;
    dockBridge
      .onSettingsUpdated((s) => {
        if (!alive) return;
        const norm = normalizeLanguage(s.language);
        setSyncedLang(norm);
        if (typeof document !== "undefined") {
          document.documentElement.lang = norm;
        }
      })
      .then((fn) => {
        if (alive) unlisten = fn;
        else fn();
      })
      .catch(() => {});

    return () => {
      alive = false;
      if (unlisten) unlisten();
    };
  }, [explicitLang]);

  const lang = explicitLang ? normalizeLanguage(explicitLang) : syncedLang;
  const t = useMemo(() => createTranslator(lang), [lang]);
  const locale = useMemo(() => localeForLanguage(lang), [lang]);

  return { lang, locale, t };
}
