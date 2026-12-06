import React, { createContext, useContext, useEffect, useState } from 'react';
import { CURATED_THEMES, type CuratedTheme } from '../data/themesData';

interface SiteThemeContextValue {
  theme: CuratedTheme;
  setThemeById: (id: string) => void;
}

const SiteThemeContext = createContext<SiteThemeContextValue>({
  theme: CURATED_THEMES[0],
  setThemeById: () => {},
});

export function SiteThemeProvider({ children }: { children: React.ReactNode }) {
  const [themeId, setThemeId] = useState<string>('tokyo-night');

  const theme =
    CURATED_THEMES.find((t) => t.id === themeId) ?? CURATED_THEMES[0];

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.style.setProperty('--v-accent', theme.accentHex);
    root.style.setProperty('--v-accent-2', theme.secondaryHex);
    root.style.setProperty('--v-accent-fg', theme.accentFgHex);
    root.style.setProperty('--v-tint-bg', theme.bgHex);
    root.style.setProperty('--v-tint-surface', theme.bgElevatedHex);
  }, [theme]);

  return (
    <SiteThemeContext.Provider value={{ theme, setThemeById: setThemeId }}>
      {children}
    </SiteThemeContext.Provider>
  );
}

export function useSiteTheme() {
  return useContext(SiteThemeContext);
}
