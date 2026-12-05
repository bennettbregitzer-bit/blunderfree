import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import Board from './Board.jsx';
import Badge from './Badge.jsx';
import { LABELS, labelText } from './labels.js';
import { ago } from './format.js';
import Segments from './Segments.jsx';
import { closeEnough, schedule, isDue, lichessPuzzle, checkStep, rate, bandFor, THEMES } from '../core/puzzles.mjs';
import { loadProgress, saveProgress, bank } from './puzzleStore.js';

const TABS = [
  ['mine', 'Your mistakes'],
  ['rated', 'Rated'],
  ['rush', 'Rush'],
];
const btn = 'tap rounded-lg px-4 text-[15px] font-semibold transition duration-150';
const shuffle = (a) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };

export default function Puzzles({ api, me, go, tab }) {
  const [progress, setProgress] = useState(loadProgress);
  const update = (fn) => setProgress((p) => { const n = fn(p); saveProgress(n); return n; });
  const mode = TABS.some(([k]) => k === tab) ? tab : 'mine';
  const hasProfile = me?.profile?.chesscom || me?.profile?.lichess;

  return (
    <div className="mx-auto max-w-[1280px] px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-6 lg:px-8 lg:pt-8">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <h1 className="text-[32px] font-bold leading-[1.1] tracking-[-0.025em] text-ink lg:text-[40px]">Puzzles</h1>
        <p className="flex items-baseline gap-4 text-[15px] text-ink-3 lg:ml-auto">
          <span>Rating <strong className="num text-[20px] font-semibold text-ink">{progress.rating}</strong></span>
          {progress.rush?.best != null && <span>Rush best <strong className="num text-[20px] font-semibold text-ink">{progress.rush.best}</strong></span>}
        </p>
      </div>
      <div className="mt-5"><Segments label="Puzzle mode" items={TABS} value={mode} onChange={(k) => go(k === 'mine' ? '/puzzles' : `/puzzles/${k}`)} /></div>
      <div className="mt-5">
        {mode === 'mine' && <MineDeck key="mine" api={api} go={go} progress={progress} update={update} hasProfile={hasProfile} />}
        {mode === 'rated' && <RatedDeck key="rated" progress={progress} update={update} />}
        {mode === 'rush' && <Rush key="rush" progress={progress} update={update} />}
      </div>
    </div>
  );
}

// ---------- Board plus side panel, shared by every mode ----------

function Layout({ board, children }) {
  return (
    <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
      <div className="mx-auto w-full max-w-[min(100%,calc(100dvh-290px))] lg:mx-0 lg:w-[min(640px,calc(100dvh-290px))] lg:max-w-none lg:shrink-0">{board}</div>
      <div className="min-w-0 flex-1 rounded-xl border border-line bg-surface p-5">{children}</div>
    </div>
  );
}

// Plays one puzzle. puzzle: { key, startFen?, setup?, fen, color, solution[] (uci), own? }.
// For your own puzzles any move close enough to the best counts (checked with the engine).
// onResult({ firstTry }) fires once, when solved or given up. strict: one wrong move ends it.
function Solver({ puzzle, api, strict, onResult, panel }) {
  const [fen, setFen] = useState(puzzle.startFen || puzzle.fen);
  const [last, setLast] = useState(undefined);
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState('play'); // play | checking | wrong | solved | shown
  const [missed, setMissed] = useState(false);
  const [hint, setHint] = useState(false);
  const [sync, setSync] = useState(0);
  const [alt, setAlt] = useState(null); // an own-game answer that was not the engine's first choice
  const reported = useRef(false);
  const timers = useRef([]);
  const later = (fn, ms) => timers.current.push(setTimeout(fn, ms));
  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  // Lichess puzzles open on the position before the opponent's move, then play it.
  useEffect(() => {
    if (!puzzle.setup) return;
    later(() => { setFen(puzzle.fen); setLast([puzzle.setup.slice(0, 2), puzzle.setup.slice(2, 4)]); }, 450);
  }, []);

  const report = (firstTry) => { if (!reported.current) { reported.current = true; onResult?.({ firstTry }); } };
  const play = (f, uci) => { const c = new Chess(f); c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); return c.fen(); };

  async function onMove(from, to) {
    if (status !== 'play' && status !== 'wrong') return;
    const want = puzzle.solution[step];
    const c = new Chess(fen);
    const piece = c.get(from);
    let uci = from + to;
    if (piece?.type === 'p' && (to[1] === '8' || to[1] === '1')) uci += want?.slice(0, 4) === uci ? want[4] || 'q' : 'q';
    const after = play(fen, uci);
    const mate = new Chess(after).isCheckmate();

    let ok = uci === want || mate;
    if (!ok && puzzle.own) {
      setStatus('checking'); setFen(after); setLast([from, to]);
      const r = await api.eval(after).catch(() => null);
      ok = !!r && closeEnough(puzzle, r.eval);
      if (ok) setAlt(uci);
    } else if (!ok && !puzzle.own) ok = checkStep(puzzle, fen, step, uci) !== 'wrong';

    if (!ok) {
      setMissed(true);
      if (strict) { setFen(after); setLast([from, to]); setStatus('wrong'); report(false); return; }
      setStatus('wrong'); setSync((n) => n + 1); setFen(fen); setLast(last);
      return;
    }
    setFen(after); setLast([from, to]); setHint(false);
    const next = step + 1;
    if (mate || next >= puzzle.solution.length) { setStatus('solved'); report(!missed); return; }
    setStatus('play');
    later(() => {
      const reply = puzzle.solution[next];
      setFen(play(after, reply)); setLast([reply.slice(0, 2), reply.slice(2, 4)]); setStep(next + 1);
    }, 320);
  }

  function showSolution() {
    report(false); setStatus('shown'); setHint(false);
    let f = fen;
    puzzle.solution.slice(step).forEach((uci, i) => later(() => { f = play(f, uci); setFen(f); setLast([uci.slice(0, 2), uci.slice(2, 4)]); }, 250 + i * 650));
  }

  const want = puzzle.solution[step];
  const shapes = hint && want ? [{ orig: want.slice(0, 2), brush: 'coach' }] : [];
  const turnWord = puzzle.color === 'w' ? 'White' : 'Black';
  const board = (
    <Board fen={fen} orientation={puzzle.color === 'w' ? 'white' : 'black'} lastMove={last} shapes={shapes} sync={sync}
      onMove={status === 'play' || status === 'wrong' ? onMove : undefined} />
  );
  return (
    <Layout board={board}>
      {panel({
        status, missed, alt, turnWord,
        actions: (
          <div className="mt-5 flex flex-wrap gap-2">
            {(status === 'play' || status === 'wrong') && !strict && <>
              <button onClick={() => setHint(true)} className={`${btn} bg-surface-2 text-ink-2 ring-1 ring-line hover:text-ink`}>Hint</button>
              <button onClick={showSolution} className={`${btn} bg-surface-2 text-ink-2 ring-1 ring-line hover:text-ink`}>Show solution</button>
            </>}
          </div>
        ),
      })}
    </Layout>
  );
}

function StatusLine({ status, missed, turnWord, wrongText = 'Not that one. Try again.' }) {
  const map = {
    play: [`${turnWord} to move. Find the best move.`, 'text-ink-2'],
    checking: ['Checking that move with Stockfish…', 'text-ink-3'],
    wrong: [wrongText, 'text-loss'],
    solved: [missed ? 'Solved, on a second try.' : 'Solved.', 'text-win'],
    shown: ['Here is the solution.', 'text-ink'],
  };
  const [text, cls] = map[status];
  return <p className={`text-[22px] font-bold leading-tight tracking-[-0.015em] ${cls}`}>{text}</p>;
}

// ---------- Your mistakes: positions from your reviewed games, on a review schedule ----------

function MineDeck({ api, go, progress, update, hasProfile }) {
  const [all, setAll] = useState(null);
  const [error, setError] = useState('');
  const [i, setI] = useState(0);
  const [done, setDone] = useState(0);
  useEffect(() => { api.myPuzzles().then(setAll).catch((e) => setError(e.message)); }, []);
  const deck = useMemo(() => {
    if (!all) return null;
    const due = all.filter((p) => isDue(progress.cards[p.id]));
    // New ones first (newest game first), then ones due again.
    return [...due.filter((p) => !progress.cards[p.id]), ...due.filter((p) => progress.cards[p.id])];
  }, [all]);

  if (error) return <p className="text-loss">{error}</p>;
  if (!deck) return <div className="shimmer h-[420px] rounded-xl" />;
  const p = deck[i];
  if (!p) {
    const waiting = all.length - deck.length;
    return (
      <div className="rounded-xl border border-line bg-surface p-8 text-center">
        <p className="text-[24px] font-bold tracking-[-0.02em] text-ink">{all.length ? 'All caught up' : 'No puzzles from your games yet'}</p>
        <p className="mx-auto mt-2 max-w-[52ch] text-[16px] leading-relaxed text-ink-3">
          {all.length
            ? `You did ${done || 'every'} puzzle${done === 1 ? '' : 's'} due today. ${waiting} more come back on a schedule: a day after a miss, then 3, 7, 21 and 60 days as you keep getting them.`
            : 'Every mistake, blunder and miss in a game you review becomes a puzzle here: the position before you went wrong, and you find the move you missed.'}
          {' '}Review more games to grow this deck.
        </p>
        <div className="mt-5 flex justify-center gap-2">
          {hasProfile && <button onClick={() => go('/')} className={`${btn} bg-accent text-on-accent`}>Pick a game to review</button>}
          <button onClick={() => go('/puzzles/rated')} className={`${btn} bg-surface-2 text-ink-2 ring-1 ring-line`}>Rated puzzles</button>
        </div>
      </div>
    );
  }
  const puzzle = { key: p.id, fen: p.fen, color: p.color, solution: [p.answer], own: true, bestEval: p.bestEval, rating: p.rating };
  const card = progress.cards[p.id];
  return (
    <Solver key={p.id} puzzle={puzzle} api={api}
      onResult={({ firstTry }) => { update((s) => ({ ...s, cards: { ...s.cards, [p.id]: schedule(s.cards[p.id], firstTry) } })); setDone((n) => n + 1); }}
      panel={({ status, missed, alt, turnWord, actions }) => (
        <>
          <div className="mb-3 flex items-baseline gap-2 text-[14px] text-ink-3">
            <span className="shrink-0 font-semibold text-ink-2">Puzzle <span className="num">{i + 1}</span> of <span className="num">{deck.length}</span></span>
            <span className="truncate">from your game vs {p.opponent}, {ago(p.endTime)}</span>
            {card && <span className="ml-auto shrink-0">seen <span className="num">{card.seen}</span>×</span>}
          </div>
          <StatusLine status={status} missed={missed} turnWord={turnWord} wrongText="Not quite. That still lets it slip. Try again." />
          {(status === 'solved' || status === 'shown') && (
            <div className="rise mt-4 space-y-3 text-[16px] leading-relaxed text-ink-2">
              {alt && <p className="text-ink-3">Your move holds up too. Stockfish’s first choice was <strong className="text-win-2">{p.answerSan}</strong>.</p>}
              <div className="flex items-start gap-3 rounded-lg bg-surface-2 p-3 ring-1 ring-line">
                <Badge cls={p.cls} size={28} />
                <p>In the game you played <strong style={{ color: labelText(p.cls) }}>{p.played}</strong>, {p.cls === 'miss' ? 'missing your chance' : `a ${LABELS[p.cls]?.name.toLowerCase()}`}. {p.why || p.damage}</p>
              </div>
              <p><strong className="text-win-2">{p.answerSan}</strong> {p.fact ? `${p.fact}.` : 'was the move.'} <span className="num text-[13px] text-ink-3">{p.line?.slice(0, 6).join(' ')}</span></p>
            </div>
          )}
          {actions}
          {(status === 'solved' || status === 'shown') && (
            <div className="mt-2 flex flex-wrap gap-2">
              <button onClick={() => setI((n) => n + 1)} className={`${btn} bg-accent text-on-accent hover:brightness-110`}>Next puzzle</button>
              <button onClick={() => go(`/game/${p.gameId}`)} className={`${btn} bg-surface-2 text-ink-2 ring-1 ring-line hover:text-ink`}>Open the game</button>
            </div>
          )}
        </>
      )} />
  );
}

// ---------- Rated: Lichess puzzles near your puzzle rating ----------

async function pickPuzzle(rating, seen, theme) {
  const center = bandFor(rating + Math.round((Math.random() - 0.5) * 200));
  for (const band of [center, center - 100, center + 100, center - 200, center + 200]) {
    if (band < 400 || band > 1700) continue;
    const rows = (await bank(band)).filter((r) => !seen.has(r[0]) && (!theme || r[4].split(' ').includes(theme)));
    if (rows.length) return lichessPuzzle(rows[Math.floor(Math.random() * rows.length)]);
  }
  return null;
}

function RatedDeck({ progress, update }) {
  const [theme, setTheme] = useState('');
  const [puzzle, setPuzzle] = useState(null);
  const [none, setNone] = useState(false);
  const [delta, setDelta] = useState(null);
  const next = async (t = theme) => {
    setPuzzle(null); setDelta(null); setNone(false);
    const p = await pickPuzzle(loadProgress().rating, new Set(loadProgress().seen), t);
    p ? setPuzzle(p) : setNone(true);
  };
  useEffect(() => { next(); }, []);

  return (
    <>
      <div className="-mt-1 mb-4"><Segments label="Theme" size="sm" items={[['', 'Any theme'], ...THEMES]} value={theme} onChange={(k) => { setTheme(k); next(k); }} /></div>
      {none && <p className="text-ink-3">No unseen puzzles for that theme near your rating. Try another theme.</p>}
      {!puzzle && !none && <div className="shimmer h-[420px] rounded-xl" />}
      {puzzle && (
        <Solver key={puzzle.id} puzzle={puzzle}
          onResult={({ firstTry }) => update((s) => {
            const r = rate(s, puzzle.rating, firstTry);
            setDelta(r.rating - s.rating);
            return { ...s, ...r, seen: [...s.seen, puzzle.id] };
          })}
          panel={({ status, missed, turnWord, actions }) => (
            <>
              <div className="mb-3 flex items-baseline gap-2 text-[14px] text-ink-3">
                <span className="font-semibold text-ink-2">Rated <span className="num">{puzzle.rating}</span></span>
                {delta != null && <span className={`num font-semibold ${delta >= 0 ? 'text-win' : 'text-loss'}`}>{delta >= 0 ? '+' : ''}{delta}</span>}
                <a href={puzzle.url} target="_blank" rel="noreferrer" className="ml-auto text-ink-3 underline decoration-line-2 underline-offset-[3px] hover:text-ink-2">Open on Lichess</a>
              </div>
              <StatusLine status={status} missed={missed} turnWord={turnWord} wrongText="Not that one. The puzzle counts as missed, but you can keep trying." />
              {(status === 'solved' || status === 'shown') && (
                <p className="rise mt-3 text-[14px] text-ink-3">Themes: {puzzle.themes.map((t) => THEMES.find(([k]) => k === t)?.[1] || t.replace(/([A-Z])/g, ' $1').toLowerCase()).join(', ')}</p>
              )}
              {actions}
              {(status === 'solved' || status === 'shown') && (
                <button onClick={() => next()} className={`${btn} mt-2 bg-accent text-on-accent hover:brightness-110`}>Next puzzle</button>
              )}
            </>
          )} />
      )}
    </>
  );
}

// ---------- Rush: as many as you can in 3 minutes, three strikes, getting harder ----------

const RUSH_SECONDS = 180;
function Rush({ progress, update }) {
  const [phase, setPhase] = useState('ready'); // ready | on | over
  const [queue, setQueue] = useState([]);
  const [score, setScore] = useState(0);
  const [strikes, setStrikes] = useState(0);
  const [left, setLeft] = useState(RUSH_SECONDS);
  const [current, setCurrent] = useState(null);
  const ended = useRef(false);

  async function start() {
    const rows = [];
    for (let band = 400; band <= 1700; band += 100) rows.push(...shuffle(await bank(band)).slice(0, 4));
    setQueue(rows.map(lichessPuzzle)); setScore(0); setStrikes(0); setLeft(RUSH_SECONDS); ended.current = false;
    setCurrent(0); setPhase('on');
  }
  const finish = (finalScore) => {
    if (ended.current) return; ended.current = true;
    setPhase('over');
    update((s) => ({ ...s, rush: { best: Math.max(s.rush?.best ?? 0, finalScore), runs: (s.rush?.runs ?? 0) + 1 } }));
  };
  useEffect(() => {
    if (phase !== 'on') return;
    const t = setInterval(() => setLeft((s) => s - 1), 1000);
    return () => clearInterval(t);
  }, [phase]);
  useEffect(() => { if (phase === 'on' && left <= 0) finish(score); }, [left]);

  if (phase === 'ready' || phase === 'over') {
    return (
      <div className="rounded-xl border border-line bg-surface p-8 text-center">
        {phase === 'over'
          ? <><p className="text-[18px] font-semibold text-ink-2">{left <= 0 ? 'Time is up' : 'Three strikes'}</p>
              <p className="num mt-2 text-[64px] font-semibold leading-none text-ink">{score}</p>
              <p className="mt-2 text-[16px] text-ink-3">{score >= (progress.rush?.best ?? 0) && score > 0 ? 'A new best.' : `Your best is ${progress.rush?.best ?? 0}.`}</p></>
          : <><p className="text-[26px] font-bold tracking-[-0.02em] text-ink">Puzzle Rush</p>
              <p className="mx-auto mt-2 max-w-[46ch] text-[16px] leading-relaxed text-ink-3">Three minutes. Puzzles start easy and get harder. One wrong move is a strike; three strikes and the run ends.</p></>}
        <button onClick={start} className={`${btn} mt-6 bg-accent px-8 text-on-accent hover:brightness-110`}>{phase === 'over' ? 'Go again' : 'Start'}</button>
      </div>
    );
  }
  const puzzle = queue[current];
  if (!puzzle) { finish(score); return null; }
  const advance = () => setCurrent((n) => n + 1);
  return (
    <Solver key={`${puzzle.id}-${current}`} puzzle={puzzle} strict
      onResult={({ firstTry }) => {
        if (firstTry) { setScore((s) => s + 1); setTimeout(advance, 350); return; }
        const s2 = strikes + 1; setStrikes(s2);
        if (s2 >= 3) setTimeout(() => finish(score), 600); else setTimeout(advance, 700);
      }}
      panel={({ status, turnWord }) => (
        <>
          <div className="flex items-end justify-between">
            <div><p className="text-[14px] font-semibold text-ink-3">Score</p><p className="num text-[56px] font-semibold leading-none text-ink">{score}</p></div>
            <div className="text-right"><p className="text-[14px] font-semibold text-ink-3">Time left</p>
              <p className={`num text-[34px] font-semibold ${left <= 20 ? 'text-loss' : 'text-ink'}`}>{Math.floor(Math.max(left, 0) / 60)}:{String(Math.max(left, 0) % 60).padStart(2, '0')}</p></div>
          </div>
          <div className="mt-4 flex gap-2">{[0, 1, 2].map((k) => <span key={k} className={`h-2 flex-1 rounded-sm ${k < strikes ? 'bg-loss' : 'bg-surface-3'}`} />)}</div>
          <p className={`mt-5 text-[22px] font-bold tracking-[-0.015em] ${status === 'wrong' ? 'text-loss' : status === 'solved' ? 'text-win' : 'text-ink-2'}`}>
            {status === 'wrong' ? 'Strike.' : status === 'solved' ? 'Yes.' : `${turnWord} to move.`}
          </p>
          <p className="mt-1 text-[14px] text-ink-3">Puzzle rated <span className="num">{puzzle.rating}</span></p>
          <button onClick={() => finish(score)} className="tap mt-4 text-[14px] text-ink-3 underline decoration-line-2 underline-offset-[3px] hover:text-ink-2">End run</button>
        </>
      )} />
  );
}
