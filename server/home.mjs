// The player's home folder: profile, coach context, notebook and cached data. Kept outside the
// code so the code can be shared and the person stays private.
//   CHESS_HOME (env)  defaults to app/player/, created from player.example/ on first run.
//   Run the server with CHESS_HOME pointing anywhere else to keep your files there.
import { readFile, mkdir, cp, access } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const APP_ROOT = new URL('../', import.meta.url).pathname;
// A coach session reopened in a terminal runs the tools from the home folder itself, so a
// profile.json in the current folder also marks it as home.
export const HOME = process.env.CHESS_HOME
  || (existsSync(join(process.cwd(), 'profile.json')) ? process.cwd() : join(APP_ROOT, 'player'));
export const DATA = join(HOME, 'data');
export const REVIEWS = join(DATA, 'review-room');

// First run: copy the example profile, context and notebook into place.
export async function ensureHome() {
  try { await access(join(HOME, 'profile.json')); } catch {
    await mkdir(HOME, { recursive: true });
    await cp(join(APP_ROOT, 'player.example'), HOME, { recursive: true, force: false, errorOnExist: false });
  }
  await mkdir(DATA, { recursive: true });
}

// { name, chesscom, lichess }. Read fresh each time so edits apply without a restart.
export async function profile() {
  let p = {};
  try { p = JSON.parse(await readFile(join(HOME, 'profile.json'), 'utf8')); } catch {}
  return {
    name: p.name || 'the player',
    chesscom: p.chesscom || process.env.CHESS_USER || null,
    lichess: p.lichess || null,
  };
}
