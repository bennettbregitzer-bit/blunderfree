// Puzzle progress, saved on this device: puzzle rating, the review schedule for puzzles from your
// own games, recently seen Lichess puzzles (so they do not repeat), and Rush best scores.
const KEY = 'blunderfree.puzzles';
const blank = { rating: 800, games: 0, cards: {}, seen: [], rush: {}, streak: 0 };

export function loadProgress() {
  try { return { ...blank, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...blank }; }
}
export function saveProgress(p) {
  localStorage.setItem(KEY, JSON.stringify({ ...p, seen: p.seen.slice(-3000) }));
}

// Lichess puzzle files, one per 100-point rating band, fetched once per visit.
const banks = new Map();
export function bank(band) {
  if (!banks.has(band)) banks.set(band, fetch(`/puzzles/${band}.json`).then((r) => (r.ok ? r.json() : [])).catch(() => []));
  return banks.get(band);
}
