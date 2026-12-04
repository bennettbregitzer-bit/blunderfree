#!/usr/bin/env node
// Append one entry to the player's chess notebook (LOG.md in the home folder).
//   node server/log.mjs <lesson|pattern|study|question|note> "<text>" [gameId] [ply]
import { appendFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cachedAnalysis } from './analyze.mjs';
import { HOME } from './home.mjs';

const LOG = join(HOME, 'LOG.md');
const KINDS = ['lesson', 'pattern', 'study', 'question', 'note'];

export async function logEntry(kind, text, gameId, ply) {
  kind = String(kind || '').toLowerCase();
  if (!KINDS.includes(kind)) throw new Error(`Kind must be one of: ${KINDS.join(', ')}`);
  text = String(text || '').replace(/\s+/g, ' ').replace(/[\u2013\u2014]/g, ',').trim();
  if (!text) throw new Error('Nothing to log.');
  let where = '';
  if (gameId) {
    const a = await cachedAnalysis(gameId);
    if (a) {
      const m = ply ? a.moves[Number(ply) - 1] : null;
      const move = m ? `, ${Math.ceil(m.ply / 2)}${m.color === 'w' ? '.' : '...'} ${m.san}` : '';
      where = ` · [vs ${a.game.opponent}${move}](${a.game.url})`;
    }
  }
  const day = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD, local time
  const existing = await readFile(LOG, 'utf8').catch(() => '');
  if (existing.includes(text)) return { duplicate: true, line: text };
  const line = `- **${day}** · ${kind}${where} · ${text}\n`;
  await appendFile(LOG, line);
  return { line };
}

// Recent notebook entries, for the coach's context.
export async function recentLog(n = 40) {
  const text = await readFile(LOG, 'utf8').catch(() => '');
  const entries = text.split('\n').filter((l) => l.startsWith('- **'));
  return entries.slice(-n).join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [, , kind, text, gameId, ply] = process.argv;
  try {
    const r = await logEntry(kind, text, gameId, ply);
    console.log(r.duplicate ? `Already in the notebook: ${r.line}` : `Logged: ${r.line.trim()}`);
  } catch (e) { console.log(`Not logged: ${e.message}`); process.exit(1); }
}
