// Background reviews. Every minute, look for games the player finished recently and run the
// engine pass and the coach's notes on them, so a game is ready by the time it is opened.
// One game at a time, newest first. Each coach pass uses Claude on the subscription, so only
// recent games are picked up (REVIEW_WINDOW_HOURS), never the whole history.
import { recentGames } from './games.mjs';
import { cachedAnalysis } from './analyze.mjs';
import { loadCoach } from './coach.mjs';

const EVERY_MS = Number(process.env.WATCH_MINUTES || 1) * 60_000;
const WINDOW_MS = Number(process.env.REVIEW_WINDOW_HOURS || 24) * 3_600_000;
const MAX_TRIES = 2;

const log = (...a) => console.log(new Date().toISOString(), '[watch]', ...a);

export function startWatcher({ analyse, coach }) {
  if (process.env.WATCH === 'off') { log('off (WATCH=off)'); return null; }
  const failures = new Map(); // game id -> failed attempts, so a broken game is not retried forever
  let busy = false;
  const state = { reviewing: null }; // the game being reviewed right now, for the game list

  async function sweep() {
    if (busy) return;
    busy = true;
    try {
      const since = Date.now() - WINDOW_MS;
      const games = (await recentGames(2)).games.filter((g) => g.endTime * 1000 >= since);
      for (const g of games) {
        if ((failures.get(g.id) || 0) >= MAX_TRIES) continue;
        try {
          let a = await cachedAnalysis(g.id);
          const hadCoach = !!(await loadCoach(g.id))?.notes;
          if (a && hadCoach) continue;
          const t0 = Date.now();
          state.reviewing = g.id;
          if (!a) a = await analyse(g.id);
          if (!hadCoach) await coach(a);
          log(`reviewed ${g.id} vs ${g.opponent} (${g.result}) in ${Math.round((Date.now() - t0) / 1000)}s`);
        } catch (e) {
          failures.set(g.id, (failures.get(g.id) || 0) + 1);
          log(`failed ${g.id}: ${e.message}`);
        }
      }
    } catch (e) {
      log(`sweep failed: ${e.message}`);
    } finally {
      busy = false;
      state.reviewing = null;
    }
  }

  log(`on: every ${EVERY_MS / 60_000} min, games from the last ${WINDOW_MS / 3_600_000} h`);
  setTimeout(sweep, 15_000).unref();
  setInterval(sweep, EVERY_MS).unref();
  // sweepNow: the player just pulled, so look now instead of waiting for the next minute.
  return { sweepNow: () => { sweep(); }, get reviewing() { return state.reviewing; } };
}
