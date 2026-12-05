import { useEffect, useRef, useState } from 'react';
import GameList from './GameList.jsx';
import Review from './Review.jsx';
import Welcome from './Welcome.jsx';
import Puzzles from './Puzzles.jsx';
import Insights from './Insights.jsx';
import Coach from './Coach.jsx';
import { backend } from './backend/index.js';
import { saveProfile } from './backend/browser.js';
import { APP_NAME } from '../core/brand.mjs';
import { standalone } from './appFeel.js';
import { usePull, PullIndicator } from './usePull.jsx';

export default function App() {
  const [path, setPath] = useState(location.pathname);
  const [api, setApi] = useState(null);
  const [me, setMe] = useState(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    const onPop = () => setPath(location.pathname);
    window.addEventListener('popstate', onPop);
    backend().then(async (b) => { setApi(b); setMe(await b.me()); });
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const main = useRef(null);
  // From the home screen there is no back button to go back with, so pages replace each other
  // (like TrainOS); in a browser tab they stack, so Back works.
  const go = (p, { keepScroll = false } = {}) => {
    history[standalone ? 'replaceState' : 'pushState'](null, '', p);
    setPath(p);
    if (!keepScroll) main.current?.scrollTo(0, 0);
  };
  const gameId = path.match(/^\/game\/([\w-]+)/)?.[1];
  const puzzleTab = path.match(/^\/puzzles(?:\/(\w+))?/);
  const insights = path.startsWith('/insights');
  const coachTab = path.match(/^\/coach(?:\/([\w-]+))?/);
  const needsProfile = me?.mode === 'browser' && !me.profile?.chesscom && !me.profile?.lichess;
  const onList = !!me && !needsProfile && !editing && !gameId && !puzzleTab && !coachTab;   // Games or Insights

  // Ask for the latest games when the app opens, when it comes back on screen, and on a swipe
  // down. stamp tells the Games and Insights pages to reload; on the self-hosted version the
  // pull also starts the background review of a game you just finished, whatever page is open.
  const [stamp, setStamp] = useState(0);
  const pullLatest = () => api?.games(2, { pull: true }).catch(() => {});
  useEffect(() => { if (me?.mode === 'server' && !onList) pullLatest(); }, [!!me]);
  useEffect(() => {
    let hiddenAt = 0;
    const onVis = () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      if (Date.now() - hiddenAt < 20_000) return;
      if (onList) setStamp((n) => n + 1); else if (me?.mode === 'server') pullLatest();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [api, me, onList]);
  const { pull, dragging, busy } = usePull(main, { enabled: onList, onPull: async () => { await pullLatest(); setStamp((n) => n + 1); } });
  const onSave = async (p) => { saveProfile(p); setMe(await api.me()); setEditing(false); };

  return (
    <div className="flex h-full flex-col">
      <header className="z-20 shrink-0 border-b border-line bg-canvas pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex h-14 max-w-[1500px] items-center gap-3 px-4 lg:h-16 lg:px-6">
          <button onClick={() => go('/')} className="flex items-center gap-2.5">
            <img src="/favicon.svg" alt="" className="h-7 w-7" />
            <span className={`text-[19px] font-bold tracking-[-0.02em] text-ink ${me?.coach ? 'hidden sm:inline' : ''}`}>{APP_NAME}</span>
          </button>
          <nav className="ml-1 flex gap-1 lg:ml-4">
            {[['Games', !puzzleTab && !insights && !coachTab, '/'], ['Puzzles', !!puzzleTab, '/puzzles'], ['Insights', insights, '/insights'],
              ...(me?.coach ? [['Coach', !!coachTab, '/coach']] : [])].map(([label, on, to]) => (
              <button key={label} onClick={() => go(to)} aria-current={on ? 'page' : undefined} className={`tap relative rounded-lg px-2.5 text-[14px] font-semibold transition-colors duration-150 lg:px-3 ${on ? 'text-ink' : 'text-ink-3 hover:text-ink-2'}`}>{label}{on && <span className="absolute inset-x-2.5 -bottom-[9px] h-0.5 rounded bg-accent lg:-bottom-[13px] lg:inset-x-3" />}</button>
            ))}
          </nav>
          <span className="ml-auto hidden text-[13px] text-ink-3 lg:inline">{coachTab ? 'Ask anything. The coach plays it out on the board.' : insights ? 'Patterns across your games.' : puzzleTab ? 'Puzzles from your own games and the Lichess puzzle database.' : gameId ? 'Arrow keys step through moves. Drag a piece to explore, F flips the board.' : me?.coach ? 'Stockfish labels every move. Claude explains.' : 'Stockfish labels every move, in your browser.'}</span>
        </div>
      </header>
      <main ref={main} className="scroll-thin relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <PullIndicator pull={pull} busy={busy} dragging={dragging} />
      <div className="h-full" style={pull ? { transform: `translateY(${pull}px)`, transition: dragging ? 'none' : 'transform .25s ease' } : { transition: 'transform .25s ease' }}>
      {!me ? null
        : coachTab ? <Coach api={api} me={me} go={go} id={coachTab[1]} />
        : puzzleTab ? <Puzzles api={api} me={me} go={go} tab={puzzleTab[1]} />
        : insights && !needsProfile && !editing ? <Insights api={api} me={me} go={go} stamp={stamp} />
        : needsProfile || editing ? <Welcome profile={me.profile} onSave={onSave} onCancel={editing ? () => setEditing(false) : null} />
        : gameId ? <Review key={gameId} id={gameId} go={go} api={api} me={me} />
        : <GameList go={go} api={api} me={me} stamp={stamp} onAccounts={me.mode === 'browser' ? () => setEditing(true) : null} />}
      </div>
      </main>
    </div>
  );
}
