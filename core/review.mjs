// The engine pass over a whole game: one Stockfish search per position, then labels for every
// move. Works the same on a computer (native Stockfish) and in the browser (WebAssembly).
// Saving the result is the caller's job.
import { Chess } from 'chess.js';
import { classifyGame, accuracyFor } from './classify.mjs';

export const VERSION = 6; // bump to invalidate saved reviews when the classifier changes

// Clock left after each move, in seconds, from the PGN's [%clk] comments.
export function clocks(pgn) {
  return [...pgn.matchAll(/\[%clk (\d+):(\d+):(\d+(?:\.\d+)?)\]/g)].map((m) => +m[1] * 3600 + +m[2] * 60 + +m[3]);
}

export async function reviewGame(game, engine, { book, depth = 16, onProgress = () => {} }) {
  const chess = new Chess();
  chess.loadPgn(game.pgn);
  const history = chess.history({ verbose: true });
  const startFen = history[0]?.before || new Chess().fen();
  const fens = [startFen, ...history.map((m) => m.after)];

  // Two best lines per position: the second one spots "only moves".
  const analyses = [];
  for (let i = 0; i < fens.length; i++) {
    const c = new Chess(fens[i]);
    if (c.isGameOver()) { analyses.push(null); continue; }
    analyses.push(await engine.analyse(fens[i], { depth, multipv: 2 }));
    onProgress({ done: i + 1, total: fens.length });
  }

  const plies = history.map((move, i) => {
    const before = new Chess(fens[i]);
    const after = new Chess(fens[i + 1]);
    return {
      fenBefore: fens[i], fenAfter: fens[i + 1], move,
      linesBefore: analyses[i], linesAfter: analyses[i + 1],
      legalCount: before.moves().length, inCheck: before.inCheck(),
      terminal: after.isCheckmate() ? 'checkmate' : after.isDraw() || after.isStalemate() ? 'draw' : null,
    };
  });
  const ratings = { w: Number(game.color === 'white' ? game.myRating : game.oppRating) || 1200,
                    b: Number(game.color === 'black' ? game.myRating : game.oppRating) || 1200 };
  const { moves, opening } = classifyGame(plies, { ratings, book });
  const clk = clocks(game.pgn);
  moves.forEach((m, i) => { m.fenBefore = fens[i]; m.fenAfter = fens[i + 1]; m.clock = clk[i] ?? null; });

  const counts = {};
  for (const m of moves) (counts[m.color] ??= {})[m.cls] = (counts[m.color][m.cls] || 0) + 1;
  const { pgn, ...meta } = game;
  return {
    version: VERSION, id: game.id, depth, createdAt: new Date().toISOString(),
    game: meta, startFen, opening, moves, counts,
    accuracy: { w: accuracyFor(moves, 'w'), b: accuracyFor(moves, 'b') },
    startEval: analyses[0]?.[0] ? { cp: analyses[0][0].cp ?? 0 } : { cp: 0 },
  };
}
