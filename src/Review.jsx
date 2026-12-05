import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import Board from './Board.jsx';
import EvalBar from './EvalBar.jsx';
import EvalGraph from './EvalGraph.jsx';
import MoveList from './MoveList.jsx';
import Badge from './Badge.jsx';
import CoachText, { lineLabel } from './CoachText.jsx';
import { LABELS, ORDER, article, boardBadge, labelText } from './labels.js';
import { evalText, moveLabel, clockText, endText, resultTone } from './format.js';
import { APP_NAME } from '../core/brand.mjs';

const QUIET = new Set(['best', 'book', 'forced', 'brilliant', 'great']);

function playSans(fen, sans) {
  const c = new Chess(fen);
  const out = [];
  for (const s of sans) {
    try { const m = c.move(s); out.push({ san: m.san, uci: m.lan, fen: c.fen() }); } catch { break; }
  }
  return out;
}

export default function Review({ id, go, api, me: who }) {
  const hasCoach = !!who.coach;
  const [analysis, setAnalysis] = useState(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);
  const [coach, setCoach] = useState(null);
  const [coachStatus, setCoachStatus] = useState(null);
  const [coachError, setCoachError] = useState(null);
  const [ply, setPly] = useState(0);
  const [line, setLine] = useState(null);
  const [liveEval, setLiveEval] = useState(null);
  const [orientation, setOrientation] = useState('white');
  const [tab, setTab] = useState(hasCoach ? 'coach' : 'moves');
  const [pending, setPending] = useState(null);
  const evalCache = useRef(new Map());

  // Engine pass, then Claude's notes.
  useEffect(() => {
    let live = true;
    setAnalysis(null); setCoach(null); setError(null); setLine(null); setPly(0);
    api.analysis(id, (p) => live && setProgress(p))
      .then((a) => { if (live) { setAnalysis(a); setOrientation(a.game.color); } })
      .catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, [id]);

  useEffect(() => {
    if (!analysis || !hasCoach) return;
    let live = true;
    setCoachStatus('Claude is reading the game');
    api.coach(id, (e) => { if (live && e.type === 'status') setCoachStatus(e.text); })
      .then((c) => { if (live) { setCoach(c); setCoachStatus(null); } })
      .catch((e) => live && (setCoachError(e.message), setCoachStatus(null)));
    return () => { live = false; };
  }, [analysis?.id]);

  const moves = analysis?.moves || [];
  const me = analysis?.game.color === 'black' ? 'b' : 'w';
  const fenAt = useCallback((p) => (p === 0 ? analysis.startFen : moves[p - 1].fenAfter), [analysis]);
  const fen = !analysis ? null : line ? (line.idx === 0 ? line.fen0 : line.moves[line.idx - 1].fen) : fenAt(ply);
  const current = ply > 0 ? moves[ply - 1] : null;

  // Live engine while exploring a line.
  useEffect(() => {
    if (!line || !fen) { setLiveEval(null); return; }
    const hit = evalCache.current.get(fen);
    if (hit) { setLiveEval(hit); return; }
    let live = true;
    const t = setTimeout(() => {
      api.eval(fen)
        .then((r) => { evalCache.current.set(fen, { fen, ...r }); if (live) setLiveEval({ fen, ...r }); })
        .catch(() => {});
    }, 120);
    return () => { live = false; clearTimeout(t); };
  }, [fen, !!line]);

  // Lines play themselves out, one move at a time, until the end or until the player takes over.
  useEffect(() => {
    if (!line?.autoplay || line.idx >= line.moves.length) return;
    const t = setTimeout(() => setLine((l) => l && { ...l, idx: l.idx + 1 }), line.idx === 0 ? 450 : 950);
    return () => clearTimeout(t);
  }, [line]);

  const jump = useCallback((p) => { setLine(null); setPly(Math.max(0, Math.min(moves.length, p))); }, [moves.length]);

  const step = useCallback((d) => {
    if (line) {
      setLine((l) => {
        const idx = Math.max(0, Math.min(l.moves.length, l.idx + d));
        return { ...l, idx, autoplay: false };
      });
    } else jump(ply + d);
  }, [line, ply, jump]);

  useEffect(() => {
    const onKey = (e) => {
      if (/input|textarea/i.test(e.target.tagName)) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
      else if (e.key === 'Home' || e.key === 'ArrowUp') { e.preventDefault(); line ? setLine((l) => ({ ...l, idx: 0, autoplay: false })) : jump(0); }
      else if (e.key === 'End' || e.key === 'ArrowDown') { e.preventDefault(); line ? setLine((l) => ({ ...l, idx: l.moves.length, autoplay: false })) : jump(moves.length); }
      else if (e.key === 'Escape') setLine(null);
      else if (e.key === 'f') setOrientation((o) => (o === 'white' ? 'black' : 'white'));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step, jump, line, moves.length]);

  const onMove = (from, to) => {
    const c = new Chess(fen);
    let m;
    try { m = c.move({ from, to, promotion: 'q' }); } catch { return; }
    const mv = { san: m.san, uci: m.lan, fen: c.fen() };
    if (line) {
      const kept = line.moves.slice(0, line.idx);
      setLine({ ...line, moves: [...kept, mv], idx: kept.length + 1, autoplay: false, source: 'explore', tag: null, shapes: null });
    } else if (moves[ply]?.uci === m.lan) {
      setPly(ply + 1);
    } else {
      setLine({ fen0: fenAt(ply), at: ply, moves: [mv], idx: 1, source: 'explore' });
    }
  };

  const showTag = (tag, fallbackPly) => {
    const at = tag.at ?? fallbackPly;
    if (at != null) setPly(at);
    setLine({ fen0: tag.fen, at, moves: tag.moves || [], idx: 0, source: 'coach', tag, shapes: tag.shapes, autoplay: tag.kind === 'line' });
  };
  const showBest = (m) => {
    setPly(m.ply - 1);
    setLine({ fen0: m.fenBefore, at: m.ply - 1, moves: playSans(m.fenBefore, m.best.line), idx: 0, source: 'engine', autoplay: true });
  };

  // Board decorations.
  const shapes = useMemo(() => {
    if (!analysis) return [];
    const s = [];
    if (!line) {
      if (current) {
        s.push({ orig: current.uci.slice(2, 4), customSvg: { html: boardBadge(current.cls), center: 'orig' } });
        if (!QUIET.has(current.cls) && current.best.uci && current.best.uci !== current.uci) {
          s.push({ orig: current.best.uci.slice(0, 2), dest: current.best.uci.slice(2, 4), brush: 'best' });
        }
      }
    } else {
      if (line.shapes && line.idx === 0) line.shapes.forEach((x) => s.push({ ...x, brush: 'coach' }));
      const next = line.moves[line.idx];
      if (next) s.push({ orig: next.uci.slice(0, 2), dest: next.uci.slice(2, 4), brush: line.source === 'engine' ? 'best' : 'coach' });
      if (line.source === 'explore' && liveEval?.fen === fen && liveEval.best) {
        s.push({ orig: liveEval.best.slice(0, 2), dest: liveEval.best.slice(2, 4), brush: 'engine' });
      }
    }
    return s;
  }, [analysis, line, current, liveEval, fen]);

  const lastMove = !analysis ? undefined
    : line ? (line.idx > 0 ? [line.moves[line.idx - 1].uci.slice(0, 2), line.moves[line.idx - 1].uci.slice(2, 4)]
      : line.at > 0 ? [moves[line.at - 1].uci.slice(0, 2), moves[line.at - 1].uci.slice(2, 4)] : undefined)
    : current ? [current.uci.slice(0, 2), current.uci.slice(2, 4)] : undefined;

  const barScore = !analysis ? null
    : line ? (liveEval?.fen === fen ? liveEval.eval : null) || (line.idx === line.moves.length ? line.tag?.eval : null) || (current?.evalAfter ?? analysis.startEval)
    : current ? current.evalAfter : analysis.startEval;

  // Chat.
  const ask = async (question) => {
    if (!hasCoach || !question.trim() || pending) return;
    const variation = line && line.source === 'explore' ? line.moves.slice(0, line.idx).map((m) => m.san) : [];
    const askPly = line ? line.at : ply;
    setTab('coach');
    setPending({ question, ply: askPly, text: '', status: 'Claude is thinking', logged: [] });
    try {
      await api.ask(id, { question, ply: askPly, variation }, (e) => {
          if (e.type === 'delta') setPending((p) => p && { ...p, text: p.text + e.text, status: null });
          if (e.type === 'reset') setPending((p) => p && { ...p, text: '' });
          if (e.type === 'status') setPending((p) => p && { ...p, status: e.text });
          if (e.type === 'logged') setPending((p) => p && { ...p, logged: [...p.logged, e] });
          if (e.type === 'answer') {
            setCoach((c) => ({ ...c, chat: [...(c?.chat || []), { role: 'user', text: question, ply: askPly, variation }, e.message] }));
            setPending(null);
          }
          if (e.type === 'error') setPending((p) => p && { ...p, error: e.error, status: null });
      });
    } catch (e) { setPending((p) => p && { ...p, error: e.message, status: null }); }
  };

  if (error) return <Centered><p className="text-loss">{error}</p><button className="mt-4 text-accent underline" onClick={() => go('/')}>Back to games</button></Centered>;
  if (!analysis) return <Loading progress={progress} browser={who.mode === 'browser'} />;

  const g = analysis.game;
  const top = orientation === 'white' ? 'b' : 'w';
  const clockAt = (color) => {
    const upto = line ? line.at : ply;
    for (let i = upto - 1; i >= 0; i--) if (moves[i].color === color) return moves[i].clock;
    const base = parseInt(String(g.timeControl || '').split('+')[0], 10);   // before the first move: the starting time
    return Number.isFinite(base) && !String(g.timeControl).includes('/') ? base : null;
  };
  const player = (color) => {
    const mine = color === me;
    return { name: mine ? g.myName || 'You' : g.opponent, rating: mine ? g.myRating : g.oppRating, color, clock: clockAt(color), mine,
      accuracy: analysis.accuracy[color] };
  };

  return (
    <div className="mx-auto flex max-w-[1500px] flex-col gap-5 px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 lg:h-full lg:flex-row lg:px-6 lg:pb-5">
      {/* Board column */}
      <section className="flex min-w-0 flex-col gap-2.5 lg:h-full lg:w-[min(calc(100dvh-340px),calc(100vw-560px))] lg:shrink-0">
        <PlayerStrip p={player(top)} />
        <div className="lg:hidden"><EvalBar score={barScore} orientation={orientation} horizontal /></div>
        <div className="flex gap-2.5">
          <div className="hidden lg:block"><EvalBar score={barScore} orientation={orientation} /></div>
          <div className="min-w-0 flex-1">
            <Board fen={fen} orientation={orientation} lastMove={lastMove} shapes={shapes} onMove={onMove} />
          </div>
        </div>
        <PlayerStrip p={player(top === 'w' ? 'b' : 'w')} />
        {line && <LineBanner line={line} live={liveEval?.fen === fen ? liveEval : null} onIdx={(idx) => setLine({ ...line, idx, autoplay: false })} onClose={() => setLine(null)} />}
        <Controls onStep={step} onStart={() => (line ? setLine({ ...line, idx: 0, autoplay: false }) : jump(0))}
          onEnd={() => (line ? setLine({ ...line, idx: line.moves.length, autoplay: false }) : jump(moves.length))}
          onFlip={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))} />
        <EvalGraph moves={moves} startEval={analysis.startEval} ply={line ? line.at : ply} onJump={jump} myColor={me} moments={coach?.notes?.moments} />
      </section>

      {/* Review panel */}
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-line bg-surface lg:h-full">
        <div className="scroll-thin max-h-none shrink-0 overflow-y-auto border-b border-line p-4 lg:max-h-[48%] lg:p-5">
          {current && !line
            ? <MoveCard m={current} me={me} prev={ply > 1 ? moves[ply - 2].evalAfter : analysis.startEval} opponent={g.opponent}
                why={coach?.notes?.whys?.[current.ply]} coachBusy={!!coachStatus} onShowBest={() => showBest(current)} />
            : line
              ? <LineCard line={line} live={liveEval?.fen === fen ? liveEval : null} onAsk={!hasCoach ? null : () => ask(line.source === 'explore' ? 'What do you think of the moves I just tried?' : 'Explain this line.')} />
              : <Overview analysis={analysis} hasCoach={hasCoach} engine={analysis.engine || who.engine} coach={coach} coachStatus={coachStatus} coachError={coachError} me={me}
                  onMoment={(m) => jump(Number(m.ply))} onTag={(t, p) => showTag(t, p)} onStart={() => jump(1)} />}
        </div>
        <div className="flex shrink-0 items-center gap-1 border-b border-line px-3">
          {(hasCoach ? ['coach', 'moves'] : ['moves']).map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className={`tap relative px-3 py-2.5 text-[14px] font-semibold transition-colors duration-150 ${tab === t ? 'text-ink' : 'text-ink-3 hover:text-ink-2'}`}>
              {t === 'coach' ? 'Ask the coach' : 'Moves'}
              {tab === t && <span className="absolute inset-x-3 -bottom-px h-0.5 rounded bg-accent" />}
            </button>
          ))}
          {ply === 0 && !line ? null : (
            <button onClick={() => { setLine(null); setPly(0); }} className="tap ml-auto px-2 text-[13px] font-semibold text-ink-3 hover:text-ink-2">Game summary</button>
          )}
        </div>
        <div className="flex min-h-[340px] flex-1 flex-col overflow-hidden">
          {tab === 'moves'
            ? <div className="flex-1 overflow-hidden p-2"><div className="h-full overflow-hidden"><MoveList moves={moves} ply={line ? line.at : ply} onJump={jump} myColor={me} /></div></div>
            : <Chat coach={coach} pending={pending} onAsk={ask} onTag={showTag} activeTag={line?.tag}
                current={current} line={line} coachReady={!!coach} />}
        </div>
      </section>
    </div>
  );
}

function Centered({ children }) {
  return <div className="flex min-h-[70dvh] flex-col items-center justify-center p-6 text-center">{children}</div>;
}

function Loading({ progress, browser }) {
  const pct = progress ? Math.round((progress.done / progress.total) * 100) : 0;
  return (
    <Centered>
      <div className="relative mb-8 grid h-40 w-40 grid-cols-4 overflow-hidden rounded-lg opacity-80 shadow-2xl">
        {Array.from({ length: 16 }).map((_, i) => (
          <div key={i} className={(Math.floor(i / 4) + i) % 2 ? 'bg-[#8a6a4f]' : 'bg-[#ddcdb2]'}
            style={{ animation: `rise .6s ${i * 0.05}s ease-out both` }} />
        ))}
        <div className="shimmer absolute inset-0 opacity-60 mix-blend-overlay" />
      </div>
      <h2 className="text-[24px] font-bold tracking-[-0.02em] text-ink">Stockfish is reviewing every move</h2>
      <p className="mt-2 text-[15px] text-ink-3">{progress ? <><span className="num text-ink-2">{progress.done}</span> of <span className="num">{progress.total}</span> positions</> : 'Fetching the game'}</p>
      <div className="mt-5 h-1 w-64 overflow-hidden rounded-full bg-surface-3">
        <div className="h-full rounded-full bg-accent transition-all duration-300" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-4 max-w-[36ch] text-[14px] leading-relaxed text-ink-3">{browser ? 'Running in your browser, so keep this tab open. Once it is done, the review is saved on this device and opens instantly.' : 'About a second per move, once. After that the review opens instantly.'}</p>
    </Centered>
  );
}

function PlayerStrip({ p }) {
  return (
    <div className="flex items-center gap-3 px-0.5">
      <span className={`h-6 w-6 shrink-0 rounded-[5px] shadow-inner ${p.color === 'w' ? 'bg-piece-white' : 'bg-piece-black ring-1 ring-line-2'}`} />
      <span className="truncate text-[15px] font-semibold text-ink">{p.name}</span>
      <span className="num text-[13px] text-ink-3">{p.rating}</span>
      {p.accuracy != null && <span className="hidden text-[13px] text-ink-3 sm:inline"><span className="num text-ink-2">{p.accuracy}</span> accuracy</span>}
      <span className="num ml-auto min-w-[64px] rounded-md bg-surface-2 px-2.5 py-1 text-right text-[14px] text-ink-2 ring-1 ring-line">{clockText(p.clock) || 'No clock'}</span>
    </div>
  );
}

export function Controls({ onStep, onStart, onEnd, onFlip }) {
  const btn = 'tap flex flex-1 items-center justify-center rounded-lg bg-surface-2 py-2 text-ink-2 ring-1 ring-line transition duration-150 hover:bg-surface-3 hover:text-ink';
  const icon = (d) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
  return (
    <div className="flex gap-1.5">
      <button className={btn} onClick={onStart} aria-label="Start">{icon('M18 6l-6 6 6 6M7 6v12')}</button>
      <button className={`${btn} flex-[2]`} onClick={() => onStep(-1)} aria-label="Previous move">{icon('M15 6l-6 6 6 6')}</button>
      <button className={`${btn} flex-[2]`} onClick={() => onStep(1)} aria-label="Next move">{icon('M9 6l6 6-6 6')}</button>
      <button className={btn} onClick={onEnd} aria-label="End">{icon('M6 6l6 6-6 6M17 6v12')}</button>
      <button className={btn} onClick={onFlip} aria-label="Flip board">{icon('M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3')}</button>
    </div>
  );
}

const SOURCE = { coach: 'Coach line', engine: 'Engine line', explore: 'Your moves' };

function LineBanner({ line, live, onIdx, onClose }) {
  const [, turn, , , , full] = line.fen0.split(' ');
  let n = Number(full) || 1, white = turn === 'w';
  return (
    <div className="rise flex items-center gap-2 rounded-xl border border-accent/35 bg-accent/[0.07] px-3 py-2">
      <span className="shrink-0 text-[13px] font-semibold text-accent-2">{SOURCE[line.source]}</span>
      <div className="scroll-thin flex min-w-0 flex-1 gap-0.5 overflow-x-auto">
        <button onClick={() => onIdx(0)} className={`shrink-0 rounded px-1.5 py-0.5 text-[13px] ${line.idx === 0 ? 'bg-accent text-on-accent' : 'text-ink-3 hover:text-ink'}`}>Start</button>
        {line.moves.map((m, i) => {
          const label = white ? `${n}. ${m.san}` : i === 0 ? `${n}... ${m.san}` : m.san;
          if (!white) n++;
          white = !white;
          return (
            <button key={i} onClick={() => onIdx(i + 1)}
              className={`num shrink-0 rounded px-1.5 py-0.5 text-[13px] font-medium ${line.idx === i + 1 ? 'bg-accent text-on-accent' : 'text-ink-2 hover:bg-white/10'}`}>{label}</button>
          );
        })}
      </div>
      {live && <span className="num shrink-0 rounded bg-surface-2 px-1.5 py-0.5 text-[13px] font-semibold text-ink-2">{live.text}</span>}
      <button onClick={onClose} className="tap -my-1 shrink-0 rounded-lg px-2 text-[13px] font-semibold text-accent-2 hover:bg-accent/15" aria-label="Back to the game">Back to game</button>
    </div>
  );
}

function fallbackWhy(m, mine) {
  const out = [];
  if (m.damage) out.push(`This ${mine ? m.damage : m.damage.replace('your', 'their')}.`);
  if (m.best.fact && m.best.san !== m.san) out.push(`${m.best.san} ${m.best.fact}.`);
  if (!out.length && QUIET.has(m.cls)) out.push(m.cls === 'book' ? 'A known opening move.' : m.cls === 'forced' ? 'The only legal move.' : "Stockfish's top choice.");
  return out.join(' ');
}

function MoveCard({ m, me, prev, opponent, why, coachBusy, onShowBest }) {
  const mine = m.color === me;
  const l = LABELS[m.cls];
  const headline = m.cls === 'best' ? 'is the best move' : m.cls === 'book' ? 'is book' : m.cls === 'forced' ? 'was forced'
    : `is ${article(m.cls)} ${l.name.toLowerCase()}`;
  const text = why || fallbackWhy(m, mine);
  return (
    <div key={m.ply} className="rise">
      <div className="mb-3 flex items-baseline gap-2 text-[14px] text-ink-3">
        <span className="font-semibold text-ink-2">{mine ? 'Your move' : opponent}</span>
        <span className="num">{moveLabel(m.ply, m.san)}</span>
        {m.clock != null && <span className="ml-auto"><span className="num">{clockText(m.clock)}</span> left</span>}
      </div>
      <div className="flex items-start gap-3.5">
        <Badge cls={m.cls} size={44} className="mt-0.5 drop-shadow-[0_6px_14px_rgba(0,0,0,.5)]" />
        <div className="min-w-0">
          <h2 className="text-[24px] font-bold leading-[1.15] tracking-[-0.02em] text-ink">
            <span style={{ color: labelText(m.cls) }} className="num font-semibold">{m.san}</span> {headline}
          </h2>
          <p className="mt-1 text-[14px] text-ink-3">
            Eval <span className="num text-ink-2">{evalText(prev)}</span> to <span className="num text-ink-2">{evalText(m.evalAfter)}</span>
          </p>
        </div>
      </div>
      <div className="mt-3.5 min-h-[44px] max-w-[62ch] text-[16px] leading-relaxed text-ink-2">
        {text ? <p>{text}</p> : coachBusy ? <div className="shimmer h-4 w-4/5 rounded" /> : null}
        {!why && coachBusy && text && <p className="mt-1 text-[13px] text-ink-3">Claude is still writing the full explanation.</p>}
      </div>
      {!QUIET.has(m.cls) && m.best.san && m.best.uci !== m.uci && (
        <div className="mt-3.5 flex items-center gap-3 rounded-xl bg-win/[0.08] p-3 ring-1 ring-win/25">
          <Badge cls="best" size={26} />
          <div className="min-w-0 flex-1">
            <div className="text-[15px] text-ink">Best was <strong className="font-semibold text-win-2">{m.best.san}</strong>
              <span className="num ml-2 text-[13px] text-ink-3">{evalText(m.best.eval)}</span></div>
            <div className="num truncate text-[13px] text-ink-3">{m.best.line.slice(0, 6).join(' ')}</div>
          </div>
          <button onClick={onShowBest} className="tap shrink-0 rounded-lg bg-win px-3.5 text-[14px] font-semibold text-on-win transition duration-150 hover:brightness-110">Show line</button>
        </div>
      )}
    </div>
  );
}

function LineCard({ line, live, onAsk }) {
  const arrowsOnly = !line.moves.length;
  const title = arrowsOnly ? 'What the coach means' : line.source === 'explore' ? 'Exploring your own moves' : line.source === 'engine' ? "Stockfish's line" : 'The coach’s line';
  return (
    <div className="rise">
      <h2 className="text-[24px] font-bold leading-tight tracking-[-0.02em] text-ink">{title}</h2>
      <p className="mt-2 text-[15px] leading-relaxed text-ink-3">
        {arrowsOnly ? 'The arrows and circles on the board show the idea. Drag a piece to try a move from here.' : line.source === 'explore'
          ? 'Move pieces on the board to try ideas. The blue arrow is Stockfish’s reply, and the eval updates as you go.'
          : 'Step through with the arrow keys or tap the moves. Drag a piece any time to branch off and try your own idea.'}
      </p>
      {live && <p className="mt-3 text-[15px] text-ink-2">Stockfish here: <strong className="num">{live.text}</strong>{live.line?.length ? <span className="text-ink-3">, best <span className="num">{live.line.slice(0, 4).join(' ')}</span></span> : null}</p>}
      {onAsk && <button onClick={onAsk} className="tap mt-3 rounded-lg border border-line-2 px-3.5 text-[14px] font-semibold text-ink-2 transition duration-150 hover:border-ink-3 hover:text-ink">
        {line.source === 'explore' ? 'Ask the coach about these moves' : 'Ask the coach to explain'}
      </button>}
    </div>
  );
}

function Overview({ analysis, hasCoach, engine, coach, coachStatus, coachError, me, onMoment, onTag, onStart }) {
  const g = analysis.game;
  const opp = me === 'w' ? 'b' : 'w';
  const notes = coach?.notes;
  return (
    <div className="rise space-y-4">
      <div>
        <h2 className="text-[24px] font-bold leading-tight tracking-[-0.02em] text-ink">vs {g.opponent}</h2>
        <p className="mt-1 text-[15px] text-ink-3"><span className={`font-semibold ${resultTone(g.result)}`}>{endText(g.result, g.how)}</span>, {g.timeClass}</p>
        <p className="text-[14px] text-ink-3">{analysis.opening ? <>{analysis.opening.name} <span className="num">{analysis.opening.eco}</span></> : g.opening}</p>
      </div>

      <div className="grid max-w-[480px] grid-cols-[1fr_auto_auto] items-center gap-x-6 gap-y-1 border-y border-line py-3">
        <span />
        <span className="text-right text-[13px] font-semibold text-ink-2">You</span>
        <span className="text-right text-[13px] font-semibold text-ink-3">Them</span>
        <span className="text-[14px] font-semibold text-ink-2">Accuracy</span>
        <span className="num text-right text-[22px] font-semibold text-ink">{analysis.accuracy[me]}</span>
        <span className="num text-right text-[22px] text-ink-3">{analysis.accuracy[opp]}</span>
        {ORDER.map((cls) => (
          <div key={cls} className="contents">
            <span className="flex items-center gap-2 py-0.5 text-[14px] text-ink-2"><Badge cls={cls} size={18} />{LABELS[cls].name}</span>
            <span className="num text-right text-[15px] font-semibold" style={{ color: analysis.counts[me]?.[cls] ? labelText(cls) : 'var(--color-ink-3)' }}>{analysis.counts[me]?.[cls] || 0}</span>
            <span className="num text-right text-[15px] text-ink-3">{analysis.counts[opp]?.[cls] || 0}</span>
          </div>
        ))}
      </div>

      {!hasCoach ? (
        <p className="text-[14px] leading-relaxed text-ink-3">Reviewed by {engine} at depth {analysis.depth}. Each move card says what the move cost and what Stockfish preferred. Run {APP_NAME} on your own computer to add an AI coach that explains every move and answers questions.</p>
      ) : <div>
        <h3 className="mb-1.5 text-[16px] font-semibold text-ink">Coach’s notes</h3>
        {notes ? (
          <div className="space-y-3">
            <p className="max-w-[62ch] text-[16px] leading-relaxed text-ink-2">{notes.summary}</p>
            {notes.lesson && <p className="max-w-[62ch] text-[16px] leading-relaxed text-ink"><span className="font-semibold">The lesson: </span>{notes.lesson}</p>}
          </div>
        ) : coachError ? <p className="text-[13px] text-loss">The coach could not read this game: {coachError}</p>
          : <div className="space-y-2"><div className="shimmer h-3.5 w-full rounded" /><div className="shimmer h-3.5 w-11/12 rounded" /><div className="shimmer h-3.5 w-3/4 rounded" />
              <p className="text-[14px] text-ink-3">{coachStatus || 'Waiting'}… about a minute, once per game.</p></div>}
      </div>}

      {notes?.moments?.length > 0 && (
        <div>
          <h3 className="mb-1.5 text-[16px] font-semibold text-ink">Turning points</h3>
          <div className="divide-y divide-line border-y border-line">
            {notes.moments.map((m, i) => {
              const mv = analysis.moves[Number(m.ply) - 1];
              return (
                <div key={i} className="max-w-[62ch] py-3">
                  <button onClick={() => onMoment(m)} className="flex w-full items-center gap-2 text-left">
                    {mv && <Badge cls={mv.cls} size={20} />}
                    <span className="num text-[13px] text-ink-3">{mv && moveLabel(mv.ply, mv.san)}</span>
                    <span className="text-[15px] font-semibold text-ink">{m.title}</span>
                  </button>
                  <div className="mt-1.5"><CoachText text={m.text} tags={m.tags} onTag={(t) => onTag(t, Number(m.ply))} /></div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      <button onClick={onStart} className="tap w-full rounded-lg bg-accent text-[16px] font-semibold text-on-accent transition duration-150 hover:brightness-110">Step through the game</button>
    </div>
  );
}

function Chat({ coach, pending, onAsk, onTag, activeTag, current, line, coachReady }) {
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);
  const box = useRef(null);
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' }); }, [coach?.chat?.length, pending?.text, pending?.status]);
  const suggestions = useMemo(() => {
    const s = [];
    if (line?.source === 'explore') s.push('Is this move any good?', 'What is the idea for both sides here?');
    else if (current) {
      if (!QUIET.has(current.cls)) s.push(`Why is ${current.san} ${article(current.cls)} ${LABELS[current.cls].name.toLowerCase()}?`, `Why is ${current.best.san} better?`);
      s.push('What was the threat here?', "What's the plan in this position?");
    } else s.push('What decided this game?', 'What should I practise from this game?');
    s.push('Log that as a lesson');
    return s.slice(0, 4);
  }, [current?.ply, line?.source]);
  const submit = (q) => { onAsk(q); setText(''); };
  const desk = coach?.desk || null;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={box} className="scroll-thin min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {!coach?.chat?.length && !pending && (
          <div className="py-6 text-center">
            <p className="text-[18px] font-semibold text-ink-2">Ask about any position</p>
            <p className="mx-auto mt-1 max-w-[34ch] text-[15px] text-ink-3">The coach sees the move you are on and any moves you try on the board. Say “log that” to save something to your notebook.</p>
          </div>
        )}
        {coach?.chat?.map((msg, i) => msg.role === 'user'
          ? <UserBubble key={i} text={msg.text} />
          : <CoachBubble key={i} msg={msg} activeTag={activeTag} onTag={(t) => onTag(t, coach.chat[i - 1]?.ply)} />)}
        {pending && (
          <>
            <UserBubble text={pending.question} />
            <div className="rise">
              {pending.logged.map((l, i) => <Logged key={i} l={l} />)}
              {pending.text && <CoachText text={pending.text} streaming />}
              {pending.status && <p className="mt-1 flex items-center gap-2 text-[14px] text-ink-3"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />{pending.status}</p>}
              {pending.error && <p className="text-[13px] text-loss">{pending.error}</p>}
            </div>
          </>
        )}
      </div>
      <div className="shrink-0 border-t border-line p-3">
        <div className="scroll-thin mb-2 flex gap-1.5 overflow-x-auto pb-0.5">
          {suggestions.map((s) => (
            <button key={s} disabled={!!pending || !coachReady} onClick={() => submit(s)}
              className="tap shrink-0 rounded-lg border border-line-2 px-3 text-[14px] text-ink-2 transition duration-150 hover:border-ink-3 hover:text-ink disabled:opacity-40">{s}</button>
          ))}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); submit(text); }} className="flex items-end gap-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} disabled={!coachReady}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(text); } }}
            placeholder={coachReady ? (pending ? 'Claude is answering…' : 'Ask about this position, or say “log that”') : 'The coach is reading the game…'}
            className="tap max-h-32 min-h-[44px] flex-1 resize-none rounded-lg border border-line-2 bg-surface-2 px-3.5 py-2.5 text-[16px] text-ink placeholder:text-ink-3 focus:border-accent/70 focus:outline-none" />
          <button type="submit" disabled={!text.trim() || !!pending || !coachReady} aria-label="Send"
            className="tap flex h-[44px] w-[44px] items-center justify-center rounded-lg bg-accent text-on-accent transition hover:brightness-110 disabled:opacity-35">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </button>
        </form>
        {desk && (
          <button onClick={() => { navigator.clipboard?.writeText(desk); setCopied(true); setTimeout(() => setCopied(false), 1600); }}
            className="mt-2 flex w-full items-center gap-2 text-left text-[13px] text-ink-3 hover:text-ink-2" title={desk}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 17l6-5-6-5M12 19h8" /></svg>
            {copied ? 'Copied. Paste it in a terminal on the Mac.' : 'Continue this conversation in a terminal (copies the command)'}
          </button>
        )}
      </div>
    </div>
  );
}

export function UserBubble({ text }) {
  return <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-surface-3 px-3.5 py-2 text-[15px] text-ink ring-1 ring-line-2">{text}</div>;
}
export function Logged({ l }) {
  return (
    <div className="mb-2 flex items-center gap-2 rounded-lg bg-surface-2 px-2.5 py-1.5 text-[14px] text-ink-2 ring-1 ring-line">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 4h12l4 4v12H4zM8 4v5h7" /></svg>
      <span className="font-semibold capitalize text-ink">{l.kind}</span><span className="truncate text-ink-3">logged to your notebook</span>
    </div>
  );
}
function CoachBubble({ msg, activeTag, onTag }) {
  return (
    <div className="rise">
      {(msg.logged || []).map((l, i) => <Logged key={i} l={l} />)}
      <CoachText text={msg.text} tags={msg.tags} activeTag={activeTag} onTag={onTag} />
    </div>
  );
}
