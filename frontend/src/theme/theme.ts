// Тема оформлення (QR-09, темна тема для нічної їзди).
// Вибір зберігається в localStorage; без нього береться системне налаштування пристрою.

export type Theme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'roadmap_theme'

function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark'
}

// localStorage може бути недоступне (приватний режим, заборона браузера):
// тоді тема просто не запам'ятовується, а сайт працює.
export function readStoredTheme(): Theme | null {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY)
    return isTheme(raw) ? raw : null
  } catch {
    return null
  }
}

export function systemTheme(): Theme {
  return typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light'
}

export function currentTheme(): Theme {
  return readStoredTheme() ?? systemTheme()
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme
}

export function saveTheme(theme: Theme): void {
  applyTheme(theme)
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // тему не збережено, але вона застосована до закриття сторінки
  }
}