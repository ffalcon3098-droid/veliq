import { describe, expect, it } from "vitest";
import { TRANSLATIONS, type TranslationKey } from "./translations";
import { LANGUAGE_OPTIONS, localeForLanguage, normalizeLanguage } from "./types";
import { createTranslator } from "./useI18n";

describe("i18n translations", () => {
  it("contains identical non-empty keys across en, tr, es, and de", () => {
    const enKeys = Object.keys(TRANSLATIONS.en).sort() as TranslationKey[];
    expect(enKeys.length).toBeGreaterThan(40);

    for (const opt of LANGUAGE_OPTIONS) {
      const dict = TRANSLATIONS[opt.id];
      expect(Object.keys(dict).sort()).toEqual(enKeys);
      for (const k of enKeys) {
        expect(dict[k].trim().length, `empty key ${opt.id}.${k}`).toBeGreaterThan(0);
      }
    }
  });

  it("defaults to English on invalid language codes and interpolates variables", () => {
    expect(normalizeLanguage(undefined)).toBe("en");
    expect(normalizeLanguage("fr")).toBe("en");
    expect(normalizeLanguage("de")).toBe("de");
    expect(localeForLanguage("es")).toBe("es-ES");

    const tDe = createTranslator("de");
    expect(tDe("ring.recorded", { slot: 4 })).toBe("Makro 4 gespeichert");
    const tEn = createTranslator("en");
    expect(tEn("ring.recorded", { slot: 4 })).toBe("Macro 4 saved");
  });
});
