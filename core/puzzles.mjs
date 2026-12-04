// Puzzles: from the player's own reviewed games, and from the Lichess puzzle database.
// Pure logic, shared by the website and the self-hosted version. Progress is stored by the page.
import { Chess } from 'chess.js';
import { expectedPoints, flip } from './classify.mjs';

// ---------- Puzzles from your own games ----------

// A position becomes a puzzle when you made a mistake, blunder or miss there and the engine's
// move was clearly better than the second choice (so there is one answer worth finding).
const PUZZLE_CLASSES = new Set(['mistake', 'blunder', 'miss']);

export function minePuzzles(analyses, whys = {}) {
  const out = [];
  for (const a of analyses) {
    if (!a?.moves) continue;
    const me = a.game.color === 'white' ? 'w' : 'b';
    const board = new Chess(a.startFen);
    for (const m of a.moves) {
      const fenBefore = board.fen();
      try { board.move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] }); } catch { break; }
      if (m.color !== me || !PUZZLE_CLASSES.has(m.cls) || !m.best?.uci || m.best.uci === m.uci) continue;
      const rating = Number(a.game.myRating) || 1200;
      // The answer must stand out: second choice at least 0.10 expected points worse, or none.
      if (m.second?.eval && m.best.eval) {
        const pov = (s) => (me === 'w' ? s : flip(s));
        const gap = expectedPoints(pov(m.best.eval), rating) - expectedPoints(pov(m.second.eval), rating);
        if (gap < 0.1) continue;
      }
      out.push({
        id: `${a.id}:${m.ply}`, gameId: a.id, ply: m.ply, fen: fenBefore, color: me,
        answer: m.best.uci, answerSan: m.best.san, line: m.best.line, bestEval: m.best.eval,
        played: m.san, cls: m.cls, fact: m.best.fact || '', damage: m.damage || '',
        why: whys[a.id]?.[m.ply] || '',
        opponent: a.game.opponent, url: a.game.url, endTime: a.game.endTime, rating,
      });
    }
  }
  return out.sort((x, y) => (y.endTime || 0) - (x.endTime || 0));
}

// Is a move other than the engine's first choice still good enough? evalAfter is the engine's
// score (White's view) after the tried move; good enough means within 0.03 expected points.
export function closeEnough(puzzle, evalAfterWhite) {
  const pov = (s) => (puzzle.color === 'w' ? s : flip(s));
  return expectedPoints(pov(puzzle.bestEval), puzzle.rating) - expectedPoints(pov(evalAfterWhite), puzzle.rating) <= 0.03;
}

// Spaced repetition (Leitner boxes): solved first try moves a puzzle up a box and further out;
// a miss sends it back to box 1, due tomorrow.
const DAY = 86_400_000;
const INTERVALS = [0, 1, 3, 7, 21, 60];
export function schedule(card = { box: 0, due: 0 }, solvedFirstTry, now = Date.now()) {
  const box = solvedFirstTry ? Math.min(card.box + 1, INTERVALS.length - 1) : 1;
  return { box, due: now + INTERVALS[box] * DAY, last: now, solved: (card.solved || 0) + (solvedFirstTry ? 1 : 0), seen: (card.seen || 0) + 1 };
}
export const isDue = (card, now = Date.now()) => !card || card.due <= now;

// ---------- Lichess puzzles ----------
// A row is [id, fen, moves, rating, themes]. The first move is the opponent's, played to set up
// the puzzle; then the solver and the opponent alternate, solver first.

export function lichessPuzzle(row) {
  const [id, fen, moves, rating, themes] = row;
  const uci = moves.split(' ');
  const c = new Chess(fen);
  const setup = c.move({ from: uci[0].slice(0, 2), to: uci[0].slice(2, 4), promotion: uci[0][4] });
  return {
    id, rating: Number(rating), themes: themes.split(' '), startFen: fen, setup: setup.lan,
    fen: c.fen(), color: c.turn(), solution: uci.slice(1), url: `https://lichess.org/training/${id}`,
  };
}

// Check the solver's move at step i (0, 2, 4... of the solution). Returns 'right', 'wrong',
// or 'solved'. Any checkmating move counts, as on Lichess.
export function checkStep(puzzle, fen, i, tried) {
  const want = puzzle.solution[i];
  const c = new Chess(fen);
  let m;
  try { m = c.move({ from: tried.slice(0, 2), to: tried.slice(2, 4), promotion: tried[4] || 'q' }); } catch { return 'wrong'; }
  if (m.lan !== want && !c.isCheckmate()) return 'wrong';
  return c.isCheckmate() || i + 1 >= puzzle.solution.length ? 'solved' : 'right';
}

// Puzzle rating: Elo with a K that settles down after the first games.
export function rate(state, puzzleRating, won) {
  const r = state.rating ?? 800, n = state.games ?? 0;
  const k = n < 20 ? 40 : n < 60 ? 24 : 16;
  const expected = 1 / (1 + 10 ** ((puzzleRating - r) / 400));
  return { rating: Math.round(r + k * ((won ? 1 : 0) - expected)), games: n + 1 };
}

export const bandFor = (rating) => Math.max(400, Math.min(1700, Math.floor(rating / 100) * 100));

// Themes worth a button, in Lichess's names, with plain labels.
export const THEMES = [
  ['hangingPiece', 'Free pieces'], ['fork', 'Forks'], ['pin', 'Pins'], ['skewer', 'Skewers'],
  ['discoveredAttack', 'Discovered attacks'], ['mateIn1', 'Mate in 1'], ['mateIn2', 'Mate in 2'],
  ['backRankMate', 'Back rank'], ['defensiveMove', 'Defend'], ['trappedPiece', 'Trapped pieces'],
  ['sacrifice', 'Sacrifices'], ['endgame', 'Endgames'],
];
