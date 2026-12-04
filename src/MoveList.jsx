import { useEffect, useRef } from 'react';
import Badge from './Badge.jsx';

const SHOW = new Set(['brilliant', 'great', 'best', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder']);

export default function MoveList({ moves, ply, onJump, myColor }) {
  const box = useRef(null);
  useEffect(() => {
    box.current?.querySelector('[data-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [ply]);
  const rows = [];
  for (let i = 0; i < moves.length; i += 2) rows.push([moves[i], moves[i + 1]]);
  const cell = (m) => m && (
    <button key={m.ply} onClick={() => onJump(m.ply)} data-current={m.ply === ply}
      className={`tap flex items-center gap-1.5 rounded-md px-2 py-1 text-left text-[13.5px] transition-colors ${
        m.ply === ply ? 'bg-[#c9a66b]/20 text-[#f3e6cc]' : 'hover:bg-white/5'} ${m.color === myColor ? 'font-semibold' : 'text-[#cfc4b4]'}`}>
      <span className="w-[18px]">{SHOW.has(m.cls) && <Badge cls={m.cls} size={16} />}</span>
      <span className="tabular-nums">{m.san}</span>
    </button>
  );
  return (
    <div ref={box} className="scroll-thin overflow-y-auto pr-1">
      {rows.map(([w, b], i) => (
        <div key={i} className={`grid grid-cols-[2.2rem_1fr_1fr] items-center gap-1 rounded-md ${i % 2 ? '' : 'bg-white/[0.02]'}`}>
          <span className="pl-2 text-[12px] tabular-nums text-[#6f655a]">{i + 1}.</span>
          {cell(w)}{cell(b) || <span />}
        </div>
      ))}
    </div>
  );
}
