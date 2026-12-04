import { useEffect, useState } from 'react';
import GameList from './GameList.jsx';
import Review from './Review.jsx';
import Welcome from './Welcome.jsx';
import { backend } from './backend/index.js';
import { saveProfile } from './backend/browser.js';
import { APP_NAME } from '../core/brand.mjs';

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
  const go = (p) => { history.pushState(null, '', p); setPath(p); window.scrollTo(0, 0); };
  const gameId = path.match(/^\/game\/([\w-]+)/)?.[1];
  const needsProfile = me?.mode === 'browser' && !me.profile?.chesscom && !me.profile?.lichess;
  const onSave = async (p) => { saveProfile(p); setMe(await api.me()); setEditing(false); };

  return (
    <>
      <header className="sticky top-0 z-20 border-b border-[#2e2722]/80 bg-[#0e0c0b]/80 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1500px] items-center gap-3 px-4 lg:h-16 lg:px-6">
          <button onClick={() => go('/')} className="flex items-center gap-2.5">
            <img src="/favicon.svg" alt="" className="h-7 w-7" />
            <span className="font-display text-[24px] font-semibold tracking-tight text-[#f1e9dc]">{APP_NAME}</span>
          </button>
          <span className="ml-auto hidden text-[12px] text-[#5c534a] lg:inline">{gameId ? '← → to step · drag a piece to explore · F to flip' : me?.coach ? 'Stockfish labels every move. Claude explains.' : 'Stockfish labels every move, in your browser.'}</span>
          {gameId && (
            <button onClick={() => go('/')} className="tap rounded-lg px-3 text-[13px] font-semibold text-[#a09382] hover:text-[#e3c891] lg:ml-2">All games</button>
          )}
          {me?.mode === 'browser' && !needsProfile && !gameId && (
            <button onClick={() => setEditing(true)} className="tap ml-auto rounded-lg px-3 text-[13px] font-semibold text-[#a09382] hover:text-[#e3c891] lg:ml-2">Accounts</button>
          )}
        </div>
      </header>
      {!me ? null
        : needsProfile || editing ? <Welcome profile={me.profile} onSave={onSave} onCancel={editing ? () => setEditing(false) : null} />
        : gameId ? <Review key={gameId} id={gameId} go={go} api={api} me={me} />
        : <GameList go={go} api={api} me={me} />}
    </>
  );
}
