import { useState } from 'react'
import { currentTheme, saveTheme, type Theme } from './theme'
import './theme.css'

// Перемикач теми: цільова область 48×48 (QR-08), стан для екранних читачів - aria-pressed.
function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(currentTheme)
  const isDark = theme === 'dark'

  function toggle() {
    const next: Theme = isDark ? 'light' : 'dark'
    saveTheme(next)
    setTheme(next)
  }

  return (
    <button
      type="button"
      className="rm-theme-toggle"
      onClick={toggle}
      aria-pressed={isDark}
      aria-label="Темна тема"
      title={isDark ? 'Світла тема' : 'Темна тема для нічної їзди'}
    >
      <span aria-hidden="true">{isDark ? '☀' : '☾'}</span>
    </button>
  )
}

export default ThemeToggle