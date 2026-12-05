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
  const onSave = async (p) => { saveProfile(p); setMe(await api.me()); setEditing(false); };

  return (
    <div className="flex h-full flex-col">
      <header className="z-20 shrink-0 border-b border-[#2e2722]/80 bg-[#0e0c0b]/80 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1500px] items-center gap-3 px-4 lg:h-16 lg:px-6">
          <button onClick={() => go('/')} className="flex items-center gap-2.5">
            <img src="/favicon.svg" alt="" className="h-7 w-7" />
            <span className={`font-display text-[24px] font-semibold tracking-tight text-[#f1e9dc] ${me?.coach ? 'hidden sm:inline' : ''}`}>{APP_NAME}</span>
          </button>
          <nav className="ml-1 flex gap-1 lg:ml-4">
            {[['Games', !puzzleTab && !insights && !coachTab, '/'], ['Puzzles', !!puzzleTab, '/puzzles'], ['Insights', insights, '/insights'],
              ...(me?.coach ? [['Coach', !!coachTab, '/coach']] : [])].map(([label, on, to]) => (
              <button key={label} onClick={() => go(to)} className={`tap rounded-lg px-2.5 text-[13px] font-semibold transition lg:px-3 ${on ? 'text-[#e3c891]' : 'text-[#7d7266] hover:text-[#ddd3c4]'}`}>{label}</button>
            ))}
          </nav>
          <span className="ml-auto hidden text-[12px] text-[#5c534a] lg:inline">{coachTab ? 'Ask anything. The coach plays it out on the board.' : insights ? 'Patterns across your games.' : puzzleTab ? 'Puzzles from your own games and the Lichess puzzle database.' : gameId ? '← → to step · drag a piece to explore · F to flip' : me?.coach ? 'Stockfish labels every move. Claude explains.' : 'Stockfish labels every move, in your browser.'}</span>
        </div>
      </header>
      <main ref={main} className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain">
      {!me ? null
        : coachTab ? <Coach api={api} me={me} go={go} id={coachTab[1]} />
        : puzzleTab ? <Puzzles api={api} me={me} go={go} tab={puzzleTab[1]} />
        : insights && !needsProfile && !editing ? <Insights api={api} me={me} go={go} />
        : needsProfile || editing ? <Welcome profile={me.profile} onSave={onSave} onCancel={editing ? () => setEditing(false) : null} />
        : gameId ? <Review key={gameId} id={gameId} go={go} api={api} me={me} />
        : <GameList go={go} api={api} me={me} onAccounts={me.mode === 'browser' ? () => setEditing(true) : null} />}
      </main>
    </div>
  );
}
