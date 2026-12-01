import { useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';
const read = (): Theme => { try { return (localStorage.getItem('pf-theme') as Theme) || 'light'; } catch { return 'light'; } };

// Applies the crew's chosen side of the Force while a backend screen is mounted.
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(read);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('pf-theme', theme); } catch { /* private mode */ }
    return () => { delete document.documentElement.dataset.theme; };
  }, [theme]);
  return { theme, toggle: () => setTheme(t => (t === 'dark' ? 'light' : 'dark')) };
}
