import React from 'react';
import ReactDOM from 'react-dom/client';
import { DashboardApp } from './components/DashboardApp';
import { OverlayApp } from './components/OverlayApp';
import { SnipApp } from './components/SnipApp';
import './styles.css';

// Stealth Invariant: Prevent native Chromium tooltips from ever displaying during screen sharing
document.addEventListener(
  'mouseover',
  (e) => {
    const el = (e.target as HTMLElement | null)?.closest?.('[title]');
    if (el && el.getAttribute('title')) {
      el.setAttribute('data-title', el.getAttribute('title')!);
      el.removeAttribute('title');
    }
  },
  true,
);

const params = new URLSearchParams(window.location.search);
const mode = params.get('window') ?? 'overlay';

const RootView: React.FC = () => {
  if (mode === 'dashboard') return <DashboardApp />;
  if (mode === 'snip') return <SnipApp />;
  return <OverlayApp />;
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RootView />
  </React.StrictMode>,
);
