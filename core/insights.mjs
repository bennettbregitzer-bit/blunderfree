// Insights: patterns across many games. Results come from the plain game list (every game);
// accuracy, errors, phases and time pressure come from reviewed games only.
import { Chess } from 'chess.js';

const ERRORS = new Set(['mistake', 'blunder', 'miss']);
const PIECE = { N: 'Knight', B: 'Bishop', R: 'Rook', Q: 'Queen', K: 'King' };
export const PHASES = ['Opening', 'Middlegame', 'Endgame'];
export const PIECES = ['Pawn', 'Knight', 'Bishop', 'Rook', 'Queen', 'King'];

// Endgame once six or fewer pieces (not counting kings and pawns) are left; opening for the
// first 12 moves each; middlegame in between.
function phaseOf(board, ply) {
  let pieces = 0;
  for (const row of board.board()) for (const sq of row) if (sq && sq.type !== 'p' && sq.type !== 'k') pieces++;
  if (pieces <= 6) return 'Endgame';
  return ply <= 24 ? 'Opening' : 'Middlegame';
}

// Starting time in seconds from "180+2" or "600"; null for daily games.
const baseSeconds = (tc) => { const m = String(tc || '').match(/^(\d+)(?:\+\d+)?$/); return m ? Number(m[1]) : null; };

// One reviewed game, boiled down to what Insights needs. Small enough to keep thousands.
export function gameStats(a) {
  const me = a.game.color === 'white' ? 'w' : 'b';
  const board = new Chess(a.startFen);
  const base = baseSeconds(a.game.timeControl);
  const s = {
    id: a.id, endTime: a.game.endTime, timeClass: a.game.timeClass, color: a.game.color, result: a.game.result,
    accuracy: a.accuracy?.[me] ?? null, moves: 0, errors: 0, blunders: 0,
    phaseMoves: { Opening: 0, Middlegame: 0, Endgame: 0 }, phaseErrors: { Opening: 0, Middlegame: 0, Endgame: 0 },
    pieceErrors: {}, clockErrors: 0, pressureErrors: 0, pressureMoves: 0, clockMoves: 0,
  };
  for (const m of a.moves) {
    const phase = phaseOf(board, m.ply);
    try { board.move({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), promotion: m.uci[4] }); } catch { break; }
    if (m.color !== me) continue;
    const err = ERRORS.has(m.cls);
    const pressure = base && m.clock != null ? m.clock < Math.max(10, base * 0.1) : null;
    s.moves++; s.phaseMoves[phase]++;
    if (pressure != null) { s.clockMoves++; if (pressure) s.pressureMoves++; }
    if (!err) continue;
    s.errors++; if (m.cls === 'blunder') s.blunders++;
    s.phaseErrors[phase]++;
    const piece = PIECE[m.san[0]] || 'Pawn';
    s.pieceErrors[piece] = (s.pieceErrors[piece] || 0) + 1;
    if (pressure != null) { s.clockErrors++; if (pressure) s.pressureErrors++; }
  }
  return s;
}

// "Sicilian Defense: Najdorf Variation" and "Sicilian Defense Najdorf 6.Be2" both -> "Sicilian Defense".
export function openingFamily(name) {
  const s = String(name || '').split(':')[0].replace(/\s+\d+\..*$/, '').trim();
  const known = s.match(/^(.*?(?:Opening|Defense|Defence|Gambit|Game|Attack|System))\b/);
  const family = known ? known[1] : s;
  return !family || /^undefined$/i.test(family) ? 'Unnamed opening' : family;
}

const DAY_PARTS = [['Morning', 5, 12], ['Afternoon', 12, 17], ['Evening', 17, 22], ['Night', 22, 29]];
const dayPart = (unix) => { let h = new Date(unix * 1000).getHours(); if (h < 5) h += 24; return DAY_PARTS.find(([, a, b]) => h >= a && h < b)[0]; };
const score = (r) => (r.games ? (r.win + r.draw / 2) / r.games : null);
const tally = () => ({ games: 0, win: 0, draw: 0, loss: 0 });
const add = (t, result) => { t.games++; t[result]++; return t; };

export function summarize(games, stats) {
  const all = tally(), byColor = { white: tally(), black: tally() };
  const openings = {}, ends = { win: {}, loss: {} }, parts = Object.fromEntries(DAY_PARTS.map(([k]) => [k, tally()]));
  for (const g of games) {
    add(all, g.result); add(byColor[g.color], g.result);
    const key = `${g.color}|${openingFamily(g.opening)}`;
    add(openings[key] ||= { ...tally(), color: g.color, name: openingFamily(g.opening) }, g.result);
    if (g.result !== 'draw') ends[g.result][g.how] = (ends[g.result][g.how] || 0) + 1;
    add(parts[dayPart(g.endTime)], g.result);
  }
  const rating = [...games].sort((a, b) => a.endTime - b.endTime).map((g) => ({ t: g.endTime, r: g.myRating, opp: g.opponent, result: g.result }));

  const R = stats.reduce((acc, s) => {
    acc.games++; acc.moves += s.moves; acc.errors += s.errors; acc.blunders += s.blunders;
    if (s.accuracy != null) { acc.accSum += s.accuracy; acc.accN++; }
    for (const p of PHASES) { acc.phaseMoves[p] += s.phaseMoves[p]; acc.phaseErrors[p] += s.phaseErrors[p]; }
    for (const [k, v] of Object.entries(s.pieceErrors)) acc.pieceErrors[k] = (acc.pieceErrors[k] || 0) + v;
    acc.clockErrors += s.clockErrors; acc.pressureErrors += s.pressureErrors; acc.clockMoves += s.clockMoves; acc.pressureMoves += s.pressureMoves;
    return acc;
  }, { games: 0, moves: 0, errors: 0, blunders: 0, accSum: 0, accN: 0, phaseMoves: { Opening: 0, Middlegame: 0, Endgame: 0 }, phaseErrors: { Opening: 0, Middlegame: 0, Endgame: 0 }, pieceErrors: {}, clockErrors: 0, pressureErrors: 0, clockMoves: 0, pressureMoves: 0 });

  const phases = PHASES.map((p) => ({ phase: p, moves: R.phaseMoves[p], errors: R.phaseErrors[p], per10: R.phaseMoves[p] ? (10 * R.phaseErrors[p]) / R.phaseMoves[p] : null }));
  return {
    record: { ...all, score: score(all) },
    byColor: Object.fromEntries(Object.entries(byColor).map(([c, t]) => [c, { ...t, score: score(t) }])),
    rating,
    openings: Object.values(openings).map((o) => ({ ...o, score: score(o) })).sort((a, b) => b.games - a.games),
    ends,
    dayParts: DAY_PARTS.map(([k]) => ({ part: k, ...parts[k], score: score(parts[k]) })),
    reviewed: {
      games: R.games,
      accuracy: R.accN ? R.accSum / R.accN : null,
      errorsPerGame: R.games ? R.errors / R.games : null,
      blundersPerGame: R.games ? R.blunders / R.games : null,
      phases,
      pieces: PIECES.map((p) => ({ piece: p, errors: R.pieceErrors[p] || 0 })),
      // Share of your moves made in time trouble, against the share of your errors made there.
      pressure: R.clockErrors ? { errorShare: R.pressureErrors / R.clockErrors, moveShare: R.clockMoves ? R.pressureMoves / R.clockMoves : 0, errors: R.pressureErrors } : null,
    },
    headline: headline(phases, R),
  };
}

// One plain sentence about the biggest leak, only when the numbers can carry it.
function headline(phases, R) {
  if (R.games < 3 || R.errors < 5) return null;
  const rated = phases.filter((p) => p.moves >= 30 && p.per10 != null).sort((a, b) => b.per10 - a.per10);
  const out = [];
  if (rated.length >= 2 && rated[0].per10 >= 1.4 * rated[rated.length - 1].per10) {
    out.push(`You make the most errors in the ${rated[0].phase.toLowerCase()}: ${rated[0].per10.toFixed(1)} per 10 moves, against ${rated[rated.length - 1].per10.toFixed(1)} in the ${rated[rated.length - 1].phase.toLowerCase()}.`);
  }
  if (R.clockMoves && R.clockErrors >= 5) {
    const es = R.pressureErrors / R.clockErrors, ms = R.pressureMoves / R.clockMoves;
    if (es >= 0.25 && es >= 2 * ms) out.push(`${Math.round(es * 100)}% of your errors come in time trouble, though only ${Math.round(ms * 100)}% of your moves do.`);
  }
  return out.join(' ') || null;
}
