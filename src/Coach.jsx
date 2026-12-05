// The Coach tab: an open conversation with the coach next to a board it can drive. Ask about
// openings, plans or the position on the board; every line in an answer is a button that plays
// on the board, and the first one plays by itself when the answer lands.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import Board from './Board.jsx';
import EvalBar from './EvalBar.jsx';
import CoachText from './CoachText.jsx';
import { Controls, UserBubble, Logged } from './Review.jsx';
import { START_FEN } from '../core/lines.mjs';
import { REPO_URL } from '../core/brand.mjs';

function playSans(fen, sans) {
  const c = new Chess(fen);
  const out = [];
  for (const san of sans) {
    try { const m = c.move(san); out.push({ san: m.san, uci: m.lan, fen: c.fen() }); } catch { break; }
  }
  return out;
}

const fresh = (root = START_FEN) => ({ root, moves: [], idx: 0, source: 'explore' });
const WIDE = '(min-width: 1024px)';
// Desktop shows the board and the chat side by side; a phone shows one at a time.
function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const on = () => setWide(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}
// "as Black" turns the board around; a message naming only White turns it back.
const sideOf = (text) => (/\bblack\b/i.test(text) ? 'black' : /\bwhite\b/i.test(text) ? 'white' : null);

const STARTERS = [
  'I need a Black opening I can play every game',
  'Build me a simple White repertoire',
  'What should I study this week?',
  'What is the plan for both sides on this board?',
];

export default function Coach({ api, me, go, id }) {
  const [study, setStudy] = useState(null);       // { id, title, chat }
  const [loadError, setLoadError] = useState(null);
  const [board, setBoard] = useState(fresh);
  const [orientation, setOrientation] = useState('white');
  const [pending, setPending] = useState(null);
  const [liveEval, setLiveEval] = useState(null);
  const wide = useWide();
  const [view, setView] = useState('chat'); // phone only: 'chat' or 'board'
  const evalCache = useRef(new Map());

  // Open a saved conversation when the address names one.
  useEffect(() => {
    if (!me.coach) return;
    if (!id) { setStudy(null); setLoadError(null); return; }
    if (study?.id === id) return;
    let live = true;
    api.study(id).then((s) => {
      if (!live) return;
      setStudy(s); setLoadError(null);
      // Reopening a conversation puts its last line back on the board.
      const side = [...s.chat].reverse().map((m) => m.role === 'user' && sideOf(m.text)).find(Boolean);
      if (side) setOrientation(side);
      const i = s.chat.findLastIndex((m) => m.role === 'coach' && m.tags?.length);
      if (i >= 0) showTag(s.chat[i].tags[0], { open: false, play: window.matchMedia(WIDE).matches, from: s.chat[i - 1]?.board });
    }).catch((e) => live && setLoadError(e.message));
    return () => { live = false; };
  }, [id]);

  const fen = board.idx === 0 ? board.root : board.moves[board.idx - 1].fen;
  const fromStart = board.root === START_FEN;

  // Stockfish on whatever the board shows, plus the opening's name when the board started from move one.
  useEffect(() => {
    if (!me.coach) return;
    const key = fromStart ? `${fen}|${board.idx}` : fen;
    const hit = evalCache.current.get(key);
    if (hit) { setLiveEval(hit); return; }
    let live = true;
    const path = fromStart ? [board.root, ...board.moves.slice(0, Math.max(0, board.idx - 1)).map((m) => m.fen)] : undefined;
    const t = setTimeout(() => {
      api.eval(fen, path)
        .then((r) => { const v = { fen, ...r }; evalCache.current.set(key, v); if (live) setLiveEval(v); })
        .catch(() => {});
    }, 150);
    return () => { live = false; clearTimeout(t); };
  }, [fen, board.idx, fromStart]);

  // Coach lines play themselves out until the end or until the player takes over.
  useEffect(() => {
    if (!board.autoplay || board.idx >= board.moves.length) return;
    const t = setTimeout(() => setBoard((b) => ({ ...b, idx: b.idx + 1 })), board.idx === board.start ? 500 : 900);
    return () => clearTimeout(t);
  }, [board]);

  const step = useCallback((d) => setBoard((b) => ({ ...b, idx: Math.max(0, Math.min(b.moves.length, b.idx + d)), autoplay: false })), []);
  const toIdx = (idx) => setBoard((b) => ({ ...b, idx, autoplay: false }));

  useEffect(() => {
    const onKey = (e) => {
      if (/input|textarea/i.test(e.target.tagName)) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
      else if (e.key === 'Home' || e.key === 'ArrowUp') { e.preventDefault(); toIdx(0); }
      else if (e.key === 'End' || e.key === 'ArrowDown') { e.preventDefault(); setBoard((b) => ({ ...b, idx: b.moves.length, autoplay: false })); }
      else if (e.key === 'f') setOrientation((o) => (o === 'white' ? 'black' : 'white'));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [step]);

  // Dragging a piece: follow the line if it is the next move, otherwise branch off from here.
  const onMove = (from, to) => {
    const c = new Chess(fen);
    let m;
    try { m = c.move({ from, to, promotion: 'q' }); } catch { return; }
    if (board.moves[board.idx]?.uci === m.lan) { setBoard({ ...board, idx: board.idx + 1, autoplay: false }); return; }
    const mv = { san: m.san, uci: m.lan, fen: c.fen() };
    const kept = board.moves.slice(0, board.idx);
    setBoard({ root: board.root, moves: [...kept, mv], idx: kept.length + 1, source: 'explore' });
  };

  // from: the board the question was asked about. A "here" line from a position reached from the
  // start keeps those moves in front of it, so the opening's name and the move numbers carry on.
  // open: a tap on a line, which on a phone switches to the board. play: start playing it now
  // (on a phone a line the coach just sent waits until the board is on screen).
  const showTag = (tag, { open = true, play = true, from } = {}) => {
    let root = tag.root, prefix = tag.prefix || [];
    if (root !== START_FEN && from?.fen === root && from.moves?.length) {
      const path = playSans(START_FEN, from.moves);
      if (path.length === from.moves.length && path.at(-1).fen === root) { root = START_FEN; prefix = [...path, ...prefix]; }
    }
    setBoard({ root, moves: [...prefix, ...(tag.moves || [])], idx: prefix.length, start: prefix.length,
      source: 'coach', tag, shapes: tag.shapes, autoplay: play && tag.kind === 'line' });
    if (open) setView('board');
  };
  const waiting = board.source === 'coach' && board.tag?.kind === 'line' && board.idx === board.start && !board.autoplay;
  const openBoard = () => {
    setView('board');
    if (waiting) setBoard((b) => ({ ...b, autoplay: true }));
  };

  const shapes = useMemo(() => {
    const s = [];
    if (board.shapes && board.idx === (board.start ?? 0)) board.shapes.forEach((x) => s.push({ ...x, brush: 'coach' }));
    const next = board.moves[board.idx];
    if (next && board.source === 'coach') s.push({ orig: next.uci.slice(0, 2), dest: next.uci.slice(2, 4), brush: 'coach' });
    if (board.source === 'explore' && liveEval?.fen === fen && liveEval.best && board.moves.length) {
      s.push({ orig: liveEval.best.slice(0, 2), dest: liveEval.best.slice(2, 4), brush: 'engine' });
    }
    return s;
  }, [board, liveEval, fen]);
  const lastMove = board.idx > 0 ? [board.moves[board.idx - 1].uci.slice(0, 2), board.moves[board.idx - 1].uci.slice(2, 4)] : undefined;

  const ask = async (question) => {
    if (!question.trim() || pending) return;
    const boardNow = { fen, moves: fromStart ? board.moves.slice(0, board.idx).map((m) => m.san) : [] };
    const side = sideOf(question);
    setPending({ question, text: '', status: 'Claude is thinking', logged: [] });
    try {
      await api.studyAsk({ id: study?.id, question, board: boardNow }, (e) => {
        if (e.type === 'delta') setPending((p) => p && { ...p, text: p.text + e.text, status: null });
        if (e.type === 'reset') setPending((p) => p && { ...p, text: '' });
        if (e.type === 'status') setPending((p) => p && { ...p, status: e.text });
        if (e.type === 'logged') setPending((p) => p && { ...p, logged: [...p.logged, e] });
        if (e.type === 'answer') {
          const isNew = !study?.id;
          setStudy((s) => ({ id: e.id, title: e.title, chat: [...(s?.chat || []), { role: 'user', text: question, board: boardNow }, e.message] }));
          setPending(null);
          if (isNew) go(`/coach/${e.id}`, { keepScroll: true });
          if (side) setOrientation(side);
          // The coach drives the board: its first line or arrows go up straight away.
          if (e.message.tags?.length) showTag(e.message.tags[0], { open: false, play: wide, from: boardNow });
        }
        if (e.type === 'error') setPending((p) => p && { ...p, error: e.error, status: null });
      });
    } catch (e) { setPending((p) => p && { ...p, error: e.message, status: null }); }
  };

  const newChat = () => { setStudy(null); setPending(null); setBoard(fresh()); setOrientation('white'); setView('chat'); go('/coach'); };

  if (!me.coach) return <NoCoach />;

  return (
    <div className="mx-auto flex h-[calc(100dvh-3.5rem-env(safe-area-inset-top))] max-w-[1500px] flex-col gap-2 px-3 pb-[max(.75rem,env(safe-area-inset-bottom))] pt-2 lg:h-[calc(100dvh-64px)] lg:flex-row lg:gap-5 lg:px-6 lg:pb-5 lg:pt-3">
      {/* Phone: one screen tall, the chat or the board. */}
      {!wide && (
        <div className="flex shrink-0 gap-1 rounded-xl bg-[#151210] p-1 ring-1 ring-[#2e2722]">
          {[['chat', 'Chat'], ['board', 'Board']].map(([v, label]) => (
            <button key={v} onClick={() => (v === 'board' ? openBoard() : setView('chat'))}
              className={`tap relative flex-1 rounded-lg text-[13.5px] font-semibold transition ${view === v ? 'bg-[#2a231e] text-[#e3c891]' : 'text-[#8f8374]'}`}>
              {label}
              {v === 'board' && waiting && view !== 'board' && <span className="absolute right-3 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-[#c9a66b]" />}
            </button>
          ))}
        </div>
      )}

      {/* Board column */}
      {(wide || view === 'board') && <section className="mx-auto flex w-full min-w-0 max-w-[min(100%,calc(100dvh-19rem-env(safe-area-inset-top)))] flex-1 flex-col gap-2 lg:mx-0 lg:h-full lg:flex-none lg:w-[min(calc(100dvh-250px),calc(100vw-560px))] lg:max-w-none lg:shrink-0">
        <div className="flex gap-2.5">
          <div className="hidden lg:block"><EvalBar score={liveEval?.fen === fen ? liveEval.eval : null} orientation={orientation} /></div>
          <div className="min-w-0 flex-1">
            <Board fen={fen} orientation={orientation} lastMove={lastMove} shapes={shapes} onMove={onMove} />
          </div>
        </div>
        <MoveStrip board={board} live={liveEval?.fen === fen ? liveEval : null} last={liveEval} onIdx={toIdx}
          onReset={() => setBoard(fresh())} onFen={(f) => { setBoard(fresh(f)); setOrientation(new Chess(f).turn() === 'w' ? 'white' : 'black'); }} />
        <Controls onStep={step} onStart={() => toIdx(0)} onEnd={() => toIdx(board.moves.length)}
          onFlip={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))} />
        {!wide && (
          <button onClick={() => setView('chat')} className="tap mt-auto rounded-xl border border-[#c9a66b]/50 text-[14px] font-semibold text-[#e3c891] hover:bg-[#c9a66b]/10">
            Back to chat
          </button>
        )}
      </section>}

      {/* Conversation */}
      <section className={`${wide || view === 'chat' ? 'flex' : 'hidden'} min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[#2e2722] bg-[#151210]/90 shadow-[0_20px_60px_-30px_rgba(0,0,0,.8)] lg:h-full`}>
        <ChatHeader api={api} study={study} onNew={newChat} onOpen={(sid) => { setPending(null); go(`/coach/${sid}`); }} />
        <Conversation study={study} pending={pending} loadError={loadError} onAsk={ask} onTag={showTag} activeTag={board.tag}
          hasBoardMoves={board.moves.length > 0 || board.root !== START_FEN} />
      </section>
    </div>
  );
}

// The moves on the board, the opening's name and Stockfish's number, plus starting over.
// last: Stockfish's answer for the previous position, so the opening's name holds steady while
// the next one is on its way.
function MoveStrip({ board, live, last, onIdx, onReset, onFen }) {
  const named = (live || last)?.opening;
  const [fenOpen, setFenOpen] = useState(false);
  const [fenText, setFenText] = useState('');
  const [fenError, setFenError] = useState(null);
  const [, turn, , , , full] = board.root.split(' ');
  let n = Number(full) || 1, white = turn === 'w';
  const strip = useRef(null);
  // Keep the current move in view. Scrolls the strip only: scrollIntoView would also move the page.
  useEffect(() => {
    const s = strip.current, el = s?.querySelector('[data-on="1"]');
    if (!el) return;
    const left = el.getBoundingClientRect().left - s.getBoundingClientRect().left + s.scrollLeft;
    if (left < s.scrollLeft || left + el.offsetWidth > s.scrollLeft + s.clientWidth) s.scrollTo({ left: left - s.clientWidth / 2, behavior: 'smooth' });
  }, [board.idx, board.moves.length]);
  const submitFen = (e) => {
    e.preventDefault();
    try { new Chess(fenText.trim()); onFen(fenText.trim()); setFenOpen(false); setFenText(''); setFenError(null); }
    catch { setFenError('That is not a legal position.'); }
  };
  return (
    <div className="rounded-xl border border-[#2e2722] bg-[#151210]/80 px-2.5 py-2">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-[#e3c891]" title={named?.name || ''}>
          {named ? named.name : board.root === START_FEN ? (board.idx ? 'Off the opening list' : 'Starting position') : 'Your position'}
        </span>
        {live?.text && <span className="shrink-0 rounded bg-black/30 px-1.5 py-0.5 text-[12px] font-semibold tabular-nums text-[#ddd3c4]">{live.text}</span>}
        <button onClick={() => setFenOpen((o) => !o)} className="tap -my-1 shrink-0 rounded-lg px-2 text-[12px] font-semibold text-[#8f8374] hover:text-[#e3c891]">Set up</button>
        <button onClick={onReset} className="tap -my-1 shrink-0 rounded-lg px-2 text-[12px] font-semibold text-[#8f8374] hover:text-[#e3c891]">Reset</button>
      </div>
      {fenOpen && (
        <form onSubmit={submitFen} className="mt-2 flex gap-2">
          <input value={fenText} onChange={(e) => setFenText(e.target.value)} placeholder="Paste a FEN" autoFocus
            className="tap min-w-0 flex-1 rounded-lg border border-[#3b332c] bg-[#1c1815] px-3 text-[13px] text-[#ece4d8] placeholder:text-[#6f655a] focus:border-[#c9a66b]/70 focus:outline-none" />
          <button className="tap shrink-0 rounded-lg bg-[#c9a66b] px-3 text-[13px] font-semibold text-[#1a1410]">Load</button>
        </form>
      )}
      {fenError && <p className="mt-1 text-[12px] text-[#e0646a]">{fenError}</p>}
      {board.moves.length > 0 && (
        <div ref={strip} className="scroll-thin mt-1.5 flex gap-0.5 overflow-x-auto pb-0.5">
          <button onClick={() => onIdx(0)} className={`shrink-0 rounded px-1.5 py-0.5 text-[12.5px] ${board.idx === 0 ? 'bg-[#c9a66b] text-[#1a1410]' : 'text-[#a09382] hover:text-[#ece4d8]'}`}>start</button>
          {board.moves.map((m, i) => {
            const label = white ? `${n}. ${m.san}` : i === 0 ? `${n}... ${m.san}` : m.san;
            if (!white) n++;
            white = !white;
            const on = board.idx === i + 1;
            return (
              <button key={i} data-on={on ? '1' : '0'} onClick={() => onIdx(i + 1)}
                className={`shrink-0 rounded px-1.5 py-0.5 text-[12.5px] font-medium tabular-nums ${on ? 'bg-[#c9a66b] text-[#1a1410]' : i < (board.start ?? 0) ? 'text-[#7d7266] hover:bg-white/10' : 'text-[#ddd3c4] hover:bg-white/10'}`}>{label}</button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ChatHeader({ api, study, onNew, onOpen }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState(null);
  useEffect(() => { if (open) api.studies().then(setList).catch(() => setList([])); }, [open]);
  return (
    <div className="relative flex shrink-0 items-center gap-2 border-b border-[#2e2722] px-3 py-2">
      <span className="min-w-0 flex-1 truncate text-[13px] font-semibold uppercase tracking-wide text-[#e3c891]">{study?.title || 'New conversation'}</span>
      <button onClick={() => setOpen((o) => !o)} className="tap shrink-0 rounded-lg px-2.5 text-[12.5px] font-semibold text-[#8f8374] hover:text-[#e3c891]">{open ? 'Close' : 'History'}</button>
      <button onClick={() => { setOpen(false); onNew(); }} className="tap shrink-0 rounded-lg border border-[#c9a66b]/50 px-3 text-[12.5px] font-semibold text-[#e3c891] hover:bg-[#c9a66b]/10">New</button>
      {open && (
        <div className="scroll-thin absolute inset-x-2 top-full z-10 mt-1 max-h-[60vh] overflow-y-auto rounded-xl border border-[#3b332c] bg-[#1a1613] p-1.5 shadow-2xl">
          {!list ? <p className="p-3 text-[13px] text-[#8f8374]">Loading…</p>
            : !list.length ? <p className="p-3 text-[13px] text-[#8f8374]">No conversations yet.</p>
            : list.map((s) => (
              <button key={s.id} onClick={() => { setOpen(false); onOpen(s.id); }}
                className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-white/5 ${study?.id === s.id ? 'bg-[#c9a66b]/10' : ''}`}>
                <span className="min-w-0 flex-1 truncate text-[13.5px] text-[#ece4d8]">{s.title}</span>
                <span className="shrink-0 text-[11.5px] tabular-nums text-[#6f655a]">{new Date(s.updated).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
              </button>
            ))}
        </div>
      )}
    </div>
  );
}

function Conversation({ study, pending, loadError, onAsk, onTag, activeTag, hasBoardMoves }) {
  const [text, setText] = useState('');
  const box = useRef(null);
  const chat = study?.chat || [];
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' }); }, [chat.length, pending?.text, pending?.status]);
  const submit = (q) => { if (!q.trim()) return; onAsk(q.trim()); setText(''); };
  const suggestions = chat.length
    ? ['Show me the main line again', 'What if White plays something else?', 'Log this repertoire to my notebook', ...(hasBoardMoves ? ['What do you think of the moves on the board?'] : [])]
    : STARTERS;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={box} className="scroll-thin min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {loadError && <p className="text-[13px] text-[#e0646a]">{loadError}</p>}
        {!chat.length && !pending && (
          <div className="py-8 text-center">
            <p className="font-display text-[24px] text-[#ddd3c4]">Ask your coach</p>
            <p className="mx-auto mt-1.5 max-w-[36ch] text-[13.5px] leading-relaxed text-[#8f8374]">Openings, plans, what to study, or the position on the board. The coach shows its answer on the board, and checks every line with Stockfish first.</p>
          </div>
        )}
        {chat.map((msg, i) => msg.role === 'user'
          ? <UserBubble key={i} text={msg.text} />
          : (
            <div key={i} className="rise">
              {(msg.logged || []).map((l, j) => <Logged key={j} l={l} />)}
              <CoachText text={msg.text} tags={msg.tags} activeTag={activeTag} onTag={(t) => onTag(t, { from: chat[i - 1]?.board })} />
            </div>
          ))}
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
          {suggestions.slice(0, 4).map((s) => (
            <button key={s} disabled={!!pending} onClick={() => submit(s)}
              className="tap shrink-0 rounded-full border border-[#3b332c] px-3 text-[12.5px] text-[#bfb3a2] transition hover:border-[#c9a66b]/60 hover:text-[#e3c891] disabled:opacity-40">{s}</button>
          ))}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); submit(text); }} className="flex items-end gap-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(text); } }}
            placeholder={pending ? 'Claude is answering…' : 'Ask about an opening, a plan, or the board'}
            className="tap max-h-32 min-h-[44px] flex-1 resize-none rounded-xl border border-[#3b332c] bg-[#1c1815] px-3.5 py-2.5 text-[15px] text-[#ece4d8] placeholder:text-[#6f655a] focus:border-[#c9a66b]/70 focus:outline-none" />
          <button type="submit" disabled={!text.trim() || !!pending} aria-label="Send"
            className="tap flex h-[44px] w-[44px] items-center justify-center rounded-xl bg-[#c9a66b] text-[#1a1410] transition hover:brightness-110 disabled:opacity-35">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </button>
        </form>
      </div>
    </div>
  );
}

function NoCoach() {
  return (
    <div className="mx-auto max-w-[560px] px-5 py-16 text-center">
      <p className="font-display text-[30px] text-[#f1e9dc]">The coach runs on your own computer</p>
      <p className="mt-3 text-[14.5px] leading-relaxed text-[#a09382]">
        The Coach tab is a chat with Claude next to a board it can drive: ask for an opening, a plan or what to study, and it plays the lines out for you, each one checked with Stockfish. It needs the self-hosted version of BlunderFree and a Claude subscription.
      </p>
      <a href={REPO_URL} className="tap mt-5 inline-flex items-center rounded-lg border border-[#c9a66b]/50 px-4 text-[13.5px] font-semibold text-[#e3c891] hover:bg-[#c9a66b]/10">How to run it</a>
    </div>
  );
}
