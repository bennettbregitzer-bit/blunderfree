import { useEffect, useRef } from 'react';
import Badge from './Badge.jsx';

const SHOW = new Set(['brilliant', 'great', 'best', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder']);

export default function MoveList({ moves, ply, onJump, myColor }) {
  const box = useRef(null);
  // Keep the current move in view by scrolling the list only. scrollIntoView would also scroll
  // the page, which on a phone yanks the board off screen on every step.
  useEffect(() => {
    const el = box.current, row = el?.querySelector('[data-current="true"]');
    if (!row) return;
    const top = row.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
    if (top < el.scrollTop) el.scrollTo({ top: top - 8 });
    else if (top + row.offsetHeight > el.scrollTop + el.clientHeight) el.scrollTo({ top: top + row.offsetHeight - el.clientHeight + 8 });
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
    <div ref={box} className="scroll-thin max-h-[360px] overflow-y-auto pr-1 lg:h-full lg:max-h-none">
      {rows.map(([w, b], i) => (
        <div key={i} className={`grid grid-cols-[2.2rem_1fr_1fr] items-center gap-1 rounded-md ${i % 2 ? '' : 'bg-white/[0.02]'}`}>
          <span className="pl-2 text-[12px] tabular-nums text-[#6f655a]">{i + 1}.</span>
          {cell(w)}{cell(b) || <span />}
        </div>
      ))}
    </div>
  );
}
