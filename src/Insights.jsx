import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { summarize } from '../core/insights.mjs';

// Win / draw / loss: a two-sided scale with a neutral middle, checked for color-blind separation
// on this surface. Labels and a legend always go with them, so color is never the only cue.
const WDL = { win: '#6f9e43', draw: '#c4b8a3', loss: '#c0433d' };
const WDL_TEXT = { win: '#10140c', draw: '#14110f', loss: '#fff' };
const BRASS = '#c9a66b';
const SURFACE = '#151210';
const HOW = { checkmated: 'Checkmate', resigned: 'Resignation', timeout: 'On time', abandoned: 'Abandoned', timevsinsufficient: 'Time vs. no material', agreed: 'Agreed' };
const PERIODS = [[30, '30 days'], [90, '90 days'], [183, '6 months']];
const pct = (x) => (x == null ? '·' : `${Math.round(x * 100)}%`);
const pill = (on) => `tap shrink-0 rounded-full px-4 text-[13px] font-semibold transition ${on ? 'bg-[#c9a66b] text-[#1a1410]' : 'bg-[#1c1815] text-[#a09382] ring-1 ring-[#2e2722] hover:text-[#ece4d8]'}`;

export default function Insights({ api, me, go, stamp = 0 }) {
  const [games, setGames] = useState(null);
  const [stats, setStats] = useState([]);
  const [error, setError] = useState('');
  const [tc, setTc] = useState('all');
  const [days, setDays] = useState(90);
  useEffect(() => {
    api.games(6, { pull: stamp > 0 }).then((r) => setGames(r.games)).catch((e) => setError(e.message));
    api.reviewStats().then(setStats).catch(() => {});
  }, [api, stamp]);

  const tcs = useMemo(() => {
    const n = {}; (games || []).forEach((g) => { n[g.timeClass] = (n[g.timeClass] || 0) + 1; });
    return Object.entries(n).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  }, [games]);
  const view = useMemo(() => {
    if (!games) return null;
    const since = Date.now() / 1000 - days * 86400;
    const keep = (g) => g.endTime >= since && (tc === 'all' || g.timeClass === tc);
    const gs = games.filter(keep);
    // The rating line follows one time control: the chosen one, or the one played most.
    const ratingTc = tc === 'all' ? tcs[0] : tc;
    return { ...summarize(gs, stats.filter(keep)), ratingTc, rating: games.filter((g) => g.endTime >= since && g.timeClass === ratingTc).sort((a, b) => a.endTime - b.endTime).map((g) => ({ t: g.endTime, r: g.myRating, opp: g.opponent, result: g.result })) };
  }, [games, stats, tc, days, tcs]);

  if (error) return <Page><p className="text-[#e0646a]">{error}</p></Page>;
  if (!view) return <Page><div className="grid gap-3 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <div key={i} className="shimmer h-[104px] rounded-2xl" />)}</div><div className="shimmer mt-4 h-[300px] rounded-2xl" /></Page>;
  const R = view.reviewed;

  return (
    <Page>
      <div className="scroll-thin flex gap-1.5 overflow-x-auto">
        {['all', ...tcs].map((t) => <button key={t} onClick={() => setTc(t)} className={pill(tc === t)}>{t === 'all' ? 'All games' : t[0].toUpperCase() + t.slice(1)}</button>)}
        <span className="mx-1 w-px shrink-0 bg-[#2e2722]" />
        {PERIODS.map(([d, label]) => <button key={d} onClick={() => setDays(d)} className={pill(days === d)}>{label}</button>)}
      </div>

      {!view.record.games ? <p className="mt-10 text-center text-[15px] text-[#8f8374]">No games in that window.</p> : <>
        {view.headline && (
          <div className="rise mt-5 rounded-2xl border border-[#c9a66b]/30 bg-[#c9a66b]/[0.06] p-5">
            <p className="text-[11px] font-bold uppercase tracking-[.16em] text-[#c9a66b]">Biggest leak</p>
            <p className="mt-1.5 font-display text-[23px] leading-snug text-[#f1e9dc]">{view.headline}</p>
          </div>
        )}

        <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile label="Games" value={view.record.games.toLocaleString()} note={`${view.record.win} W · ${view.record.draw} D · ${view.record.loss} L`} />
          <Tile label="Score" value={pct(view.record.score)} note="Wins, plus half a point per draw" />
          <Tile label="Accuracy" value={R.accuracy == null ? '·' : R.accuracy.toFixed(1)} note={R.games ? `Average of ${R.games} reviewed game${R.games === 1 ? '' : 's'}` : 'Review games to see this'} />
          <Tile label="Blunders per game" value={R.blundersPerGame == null ? '·' : R.blundersPerGame.toFixed(1)} note={R.games ? `${R.errorsPerGame.toFixed(1)} errors of any kind` : 'Review games to see this'} />
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
          <Card title={`${view.ratingTc ? view.ratingTc[0].toUpperCase() + view.ratingTc.slice(1) : ''} rating`} sub={`${view.rating.length} games`}
            table={{ head: ['Date', 'Rating', 'Opponent', 'Result'], rows: view.rating.slice().reverse().map((p) => [new Date(p.t * 1000).toLocaleDateString(), p.r, p.opp, p.result]) }}>
            <RatingChart points={view.rating} />
          </Card>
          <Card title="Results by color" table={{ head: ['Color', 'Games', 'Win', 'Draw', 'Loss', 'Score'], rows: ['white', 'black'].map((c) => [c, view.byColor[c].games, view.byColor[c].win, view.byColor[c].draw, view.byColor[c].loss, pct(view.byColor[c].score)]) }}>
            <div className="space-y-5 pt-1">
              {['white', 'black'].map((c) => (
                <div key={c}>
                  <div className="mb-2 flex items-center gap-2 text-[13px] text-[#ddd3c4]">
                    <span className={`h-3.5 w-3.5 rounded-[3px] ${c === 'white' ? 'bg-[#ece4d6]' : 'bg-[#2b2420] ring-1 ring-[#5a4e44]'}`} />
                    <span className="capitalize">{c}</span><span className="text-[#6f655a]">{view.byColor[c].games} games</span>
                    <span className="ml-auto font-semibold text-[#e3c891]">{pct(view.byColor[c].score)}</span>
                  </div>
                  <Segmented t={view.byColor[c]} />
                </div>
              ))}
              <Legend items={[['win', 'Won'], ['draw', 'Drawn'], ['loss', 'Lost']]} />
            </div>
          </Card>
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Openings openings={view.openings} />
          <div className="grid gap-4">
            <Card title="How games end" table={{ head: ['Result', 'How', 'Games'], rows: ['win', 'loss'].flatMap((r) => Object.entries(view.ends[r]).map(([h, n]) => [r, HOW[h] || h, n])) }}>
              <div className="grid gap-5 sm:grid-cols-2">
                {[['win', 'Your wins'], ['loss', 'Your losses']].map(([r, label]) => {
                  const rows = Object.entries(view.ends[r]).sort((a, b) => b[1] - a[1]);
                  const max = Math.max(1, ...rows.map(([, n]) => n));
                  return (
                    <div key={r}>
                      <p className="mb-2 text-[12px] font-semibold text-[#a09382]">{label}</p>
                      <Bars color={WDL[r]} max={max} rows={rows.map(([h, n]) => ({ label: HOW[h] || h, value: n, text: String(n), tip: `${n} ${r === 'win' ? 'wins' : 'losses'} by ${(HOW[h] || h).toLowerCase()}` }))} />
                    </div>
                  );
                })}
              </div>
              {view.ends.loss.abandoned > 0 && <p className="mt-4 text-[12.5px] leading-relaxed text-[#8f8374]">Abandoned means the clock ran out after leaving the game or not moving.</p>}
            </Card>
            <Card title="Time of day" sub="Score, by when the game ended" table={{ head: ['When', 'Games', 'Score'], rows: view.dayParts.map((d) => [d.part, d.games, pct(d.score)]) }}>
              <Bars color={BRASS} max={1} rows={view.dayParts.filter((d) => d.games).map((d) => ({ label: d.part, value: d.score, text: pct(d.score), tip: `${d.games} games, ${d.win} W · ${d.draw} D · ${d.loss} L`, faint: d.games < 10 }))} />
            </Card>
          </div>
        </div>

        <h2 className="mt-10 font-display text-[30px] text-[#f1e9dc]">Where the mistakes are</h2>
        <p className="mt-1 text-[13.5px] text-[#8f8374]">{R.games ? `From your ${R.games} reviewed game${R.games === 1 ? '' : 's'} in this window. Errors are your mistakes, blunders and misses.` : 'This part needs reviewed games.'}</p>
        {R.games < 3 ? (
          <div className="mt-4 rounded-2xl border border-[#2e2722] bg-[#151210] p-6 text-[14px] text-[#a09382]">
            Review {3 - R.games} more game{3 - R.games === 1 ? '' : 's'} to see which phase, which piece and how much time pressure your errors come from.
            <button onClick={() => go('/')} className="tap ml-3 rounded-lg bg-[#c9a66b] px-3 text-[13px] font-semibold text-[#1a1410]">Pick a game</button>
          </div>
        ) : (
          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card title="By phase" sub="Errors per 10 of your moves" table={{ head: ['Phase', 'Your moves', 'Errors', 'Per 10 moves'], rows: R.phases.map((p) => [p.phase, p.moves, p.errors, p.per10 == null ? '·' : p.per10.toFixed(1)]) }}>
              <Bars color={BRASS} max={Math.max(0.5, ...R.phases.map((p) => p.per10 || 0))} rows={R.phases.map((p) => ({ label: p.phase, value: p.per10 || 0, text: p.per10 == null ? '·' : p.per10.toFixed(1), tip: `${p.errors} errors in ${p.moves} moves`, faint: p.moves < 30 }))} />
              <p className="mt-3 text-[12px] text-[#6f655a]">Opening is the first 12 moves; endgame starts when six or fewer pieces besides kings and pawns are left.</p>
            </Card>
            <Card title="By piece moved" sub="Errors by piece" table={{ head: ['Piece', 'Errors'], rows: R.pieces.map((p) => [p.piece, p.errors]) }}>
              <Bars color={BRASS} max={Math.max(1, ...R.pieces.map((p) => p.errors))} rows={R.pieces.map((p) => ({ label: p.piece, value: p.errors, text: String(p.errors), tip: `${p.errors} error${p.errors === 1 ? '' : 's'} moving a ${p.piece.toLowerCase()}` }))} />
            </Card>
            <Card title="Time trouble" sub="Under 10% of your starting time">
              {R.pressure ? (
                <div className="space-y-4 pt-1">
                  <Share label="Your moves made in time trouble" value={R.pressure.moveShare} />
                  <Share label="Your errors made in time trouble" value={R.pressure.errorShare} />
                  <p className="text-[12.5px] leading-relaxed text-[#8f8374]">{R.pressure.errorShare > 2 * R.pressure.moveShare && R.pressure.errors >= 3 ? 'Your errors bunch up when the clock is low. Saving time early pays off.' : 'Time trouble is not where your errors come from.'}</p>
                </div>
              ) : <p className="text-[13px] text-[#8f8374]">No clock data in these games.</p>}
            </Card>
          </div>
        )}
      </>}
    </Page>
  );
}

function Page({ children }) {
  return (
    <div className="mx-auto max-w-[1280px] px-4 pb-[max(2.5rem,env(safe-area-inset-bottom))] pt-6 lg:px-8 lg:pt-8">
      <p className="text-[11px] font-bold uppercase tracking-[.2em] text-[#c9a66b]">Insights</p>
      <h1 className="mb-5 mt-1 font-display text-[40px] leading-none text-[#f1e9dc] lg:text-[48px]">Your patterns</h1>
      {children}
    </div>
  );
}

function Tile({ label, value, note }) {
  return (
    <div className="rounded-2xl border border-[#2e2722] bg-[#151210] p-4">
      <p className="text-[12px] font-semibold text-[#a09382]">{label}</p>
      <p className="mt-1 text-[30px] font-semibold leading-none text-[#f1e9dc]">{value}</p>
      <p className="mt-2 text-[12px] text-[#6f655a]">{note}</p>
    </div>
  );
}

// A card with a title and a switch between the chart and the same numbers as a table.
function Card({ title, sub, table, children }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="min-w-0 rounded-2xl border border-[#2e2722] bg-[#151210] p-4 lg:p-5">
      <div className="mb-4 flex items-baseline gap-2">
        <h3 className="text-[15px] font-semibold text-[#ece4d8]">{title}</h3>
        {sub && <span className="truncate text-[12px] text-[#6f655a]">{sub}</span>}
        {table && <button onClick={() => setAsTable((v) => !v)} className="ml-auto shrink-0 text-[12px] text-[#7d7266] hover:text-[#c9a66b]">{asTable ? 'Chart' : 'Table'}</button>}
      </div>
      {asTable && table ? (
        <div className="scroll-thin max-h-[320px] overflow-auto">
          <table className="w-full text-left text-[12.5px] tabular-nums">
            <thead className="sticky top-0 bg-[#151210] text-[#7d7266]"><tr>{table.head.map((h) => <th key={h} className="py-1.5 pr-3 font-semibold">{h}</th>)}</tr></thead>
            <tbody className="text-[#cfc4b4]">{table.rows.map((r, i) => <tr key={i} className="border-t border-[#2e2722]">{r.map((c, j) => <td key={j} className="py-1.5 pr-3 capitalize">{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : children}
    </section>
  );
}

// Horizontal bars, one series: 18px thick, rounded at the value end, value at the tip, a hover readout.
function Bars({ rows, max, color }) {
  const [hover, setHover] = useState(null);
  return (
    <div>
      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.label} className="grid grid-cols-[88px_1fr] items-center gap-2" onMouseEnter={() => setHover(r)} onMouseLeave={() => setHover(null)} onClick={() => setHover(r)}>
            <span className="truncate text-[12.5px] text-[#a09382]">{r.label}</span>
            <div className="flex h-[22px] items-center gap-2">
              <div className="h-[18px] rounded-r-[4px] transition-[filter]" style={{ width: `${Math.max(1.5, (100 * r.value) / max) * 0.82}%`, background: color, opacity: r.faint ? 0.45 : 1, filter: hover === r ? 'brightness(1.15)' : undefined }} />
              <span className="text-[12.5px] tabular-nums text-[#ddd3c4]">{r.text}</span>
            </div>
          </div>
        ))}
      </div>
      <p className="mt-2 h-4 text-[12px] text-[#8f8374]">{hover?.tip || ''}</p>
    </div>
  );
}

// One whole split into won / drawn / lost: 28px, 2px gaps, the share printed inside when it fits.
function Segmented({ t }) {
  const parts = ['win', 'draw', 'loss'].filter((k) => t[k]);
  return (
    <div className="flex h-[28px] gap-[2px]" role="img" aria-label={`${t.win} won, ${t.draw} drawn, ${t.loss} lost`}>
      {parts.map((k) => {
        const share = t[k] / t.games;
        return (
          <div key={k} title={`${t[k]} ${k === 'win' ? 'won' : k === 'draw' ? 'drawn' : 'lost'} (${pct(share)})`} className="flex items-center rounded-[4px] px-2 text-[12px] font-semibold tabular-nums"
            style={{ flex: `${t[k]} 0 0`, background: WDL[k], color: WDL_TEXT[k] }}>{share >= 0.12 ? pct(share) : ''}</div>
        );
      })}
    </div>
  );
}

function Legend({ items }) {
  return (
    <div className="flex flex-wrap gap-4 text-[12px] text-[#a09382]">
      {items.map(([k, label]) => <span key={k} className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-[2px]" style={{ background: WDL[k] }} />{label}</span>)}
    </div>
  );
}

function Share({ label, value }) {
  return (
    <div>
      <div className="mb-1.5 flex text-[12.5px] text-[#a09382]"><span>{label}</span><span className="ml-auto font-semibold tabular-nums text-[#ece4d8]">{pct(value)}</span></div>
      <div className="h-[8px] rounded-full bg-[#2a2420]"><div className="h-full rounded-full" style={{ width: `${Math.max(1, value * 100)}%`, background: BRASS }} /></div>
    </div>
  );
}

function Openings({ openings }) {
  const [color, setColor] = useState('white');
  const rows = openings.filter((o) => o.color === color).slice(0, 8);
  return (
    <section className="min-w-0 rounded-2xl border border-[#2e2722] bg-[#151210] p-4 lg:p-5">
      <div className="mb-3 flex items-center gap-2">
        <h3 className="text-[15px] font-semibold text-[#ece4d8]">Openings</h3>
        <div className="ml-auto flex gap-1">
          {['white', 'black'].map((c) => <button key={c} onClick={() => setColor(c)} className={`rounded-full px-3 py-1 text-[12px] font-semibold capitalize ${color === c ? 'bg-[#2a2420] text-[#e3c891]' : 'text-[#7d7266] hover:text-[#ddd3c4]'}`}>As {c}</button>)}
        </div>
      </div>
      <table className="w-full text-[13px]">
        <thead><tr className="text-left text-[11.5px] text-[#6f655a]"><th className="pb-2 font-semibold">Opening</th><th className="pb-2 text-right font-semibold">Games</th><th className="w-[22%] pb-2 pl-3 font-semibold sm:w-[34%]">Results</th><th className="pb-2 text-right font-semibold">Score</th></tr></thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.name} className="border-t border-[#2e2722]">
              <td className="max-w-0 truncate py-2 pr-2 text-[#ddd3c4]" title={o.name}>{o.name}</td>
              <td className="py-2 text-right tabular-nums text-[#a09382]">{o.games}</td>
              <td className="py-2 pl-3">
                <div className="flex h-[8px] gap-[2px]" title={`${o.win} W · ${o.draw} D · ${o.loss} L`}>
                  {['win', 'draw', 'loss'].filter((k) => o[k]).map((k) => <div key={k} className="rounded-full" style={{ flex: `${o[k]} 0 0`, background: WDL[k] }} />)}
                </div>
              </td>
              <td className={`py-2 text-right font-semibold tabular-nums ${o.score >= 0.55 ? 'text-[#a9cf7f]' : o.score <= 0.45 ? 'text-[#e0807a]' : 'text-[#ddd3c4]'}`}>{pct(o.score)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!rows.length && <p className="py-4 text-[13px] text-[#8f8374]">No games as {color} in this window.</p>}
      <div className="mt-3"><Legend items={[['win', 'Won'], ['draw', 'Drawn'], ['loss', 'Lost']]} /></div>
    </section>
  );
}

function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(600);
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

// Rating over time, one line: 2px brass, a faint wash under it, clean ticks, a crosshair readout.
function RatingChart({ points }) {
  const [ref, w] = useWidth();
  const [hover, setHover] = useState(null);
  const H = 220, L = 40, Rm = 46, T = 12, B = 24;
  if (points.length < 2) return <div ref={ref} className="py-10 text-center text-[13px] text-[#8f8374]">Not enough games to draw a line.</div>;
  const rs = points.map((p) => p.r);
  const lo = Math.min(...rs), hi = Math.max(...rs);
  const step = [10, 25, 50, 100, 200, 500].find((s) => (hi - lo) / s <= 4) || 1000;
  const y0 = Math.floor(lo / step) * step, y1 = Math.max(y0 + step, Math.ceil(hi / step) * step);
  const t0 = points[0].t, t1 = points[points.length - 1].t;
  const x = (t) => L + ((t - t0) / Math.max(1, t1 - t0)) * (w - L - Rm);
  const y = (r) => T + (1 - (r - y0) / (y1 - y0)) * (H - T - B);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.r).toFixed(1)}`).join('');
  const ticks = []; for (let v = y0; v <= y1; v += step) ticks.push(v);
  const months = []; { const s = new Date(t0 * 1000); for (let m = new Date(s.getFullYear(), s.getMonth() + 1, 1); m.getTime() / 1000 <= t1; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) months.push(m); }
  const last = points[points.length - 1];
  const onMove = (e) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let best = points[0]; for (const p of points) if (Math.abs(x(p.t) - px) < Math.abs(x(best.t) - px)) best = p;
    setHover(best);
  };
  return (
    <div ref={ref} className="relative">
      <svg width={w} height={H} onMouseMove={onMove} onMouseLeave={() => setHover(null)} onTouchStart={(e) => onMove(e.touches[0] ? { clientX: e.touches[0].clientX, currentTarget: e.currentTarget } : e)} className="block touch-pan-y">
        {ticks.map((v) => <g key={v}><line x1={L} x2={w - Rm} y1={y(v)} y2={y(v)} stroke="#2a2420" strokeWidth="1" /><text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#6f655a" className="tabular-nums">{v}</text></g>)}
        {months.map((m) => <text key={m.getTime()} x={x(m.getTime() / 1000)} y={H - 6} textAnchor="middle" fontSize="11" fill="#6f655a">{m.toLocaleString(undefined, { month: 'short' })}</text>)}
        <path d={`${d}L${x(last.t)},${y(y0)}L${x(t0)},${y(y0)}Z`} fill={BRASS} opacity="0.1" />
        <path d={d} fill="none" stroke={BRASS} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx={x(last.t)} cy={y(last.r)} r="4" fill={BRASS} stroke={SURFACE} strokeWidth="2" />
        <text x={x(last.t) + 8} y={y(last.r) + 4} fontSize="12" fill="#ece4d8" fontWeight="600" className="tabular-nums">{last.r}</text>
        {hover && <>
          <line x1={x(hover.t)} x2={x(hover.t)} y1={T} y2={H - B} stroke="#5c534a" strokeWidth="1" />
          <circle cx={x(hover.t)} cy={y(hover.r)} r="5" fill={BRASS} stroke={SURFACE} strokeWidth="2" />
        </>}
      </svg>
      {hover && (
        <div className="pointer-events-none absolute top-0 rounded-lg bg-[#241f1b] px-2.5 py-1.5 text-[12px] shadow-lg ring-1 ring-[#3b332c]"
          style={{ left: Math.min(Math.max(0, x(hover.t) - 70), w - 150) }}>
          <span className="font-semibold tabular-nums text-[#ece4d8]">{hover.r}</span>
          <span className="ml-2 text-[#8f8374]">{new Date(hover.t * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
          <div className="text-[#a09382]"><span className="capitalize">{hover.result}</span> vs {hover.opp}</div>
        </div>
      )}
    </div>
  );
}
