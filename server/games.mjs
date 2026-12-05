// Games for the server: the shared fetchers in core/sources.mjs plus a cache on disk.
// chess.com months are saved as <user>-YYYY-MM.json (the same files review.py reads).
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { DATA, profile } from './home.mjs';
import {
  monthComplete, recentMonthKeys, sourceOf, chesscomSummary, chesscomMonth, chesscomArchives, chesscomPlayable,
  lichessSummary, lichessRecent, lichessGame, lichessPlayable, lichessPerspective,
} from '../core/sources.mjs';

// chess.com asks API users to identify themselves.
const UA = { 'User-Agent': 'BlunderFree self-hosted' };
const ua = (url, init = {}) => fetch(url, { ...init, headers: { ...UA, ...(init.headers || {}) } });

const FRESH_MS = 55_000;  // the background check runs every minute
const PULL_MS = 10_000;   // a pull (opening the app, swiping down) only reuses a copy this new
// fresh(savedAtMs) says whether a saved copy can be used as is.
async function cached(file, fresh, load) {
  try {
    const s = await stat(file);
    if (fresh(s.mtimeMs)) return JSON.parse(await readFile(file, 'utf8'));
  } catch {}
  const data = await load();
  await mkdir(DATA, { recursive: true });
  await writeFile(file, JSON.stringify(data));
  return data;
}

const recent = (at, pull) => Date.now() - at < (pull ? PULL_MS : FRESH_MS);
const ccMonth = (user, key, pull) => cached(join(DATA, `${user.toLowerCase()}-${key}.json`),
  (at) => monthComplete(key, at) || recent(at, pull), () => chesscomMonth(user, key, ua));
const liRecent = (user, pull) => cached(join(DATA, `lichess-${user.toLowerCase()}.json`), (at) => recent(at, pull), () => lichessRecent(user, 300, ua));

// Recent games from every linked account, newest first. A failing source does not hide the other.
// pull: the player asked for the latest (opened the app, swiped down), so fetch fresh.
export async function recentGames(months = 2, { pull = false } = {}) {
  const p = await profile();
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
  return { games: games.sort((a, b) => b.endTime - a.endTime), errors };
}

// Full game (summary plus PGN) by id.
export async function loadGame(id) {
  const p = await profile();
  if (sourceOf(id) === 'lichess') {
    const raw = String(id).replace(/^li_/, '');
    const g = p.lichess && (await liRecent(p.lichess).catch(() => [])).find((x) => x.id === raw) || await lichessGame(id, ua);
    if (!g) throw new Error('Lichess has no game with that id.');
    if (!lichessPlayable(g)) throw new Error('Only finished standard chess games can be reviewed.');
    return { ...lichessSummary(g, lichessPerspective(g, p.lichess)), pgn: g.pgn };
  }
  if (!p.chesscom) throw new Error('Add your chess.com username to profile.json to open chess.com games.');
  const find = async (keys) => {
    for (const key of keys) {
      const g = (await ccMonth(p.chesscom, key).catch(() => [])).find((x) => x.url.endsWith(`/${id}`));
      if (g) return g;
    }
  };
  let g = await find(recentMonthKeys(3));
  if (!g) g = await find((await chesscomArchives(p.chesscom, ua)).slice(0, 36));
  if (!g) throw new Error(`That game is not in ${p.chesscom}'s chess.com games. chess.com only shares games by player, so BlunderFree can open your own games, not other people's.`);
  return { ...chesscomSummary(g, p.chesscom), pgn: g.pgn };
}
