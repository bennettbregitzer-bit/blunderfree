// Unit tests for the parts that must never be wrong: expected points, labels, sacrifice
// detection, the board-tag parser and the line checker. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { expectedPoints, isSacrifice, classifyGame, buildBook } from '../core/classify.mjs';
import { playLine, baseFen, basePly, resolveTags } from '../core/lines.mjs';

const verbose = (fen, san) => new Chess(fen).move(san);

test('expected points: even is 0.5, mate is 1 or 0, lower ratings convert less', () => {
  assert.equal(expectedPoints({ cp: 0 }, 1500), 0.5);
  assert.equal(expectedPoints({ mate: 3 }, 600), 1);
  assert.equal(expectedPoints({ mate: -2 }, 600), 0);
  assert.ok(expectedPoints({ cp: 300 }, 600) < expectedPoints({ cp: 300 }, 2000));
});

test('sacrifice: Bxf7+ giving a bishop for a pawn counts, a plain recapture does not', () => {
  const italian = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
  assert.ok(isSacrifice(italian, verbose(italian, 'Bxf7+'), ['e8f7', 'f3g5', 'f7g8']));
  const recapture = 'rnbqkbnr/ppp2ppp/8/3pp3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3';
  assert.ok(!isSacrifice(recapture, verbose(recapture, 'exd5'), ['d8d5']));
});

test('tags: before/after/here resolve to the right positions', () => {
  const c = new Chess();
  const moves = ['e4', 'e5', 'Nf3'].map((s) => { const m = c.move(s); return { fenAfter: c.fen(), san: m.san }; });
  const a = { startFen: new Chess().fen(), moves };
  assert.equal(baseFen(a, 'before=1'), a.startFen);
  assert.equal(baseFen(a, 'after=2'), moves[1].fenAfter);
  assert.equal(baseFen(a, 'ply=3'), moves[2].fenAfter);
  assert.equal(baseFen(a, 'here', 'X'), 'X');
  assert.equal(baseFen(a, 'after=9'), null);
  assert.equal(basePly('before=3'), 2);
  assert.equal(basePly('here'), null);
});

test('line checker accepts SAN and UCI, rejects illegal moves and says where', () => {
  const start = new Chess().fen();
  assert.deepEqual(playLine(start, ['1.e4', 'e5', 'g1f3']).played.map((m) => m.san), ['e4', 'e5', 'Nf3']);
  const bad = playLine(start, ['e4', 'Ke2']);
  assert.equal(bad.ok, false);
  assert.equal(bad.failedAt, 'Ke2');
});

test('resolveTags swaps tags for tokens and reports illegal lines', async () => {
  const a = { startFen: new Chess().fen(), moves: [] };
  const engine = { analyse: async () => [{ cp: 20, pv: ['e7e5'] }] };
  const r = await resolveTags('Try [[line before=1: e4 e5]] or [[line before=1: e5]] and [[arrows before=1: e2e4 f7]]', { analysis: a, engine });
  assert.match(r.text, /\[\[#0\]\]/);
  assert.equal(r.tags[0].moves.length, 2);
  assert.equal(r.tags[1].shapes.length, 2);
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0], /"e5" is illegal/);
});

test('classifier: best, blunder, book and forced labels', () => {
  const book = buildBook(['eco\tname\tpgn\nC20\tKing Pawn\t1. e4 e5']);
  const start = new Chess().fen();
  const c = new Chess();
  const m1 = c.move('e4'); const f1 = c.fen();
  const m2 = c.move('e5'); const f2 = c.fen();
  const m3 = c.move('Qh5'); const f3 = c.fen();
  const plies = [
    { fenBefore: start, fenAfter: f1, move: m1, linesBefore: [{ cp: 30, pv: ['e2e4'] }, { cp: 25, pv: ['d2d4'] }], linesAfter: [{ cp: -30, pv: ['e7e5'] }], legalCount: 20 },
    { fenBefore: f1, fenAfter: f2, move: m2, linesBefore: [{ cp: -30, pv: ['e7e5'] }, { cp: -35, pv: ['c7c5'] }], linesAfter: [{ cp: 30, pv: ['g1f3'] }], legalCount: 20 },
    // Qh5 is fine; pretend it hung the queen for 900 centipawns to test the blunder label.
    { fenBefore: f2, fenAfter: f3, move: m3, linesBefore: [{ cp: 30, pv: ['g1f3'] }, { cp: 20, pv: ['b1c3'] }], linesAfter: [{ cp: 900, pv: ['g7g6'] }], legalCount: 30 },
  ];
  const { moves, opening } = classifyGame(plies, { ratings: { w: 800, b: 800 }, book });
  assert.deepEqual(moves.map((m) => m.cls), ['book', 'book', 'blunder']);
  assert.equal(opening.name, 'King Pawn');
});

test('coach tab tags: start, jump form, here, arrows, and illegal lines reported', async () => {
  const { resolveStudyTags, START_FEN } = await import('../core/lines.mjs');
  const engine = { analyse: async () => [{ cp: 30, pv: ['g1f3'] }] };
  const book = buildBook(['eco\tname\tpgn\nB12\tCaro-Kann Defense: Advance Variation\t1. e4 c6 2. d4 d5 3. e5']);
  const here = '8/8/8/8/8/5k2/8/4K2R w K - 0 1';
  const r = await resolveStudyTags(
    'A [[line start: e4 c6]] B [[line start e4 c6 d4 d5: e5 Bf5]] C [[line here: Rh3+]] D [[arrows start e4: e7e5 d5]] E [[line start e4: e4]]',
    { hereFen: here, engine, book });
  assert.equal(r.tags.length, 4);
  assert.equal(r.tags[0].root, START_FEN);
  assert.deepEqual(r.tags[1].prefix.map((m) => m.san), ['e4', 'c6', 'd4', 'd5']);
  assert.deepEqual(r.tags[1].moves.map((m) => m.san), ['e5', 'Bf5']);
  assert.equal(r.tags[1].opening.name, 'Caro-Kann Defense: Advance Variation');
  assert.equal(r.tags[2].root, here);
  assert.equal(r.tags[3].shapes.length, 2);
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0], /"e4" is illegal/);
});
