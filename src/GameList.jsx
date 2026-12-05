import { useEffect, useMemo, useState } from 'react';
import { ago } from './format.js';
import { parseGameRef } from '../core/sources.mjs';

const TC = ['all', 'blitz', 'rapid', 'bullet', 'classical', 'daily'];

export default function GameList({ go, api, me, onAccounts, stamp = 0 }) {
  const [games, setGames] = useState(null);
  const [error, setError] = useState(null);
  const [warnings, setWarnings] = useState([]);
  const [tc, setTc] = useState('all');
  const [link, setLink] = useState('');
  const [reviewing, setReviewing] = useState(null);
  const load = (pull) => api.games(2, { pull }).then((r) => {
    setGames(r.games); setWarnings(r.errors || []); setReviewing(r.reviewing || null); setError(null);
    return r;
  });
  // Every visit, every return to the app and every swipe down asks for the latest games.
  useEffect(() => { load(true).catch((e) => setError(e.message)); }, [api, stamp]);
  // On the self-hosted version, a game finished in the last day is reviewed in the background:
  // check back every 10 seconds until it is done, so its card flips to the accuracy on its own.
  const waitingOn = me.mode === 'server' && (games || []).some((g) => !g.reviewed && Date.now() / 1000 - g.endTime < 86_400);
  useEffect(() => {
    if (!waitingOn) return;
    const t = setInterval(() => { if (document.visibilityState === 'visible') load(false).catch(() => {}); }, 10_000);
    return () => clearInterval(t);
  }, [waitingOn, api]);
  const p = me.profile || {};
  const who = [p.chesscom && `${p.chesscom} · chess.com`, p.lichess && `${p.lichess} · Lichess`].filter(Boolean).join('   ');
  const tcs = useMemo(() => TC.filter((t) => t === 'all' || (games || []).some((g) => g.timeClass === t)), [games]);
  const shown = useMemo(() => (games || []).filter((g) => tc === 'all' || g.timeClass === tc), [games, tc]);
  const record = useMemo(() => {
    const r = { win: 0, loss: 0, draw: 0 };
    shown.slice(0, 20).forEach((g) => r[g.result]++);
    return r;
  }, [shown]);
  const open = (e) => {
    e.preventDefault();
    const id = parseGameRef(link);
    if (id) go(`/game/${id}`);
    else setError('That does not look like a chess.com or Lichess game link.');
  };
  return (
    <div className="mx-auto max-w-[1180px] px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-6 lg:px-8 lg:pt-10">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="flex flex-wrap items-baseline gap-x-3 text-[11px] font-bold uppercase tracking-[.2em] text-[#c9a66b]">
            <span className="whitespace-pre">{who}</span>
            {onAccounts && <button onClick={onAccounts} className="normal-case tracking-normal text-[12px] font-semibold text-[#7d7266] underline-offset-2 hover:text-[#e3c891] hover:underline">Change</button>}
          </p>
          <h1 className="mt-1 font-display text-[44px] leading-none text-[#f1e9dc] lg:text-[56px]">Pick a game</h1>
          {games && <p className="mt-2 text-[14px] text-[#8f8374]">Last 20 shown: <span className="text-[#8dbb5a]">{record.win} wins</span>, <span className="text-[#e0646a]">{record.loss} losses</span>, {record.draw} draws</p>}
        </div>
        <form onSubmit={open} className="flex w-full gap-2 lg:w-[420px]">
          <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Paste a chess.com or Lichess game link"
            className="tap min-w-0 flex-1 rounded-xl border border-[#3b332c] bg-[#1c1815] px-3.5 text-[15px] text-[#ece4d8] placeholder:text-[#6f655a] focus:border-[#c9a66b]/70 focus:outline-none" />
          <button className="tap rounded-xl bg-[#c9a66b] px-4 text-[14px] font-semibold text-[#1a1410] hover:brightness-110">Review</button>
        </form>
      </div>

      <div className="scroll-thin mt-7 flex gap-1.5 overflow-x-auto">
        {tcs.map((t) => (
          <button key={t} onClick={() => setTc(t)}
            className={`tap shrink-0 rounded-full px-4 text-[13px] font-semibold capitalize transition ${tc === t ? 'bg-[#c9a66b] text-[#1a1410]' : 'bg-[#1c1815] text-[#a09382] ring-1 ring-[#2e2722] hover:text-[#ece4d8]'}`}>{t}</button>
        ))}
      </div>

      {error && <p className="mt-8 text-[#e0646a]">{error}</p>}
      {warnings.map((w) => <p key={w} className="mt-4 text-[13px] text-[#e2b23e]">Could not load games from {w}</p>)}
      {games && !games.length && !error && <p className="mt-10 text-center text-[15px] text-[#8f8374]">No finished games in the last two months. Paste a game link above, or check the usernames under Accounts.</p>}
      {!games && !error && (
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 9 }).map((_, i) => <div key={i} className="shimmer h-[118px] rounded-2xl" />)}</div>
      )}
      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((g, i) => (
          <button key={g.id} onClick={() => go(`/game/${g.id}`)} style={{ animationDelay: `${Math.min(i, 12) * 25}ms` }}
            className="rise group relative overflow-hidden rounded-2xl border border-[#2e2722] bg-[#151210] p-4 text-left transition hover:-translate-y-0.5 hover:border-[#c9a66b]/50 hover:bg-[#1a1613]">
            <span className={`absolute inset-y-0 left-0 w-1 ${g.result === 'win' ? 'bg-[#8dbb5a]' : g.result === 'loss' ? 'bg-[#cf5050]' : 'bg-[#8f8374]'}`} />
            <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[.12em]">
              <span className={g.result === 'win' ? 'text-[#8dbb5a]' : g.result === 'loss' ? 'text-[#e0646a]' : 'text-[#a09382]'}>{g.result}</span>
              <span className="text-[#5c534a]">·</span><span className="text-[#7d7266]">{g.how}</span>
              <span className="ml-auto font-medium normal-case tracking-normal text-[#6f655a]">{ago(g.endTime)}</span>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span className={`h-3.5 w-3.5 rounded-[3px] ${g.color === 'white' ? 'bg-[#ece4d6]' : 'bg-[#2b2420] ring-1 ring-[#5a4e44]'}`} title={`You played ${g.color}`} />
              <span className="truncate font-display text-[23px] leading-tight text-[#f1e9dc]">vs {g.opponent}</span>
              <span className="text-[13px] tabular-nums text-[#7d7266]">{g.oppRating}</span>
            </div>
            <p className="mt-1 truncate text-[12.5px] text-[#8f8374]">{g.opening || 'Unknown opening'}</p>
            <div className="mt-3 flex items-center gap-2 text-[12px]">
              <span className="rounded-md bg-white/5 px-2 py-0.5 capitalize text-[#a09382]">{g.timeClass}</span>
              {p.chesscom && p.lichess && <span className="text-[#6f655a]">{g.source === 'lichess' ? 'Lichess' : 'chess.com'}</span>}
              <span className="tabular-nums text-[#6f655a]">you {g.myRating}</span>
              {g.reviewed
                ? <span className="ml-auto rounded-md bg-[#c9a66b]/15 px-2 py-0.5 font-semibold tabular-nums text-[#e3c891]">{g.accuracy}% accuracy</span>
                : reviewing === g.id
                  ? <span className="ml-auto flex items-center gap-1.5 text-[#c9a66b]"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#c9a66b]" />Reviewing now</span>
                  : <span className="ml-auto text-[#5c534a] group-hover:text-[#c9a66b]">Review →</span>}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
