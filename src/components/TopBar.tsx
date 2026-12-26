import { LogoMark, MoonIcon, SunIcon } from './Icons';
import type { Theme } from '../hooks/useTheme';

export type ViewId = 'play' | 'weaknesses' | 'history';

interface TopBarProps {
  activeView: ViewId;
  onSelectView: (view: ViewId) => void;
  theme: Theme;
  onToggleTheme: () => void;
  focusMode: boolean;
}

const NAV_ITEMS: readonly { id: ViewId; label: string }[] = [
  { id: 'play', label: 'Play' },
  { id: 'weaknesses', label: 'Weaknesses' },
  { id: 'history', label: 'History' },
];

export function TopBar({
  activeView,
  onSelectView,
  theme,
  onToggleTheme,
  focusMode,
}: TopBarProps) {
  return (
    <header className={`topbar ${focusMode ? 'topbar--dim' : ''}`} aria-hidden={focusMode}>
      <div className="topbar-left">
        <button
          type="button"
          className="wordmark"
          onClick={() => onSelectView('play')}
          tabIndex={focusMode ? -1 : 0}
        >
          <LogoMark />
          <span>ZetaLens</span>
        </button>
        <nav className="nav-links" aria-label="Primary">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              className="nav-link"
              aria-current={activeView === item.id ? 'page' : undefined}
              onClick={() => onSelectView(item.id)}
              tabIndex={focusMode ? -1 : 0}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </div>
      <button
        type="button"
        className="icon-btn"
        onClick={onToggleTheme}
        aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
        title={theme === 'light' ? 'Dark mode' : 'Light mode'}
        tabIndex={focusMode ? -1 : 0}
      >
        {theme === 'light' ? <MoonIcon /> : <SunIcon />}
      </button>
    </header>
  );
}
