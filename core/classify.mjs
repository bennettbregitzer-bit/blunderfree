// Turns Stockfish scores into chess.com-style move labels.
// Source for the rules: research/01 Move Classification.md (chess.com's Expected Points model).
import { Chess } from 'chess.js';

export const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

// Expected points (0 = lost, 0.5 = even, 1 = won) for the side to move.
// Lichess's curve, flattened for lower ratings: at 600 a piece up wins less often than at 2000.
export function steepness(rating = 1500) {
  const scale = Math.min(1, Math.max(0.6, 0.5 + rating / 3600));
  return 0.00368208 * scale;
}
export function expectedPoints(score, rating) {
  if (score.mate !== undefined) return score.mate > 0 ? 1 : score.mate < 0 ? 0 : 0.5;
  return 1 / (1 + Math.exp(-steepness(rating) * score.cp));
}
// Lichess win % (rating independent) for the accuracy number.
const winPct = (score) => score.mate !== undefined
  ? (score.mate > 0 ? 100 : 0)
  : 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * score.cp)) - 1);

export const flip = (s) => (s.mate !== undefined ? { mate: -s.mate } : { cp: -s.cp });

const material = (chess, color) => chess.board().flat()
  .reduce((sum, p) => sum + (p && p.color === color ? VALUE[p.type] : 0), 0);
const diff = (chess, color) => material(chess, color) - material(chess, color === 'w' ? 'b' : 'w');

// SAN for a list of UCI moves from a position. Stops at the first illegal one.
export function uciToSan(fen, ucis, max = 12) {
  const c = new Chess(fen);
  const out = [];
  for (const u of ucis.slice(0, max)) {
    try { out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); }
    catch { break; }
  }
  return out;
}

// Pieces of `color` worth 3+ that the opponent can win by capturing right now.
function enPrise(chess, color) {
  const opp = color === 'w' ? 'b' : 'w';
  const out = [];
  for (const row of chess.board()) for (const p of row) {
    if (!p || p.color !== color || VALUE[p.type] < 3) continue;
    const attackers = chess.attackers(p.square, opp);
    if (!attackers.length) continue;
    const cheapest = Math.min(...attackers.map((s) => VALUE[chess.get(s).type] || 100));
    const defended = chess.attackers(p.square, color).length > 0;
    const gain = defended ? VALUE[p.type] - cheapest : VALUE[p.type];
    if (gain >= 2) out.push({ square: p.square, type: p.type, gain });
  }
  return out;
}

// Material swing for `color` along a UCI line, relative to the start. Returns the lowest point.
function swingAlong(fen, ucis, color, plies) {
  const c = new Chess(fen);
  const start = diff(c, color);
  for (const u of ucis.slice(0, plies)) {
    try { c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; }
  }
  return diff(c, color) - start;
}

// A sacrifice: the move leaves a piece newly capturable for a net loss, or the engine's own
// line shows the mover still 2+ points down after both the reply and the next pair of moves
// (a recapture that gets the material straight back is a trade, not a sacrifice).
function materialAt(fen, ucis, color, plies) {
  const c = new Chess(fen);
  const start = diff(c, color);
  let n = 0;
  for (const u of ucis.slice(0, plies)) {
    try { c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); n++; } catch { break; }
  }
  return n === Math.min(plies, ucis.length) ? diff(c, color) - start : 0;
}
export function isSacrifice(fenBefore, move, pvAfter) {
  const pre = new Chess(fenBefore);
  const already = new Set(enPrise(pre, move.color).map((p) => p.square));
  const c = new Chess(fenBefore);
  c.move(move.san);
  const capturedNow = move.captured ? VALUE[move.captured] : 0;
  const hanging = enPrise(c, move.color)
    .some((p) => (p.square === move.to || !already.has(p.square)) && p.gain - capturedNow >= 2);
  const line = [move.lan || move.from + move.to + (move.promotion || ''), ...(pvAfter || [])];
  const afterReply = materialAt(fenBefore, line, move.color, 2);
  const afterTwoPairs = materialAt(fenBefore, line, move.color, 4);
  return hanging || (afterReply <= -2 && afterTwoPairs <= -2);
}

// Plain facts about a line, used for the one-line "why" before Claude writes its own.
// Only material and mate: anything subtler is Claude's job.
export function lineFact(fen, line, color) {
  if (!line) return '';
  if (line.mate !== undefined && line.mate > 0) return `forces mate in ${line.mate}`;
  const swing = swingAlong(fen, line.pv, color, 5);
  if (swing >= 8) return 'wins the queen';
  if (swing >= 4) return 'wins a rook';
  if (swing >= 2) return 'wins a piece';
  return '';
}
// What the played move costs, measured from before it: the move itself plus the best reply line.
function damageFact(fenBefore, uci, replyLine, moverColor) {
  if (!replyLine) return '';
  if (replyLine.mate !== undefined && replyLine.mate > 0) return `allows mate in ${replyLine.mate}`;
  const line = [uci, ...replyLine.pv];
  const swing = swingAlong(fenBefore, line, moverColor, 5);
  if (swing > -2) return '';
  const opp = moverColor === 'w' ? 'b' : 'w';
  const c = new Chess(fenBefore);
  for (const u of line.slice(0, 5)) {
    let m;
    try { m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; }
    if (m.color === opp && m.captured && VALUE[m.captured] >= 3) return `loses your ${NAME[m.captured]}`;
  }
  return swing <= -8 ? 'loses your queen' : swing <= -4 ? 'loses a rook' : 'loses a piece';
}

// Opening book: every position reached by a named Lichess opening line. A position takes the
// name of the line that ends there when there is one.
export function buildBook(tsvTexts) {
  const positions = new Map(); // epd -> { eco, name }
  for (const text of tsvTexts) {
    for (const row of text.split('\n').slice(1)) {
      const [eco, name, pgn] = row.split('\t');
      if (!pgn) continue;
      const c = new Chess();
      const sans = pgn.replace(/\d+\.(\.\.)?/g, ' ').trim().split(/\s+/);
      for (const [i, san] of sans.entries()) {
        try { c.move(san); } catch { break; }
        const epd = c.fen().split(' ').slice(0, 4).join(' ');
        const prev = positions.get(epd);
        // end: a named line stops exactly here, so the name belongs to this position and not
        // to a longer line passing through it. Those names win.
        const end = i === sans.length - 1;
        if (!prev || (end && !prev.end) || (end === !!prev.end && prev.depth > sans.length)) positions.set(epd, { eco, name, depth: sans.length, end });
      }
    }
  }
  return positions;
}
const epdOf = (fen) => fen.split(' ').slice(0, 4).join(' ');

const BASE = [
  [0.02, 'excellent'], [0.05, 'good'], [0.10, 'inaccuracy'], [0.20, 'mistake'], [Infinity, 'blunder'],
];

// plies: [{ fenBefore, fenAfter, move (chess.js verbose move), linesBefore (multipv), linesAfter, legalCount }]
// Scores in linesBefore are from the mover's side; linesAfter from the opponent's side.
export function classifyGame(plies, { ratings = { w: 1500, b: 1500 }, book } = {}) {
  const out = [];
  let inBook = true;
  let opening = null;
  for (let i = 0; i < plies.length; i++) {
    const p = plies[i];
    const color = p.move.color;
    const rating = ratings[color];
    const ep = (s) => expectedPoints(s, rating);
    const uci = p.move.lan || p.move.from + p.move.to + (p.move.promotion || '');
    const best = p.linesBefore[0];
    const second = p.linesBefore[1];

    // Score of the move actually played, from the mover's side.
    const sameSearch = p.linesBefore.find((l) => l.pv[0] === uci);
    let played;
    if (sameSearch) played = sameSearch;
    else if (p.terminal === 'checkmate') played = { mate: 1 };
    else if (p.terminal === 'draw') played = { cp: 0 };
    else played = flip(p.linesAfter[0]);

    const epBest = ep(best);
    const epPlayed = ep(played);
    const loss = Math.max(0, epBest - epPlayed);
    const isBest = best.pv[0] === uci || loss < 0.0005;

    // Book: contiguous from move one, and the position is in a named opening.
    const named = book?.get(epdOf(p.fenAfter));
    if (inBook && named && loss < 0.05) { if (named.end || !opening) opening = named; } else inBook = false;

    let cls;
    if (p.legalCount === 1) cls = 'forced';
    else if (inBook) cls = 'book';
    else if (isBest) cls = 'best';
    else cls = BASE.find(([limit]) => loss <= limit)[1];

    const notWinningAnyway = second ? ep(second) < 0.9 : false;
    if ((cls === 'best' || cls === 'excellent') && notWinningAnyway && epPlayed >= 0.45 && epBest < 0.97
        && isSacrifice(p.fenBefore, p.move, p.linesAfter?.[0]?.pv)) {
      cls = 'brilliant';
    } else if (cls === 'best' && second) {
      const gap = epBest - ep(second);
      const prev = plies[i - 1]?.move;
      const obviousRecapture = prev?.captured && p.move.to === prev.to;
      if (gap >= 0.15 && !obviousRecapture && !p.inCheck) cls = 'great';
    }

    // Miss: the opponent just erred and this move hands most of it back.
    const prevOut = out[i - 1];
    if (prevOut && prevOut.loss >= 0.10 && ['mistake', 'blunder'].includes(cls)) {
      const oursBeforeTheirError = 1 - prevOut.epBest; // their best, seen from our side
      if (epPlayed >= oursBeforeTheirError - 0.07) cls = 'miss';
    }

    const evalAfterWhite = color === 'w' ? played : flip(played);
    out.push({
      ply: i + 1,
      color,
      san: p.move.san,
      uci,
      captured: p.move.captured || null,
      cls,
      loss: +loss.toFixed(4),
      epBest: +epBest.toFixed(4),
      epPlayed: +epPlayed.toFixed(4),
      accuracy: +Math.max(0, Math.min(100,
        103.1668 * Math.exp(-0.04354 * Math.max(0, winPct(best) - winPct(played))) - 3.1669)).toFixed(1),
      evalAfter: evalAfterWhite,
      best: {
        uci: best.pv[0],
        san: uciToSan(p.fenBefore, best.pv, 1)[0],
        line: uciToSan(p.fenBefore, best.pv, 10),
        eval: color === 'w' ? pick(best) : flip(pick(best)),
        fact: loss >= 0.05 ? lineFact(p.fenBefore, best, color) : '',
      },
      second: second ? { san: uciToSan(p.fenBefore, second.pv, 1)[0], eval: color === 'w' ? pick(second) : flip(pick(second)) } : null,
      damage: loss >= 0.05 ? damageFact(p.fenBefore, uci, p.linesAfter?.[0], color) : '',
      reply: p.linesAfter?.[0] ? uciToSan(p.fenAfter, p.linesAfter[0].pv, 6) : [],
    });
  }
  return { moves: out, opening: opening ? { eco: opening.eco, name: opening.name } : null };
}
const pick = (s) => (s.mate !== undefined ? { mate: s.mate } : { cp: s.cp });

// Accuracy per side: mean of the arithmetic and harmonic means, like Lichess.
export function accuracyFor(moves, color) {
  const xs = moves.filter((m) => m.color === color).map((m) => Math.max(1, m.accuracy));
  if (!xs.length) return null;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const harmonic = xs.length / xs.reduce((a, b) => a + 1 / b, 0);
  return +((mean + harmonic) / 2).toFixed(1);
}
