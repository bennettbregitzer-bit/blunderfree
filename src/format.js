// Small display helpers shared by the screens.
export const evalText = (s) => {
  if (!s) return '';
  if (s.mate !== undefined) return s.mate === 0 ? '#' : `M${Math.abs(s.mate)}`;
  const v = s.cp / 100;
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
};
// White's share of the bar, 0 to 100 (Lichess curve).
export const whitePct = (s) => {
  if (!s) return 50;
  if (s.mate !== undefined) return s.mate > 0 ? 100 : s.mate < 0 ? 0 : 50;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * s.cp)) - 1);
};
export const moveLabel = (ply, san) => `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '...'} ${san}`;
export const clockText = (s) => (s == null ? '' : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);
export function ago(unix) {
  const d = (Date.now() / 1000 - unix) / 86400;
  if (d < 1 / 24) return 'just now';
  if (d < 1) return `${Math.round(d * 24)}h ago`;
  if (d < 7) return `${Math.round(d)}d ago`;
  return new Date(unix * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
