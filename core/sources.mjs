// Where games come from: chess.com's public data feed and Lichess's public API. Both are free,
// need no login, and allow calls straight from a browser. Fetching and summarizing live here;
// caching is the caller's job (files on a computer, browser storage on the website).
//
// Game ids: chess.com ids are numbers ("188723114720"). Lichess ids get a prefix ("li_q3MpYKHV")
// so the two can never collide.

export const monthKey = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
export const recentMonthKeys = (n, now = new Date()) =>
  Array.from({ length: n }, (_, i) => monthKey(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))));

// A saved month is complete only if it was fetched after the month ended (plus a day, for
// games finishing around midnight). Before that it needs refreshing like the current month.
export function monthComplete(key, fetchedAt) {
  const [y, m] = key.split('-').map(Number);
  return fetchedAt > Date.UTC(y, m, 1) + 86_400_000;
}

export const sourceOf = (id) => (String(id).startsWith('li_') ? 'lichess' : 'chesscom');

// A pasted link or id -> a game id, or null.
export function parseGameRef(input) {
  const s = String(input || '').trim();
  const li = s.match(/lichess\.org\/(?:game\/export\/)?(?!training|analysis|practice|tutorial)([A-Za-z0-9]{8})(?:[A-Za-z0-9]{4})?\b/) || s.match(/^li_([A-Za-z0-9]{8})$/);
  if (li) return `li_${li[1]}`;
  const cc = s.match(/(\d{6,})/);
  return cc ? cc[1] : null;
}

async function json(fetchImpl, url, init) {
  const res = await fetchImpl(url, init);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return res.json();
}

// ---------- chess.com ----------

const DRAWS = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'];

export function chesscomSummary(g, user) {
  const me = g.white.username.toLowerCase() === user.toLowerCase() ? 'white' : 'black';
  const opp = me === 'white' ? g.black : g.white;
  const mine = g[me];
  const result = mine.result === 'win' ? 'win' : DRAWS.includes(mine.result) ? 'draw' : 'loss';
  return {
    id: g.url.match(/(\d{6,})/)?.[1], source: 'chesscom', url: g.url, endTime: g.end_time,
    timeClass: g.time_class, timeControl: g.time_control,
    color: me, myName: mine.username, myRating: mine.rating, opponent: opp.username, oppRating: opp.rating,
    result, how: result === 'win' ? opp.result : mine.result,
    opening: decodeURIComponent((g.eco || '').split('/').pop() || '').replace(/-/g, ' '),
    rules: g.rules,
  };
}

// One month of a player's games, raw, as chess.com sends them.
export async function chesscomMonth(user, key, fetchImpl = fetch) {
  const [y, m] = key.split('-');
  const data = await json(fetchImpl, `https://api.chess.com/pub/player/${encodeURIComponent(user.toLowerCase())}/games/${y}/${m}`);
  return data?.games || [];
}

// Every month the player has games in, newest first ("2026-12", ...).
export async function chesscomArchives(user, fetchImpl = fetch) {
  const data = await json(fetchImpl, `https://api.chess.com/pub/player/${encodeURIComponent(user.toLowerCase())}/games/archives`);
  if (!data) throw new Error(`chess.com has no player called ${user}.`);
  return (data.archives || []).map((u) => u.split('/').slice(-2).join('-')).reverse();
}

export const chesscomPlayable = (g) => g.rules === 'chess' && g.pgn;

// ---------- Lichess ----------

const LI_HOW = { mate: 'checkmated', resign: 'resigned', outoftime: 'timeout', timeout: 'abandoned', stalemate: 'stalemate', draw: 'agreed' };
const LI_SPEED = { ultraBullet: 'bullet', correspondence: 'daily' };

export function lichessSummary(g, user) {
  const name = (p) => p.user?.name || (p.aiLevel ? `Stockfish level ${p.aiLevel}` : 'Anonymous');
  const me = name(g.players.white).toLowerCase() === String(user).toLowerCase() ? 'white' : 'black';
  const mine = g.players[me];
  const opp = g.players[me === 'white' ? 'black' : 'white'];
  const result = g.winner ? (g.winner === me ? 'win' : 'loss') : 'draw';
  return {
    id: `li_${g.id}`, source: 'lichess', url: `https://lichess.org/${g.id}`,
    endTime: Math.floor((g.lastMoveAt || g.createdAt) / 1000),
    timeClass: LI_SPEED[g.speed] || g.speed, timeControl: g.clock ? `${g.clock.initial}+${g.clock.increment}` : '',
    color: me, myName: name(mine), myRating: mine.rating, opponent: name(opp), oppRating: opp.rating,
    result, how: LI_HOW[g.status] || g.status, opening: g.opening?.name || '',
    rules: g.variant === 'standard' ? 'chess' : g.variant,
  };
}

const LI_PARAMS = 'pgnInJson=true&clocks=true&opening=true&evals=false';
export const lichessPlayable = (g) => g.variant === 'standard' && g.pgn && !['created', 'started', 'aborted', 'noStart'].includes(g.status);

// A player's latest games, raw (Lichess sends one JSON object per line).
export async function lichessRecent(user, max = 60, fetchImpl = fetch) {
  const res = await fetchImpl(`https://lichess.org/api/games/user/${encodeURIComponent(user)}?max=${max}&${LI_PARAMS}`,
    { headers: { Accept: 'application/x-ndjson' } });
  if (res.status === 404) throw new Error(`Lichess has no player called ${user}.`);
  if (!res.ok) throw new Error(`lichess.org answered ${res.status}`);
  return (await res.text()).split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

// Any Lichess game by id, anyone's.
export async function lichessGame(id, fetchImpl = fetch) {
  const raw = String(id).replace(/^li_/, '');
  return json(fetchImpl, `https://lichess.org/game/export/${raw}?${LI_PARAMS}`, { headers: { Accept: 'application/json' } });
}

// The player name to judge a Lichess game from: the profile's Lichess name if they played,
// otherwise White.
export function lichessPerspective(g, profileUser) {
  const names = ['white', 'black'].map((c) => g.players[c].user?.name?.toLowerCase());
  return profileUser && names.includes(profileUser.toLowerCase()) ? profileUser : g.players.white.user?.name || 'white';
}
