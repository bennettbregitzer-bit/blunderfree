// Make the site feel like an app on a phone (the same recipe as TrainOS). The page lock itself
// is in styles.css: the page never moves and only <main> scrolls.

// Opened from the home screen rather than in a browser tab.
export const standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

// iOS ignores user-scalable=no for pinches, so block the pinch itself.
document.addEventListener('gesturestart', (e) => e.preventDefault());

// From the home screen, a swipe in from the edge slides the page back as if it were a website,
// so the edges do nothing there. In a browser tab, back works as usual.
if (standalone) {
  document.addEventListener('touchstart', (e) => {
    const x = e.touches[0]?.clientX ?? 99;
    if (x < 14 || x > window.innerWidth - 14) e.preventDefault();
  }, { passive: false });
}
