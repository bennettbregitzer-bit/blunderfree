// Puzzle logic: Lichess move checking, the review schedule, puzzle rating, and puzzles from games.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { lichessPuzzle, checkStep, schedule, isDue, rate, minePuzzles, closeEnough, bandFor } from '../core/puzzles.mjs';

// A real Lichess mate in 2 (00sHx): Black's setup move, then White mates.
const row = ['00sHx', 'q3k1nr/1pp1nQpp/3p4/1P2p3/4P3/B1PP1b2/B5PP/5K2 b k - 0 17', 'e8d7 a2e6 d7d8 f7f8', '1760', 'mate mateIn2 middlegame short'];

test('lichess puzzle: setup move is played, solver is the other side', () => {
  const p = lichessPuzzle(row);
  assert.equal(p.color, 'w');
  assert.deepEqual(p.solution, ['a2e6', 'd7d8', 'f7f8']);
  assert.equal(new Chess(p.fen).turn(), 'w');
});

test('lichess puzzle: right, wrong, and solved', () => {
  const p = lichessPuzzle(row);
  assert.equal(checkStep(p, p.fen, 0, 'a2e6'), 'right');
  assert.equal(checkStep(p, p.fen, 0, 'f7e8'), 'wrong');
  assert.equal(checkStep(p, p.fen, 0, 'zz99'), 'wrong');
  const c = new Chess(p.fen); c.move('Be6+'); c.move('Kd8');
  assert.equal(checkStep(p, c.fen(), 2, 'f7f8'), 'solved');
});

test('schedule: first-try solves move further out, a miss comes back tomorrow', () => {
  const now = 1_000_000;
  const a = schedule(undefined, true, now);
  assert.equal(a.box, 1);
  const b = schedule({ ...a, box: 3 }, true, now);
  assert.equal(b.box, 4);
  assert.equal(b.due - now, 21 * 86_400_000);
  assert.equal(schedule(b, false, now).box, 1);
  assert.ok(isDue(undefined) && !isDue(b, now));
});

test('rating: beating a harder puzzle gains more than an easier one', () => {
  const s = { rating: 800, games: 0 };
  assert.ok(rate(s, 1000, true).rating - 800 > rate(s, 600, true).rating - 800);
  assert.ok(rate(s, 800, false).rating < 800);
  assert.equal(bandFor(250), 400);
  assert.equal(bandFor(2400), 1700);
});

test('puzzles from games: only your own errors, from the position before the move', () => {
  // 1.e4 e5 2.Qh5 Nc6 3.Bc4 Nf6?? 4.Qxf7#. As Black, 3...Nf6 is the error.
  const start = new Chess().fen();
  const mk = (ply, color, uci, san, cls, best) => ({ ply, color, uci, san, cls, best, second: null });
  const a = {
    id: 'x', startFen: start, game: { color: 'black', myRating: 1200, opponent: 'opp', endTime: 1 },
    moves: [
      mk(1, 'w', 'e2e4', 'e4', 'book', { uci: 'e2e4' }), mk(2, 'b', 'e7e5', 'e5', 'book', { uci: 'e7e5' }),
      mk(3, 'w', 'd1h5', 'Qh5', 'inaccuracy', { uci: 'g1f3' }), mk(4, 'b', 'b8c6', 'Nc6', 'best', { uci: 'b8c6' }),
      mk(5, 'w', 'f1c4', 'Bc4', 'best', { uci: 'f1c4' }),
      mk(6, 'b', 'g8f6', 'Nf6', 'blunder', { uci: 'g7g6', san: 'g6', line: ['g6'], eval: { cp: 30 } }),
    ],
  };
  const ps = minePuzzles([a]);
  assert.equal(ps.length, 1);
  assert.equal(ps[0].answer, 'g7g6');
  assert.equal(new Chess(ps[0].fen).turn(), 'b');
  assert.ok(new Chess(ps[0].fen).move('g6'));
  // A different move that holds just as well is accepted; one that loses is not.
  assert.ok(closeEnough(ps[0], { cp: 25 }));
  assert.ok(!closeEnough(ps[0], { mate: 1 }));
});

import { openingFamily, gameStats, summarize } from '../core/insights.mjs';

test('insights: opening families group variations together', () => {
  assert.equal(openingFamily('Sicilian Defense: Najdorf Variation'), 'Sicilian Defense');
  assert.equal(openingFamily('Queens Pawn Opening 1...d6 2.Bf4'), 'Queens Pawn Opening');
  assert.equal(openingFamily('Undefined'), 'Unnamed opening');
  assert.equal(openingFamily(''), 'Unnamed opening');
});

test('insights: errors land in the right phase and piece, and records add up', () => {
  const start = new Chess().fen();
  const a = {
    id: 'y', startFen: start, accuracy: { w: 80, b: 60 },
    game: { color: 'white', result: 'win', timeControl: '180+0', timeClass: 'blitz', endTime: 1 },
    moves: [
      { ply: 1, color: 'w', uci: 'e2e4', san: 'e4', cls: 'book', clock: 179 },
      { ply: 2, color: 'b', uci: 'e7e5', san: 'e5', cls: 'book', clock: 179 },
      { ply: 3, color: 'w', uci: 'f1c4', san: 'Bc4', cls: 'blunder', clock: 5 },
    ],
  };
  const s = gameStats(a);
  assert.equal(s.moves, 2);
  assert.equal(s.errors, 1);
  assert.equal(s.phaseErrors.Opening, 1);
  assert.deepEqual(s.pieceErrors, { Bishop: 1 });
  assert.equal(s.pressureErrors, 1);
  const g = (result, color) => ({ result, color, how: 'resigned', opening: 'Italian Game', endTime: 1, myRating: 800 });
  const r = summarize([g('win', 'white'), g('loss', 'white'), g('draw', 'black')], [s]);
  assert.equal(r.record.games, 3);
  assert.equal(r.record.score, 0.5);
  assert.equal(r.byColor.white.games, 2);
  assert.equal(r.openings[0].name, 'Italian Game');
  assert.equal(r.reviewed.accuracy, 80);
});
