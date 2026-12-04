// Reading Stockfish's UCI output (the text protocol every chess engine speaks).
// Shared by the native engine on a computer and the WebAssembly engine in the browser.

// One "info ... pv ..." line -> { multipv, line: { depth, cp | mate, pv } }, or null.
export function parseInfo(l) {
  if (!l.startsWith('info') || !l.includes(' pv ')) return null;
  const m = l.match(/ depth (\d+).* multipv (\d+).* score (cp|mate) (-?\d+).* pv (.+)$/);
  if (!m) return null;
  return { multipv: +m[2], line: { depth: +m[1], [m[3]]: +m[4], pv: m[5].trim().split(/\s+/) } };
}

// Lines collected during one search, best first.
export const sortedLines = (map) => [...map.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
