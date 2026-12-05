// The coach: Claude Code run headless on the player's own Claude subscription (no API key).
// It is walled off from the rest of the OS: no settings, hooks, memory, CLAUDE.md or MCP servers,
// and its only tool is `node check.mjs` (legality + Stockfish). One Claude session per game, so
// follow-up questions remember the game and the earlier answers.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { ANALYSIS_DIR } from './analyze.mjs';
import { resolveTags, resolveStudyTags, formatScore } from '../core/lines.mjs';
import { summarize } from '../core/insights.mjs';
import { book } from './analyze.mjs';
import { recentLog } from './log.mjs';
import { HOME, DATA, profile } from './home.mjs';

const CHESS_DIR = HOME; // the coach runs from the player's home folder
const CONTEXT = join(HOME, 'context.md');
const SERVER_DIR = new URL('./', import.meta.url).pathname;
const CHECK = `node ${join(SERVER_DIR, 'check.mjs')}`;
const LOG_CMD = `node ${join(SERVER_DIR, 'log.mjs')}`;
// The coach's instructions: the player's own copy in the home folder if they wrote one, else the
// shipped one. COACH.md for game reviews, STUDY.md for the open Coach tab.
const instructions = (file) => (existsSync(join(HOME, file)) ? join(HOME, file) : new URL(`../coach/${file}`, import.meta.url).pathname);
async function systemPrompt(file = 'COACH.md') {
  const p = await profile();
  return (await readFile(instructions(file), 'utf8')).replaceAll('{{NAME}}', p.name).replaceAll('{{CHECK}}', CHECK).replaceAll('{{LOG}}', LOG_CMD);
}
export const MODEL = process.env.COACH_MODEL || 'opus';
const EFFORT = process.env.COACH_EFFORT || 'medium';
const CLAUDE = process.env.CLAUDE_BIN || join(process.env.HOME, '.local/bin/claude');

// How to reopen a game's coach conversation as a full desk session in a terminal.
export const deskCommand = (sessionId) => `cd ${JSON.stringify(HOME)} && claude --resume ${sessionId}`;

const coachFile = (id) => join(ANALYSIS_DIR, `${id}.coach.json`);
export async function loadCoach(id) {
  try { return JSON.parse(await readFile(coachFile(id), 'utf8')); } catch { return null; }
}
async function saveCoach(id, data) {
  await mkdir(ANALYSIS_DIR, { recursive: true });
  await writeFile(coachFile(id), JSON.stringify(data, null, 1));
}

const scoreText = (s) => (s ? formatScore(s) : '');
const PIECE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
function materialText(fen, me, name) {
  const board = fen.split(' ')[0];
  let d = 0;
  for (const ch of board) {
    const v = PIECE_VALUE[ch.toLowerCase()];
    if (v === undefined) continue;
    d += (ch === ch.toUpperCase() ? 1 : -1) * v;
  }
  if (me === 'b') d = -d;
  return d === 0 ? 'even' : d > 0 ? `${name} +${d}` : `${name} ${d}`;
}
function moveNo(m) { return `${Math.ceil(m.ply / 2)}${m.color === 'w' ? '.' : '...'} ${m.san}`; }

export function gameBrief(a, name = 'the player') {
  const g = a.game;
  const NAME = name.toUpperCase();
  const me = g.color === 'white' ? 'w' : 'b';
  const rows = a.moves.map((m) => [
    m.ply, moveNo(m), m.color === me ? NAME : 'opp', m.captured ? `took ${m.captured}` : '', materialText(m.fenAfter, me, name), m.cls, m.loss.toFixed(3), scoreText(m.evalAfter),
    m.best.san, m.best.line.slice(0, 6).join(' '), scoreText(m.best.eval), m.best.fact || '', m.damage || '',
    m.reply.slice(0, 4).join(' '), m.clock != null ? `${Math.floor(m.clock / 60)}:${String(Math.floor(m.clock % 60)).padStart(2, '0')}` : '',
    m.fenBefore,
  ].join(' | '));
  return `Game ${a.id}: ${name} (${g.color}, ${g.myRating}) vs ${g.opponent} (${g.oppRating}), ${g.timeClass}, result for ${name}: ${g.result}${g.how ? ` (${g.how})` : ''}.
Opening: ${a.opening ? `${a.opening.eco} ${a.opening.name}` : g.opening || 'unknown'}. Accuracy: white ${a.accuracy.w}, black ${a.accuracy.b}.
Labels (chess.com style): book, forced, best, excellent, good, inaccuracy, mistake, miss, blunder, great (only move that keeps the result), brilliant (sound sacrifice).
Evals are from White's side, Stockfish depth ${a.depth}.

ply | move | who | capture | material after (${name}'s side) | label | expected points lost | eval after | engine best | best line | eval of best | best line wins | what the played move cost | opponent's best reply after it | clock left | FEN before the move
${rows.join('\n')}`;
}

// Run one Claude turn. Streams text deltas to onEvent; resolves with the final text.
async function runClaude({ prompt, sessionId, resume, onEvent = () => {}, instructionsFile }) {
  const system = await systemPrompt(instructionsFile);
  return new Promise((resolve, reject) => {
    const args = ['-p', '--setting-sources', '', '--strict-mcp-config', '--tools', 'Bash,Read',
      // The legacy relative paths keep coach sessions started before the move working.
      '--allowedTools', `Bash(${CHECK}:*)`, `Bash(${LOG_CMD}:*)`, 'Bash(node app/server/check.mjs:*)', 'Bash(node app/server/log.mjs:*)', 'Read',
      '--model', MODEL, '--effort', EFFORT, '--system-prompt', system, '--output-format', 'stream-json', '--verbose', '--include-partial-messages'];
    if (resume) args.push('--resume', sessionId); else args.push('--session-id', sessionId);
    const child = spawn(CLAUDE, args, {
      cwd: CHESS_DIR,
      env: { ...process.env, CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    child.stdin.end(prompt);
    let buf = '', err = '', final = null, text = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buf += chunk;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
        let ev; try { ev = JSON.parse(line); } catch { continue; }
        if (ev.type === 'stream_event') {
          const e = ev.event;
          if (e?.type === 'content_block_delta' && e.delta?.type === 'text_delta') { text += e.delta.text; onEvent({ type: 'delta', text: e.delta.text }); }
          if (e?.type === 'content_block_start' && e.content_block?.type === 'tool_use') { text = ''; onEvent({ type: 'reset' }); onEvent({ type: 'status', text: 'Checking with Stockfish' }); }
        } else if (ev.type === 'assistant') {
          for (const block of ev.message?.content || []) {
            const cmd = block.type === 'tool_use' ? String(block.input?.command || '') : '';
            if (cmd.includes('log.mjs')) {
              const m = cmd.match(/log\.mjs\s+(\w+)\s+(?:"([^"]*)"|'([^']*)')/);
              onEvent({ type: 'logged', kind: m?.[1] || 'note', text: m?.[2] ?? m?.[3] ?? '' });
            }
          }
        } else if (ev.type === 'result') {
          final = ev;
        }
      }
    });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (final && !final.is_error) resolve(final.result ?? text);
      else reject(new Error(final?.result || err.trim() || `claude exited with code ${code}`));
    });
  });
}

// Check every board tag; if any line is illegal, ask Claude once to fix it in the same session.
async function grounded({ text, sessionId, analysis, hereFen, engine, onEvent }) {
  let r = await resolveTags(text, { analysis, hereFen, engine });
  if (r.problems.length) {
    onEvent({ type: 'status', text: 'Fixing a line that did not check out' });
    onEvent({ type: 'reset' });
    const fixed = await runClaude({
      sessionId, resume: true, onEvent,
      prompt: `The site checked your answer and these board tags failed:\n${r.problems.join('\n')}\nRun the check tool on each line, then send your whole answer again with only lines that pass. Same format as before.`,
    });
    r = await resolveTags(fixed, { analysis, hereFen, engine });
    r.problems = r.problems.map((p) => `removed: ${p}`);
  }
  return r;
}

const inFlight = new Map();

// First pass on a game: summary, a one-line why for the player's moves, key moments.
export function coachNotes(analysis, engine, { onEvent = () => {} } = {}) {
  if (inFlight.has(analysis.id)) return inFlight.get(analysis.id);
  const job = (async () => {
    const existing = await loadCoach(analysis.id);
    if (existing?.notes) return existing;
    const context = await readFile(CONTEXT, 'utf8').catch(() => '');
    const notebook = await recentLog(40);
    const { name } = await profile();
    const sessionId = randomUUID();
    const me = analysis.game.color === 'white' ? 'w' : 'b';
    const wantWhy = analysis.moves.filter((m) => (m.color === me && !['book', 'forced'].includes(m.cls))
      || ['brilliant', 'great', 'mistake', 'miss', 'blunder'].includes(m.cls)).map((m) => m.ply);
    const prompt = `${context}\n\nRecent notebook entries (LOG.md):\n${notebook || '(empty so far)'}\n\n${gameBrief(analysis, name)}

Write ${name}'s review of this game. Return ONLY a JSON object, no prose around it, shaped like:
{
  "summary": "3 to 4 sentences: how the game went and the one thing that decided it, tied to their patterns above when it genuinely fits",
  "lesson": "one sentence: the habit to take from this game",
  "moments": [ { "ply": 23, "title": "3 to 6 words", "text": "2 to 3 sentences with a [[line ...]] tag showing the better idea" } ],
  "whys": { "23": "one sentence" }
}
moments: the 2 to 4 turning points, in game order. whys: one sentence for each of these half-moves: ${wantWhy.join(', ')}. For ${name}'s good moves say what the move does. For their weaker moves say what it missed or allowed, and why the engine move is better. For the opponent's errors say what ${name} could have punished. Do not repeat the label or the eval number; the screen already shows them. Check every line with the tool before using it.`;
    onEvent({ type: 'status', text: 'Claude is reading the game' });
    const raw = await runClaude({ prompt, sessionId });
    const json = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
    // Ground the moment lines. If any fail, ask Claude once to fix them, then drop what still fails.
    let moments = [];
    const check = async (list) => {
      const out = [];
      for (const m of list || []) {
        const r = await resolveTags(m.text, { analysis, engine });
        out.push({ ...m, text: r.text, tags: r.tags, problems: r.problems });
      }
      return out;
    };
    moments = await check(json.moments);
    const problems = moments.flatMap((m) => m.problems);
    if (problems.length) {
      onEvent({ type: 'status', text: 'Fixing a line that did not check out' });
      const fixedRaw = await runClaude({ sessionId, resume: true,
        prompt: `The site checked your moments and these board tags failed:\n${problems.join('\n')}\nRun the check tool on each, then return the moments array again as JSON only: [ { "ply", "title", "text" } ]. Keep the rest of each text, rewrite the sentences around a fixed line so they still read right.` });
      try {
        const fixed = JSON.parse(fixedRaw.slice(fixedRaw.indexOf('['), fixedRaw.lastIndexOf(']') + 1));
        moments = (await check(fixed)).map((m) => ({ ...m, problems: m.problems.map((p) => `removed: ${p}`) }));
      } catch {}
    }
    const whys = {};
    for (const [ply, t] of Object.entries(json.whys || {})) whys[ply] = String(t).replace(/\[\[[^\]]*\]\]/g, '').trim();
    const data = { sessionId, model: MODEL, notes: { summary: json.summary, lesson: json.lesson, moments, whys }, chat: [] };
    await saveCoach(analysis.id, data);
    return data;
  })();
  inFlight.set(analysis.id, job);
  job.finally(() => inFlight.delete(analysis.id)).catch(() => {});
  return job;
}

// A question from the chat panel, about whatever the player is looking at.
export async function ask(analysis, engine, { question, ply, variation = [], hereFen }, onEvent = () => {}) {
  const coach = await coachNotes(analysis, engine, { onEvent });
  const { name } = await profile();
  const where = ply === 0 ? 'the starting position' : `after half-move ${ply} (${moveNo(analysis.moves[ply - 1])})`;
  const prompt = `${name} is looking at the position ${where}${variation.length ? `, then they tried these moves on the board: ${variation.join(' ')}` : ''}.
Current position (FEN): ${hereFen}
Game id: ${analysis.id}. They are looking at half-move ${ply}.
Their message: ${question}

Answer in under 120 words unless the question needs more. If they ask you to log or remember something, use the notebook tool with this game id and half-move. Check every line with the tool first. Use [[line here: ...]] for lines that start from the position they are looking at.`;
  onEvent({ type: 'status', text: 'Claude is thinking' });
  const logged = [];
  const relay = (e) => { if (e.type === 'logged') logged.push({ kind: e.kind, text: e.text }); onEvent(e); };
  const raw = await runClaude({ prompt, sessionId: coach.sessionId, resume: true, onEvent: relay });
  const r = await grounded({ text: raw, sessionId: coach.sessionId, analysis, hereFen, engine, onEvent });
  const now = new Date().toISOString();
  coach.chat.push({ role: 'user', text: question, ply, variation, at: now });
  coach.chat.push({ role: 'coach', text: r.text, tags: r.tags, problems: r.problems, logged, at: now });
  await saveCoach(analysis.id, coach);
  return coach.chat.at(-1);
}

// ---------- The Coach tab: open conversations with a board, not tied to a game ----------
// One Claude session per conversation (its id is the session id), saved as data/coach-chats/<id>.json.

const STUDY_DIR = join(DATA, 'coach-chats');
const studyFile = (id) => join(STUDY_DIR, `${id}.json`);
export const validStudyId = (id) => /^[0-9a-f-]{36}$/.test(String(id || ''));

export async function loadStudy(id) {
  if (!validStudyId(id)) return null;
  try { return JSON.parse(await readFile(studyFile(id), 'utf8')); } catch { return null; }
}
async function saveStudy(s) {
  await mkdir(STUDY_DIR, { recursive: true });
  await writeFile(studyFile(s.id), JSON.stringify(s, null, 1));
}
export async function listStudies() {
  const files = (await readdir(STUDY_DIR).catch(() => [])).filter((f) => f.endsWith('.json'));
  const all = await Promise.all(files.map((f) => loadStudy(f.slice(0, -5))));
  return all.filter(Boolean).map((s) => ({ id: s.id, title: s.title, updated: s.updated, messages: s.chat.length }))
    .sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
}

// What the player actually plays: opening families by color, with scores, from recent games.
export function repertoireText(games, name) {
  if (!games?.length) return '';
  const { openings, byColor, record } = summarize(games, []);
  const pct = (x) => `${Math.round(x * 100)}%`;
  const side = (color) => openings.filter((o) => o.color === color).slice(0, 8)
    .map((o) => `  ${o.name}: ${o.games} games, scores ${pct(o.score)} (${o.win}W ${o.draw}D ${o.loss}L)`).join('\n');
  return `${name}'s openings over their last ${record.games} games (scores count a draw as half):
As White (${byColor.white.games} games, ${pct(byColor.white.score ?? 0)}):
${side('white')}
As Black (${byColor.black.games} games, ${pct(byColor.black.score ?? 0)}):
${side('black')}`;
}

// One message in a Coach tab conversation. board: { fen, moves } where moves (SAN) lead from the
// starting position to fen when the player got there by moving pieces from the start.
export async function studyAsk({ id, question, board = {}, games }, engine, onEvent = () => {}) {
  const { name } = await profile();
  const existing = id ? await loadStudy(id) : null;
  if (id && !existing) throw new Error('That conversation is gone.');
  const study = existing || { id: randomUUID(), title: question.replace(/\s+/g, ' ').slice(0, 70), created: new Date().toISOString(), chat: [] };
  const fen = board.fen || null;
  const path = Array.isArray(board.moves) && board.moves.length ? board.moves.join(' ') : '';
  const where = !fen ? 'The board shows the starting position.'
    : `The board on ${name}'s screen shows this position (FEN): ${fen}${path ? `\nThey reached it from the starting position with: ${path}` : ''}`;
  let prompt = `${where}\n\nTheir message: ${question}`;
  if (!existing) {
    const context = await readFile(CONTEXT, 'utf8').catch(() => '');
    const notebook = await recentLog(30);
    prompt = `${context}\n\nRecent notebook entries (LOG.md):\n${notebook || '(empty so far)'}\n\n${repertoireText(games, name)}\n\n${prompt}`;
  }
  onEvent({ type: 'status', text: 'Claude is thinking' });
  const logged = [];
  const relay = (e) => { if (e.type === 'logged') logged.push({ kind: e.kind, text: e.text }); onEvent(e); };
  const run = (p, resume) => runClaude({ prompt: p, sessionId: study.id, resume, onEvent: relay, instructionsFile: 'STUDY.md' });
  const raw = await run(prompt, !!existing);
  const opts = { hereFen: fen, engine, book: await book() };
  let r = await resolveStudyTags(raw, opts);
  if (r.problems.length) {
    onEvent({ type: 'status', text: 'Fixing a line that did not check out' });
    onEvent({ type: 'reset' });
    const fixed = await run(`The site checked your answer and these board tags failed:\n${r.problems.join('\n')}\nRun the check tool on each line, then send your whole answer again with only lines that pass. Same format as before.`, true);
    r = await resolveStudyTags(fixed, opts);
    r.problems = r.problems.map((p) => `removed: ${p}`);
  }
  const now = new Date().toISOString();
  study.chat.push({ role: 'user', text: question, board: { fen, moves: board.moves || [] }, at: now });
  study.chat.push({ role: 'coach', text: r.text, tags: r.tags, problems: r.problems, logged, at: now });
  study.updated = now;
  await saveStudy(study);
  return { id: study.id, title: study.title, message: study.chat.at(-1) };
}
