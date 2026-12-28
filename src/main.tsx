// v4 - Activate non-render-blocking Google Fonts & native /sw.js registration
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Flip non-render-blocking Google Fonts stylesheet to active after initial load
const fontLink = document.getElementById('tokra-google-fonts') as HTMLLinkElement | null;
if (fontLink) {
  if (fontLink.sheet) {
    fontLink.media = 'all';
  } else {
    fontLink.addEventListener(
      'load',
      () => {
        fontLink.media = 'all';
      },
      { once: true }
    );
    window.setTimeout(() => {
      if (fontLink.media !== 'all') fontLink.media = 'all';
    }, 1500);
  }
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      // Silently ignore SW registration errors in restricted or non-HTTPS previews
    });
  });
}

createRoot(document.getElementById('root')!).render(<App />);
