#!/usr/bin/env node
// The coach's check tool. Claude runs this before it shows the player any line.
//   node check.mjs <gameId> before=23 [moves...]  position before half-move 23 of the game
//   node check.mjs <gameId> after=23 [moves...]   position after half-move 23
//   node check.mjs fen "<FEN>" [moves...]        any position
//   node check.mjs start [moves...]              from the starting position (openings)
// With moves: says whether every move is legal, then Stockfish's view of where the line ends.
// Without moves: Stockfish's three best lines in that position.
import { Engine } from './engine.mjs';
import { cachedAnalysis, book } from './analyze.mjs';
import { baseFen, playLine, describePosition, namedOpening, START_FEN } from '../core/lines.mjs';

const [, , a, b, ...rest] = process.argv;
const moves = (a === 'start' ? [b, ...rest] : rest).join(' ').split(/\s+/).filter(Boolean);
let fen;
if (a === 'start') fen = START_FEN;
else if (a === 'fen') fen = b;
else {
  const analysis = await cachedAnalysis(a);
  if (!analysis) { console.log(`No analysis cached for game ${a}.`); process.exit(1); }
  fen = baseFen(analysis, b);
  if (!fen) { console.log(`${b} is not a position in this game. Use before=N or after=N with N from 1 to ${analysis.moves.length}.`); process.exit(1); }
}

const engine = new Engine({ threads: 2, idleMs: 0 });
try {
  if (!moves.length) {
    console.log(`Position: ${fen}\nStockfish best lines (white's view):\n${await describePosition(fen, engine)}`);
  } else {
    const r = playLine(fen, moves);
    if (!r.ok) {
      console.log(`ILLEGAL: "${r.failedAt}" cannot be played after ${r.played.map((p) => p.san).join(' ') || 'the start'}.`);
      console.log(`Legal moves there: ${r.legal.join(' ')}`);
    } else {
      console.log(`LEGAL: ${r.played.map((p) => p.san).join(' ')}`);
      const named = namedOpening(await book(), r.played.map((p) => p.fen));
      if (named) console.log(`Opening (from the Lichess opening list): ${named.eco} ${named.name}`);
      console.log(`Position at the end: ${r.fen}`);
      console.log(`Stockfish from there (white's view):\n${await describePosition(r.fen, engine, 2)}`);
    }
  }
} finally {
  engine.quit();
}
