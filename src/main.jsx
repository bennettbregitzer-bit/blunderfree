import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

// Feel like an app. iOS ignores user-scalable=no for pinches, so block the pinch itself.
document.addEventListener('gesturestart', (e) => e.preventDefault());
// Opened from the home screen: a swipe in from the screen edge would slide the page back as if
// it were a website, so the edges do nothing there. In a browser tab, back works as usual.
export const standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
if (standalone) {
  document.addEventListener('touchstart', (e) => {
    const x = e.touches[0]?.clientX ?? 99;
    if (x < 14 || x > window.innerWidth - 14) e.preventDefault();
  }, { passive: false });
}

createRoot(document.getElementById('root')).render(<App />);
