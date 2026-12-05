import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import Board from './Board.jsx';
import EvalBar from './EvalBar.jsx';
import EvalGraph from './EvalGraph.jsx';
import MoveList from './MoveList.jsx';
import Badge from './Badge.jsx';
import CoachText, { lineLabel } from './CoachText.jsx';
import { LABELS, ORDER, article, boardBadge } from './labels.js';
import { evalText, moveLabel, clockText } from './format.js';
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

  if (error) return <Centered><p className="text-[#e0646a]">{error}</p><button className="mt-4 text-[#c9a66b] underline" onClick={() => go('/')}>Back to games</button></Centered>;
  if (!analysis) return <Loading progress={progress} browser={who.mode === 'browser'} />;

  const g = analysis.game;
  const top = orientation === 'white' ? 'b' : 'w';
  const clockAt = (color) => {
    const upto = line ? line.at : ply;
    for (let i = upto - 1; i >= 0; i--) if (moves[i].color === color) return moves[i].clock;
    return null;
  };
  const player = (color) => {
    const mine = color === me;
    return { name: mine ? g.myName || 'You' : g.opponent, rating: mine ? g.myRating : g.oppRating, color, clock: clockAt(color), mine,
      accuracy: analysis.accuracy[color] };
  };

  return (
    <div className="mx-auto flex max-w-[1500px] flex-col gap-5 px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 lg:h-[calc(100dvh-64px)] lg:flex-row lg:px-6 lg:pb-5">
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
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[#2e2722] bg-[#151210]/90 shadow-[0_20px_60px_-30px_rgba(0,0,0,.8)] lg:h-full">
        <div className="scroll-thin max-h-none shrink-0 overflow-y-auto border-b border-[#2e2722] p-4 lg:max-h-[48%] lg:p-5">
          {current && !line
            ? <MoveCard m={current} me={me} prev={ply > 1 ? moves[ply - 2].evalAfter : analysis.startEval} opponent={g.opponent}
                why={coach?.notes?.whys?.[current.ply]} coachBusy={!!coachStatus} onShowBest={() => showBest(current)} />
            : line
              ? <LineCard line={line} live={liveEval?.fen === fen ? liveEval : null} onAsk={!hasCoach ? null : () => ask(line.source === 'explore' ? 'What do you think of the moves I just tried?' : 'Explain this line.')} />
              : <Overview analysis={analysis} hasCoach={hasCoach} engine={analysis.engine || who.engine} coach={coach} coachStatus={coachStatus} coachError={coachError} me={me}
                  onMoment={(m) => jump(Number(m.ply))} onTag={(t, p) => showTag(t, p)} onStart={() => jump(1)} />}
        </div>
        <div className="flex shrink-0 items-center gap-1 border-b border-[#2e2722] px-3">
          {(hasCoach ? ['coach', 'moves'] : ['moves']).map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className={`tap relative px-3 py-2.5 text-[13px] font-semibold tracking-wide uppercase transition-colors ${tab === t ? 'text-[#e3c891]' : 'text-[#7d7266] hover:text-[#bfb3a2]'}`}>
              {t === 'coach' ? 'Ask the coach' : 'Moves'}
              {tab === t && <span className="absolute inset-x-3 -bottom-px h-0.5 rounded bg-[#c9a66b]" />}
            </button>
          ))}
          {ply === 0 && !line ? null : (
            <button onClick={() => { setLine(null); setPly(0); }} className="tap ml-auto px-2 text-[12px] text-[#8f8374] hover:text-[#e3c891]">Game summary</button>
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
      <h2 className="font-display text-3xl text-[#ede5d8]">Stockfish is reviewing every move</h2>
      <p className="mt-2 text-sm text-[#a09382]">{progress ? `${progress.done} of ${progress.total} positions` : 'Fetching the game'}</p>
      <div className="mt-5 h-1 w-64 overflow-hidden rounded-full bg-[#2a2420]">
        <div className="h-full rounded-full bg-[#c9a66b] transition-all duration-300" style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-4 max-w-[34ch] text-xs leading-relaxed text-[#6f655a]">{browser ? 'Running in your browser, so keep this tab open. Once it is done, the review is saved on this device and opens instantly.' : 'About a second per move, once. After that the review opens instantly.'}</p>
    </Centered>
  );
}

function PlayerStrip({ p }) {
  return (
    <div className="flex items-center gap-3 px-0.5">
      <span className={`h-6 w-6 shrink-0 rounded-[5px] shadow-inner ${p.color === 'w' ? 'bg-[#ece4d6]' : 'bg-[#2b2420] ring-1 ring-[#4a3f36]'}`} />
      <span className={`truncate text-[14px] font-semibold ${p.mine ? 'text-[#e3c891]' : 'text-[#ddd3c4]'}`}>{p.name}</span>
      <span className="text-[13px] tabular-nums text-[#8f8374]">{p.rating}</span>
      {p.accuracy != null && <span className="hidden rounded-full bg-white/5 px-2 py-0.5 text-[11.5px] tabular-nums text-[#bfb3a2] sm:inline">{p.accuracy}% accuracy</span>}
      <span className="ml-auto rounded-md bg-[#1f1a17] px-2.5 py-1 font-mono text-[13px] tabular-nums text-[#cfc4b4] ring-1 ring-[#2e2722]">{clockText(p.clock) || '·'}</span>
    </div>
  );
}

export function Controls({ onStep, onStart, onEnd, onFlip }) {
  const btn = 'tap flex flex-1 items-center justify-center rounded-lg bg-[#1c1815] py-2 text-[#cfc4b4] ring-1 ring-[#2e2722] transition hover:bg-[#241f1b] hover:text-[#e3c891] active:scale-[.98]';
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
    <div className="rise flex items-center gap-2 rounded-xl border border-[#c9a66b]/35 bg-[#c9a66b]/[0.07] px-3 py-2">
      <span className="shrink-0 text-[11px] font-bold uppercase tracking-[.12em] text-[#c9a66b]">{SOURCE[line.source]}</span>
      <div className="scroll-thin flex min-w-0 flex-1 gap-0.5 overflow-x-auto">
        <button onClick={() => onIdx(0)} className={`shrink-0 rounded px-1.5 py-0.5 text-[12.5px] ${line.idx === 0 ? 'bg-[#c9a66b] text-[#1a1410]' : 'text-[#a09382] hover:text-[#ece4d8]'}`}>start</button>
        {line.moves.map((m, i) => {
          const label = white ? `${n}. ${m.san}` : i === 0 ? `${n}... ${m.san}` : m.san;
          if (!white) n++;
          white = !white;
          return (
            <button key={i} onClick={() => onIdx(i + 1)}
              className={`shrink-0 rounded px-1.5 py-0.5 text-[12.5px] font-medium tabular-nums ${line.idx === i + 1 ? 'bg-[#c9a66b] text-[#1a1410]' : 'text-[#ddd3c4] hover:bg-white/10'}`}>{label}</button>
          );
        })}
      </div>
      {live && <span className="shrink-0 rounded bg-black/30 px-1.5 py-0.5 text-[12px] font-semibold tabular-nums text-[#ddd3c4]">{live.text}</span>}
      <button onClick={onClose} className="tap -my-1 shrink-0 rounded-lg px-2 text-[12px] font-semibold text-[#c9a66b] hover:bg-[#c9a66b]/15" aria-label="Back to the game">Back to game</button>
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
      <div className="mb-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[.14em] text-[#7d7266]">
        <span className={mine ? 'text-[#c9a66b]' : ''}>{mine ? 'Your move' : opponent}</span>
        <span>·</span>
        <span className="tabular-nums">{moveLabel(m.ply, m.san)}</span>
        {m.clock != null && <span className="ml-auto font-mono normal-case tracking-normal text-[#6f655a]">{clockText(m.clock)} left</span>}
      </div>
      <div className="flex items-start gap-3.5">
        <Badge cls={m.cls} size={44} className="mt-0.5 drop-shadow-[0_6px_14px_rgba(0,0,0,.5)]" />
        <div className="min-w-0">
          <h2 className="font-display text-[30px] leading-[1.05] text-[#f1e9dc]">
            <span style={{ color: l.color }} className="font-semibold">{m.san}</span> {headline}
          </h2>
          <p className="mt-1 text-[12.5px] tabular-nums text-[#8f8374]">
            Eval {evalText(prev)} <span className="text-[#5c534a]">→</span> {evalText(m.evalAfter)}
          </p>
        </div>
      </div>
      <div className="mt-3.5 min-h-[44px] text-[14.5px] leading-relaxed text-[#ddd3c4]">
        {text ? <p>{text}</p> : coachBusy ? <div className="shimmer h-4 w-4/5 rounded" /> : null}
        {!why && coachBusy && text && <p className="mt-1 text-[11.5px] text-[#6f655a]">Claude is still writing the full explanation.</p>}
      </div>
      {!QUIET.has(m.cls) && m.best.san && m.best.uci !== m.uci && (
        <div className="mt-3.5 flex items-center gap-3 rounded-xl bg-[#8dbb5a]/[0.08] p-3 ring-1 ring-[#8dbb5a]/25">
          <Badge cls="best" size={26} />
          <div className="min-w-0 flex-1">
            <div className="text-[14px] text-[#ece4d8]">Best was <strong className="font-semibold text-[#b5d98d]">{m.best.san}</strong>
              <span className="ml-2 text-[12px] tabular-nums text-[#8f8374]">{evalText(m.best.eval)}</span></div>
            <div className="truncate text-[12px] tabular-nums text-[#8f8374]">{m.best.line.slice(0, 6).join(' ')}</div>
          </div>
          <button onClick={onShowBest} className="tap shrink-0 rounded-lg bg-[#8dbb5a] px-3.5 text-[13px] font-semibold text-[#14200b] transition hover:brightness-110 active:scale-[.98]">Show line</button>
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
      <div className="mb-2 text-[11px] font-bold uppercase tracking-[.14em] text-[#c9a66b]">{arrowsOnly ? 'On the board' : SOURCE[line.source]}</div>
      <h2 className="font-display text-[28px] leading-tight text-[#f1e9dc]">{title}</h2>
      <p className="mt-2 text-[13.5px] leading-relaxed text-[#a09382]">
        {arrowsOnly ? 'The arrows and circles on the board show the idea. Drag a piece to try a move from here.' : line.source === 'explore'
          ? 'Move pieces on the board to try ideas. The blue arrow is Stockfish’s reply, and the eval updates as you go.'
          : 'Step through with the arrow keys or tap the moves. Drag a piece any time to branch off and try your own idea.'}
      </p>
      {live && <p className="mt-3 text-[13.5px] text-[#ddd3c4]">Stockfish here: <strong className="tabular-nums">{live.text}</strong>{live.line?.length ? <span className="text-[#8f8374]">, best {live.line.slice(0, 4).join(' ')}</span> : null}</p>}
      {onAsk && <button onClick={onAsk} className="tap mt-3 rounded-lg border border-[#c9a66b]/50 px-3.5 text-[13px] font-semibold text-[#e3c891] transition hover:bg-[#c9a66b]/10">
        {line.source === 'explore' ? 'Ask the coach about these moves' : 'Ask the coach to explain'}
      </button>}
    </div>
  );
}

function Overview({ analysis, hasCoach, engine, coach, coachStatus, coachError, me, onMoment, onTag, onStart }) {
  const g = analysis.game;
  const opp = me === 'w' ? 'b' : 'w';
  const notes = coach?.notes;
  const resultColor = g.result === 'win' ? 'text-[#8dbb5a]' : g.result === 'loss' ? 'text-[#e0646a]' : 'text-[#a09382]';
  return (
    <div className="rise space-y-4">
      <div>
        <div className="mb-1 flex flex-wrap items-center gap-x-2 text-[11px] font-bold uppercase tracking-[.14em] text-[#7d7266]">
          <span className={resultColor}>{g.result}</span><span>·</span><span>{g.how}</span><span>·</span><span>{g.timeClass}</span>
        </div>
        <h2 className="font-display text-[30px] leading-tight text-[#f1e9dc]">vs {g.opponent}</h2>
        <p className="text-[13px] text-[#8f8374]">{analysis.opening ? `${analysis.opening.eco} · ${analysis.opening.name}` : g.opening}</p>
      </div>

      <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-4 gap-y-1 rounded-xl bg-[#1c1815] p-3 ring-1 ring-[#2e2722]">
        <span className="text-[11px] font-bold uppercase tracking-[.12em] text-[#6f655a]">Accuracy</span>
        <span className="text-right font-display text-[22px] font-semibold text-[#e3c891]">{analysis.accuracy[me]}</span>
        <span className="text-right font-display text-[22px] text-[#a09382]">{analysis.accuracy[opp]}</span>
        <span />
        <span className="text-right text-[10.5px] font-semibold uppercase tracking-wider text-[#c9a66b]">You</span>
        <span className="text-right text-[10.5px] font-semibold uppercase tracking-wider text-[#6f655a]">Them</span>
        {ORDER.map((cls) => (
          <div key={cls} className="contents">
            <span className="flex items-center gap-2 py-0.5 text-[13px] text-[#cfc4b4]"><Badge cls={cls} size={18} />{LABELS[cls].name}</span>
            <span className="text-right text-[14px] font-semibold tabular-nums" style={{ color: analysis.counts[me]?.[cls] ? LABELS[cls].color : '#4a423a' }}>{analysis.counts[me]?.[cls] || 0}</span>
            <span className="text-right text-[14px] tabular-nums text-[#8f8374]">{analysis.counts[opp]?.[cls] || 0}</span>
          </div>
        ))}
      </div>

      {!hasCoach ? (
        <p className="text-[12.5px] leading-relaxed text-[#7d7266]">Reviewed by {engine} at depth {analysis.depth}. Each move card says what the move cost and what Stockfish preferred. Run {APP_NAME} on your own computer to add an AI coach that explains every move and answers questions.</p>
      ) : <div>
        <div className="mb-1.5 text-[11px] font-bold uppercase tracking-[.14em] text-[#c9a66b]">Coach</div>
        {notes ? (
          <div className="space-y-3">
            <p className="text-[14.5px] leading-relaxed text-[#ddd3c4]">{notes.summary}</p>
            {notes.lesson && <p className="border-l-2 border-[#c9a66b] pl-3 font-display text-[19px] italic leading-snug text-[#f1e9dc]">{notes.lesson}</p>}
          </div>
        ) : coachError ? <p className="text-[13px] text-[#e0646a]">The coach could not read this game: {coachError}</p>
          : <div className="space-y-2"><div className="shimmer h-3.5 w-full rounded" /><div className="shimmer h-3.5 w-11/12 rounded" /><div className="shimmer h-3.5 w-3/4 rounded" />
              <p className="text-[12px] text-[#6f655a]">{coachStatus || 'Waiting'}… about a minute, once per game.</p></div>}
      </div>}

      {notes?.moments?.length > 0 && (
        <div>
          <div className="mb-1.5 text-[11px] font-bold uppercase tracking-[.14em] text-[#c9a66b]">Turning points</div>
          <div className="space-y-2">
            {notes.moments.map((m, i) => {
              const mv = analysis.moves[Number(m.ply) - 1];
              return (
                <div key={i} className="rounded-xl bg-[#1c1815] p-3 ring-1 ring-[#2e2722]">
                  <button onClick={() => onMoment(m)} className="flex w-full items-center gap-2 text-left">
                    {mv && <Badge cls={mv.cls} size={20} />}
                    <span className="text-[12.5px] tabular-nums text-[#8f8374]">{mv && moveLabel(mv.ply, mv.san)}</span>
                    <span className="font-semibold text-[14px] text-[#ece4d8]">{m.title}</span>
                  </button>
                  <div className="mt-1.5"><CoachText text={m.text} tags={m.tags} onTag={(t) => onTag(t, Number(m.ply))} /></div>
                </div>
              );
            })}
          </div>
        </div>
      )}
      <button onClick={onStart} className="tap w-full rounded-xl bg-[#c9a66b] font-semibold text-[#1a1410] transition hover:brightness-110 active:scale-[.99]">Step through the game →</button>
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
            <p className="font-display text-[21px] text-[#ddd3c4]">Ask about any position</p>
            <p className="mx-auto mt-1 max-w-[30ch] text-[13px] text-[#8f8374]">The coach sees the move you are on and any moves you try on the board. Say "log that" to save something to your notebook.</p>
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
              {pending.status && <p className="mt-1 flex items-center gap-2 text-[12.5px] text-[#a09382]"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#c9a66b]" />{pending.status}</p>}
              {pending.error && <p className="text-[13px] text-[#e0646a]">{pending.error}</p>}
            </div>
          </>
        )}
      </div>
      <div className="shrink-0 border-t border-[#2e2722] p-3">
        <div className="scroll-thin mb-2 flex gap-1.5 overflow-x-auto pb-0.5">
          {suggestions.map((s) => (
            <button key={s} disabled={!!pending || !coachReady} onClick={() => submit(s)}
              className="tap shrink-0 rounded-full border border-[#3b332c] px-3 text-[12.5px] text-[#bfb3a2] transition hover:border-[#c9a66b]/60 hover:text-[#e3c891] disabled:opacity-40">{s}</button>
          ))}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); submit(text); }} className="flex items-end gap-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} disabled={!coachReady}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(text); } }}
            placeholder={coachReady ? (pending ? 'Claude is answering…' : 'Ask about this position, or say "log that"') : 'The coach is reading the game…'}
            className="tap max-h-32 min-h-[44px] flex-1 resize-none rounded-xl border border-[#3b332c] bg-[#1c1815] px-3.5 py-2.5 text-[15px] text-[#ece4d8] placeholder:text-[#6f655a] focus:border-[#c9a66b]/70 focus:outline-none" />
          <button type="submit" disabled={!text.trim() || !!pending || !coachReady} aria-label="Send"
            className="tap flex h-[44px] w-[44px] items-center justify-center rounded-xl bg-[#c9a66b] text-[#1a1410] transition hover:brightness-110 disabled:opacity-35">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </button>
        </form>
        {desk && (
          <button onClick={() => { navigator.clipboard?.writeText(desk); setCopied(true); setTimeout(() => setCopied(false), 1600); }}
            className="mt-2 flex w-full items-center gap-2 text-left text-[11.5px] text-[#6f655a] hover:text-[#a09382]" title={desk}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 17l6-5-6-5M12 19h8" /></svg>
            {copied ? 'Copied. Paste it in a terminal on the Mac.' : 'Continue this conversation in a terminal (copies the command)'}
          </button>
        )}
      </div>
    </div>
  );
}

export function UserBubble({ text }) {
  return <div className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-md bg-[#2a231e] px-3.5 py-2 text-[14px] text-[#ece4d8] ring-1 ring-[#3b332c]">{text}</div>;
}
export function Logged({ l }) {
  return (
    <div className="mb-2 flex items-center gap-2 rounded-lg bg-[#c9a66b]/10 px-2.5 py-1.5 text-[12.5px] text-[#e3c891] ring-1 ring-[#c9a66b]/30">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 4h12l4 4v12H4zM8 4v5h7" /></svg>
      <span className="font-semibold capitalize">{l.kind}</span><span className="truncate text-[#cdb88f]">logged to your notebook</span>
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
