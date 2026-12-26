import { useCallback, useEffect, useState } from 'react';
import { setPreference } from '../storage/db';

export type Theme = 'light' | 'dark';

export function useTheme(initial: Theme = 'light') {
  const [theme, setThemeState] = useState<Theme>(() => {
    try {
      const saved = localStorage.getItem('zetalens-theme');
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // ignore storage failure
    }
    return initial;
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#111214' : '#F7F5F0');
    }
    try {
      localStorage.setItem('zetalens-theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
    void setPreference('theme', next).catch(() => {});
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: Theme = prev === 'light' ? 'dark' : 'light';
      void setPreference('theme', next).catch(() => {});
      return next;
    });
  }, []);

  return { theme, setTheme, toggleTheme };
}
