import { useEffect, useMemo, useState } from 'react';
import { ago, endText, resultTone } from './format.js';
import Segments from './Segments.jsx';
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
  const who = [p.chesscom && `${p.chesscom} on chess.com`, p.lichess && `${p.lichess} on Lichess`].filter(Boolean).join(' and ');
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
          <h1 className="text-[32px] font-bold leading-[1.1] tracking-[-0.025em] text-ink lg:text-[40px]">Pick a game</h1>
          <p className="mt-2 text-[15px] text-ink-3">
            Games from {who}.{onAccounts && <> <button onClick={onAccounts} className="font-semibold text-ink-2 underline decoration-line-2 underline-offset-[3px] hover:text-ink hover:decoration-ink-3">Change</button></>}
          </p>
          {games && <p className="mt-1 text-[15px] text-ink-3">Last 20 shown: <span className="text-win">{record.win} wins</span>, <span className="text-loss">{record.loss} losses</span>, {record.draw} draws</p>}
        </div>
        <form onSubmit={open} className="flex w-full gap-2 lg:w-[420px]">
          <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Paste a chess.com or Lichess game link"
            className="tap min-w-0 flex-1 rounded-lg border border-line-2 bg-surface-2 px-3.5 text-[16px] text-ink placeholder:text-ink-3 focus:border-accent/70 focus:outline-none" />
          <button className="tap shrink-0 rounded-lg bg-accent px-4 text-[15px] font-semibold text-on-accent transition duration-150 hover:brightness-110">Review</button>
        </form>
      </div>

      <div className="mt-7"><Segments items={tcs.map((t) => [t, t === 'all' ? 'All' : t[0].toUpperCase() + t.slice(1)])} value={tc} onChange={setTc} /></div>

      {error && <p className="mt-8 text-loss">{error}</p>}
      {warnings.map((w) => <p key={w} className="mt-4 text-[14px] text-warn">Could not load games from {w}</p>)}
      {games && !games.length && !error && <p className="mt-10 text-center text-[15px] text-ink-3">No finished games in the last two months. Paste a game link above, or check the usernames under Accounts.</p>}
      {!games && !error && (
        <div className="mt-5 grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-2">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="shimmer h-[92px]" />)}</div>
      )}
      {shown.length > 0 && (
        <ul className="mt-5 grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-line bg-line lg:grid-cols-2">
          {shown.map((g) => (
            <li key={g.id} className="bg-surface">
              <button onClick={() => go(`/game/${g.id}`)} className="group block w-full px-4 py-3.5 text-left transition-colors duration-150 hover:bg-surface-2">
                <div className="flex items-center gap-2.5">
                  <span className={`h-3 w-3 shrink-0 rounded-[3px] ${g.color === 'white' ? 'bg-piece-white' : 'bg-piece-black ring-1 ring-line-2'}`} title={`You played ${g.color}`} />
                  <span className="min-w-0 truncate text-[17px] font-semibold tracking-[-0.01em] text-ink">{g.opponent}</span>
                  <span className="num shrink-0 text-[13px] text-ink-3">{g.oppRating}</span>
                  <span className="ml-auto shrink-0 text-[13px] text-ink-3">{ago(g.endTime)}</span>
                </div>
                <p className="mt-1 truncate text-[14px] text-ink-3">
                  <span className={`font-semibold ${resultTone(g.result)}`}>{endText(g.result, g.how)}</span>, {g.timeClass}{p.chesscom && p.lichess ? ` on ${g.source === 'lichess' ? 'Lichess' : 'chess.com'}` : ''}
                </p>
                <div className="mt-1 flex items-baseline gap-3 text-[14px]">
                  <span className="min-w-0 truncate text-ink-3">{g.opening || 'Unknown opening'}</span>
                  {g.reviewed
                    ? <span className="ml-auto shrink-0 text-ink-2"><span className="num font-semibold text-ink">{g.accuracy}</span> accuracy</span>
                    : reviewing === g.id
                      ? <span className="ml-auto flex shrink-0 items-center gap-1.5 text-accent-2"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />Reviewing now</span>
                      : <span className="ml-auto shrink-0 font-semibold text-ink-3 group-hover:text-ink-2">Review</span>}
                </div>
              </button>
            </li>
          ))}
          {shown.length % 2 === 1 && <li aria-hidden className="hidden bg-surface lg:block" />}
        </ul>
      )}
    </div>
  );
}
