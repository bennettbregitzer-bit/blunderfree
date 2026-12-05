import { useEffect, useRef } from 'react';
import { Chessground } from '@lichess-org/chessground';
import { Chess } from 'chess.js';
import { tick } from './haptics.js';

const BRUSHES = {
  best: { key: 'best', color: '#7fb34f', opacity: 0.9, lineWidth: 12 },
  coach: { key: 'coach', color: '#d4ad6a', opacity: 0.92, lineWidth: 12 },
  threat: { key: 'threat', color: '#d24a4a', opacity: 0.85, lineWidth: 12 },
  engine: { key: 'engine', color: '#6f9bd6', opacity: 0.6, lineWidth: 10 },
  played: { key: 'played', color: '#e0a347', opacity: 0.55, lineWidth: 10 },
};

function dests(fen) {
  const c = new Chess(fen);
  const map = new Map();
  for (const m of c.moves({ verbose: true })) {
    if (!map.has(m.from)) map.set(m.from, []);
    map.get(m.from).push(m.to);
  }
  return map;
}

// fen, orientation, lastMove [from, to], shapes (chessground DrawShape list), onMove(from, to).
// sync: change it to force the board back to fen (e.g. to take back a wrong puzzle move).
export default function Board({ fen, orientation = 'white', lastMove, shapes = [], onMove, check, sync }) {
  const el = useRef(null);
  const cg = useRef(null);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const shownFen = useRef(null);

  useEffect(() => {
    cg.current = Chessground(el.current, {
      animation: { enabled: true, duration: 180 },
      highlight: { lastMove: true, check: true },
      coordinates: true,
      draggable: { showGhost: true },
      drawable: { enabled: true, visible: true, brushes: BRUSHES, defaultSnapToValidMove: true },
      premovable: { enabled: false },
    });
    return () => cg.current?.destroy();
  }, []);

  useEffect(() => {
    // A move landed on the board (not the first draw, not a reset to a start position): tap.
    if (shownFen.current && shownFen.current !== fen && lastMove) tick();
    shownFen.current = fen;
    const c = new Chess(fen);
    const turn = c.turn() === 'w' ? 'white' : 'black';
    cg.current.set({
      fen,
      orientation,
      turnColor: turn,
      lastMove,
      check: check ?? c.inCheck(),
      movable: {
        free: false,
        color: onMove ? turn : undefined,
        dests: onMove ? dests(fen) : new Map(),
        showDests: true,
        events: { after: (from, to) => onMoveRef.current?.(from, to) },
      },
    });
  }, [fen, orientation, lastMove?.[0], lastMove?.[1], check, !!onMove, sync]);

  useEffect(() => {
    cg.current.setAutoShapes(shapes);
  }, [JSON.stringify(shapes)]);

  return (
    <div className="rr-board relative aspect-square w-full select-none">
      {/* Inline size: chessground's own CSS sets .cg-wrap to position: relative. */}
      <div ref={el} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />
    </div>
  );
}
