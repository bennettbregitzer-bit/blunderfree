// Move labels: name, colour and icon. Icons are drawn in a 100x100 box so the same
// markup works on the board (chessground custom SVG) and in the page.
export const LABELS = {
  brilliant: { name: 'Brilliant', color: '#2fc2a8', glyph: '!!' },
  great: { name: 'Great', color: '#6a92dc', glyph: '!' },
  best: { name: 'Best', color: '#8dbb5a', icon: 'star' },
  excellent: { name: 'Excellent', color: '#9cbf6e', icon: 'check2' },
  good: { name: 'Good', color: '#8f9f7c', icon: 'check' },
  book: { name: 'Book', color: '#b08a5e', icon: 'book' },
  forced: { name: 'Forced', color: '#857a6f', text: '#9a8b7c', icon: 'arrow' },
  inaccuracy: { name: 'Inaccuracy', color: '#e2b23e', glyph: '?!' },
  mistake: { name: 'Mistake', color: '#e5823a', glyph: '?' },
  miss: { name: 'Miss', color: '#e0646a', icon: 'x' },
  blunder: { name: 'Blunder', color: '#cf3f3f', text: '#e8605a', glyph: '??' },
};
// The colour for text: two badge colours are too dark to read as text on the panels (WCAG AA).
export const labelText = (cls) => LABELS[cls]?.text || LABELS[cls]?.color;
export const ORDER = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
export const article = (cls) => (/^[aeiou]/i.test(LABELS[cls]?.name || '') ? 'an' : 'a');

const ICONS = {
  star: '<path d="M50 19l9.4 19.1 21.1 3.1-15.3 14.9 3.6 21L50 67.2 31.2 77.1l3.6-21L19.5 41.2l21.1-3.1z" fill="#fff"/>',
  check: '<path d="M29 52l14 14 29-31" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>',
  check2: '<path d="M20 52l12 12 22-24M46 60l4 4 30-31" fill="none" stroke="#fff" stroke-width="8.5" stroke-linecap="round" stroke-linejoin="round"/>',
  book: '<path d="M50 34c-8-6-18-7-28-5v38c10-2 20-1 28 5 8-6 18-7 28-5V29c-10-2-20-1-28 5zM50 34v38" fill="none" stroke="#fff" stroke-width="6.5" stroke-linejoin="round"/>',
  arrow: '<path d="M26 50h44M56 34l16 16-16 16" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>',
  x: '<path d="M34 34l32 32M66 34L34 66" fill="none" stroke="#fff" stroke-width="11" stroke-linecap="round"/>',
};

// The badge: a filled disc with a soft dark rim and a white mark.
export function badgeSvg(cls) {
  const l = LABELS[cls];
  if (!l) return '';
  const mark = l.icon ? ICONS[l.icon]
    : `<text x="50" y="53" text-anchor="middle" dominant-baseline="central" font-family="Hanken Grotesk Variable, system-ui, sans-serif" font-weight="800" font-size="${l.glyph.length > 1 ? 44 : 56}" letter-spacing="-3" fill="#fff">${l.glyph}</text>`;
  return `<circle cx="50" cy="52" r="46" fill="rgba(0,0,0,.35)"/><circle cx="50" cy="50" r="45" fill="${l.color}" stroke="rgba(0,0,0,.28)" stroke-width="3"/>${mark}`;
}

// Same badge for chessground: sits on the top-right corner of the destination square.
// In chessground's custom-SVG layer (0,0) is the square's top-left corner and 100 is one square.
export function boardBadge(cls) {
  return `<g transform="translate(68 -8) scale(0.38)">${badgeSvg(cls)}</g>`;
}
