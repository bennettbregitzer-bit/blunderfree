import { evalText, whitePct } from './format.js';

// Vertical on desktop, a thin horizontal strip on phones.
export default function EvalBar({ score, orientation = 'white', horizontal = false }) {
  const w = whitePct(score);
  const whiteAhead = w >= 50;
  const label = evalText(score);
  const flip = orientation === 'black';
  if (horizontal) {
    return (
      <div className="relative h-2 w-full overflow-hidden rounded-full bg-[#2a2420]" aria-label={`Evaluation ${label}`}>
        <div className="absolute inset-y-0 bg-[#ece4d6] transition-all duration-500"
          style={flip ? { right: 0, width: `${w}%` } : { left: 0, width: `${w}%` }} />
      </div>
    );
  }
  return (
    <div className="relative h-full w-[22px] overflow-hidden rounded-[5px] bg-[#26201c] shadow-[inset_0_0_0_1px_rgba(0,0,0,.6)]"
      aria-label={`Evaluation ${label}`} role="img">
      <div className="absolute inset-x-0 bg-gradient-to-b from-[#f3ecdf] to-[#ddd2bf] transition-all duration-500 ease-out"
        style={flip ? { top: 0, height: `${w}%` } : { bottom: 0, height: `${w}%` }} />
      <div className="absolute inset-x-0 top-1/2 h-px bg-[#c9a66b]/50" />
      <span className={`absolute inset-x-0 text-center text-[9.5px] font-bold tracking-tight ${
        whiteAhead !== flip ? 'bottom-1.5 text-[#3a2f26]' : 'top-1.5 text-[#e9dfcf]'}`}>
        {label.replace('+', '')}
      </span>
    </div>
  );
}
