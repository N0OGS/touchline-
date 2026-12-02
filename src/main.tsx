import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initGlobalHaptics } from './utils/haptics.ts';

// Initialize global subtle haptic feedback for mobile interactions
initGlobalHaptics();

if (import.meta.env.DEV && typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    registrations.forEach((registration) => {
      void registration.unregister();
    });
  }).catch(() => {});
}

createRoot(document.getElementById('root')!).render(<App />);

