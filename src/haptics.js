// A light tap on each move, like the chess.com app. Android phones have the Vibration API.
// iPhone Safari does not, but since iOS 18 flipping a switch control plays the system haptic,
// so a hidden switch is flipped instead. Follows the phone's own haptics setting; does nothing
// on a computer.
const IOS = typeof navigator !== 'undefined'
  && (/iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)));
let label;

export function tick() {
  if (typeof navigator === 'undefined') return;
  if (typeof navigator.vibrate === 'function') { try { navigator.vibrate(12); } catch {} return; }
  if (!IOS) return;
  if (!label) {
    label = document.createElement('label');
    label.setAttribute('aria-hidden', 'true');
    label.style.display = 'none';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    label.appendChild(input);
    document.body.appendChild(label);
  }
  label.click();
}
