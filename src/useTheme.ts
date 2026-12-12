import { useEffect, useState } from 'preact/hooks';

export function useTheme() {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('benchmark-theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    // index.html gives each browser bar colour, desktop and phone, a data-light and a data-dark value.
    for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
      meta.content = (theme === 'dark' ? meta.dataset.dark : meta.dataset.light) ?? meta.content;
    }
    try {
      localStorage.setItem('benchmark-theme', theme);
    } catch {
      /* The theme still works when storage is unavailable. */
    }
  }, [theme]);
  return [theme, setTheme] as const;
}
