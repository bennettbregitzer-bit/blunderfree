// BlunderFree server: the self-hosted version. Native Stockfish, the Claude coach, background
// reviews. Listens on this computer only (127.0.0.1); reach it from a phone through a private
// network like Tailscale, never by opening it to the Wi-Fi or the internet.
import express from 'express';
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { Chess } from 'chess.js';
import { Engine } from './engine.mjs';
import { recentGames, loadGame } from './games.mjs';
import { ensureHome, profile } from './home.mjs';
import { APP_NAME } from '../core/brand.mjs';
import { analyzeGame, cachedAnalysis, book, ANALYSIS_DIR } from './analyze.mjs';
import { minePuzzles } from '../core/puzzles.mjs';
import { gameStats } from '../core/insights.mjs';
import { coachNotes, loadCoach, ask, MODEL, deskCommand, studyAsk, loadStudy, listStudies, validStudyId } from './coach.mjs';
import { uciToSan } from '../core/classify.mjs';
import { whiteScore, formatScore, namedOpening } from '../core/lines.mjs';
import { startWatcher } from './watch.mjs';

const PORT = Number(process.env.PORT || 5177);
const HOST = process.env.HOST || '127.0.0.1';
const DIST = new URL('../dist/', import.meta.url).pathname;

const gameEngine = new Engine({ threads: 4, hash: 128 }); // whole-game passes
const liveEngine = new Engine({ threads: 2, hash: 64 });  // board exploring and line checks
await ensureHome();
book(); // warm the opening book

const app = express();
app.use(express.json());

const sse = (res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  return (data) => res.write(`data: ${JSON.stringify(data)}\n\n`);
};
const fail = (res, e) => res.status(500).json({ error: e.message || String(e) });

app.get('/api/me', async (req, res) => res.json({ app: APP_NAME, mode: 'server', profile: await profile(), coach: true, model: MODEL, engine: gameEngine.label }));

let watcher = null; // background reviews, started at the bottom

// pull=1: the player opened the app or swiped down, so fetch fresh and look for new games to
// review right away.
app.get('/api/games', async (req, res) => {
  try {
    const months = Math.min(12, Math.max(1, Number(req.query.months || 2)));
    const pull = req.query.pull === '1';
    const { games, errors } = await recentGames(months, { pull });
    if (pull) watcher?.sweepNow();
    const withState = await Promise.all(games.slice(0, months > 2 ? 3000 : 400).map(async (g) => {
      const a = await cachedAnalysis(g.id);
      return { ...g, reviewed: !!a, accuracy: a ? a.accuracy[g.color === 'white' ? 'w' : 'b'] : null };
    }));
    res.json({ games: withState, errors, reviewing: watcher?.reviewing || null });
  } catch (e) { fail(res, e); }
});

// Engine pass for one game, shared: the page and the background watcher join the same run.
const running = new Map();
function analysisJob(id) {
  if (!running.has(id)) {
    const listeners = new Set();
    const job = loadGame(id).then((game) => analyzeGame(game, gameEngine, (p) => listeners.forEach((fn) => fn(p))));
    running.set(id, { job, listeners });
    job.finally(() => running.delete(id)).catch(() => {});
  }
  return running.get(id);
}

// Engine pass, streamed: progress events, then the finished analysis. Cached after the first run.
app.get('/api/game/:id/analysis', async (req, res) => {
  const send = sse(res);
  try {
    let a = await cachedAnalysis(req.params.id);
    if (!a) {
      const r = analysisJob(req.params.id);
      const fn = (p) => send({ type: 'progress', ...p });
      r.listeners.add(fn);
      try { a = await r.job; } finally { r.listeners.delete(fn); }
    }
    send({ type: 'analysis', analysis: a });
  } catch (e) { send({ type: 'error', error: e.message }); }
  res.end();
});

// Claude's first read of the game (summary, whys, key moments). Cached after the first run.
app.get('/api/game/:id/coach', async (req, res) => {
  const send = sse(res);
  try {
    const a = await cachedAnalysis(req.params.id);
    if (!a) throw new Error('Run the engine pass first.');
    const coach = (await loadCoach(a.id))?.notes ? await loadCoach(a.id) : await coachNotes(a, liveEngine, { onEvent: send });
    send({ type: 'coach', coach: { ...coach, desk: deskCommand(coach.sessionId) } });
  } catch (e) { send({ type: 'error', error: e.message }); }
  res.end();
});

app.post('/api/game/:id/ask', async (req, res) => {
  const send = sse(res);
  try {
    const a = await cachedAnalysis(req.params.id);
    if (!a) throw new Error('Run the engine pass first.');
    const { question, ply = 0, variation = [] } = req.body || {};
    if (!question?.trim()) throw new Error('Empty question.');
    const base = ply === 0 ? a.startFen : a.moves[ply - 1]?.fenAfter;
    const c = new Chess(base);
    for (const san of variation) c.move(san);
    const message = await ask(a, liveEngine, { question: question.trim(), ply, variation, hereFen: c.fen() }, send);
    send({ type: 'answer', message });
  } catch (e) { send({ type: 'error', error: e.message }); }
  res.end();
});

// Insights: every reviewed game boiled down to counts.
async function allAnalyses() {
  const ids = (await readdir(ANALYSIS_DIR).catch(() => [])).filter((f) => f.endsWith('.json') && !f.endsWith('.coach.json')).map((f) => f.slice(0, -5));
  return (await Promise.all(ids.map(cachedAnalysis))).filter(Boolean);
}
app.get('/api/insights', async (req, res) => {
  try { res.json((await allAnalyses()).map(gameStats)); } catch (e) { fail(res, e); }
});

// Puzzles from every reviewed game, with the coach's one-line why where it wrote one.
app.get('/api/puzzles/mine', async (req, res) => {
  try {
    const analyses = await allAnalyses();
    const whys = {};
    await Promise.all(analyses.map(async (a) => { const c = await loadCoach(a.id); if (c?.notes?.whys) whys[a.id] = c.notes.whys; }));
    res.json(minePuzzles(analyses, whys));
  } catch (e) { fail(res, e); }
});

// Live eval while exploring moves on the board. path: the positions before this one, if the
// board got here from the start, so the reply can name the opening.
app.post('/api/eval', async (req, res) => {
  try {
    const { fen, path } = req.body;
    const c = new Chess(fen);
    const opening = Array.isArray(path) ? namedOpening(await book(), [...path, fen]) : undefined;
    if (c.isCheckmate()) return res.json({ eval: { mate: 0 }, text: 'Checkmate', best: null, line: [], opening });
    if (c.isDraw()) return res.json({ eval: { cp: 0 }, text: 'Draw', best: null, line: [], opening });
    const [top] = await liveEngine.analyse(fen, { depth: 15 });
    const ws = whiteScore(fen, top);
    res.json({ eval: ws, text: formatScore(ws), best: top.pv[0], line: uciToSan(fen, top.pv, 8), opening });
  } catch (e) { fail(res, e); }
});

// The Coach tab: open conversations with the board.
app.get('/api/coach', async (req, res) => {
  try { res.json(await listStudies()); } catch (e) { fail(res, e); }
});
app.get('/api/coach/:id', async (req, res) => {
  const s = await loadStudy(req.params.id);
  if (!s) return res.status(404).json({ error: 'No such conversation.' });
  res.json(s);
});
app.post('/api/coach/ask', async (req, res) => {
  const send = sse(res);
  try {
    const { id, question, board = {} } = req.body || {};
    if (!question?.trim()) throw new Error('Empty question.');
    if (id && !validStudyId(id)) throw new Error('Bad conversation id.');
    if (board.fen) new Chess(board.fen); // throws on a broken position
    // The coach sees what the player actually plays, on a new conversation only.
    const games = id ? null : await recentGames(6).then((r) => r.games).catch(() => null);
    const out = await studyAsk({ id, question: question.trim(), board, games }, liveEngine, send);
    send({ type: 'answer', ...out });
  } catch (e) { send({ type: 'error', error: e.message }); }
  res.end();
});

if (existsSync(DIST)) {
  app.use(express.static(DIST));
  app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(DIST + 'index.html'));
}

app.listen(PORT, HOST, () => console.log(`${APP_NAME} on http://${HOST}:${PORT}`));
watcher = startWatcher({ analyse: (id) => analysisJob(id).job, coach: (a) => coachNotes(a, liveEngine) });
const stop = () => { gameEngine.quit(); liveEngine.quit(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
