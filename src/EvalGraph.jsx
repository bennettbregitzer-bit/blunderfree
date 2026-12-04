import { whitePct } from './format.js';
import { LABELS } from './labels.js';

const MARK = new Set(['brilliant', 'great', 'miss', 'mistake', 'blunder']);

// White's winning chances over the game. Click anywhere to jump to that move.
export default function EvalGraph({ moves, startEval, ply, onJump, myColor, moments = [] }) {
  const n = moves.length;
  const W = 600, H = 72;
  const xs = (i) => (n ? (i / n) * W : 0);
  const ys = (s) => H - (whitePct(s) / 100) * H;
  const pts = [[0, ys(startEval)], ...moves.map((m, i) => [xs(i + 1), ys(m.evalAfter)])];
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${W},${H} L0,${H} Z`;
  const momentPlies = new Set(moments.map((m) => Number(m.ply)));

  const click = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    onJump(Math.max(0, Math.min(n, Math.round(((e.clientX - r.left) / r.width) * n))));
  };
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" onClick={click}
        className="h-[56px] w-full cursor-pointer lg:h-[52px] overflow-visible rounded-md bg-[#1a1613]" role="slider"
        aria-label="Evaluation graph" aria-valuemin={0} aria-valuemax={n} aria-valuenow={ply}>
        <defs>
          <linearGradient id="g-area" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#efe6d6" stopOpacity=".95" />
            <stop offset="1" stopColor="#d9cdb8" stopOpacity=".85" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#g-area)" />
        <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="#c9a66b" strokeOpacity=".35" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
        <path d={line} fill="none" stroke="#c9a66b" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
        <line x1={xs(ply)} x2={xs(ply)} y1="0" y2={H} stroke="#c9a66b" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
      </svg>
      {/* Markers are HTML so they stay round when the graph stretches. */}
      <div className="pointer-events-none absolute inset-0">
        {moves.map((m, i) => (MARK.has(m.cls) || momentPlies.has(i + 1)) && (
          <span key={i}
            className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-[#1a1613] ${m.color === myColor ? 'h-2.5 w-2.5' : 'h-1.5 w-1.5 opacity-70'}`}
            style={{ left: `${(xs(i + 1) / W) * 100}%`, top: `${(ys(m.evalAfter) / H) * 100}%`,
              background: MARK.has(m.cls) ? LABELS[m.cls].color : '#c9a66b' }} />
        ))}
      </div>
    </div>
  );
}
