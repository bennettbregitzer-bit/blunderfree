// The self-hosted backend: the BlunderFree server on your own computer (native Stockfish, the
// Claude coach, background reviews). Same calls as the website backend.
import { stream, getJson } from '../api.js';

export default (me) => ({
  mode: 'server',
  me: async () => me,
  // pull: the player opened the app or swiped down; the server fetches fresh and starts reviewing.
  games: (months = 2, { pull = false } = {}) => getJson(`/api/games?months=${months}${pull ? '&pull=1' : ''}`),
  reviewStats: () => getJson('/api/insights'),
  async analysis(id, onProgress = () => {}) {
    let out, err;
    await stream(`/api/game/${encodeURIComponent(id)}/analysis`, {
      onEvent: (e) => {
        if (e.type === 'progress') onProgress(e);
        if (e.type === 'analysis') out = e.analysis;
        if (e.type === 'error') err = e.error;
      },
    });
    if (err) throw new Error(err);
    return out;
  },
  async coach(id, onEvent = () => {}) {
    let out, err;
    await stream(`/api/game/${encodeURIComponent(id)}/coach`, {
      onEvent: (e) => { if (e.type === 'coach') out = e.coach; else if (e.type === 'error') err = e.error; else onEvent(e); },
    });
    if (err) throw new Error(err);
    return out;
  },
  ask: (id, body, onEvent) => stream(`/api/game/${encodeURIComponent(id)}/ask`, { method: 'POST', body, onEvent }),
  myPuzzles: () => getJson('/api/puzzles/mine'),
  eval: (fen, path) => getJson('/api/eval', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fen, path }) }),
  // The Coach tab: open conversations with the board.
  studies: () => getJson('/api/coach'),
  study: (id) => getJson(`/api/coach/${encodeURIComponent(id)}`),
  studyAsk: (body, onEvent) => stream('/api/coach/ask', { method: 'POST', body, onEvent }),
});
