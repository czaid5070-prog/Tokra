// v5 - Self-hosted Poppins fonts (zero FOUT) & native /sw.js registration
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
      // Silently ignore SW registration errors in restricted or non-HTTPS previews
    });
  });
}

createRoot(document.getElementById('root')!).render(<App />);
