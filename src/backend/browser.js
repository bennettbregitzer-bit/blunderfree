// The website backend: everything runs in the visitor's browser. Games come straight from
// chess.com and Lichess, Stockfish runs in a Web Worker, and reviews are saved on this device.
// No server, no account, nothing sent anywhere else.
import { Chess } from 'chess.js';
import { APP_NAME } from '../../core/brand.mjs';
import { buildBook, uciToSan } from '../../core/classify.mjs';
import { reviewGame, VERSION } from '../../core/review.mjs';
import { whiteScore, formatScore } from '../../core/lines.mjs';
import {
  monthComplete, recentMonthKeys, sourceOf, chesscomSummary, chesscomMonth, chesscomArchives, chesscomPlayable,
  lichessSummary, lichessRecent, lichessGame, lichessPlayable, lichessPerspective,
} from '../../core/sources.mjs';
import { minePuzzles } from '../../core/puzzles.mjs';
import { gameStats } from '../../core/insights.mjs';
import { BrowserEngine } from './engine.js';
import * as store from './store.js';

const PROFILE_KEY = 'blunderfree.profile';
export const getProfile = () => { try { return JSON.parse(localStorage.getItem(PROFILE_KEY)); } catch { return null; } };
export const saveProfile = (p) => localStorage.setItem(PROFILE_KEY, JSON.stringify(p));

// Phones get a slightly shallower search (a desktop reviews a game in under a minute).
const PHONE = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
const DEPTH = PHONE ? 14 : 16;

const gameEngine = new BrowserEngine();
const liveEngine = new BrowserEngine({ hash: 16 });

let bookPromise;
const book = () => (bookPromise ??= Promise.all('abcde'.split('').map((l) => fetch(`/openings/${l}.tsv`).then((r) => r.text()))).then(buildBook));

const FRESH_MS = 120_000;
const PULL_MS = 10_000; // a pull (opening the app, swiping down) only reuses a copy this new
const recent = (at, pull) => Date.now() - at < (pull ? PULL_MS : FRESH_MS);
async function cached(key, fresh, load) {
  const hit = await store.get('cache', key).catch(() => null);
  if (hit && fresh(hit.at)) return hit.data;
  const data = await load();
  await store.set('cache', key, { at: Date.now(), data }).catch(() => {});
  return data;
}
const ccMonth = (user, key, pull) => cached(`cc:${user.toLowerCase()}:${key}`, (at) => monthComplete(key, at) || recent(at, pull), () => chesscomMonth(user, key));
const liRecent = (user, pull) => cached(`li:${user.toLowerCase()}`, (at) => recent(at, pull), () => lichessRecent(user, 300));

async function loadGame(id) {
  const p = getProfile() || {};
  if (sourceOf(id) === 'lichess') {
    const raw = id.replace(/^li_/, '');
    const g = (p.lichess && (await liRecent(p.lichess).catch(() => [])).find((x) => x.id === raw)) || await lichessGame(id);
    if (!g) throw new Error('Lichess has no game with that id.');
    if (!lichessPlayable(g)) throw new Error('Only finished standard chess games can be reviewed.');
    return { ...lichessSummary(g, lichessPerspective(g, p.lichess)), pgn: g.pgn };
  }
  if (!p.chesscom) throw new Error('Add your chess.com username (top right) to open chess.com games.');
  const find = async (keys) => {
    for (const key of keys) {
      const g = (await ccMonth(p.chesscom, key).catch(() => [])).find((x) => x.url.endsWith(`/${id}`));
      if (g) return g;
    }
  };
  let g = await find(recentMonthKeys(3));
  if (!g) g = await find((await chesscomArchives(p.chesscom)).slice(0, 36));
  if (!g) throw new Error(`That game is not in ${p.chesscom}'s chess.com games. chess.com only shares games by player, so ${APP_NAME} can open your own games, not other people's.`);
  return { ...chesscomSummary(g, p.chesscom), pgn: g.pgn };
}

const running = new Map();

export default {
  mode: 'browser',
  async me() {
    return { app: APP_NAME, mode: 'browser', profile: getProfile(), coach: false, engine: gameEngine.label, depth: DEPTH };
  },

  async games(months = 2, { pull = false } = {}) {
    const p = getProfile() || {};
    const games = [], errors = [];
    if (p.chesscom) {
      for (const key of recentMonthKeys(months)) {
        try { games.push(...(await ccMonth(p.chesscom, key, pull)).filter(chesscomPlayable).map((g) => chesscomSummary(g, p.chesscom))); }
        catch (e) { errors.push(`chess.com: ${e.message}`); break; }
      }
    }
    if (p.lichess) {
      try { games.push(...(await liRecent(p.lichess, pull)).filter(lichessPlayable).map((g) => lichessSummary(g, p.lichess))); }
      catch (e) { errors.push(`Lichess: ${e.message}`); }
    }
    const index = await store.all('index').catch(() => ({}));
    games.sort((a, b) => b.endTime - a.endTime);
    return { games: games.map((g) => ({ ...g, reviewed: !!index[g.id], accuracy: index[g.id]?.accuracy ?? null })), errors };
  },

  // The engine pass, shared: leaving the page and coming back joins the same run.
  async analysis(id, onProgress = () => {}) {
    const saved = await store.get('reviews', id).catch(() => null);
    if (saved?.version === VERSION) return saved;
    if (!running.has(id)) {
      const listeners = new Set();
      const job = (async () => {
        const game = await loadGame(id);
        const a = await reviewGame(game, gameEngine, { book: await book(), depth: DEPTH, onProgress: (p) => listeners.forEach((fn) => fn(p)) });
        a.engine = gameEngine.label;
        await store.set('reviews', id, a);
        await store.set('index', id, { accuracy: a.accuracy[a.game.color === 'white' ? 'w' : 'b'], at: Date.now() });
        return a;
      })();
      running.set(id, { job, listeners });
      job.finally(() => running.delete(id)).catch(() => {});
    }
    const r = running.get(id);
    r.listeners.add(onProgress);
    try { return await r.job; } finally { r.listeners.delete(onProgress); }
  },

  async reviewStats() {
    const reviews = Object.values(await store.all('reviews').catch(() => ({})));
    return reviews.filter((a) => a.version === VERSION).map(gameStats);
  },

  async myPuzzles() {
    const reviews = Object.values(await store.all('reviews').catch(() => ({})));
    return minePuzzles(reviews.filter((a) => a.version === VERSION));
  },

  async eval(fen) {
    const c = new Chess(fen);
    if (c.isCheckmate()) return { eval: { mate: 0 }, text: 'Checkmate', best: null, line: [] };
    if (c.isDraw()) return { eval: { cp: 0 }, text: 'Draw', best: null, line: [] };
    const [top] = await liveEngine.analyse(fen, { depth: PHONE ? 12 : 14 });
    const ws = whiteScore(fen, top);
    return { eval: ws, text: formatScore(ws), best: top.pv[0], line: uciToSan(fen, top.pv, 8) };
  },
};
