// Board tags Claude writes inside its text, and the check that keeps them honest.
//   [[line before=23: Nb6 Qe2 Bd7]]   from the position before half-move 23 (what to play instead)
//   [[line after=23: Bg5 Qd7]]        from the position after half-move 23 (what comes next)
//   [[line here: ...]]                from the position the player is looking at right now
//   [[arrows before=23: e2e4 d1h5 f7]] arrows (from+to squares) and circles (one square)
import { Chess } from 'chess.js';
import { uciToSan } from './classify.mjs';

const TAG = /\[\[(line|arrows)\s+((?:before|after|ply)\s*=\s*\d+|(?:ply\s*=\s*)?here)\s*:\s*([^\]]*)\]\]/g;

// where: "before=23", "after=23", "ply=23" (same as after), "here", or a bare number (after).
export function baseFen(analysis, where, hereFen) {
  where = String(where).replace(/\s+/g, '');
  if (/here$/.test(where)) return hereFen || null;
  const m = where.match(/^(?:(before|after|ply)=)?(\d+)$/);
  if (!m) return null;
  const n = Number(m[2]) - (m[1] === 'before' ? 1 : 0);
  if (!Number.isInteger(n) || n < 0 || n > analysis.moves.length) return null;
  return n === 0 ? analysis.startFen : analysis.moves[n - 1].fenAfter;
}
// The game position (half-moves played) a tag starts from; null for "here".
export function basePly(where) {
  where = String(where).replace(/\s+/g, '');
  const m = where.match(/^(?:(before|after|ply)=)?(\d+)$/);
  return m ? Number(m[2]) - (m[1] === 'before' ? 1 : 0) : null;
}

// Play a list of SAN (or UCI) moves. Returns the moves played or where it broke.
export function playLine(fen, tokens) {
  const c = new Chess(fen);
  const played = [];
  for (const raw of tokens) {
    const t = raw.replace(/^\d+\.+/, '').replace(/[!?]+$/, '').trim();
    if (!t || /^\d+\.+$/.test(t)) continue;
    let m = null;
    try { m = c.move(t); } catch {}
    if (!m && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(t)) {
      try { m = c.move({ from: t.slice(0, 2), to: t.slice(2, 4), promotion: t[4] }); } catch {}
    }
    if (!m) return { ok: false, played, failedAt: t, fen: c.fen(), legal: c.moves() };
    played.push({ san: m.san, uci: m.lan, fen: c.fen() });
  }
  return { ok: true, played, fen: c.fen() };
}

const fmt = (s) => (s.mate !== undefined ? `mate in ${Math.abs(s.mate)} for ${s.mate > 0 ? 'white' : 'black'}` : `${s.cp >= 0 ? '+' : ''}${(s.cp / 100).toFixed(1)}`);
export const whiteScore = (fen, s) => (fen.split(' ')[1] === 'w' ? s : (s.mate !== undefined ? { mate: -s.mate } : { cp: -s.cp }));
export const formatScore = fmt;

// Check every tag in a piece of text. Returns the text with tags swapped for [[#n]] tokens,
// the resolved tags for the board, and a list of problems for Claude to fix.
export async function resolveTags(text, { analysis, hereFen, engine }) {
  const tags = [];
  const problems = [];
  const jobs = [];
  const out = text.replace(TAG, (whole, kind, ply, body) => {
    const fen = baseFen(analysis, ply, hereFen);
    if (!fen) { problems.push(`${whole}: ${ply} is not a position in this game (half-moves 1 to ${analysis.moves.length}).`); return ''; }
    const tokens = body.trim().split(/\s+/).filter(Boolean);
    if (kind === 'arrows') {
      const shapes = tokens.filter((t) => /^[a-h][1-8]([a-h][1-8])?$/.test(t))
        .map((t) => ({ orig: t.slice(0, 2), dest: t.length === 4 ? t.slice(2, 4) : undefined }));
      tags.push({ kind, fen, at: basePly(ply), shapes });
      return `[[#${tags.length - 1}]]`;
    }
    const r = playLine(fen, tokens);
    if (!r.ok) {
      problems.push(`${whole}: "${r.failedAt}" is illegal after ${r.played.map((p) => p.san).join(' ') || 'the start of the line'} (legal moves there: ${r.legal.slice(0, 30).join(' ')}).`);
      return '';
    }
    const tag = { kind, fen, at: basePly(ply), moves: r.played };
    tags.push(tag);
    jobs.push(endEval(r.fen, engine).then((e) => { tag.eval = e; }));
    return `[[#${tags.length - 1}]]`;
  });
  await Promise.all(jobs);
  return { text: out, tags, problems };
}

// Stockfish's verdict where a line ends, for the button that plays it.
async function endEval(fen, engine) {
  const end = new Chess(fen);
  if (end.isCheckmate()) return { mate: 0, text: 'checkmate' };
  if (end.isDraw()) return { cp: 0, text: 'draw' };
  const [best] = await engine.analyse(fen, { depth: 14 });
  const ws = whiteScore(fen, best);
  return { ...ws, text: fmt(ws) };
}

// ---------- Tags in a free conversation (the Coach tab), where there is no game ----------
//   [[line start: e4 c6 d4 d5]]            from the starting position
//   [[line start e4 c6 d4 d5: e5 Bf5]]     jump to the position after the first moves, then play the rest
//   [[line here: Nf3 Nc6]]                 from the position on the player's board
//   [[arrows start e4 c6 d4 d5: c8f5 b7]]  arrows and circles on a position
export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const STUDY_TAG = /\[\[(line|arrows)\s+(start|here)\b([^:\]]*):\s*([^\]]*)\]\]/g;
const tokens = (s) => String(s || '').trim().split(/\s+/).filter(Boolean);

// The deepest named opening a sequence of positions passes through (book from buildBook).
export function namedOpening(book, fens) {
  if (!book) return null;
  let hit = null;
  for (const f of fens) {
    const b = book.get(f.split(' ').slice(0, 4).join(' '));
    if (b?.end) hit = { eco: b.eco, name: b.name };
  }
  return hit;
}

export async function resolveStudyTags(text, { hereFen, engine, book }) {
  const tags = [];
  const problems = [];
  const jobs = [];
  const out = text.replace(STUDY_TAG, (whole, kind, base, prefixText, body) => {
    const root = base === 'start' ? START_FEN : hereFen;
    if (!root) { problems.push(`${whole}: there is no board position for "here".`); return ''; }
    const pre = playLine(root, tokens(prefixText));
    if (!pre.ok) {
      problems.push(`${whole}: "${pre.failedAt}" is illegal after ${pre.played.map((p) => p.san).join(' ') || 'the start'} (legal moves there: ${pre.legal.slice(0, 30).join(' ')}).`);
      return '';
    }
    const fen = pre.fen;
    if (kind === 'arrows') {
      const shapes = tokens(body).filter((t) => /^[a-h][1-8]([a-h][1-8])?$/.test(t))
        .map((t) => ({ orig: t.slice(0, 2), dest: t.length === 4 ? t.slice(2, 4) : undefined }));
      tags.push({ kind, root, prefix: pre.played, fen, shapes, opening: namedOpening(book, pre.played.map((p) => p.fen)) });
      return `[[#${tags.length - 1}]]`;
    }
    const r = playLine(fen, tokens(body));
    if (!r.ok) {
      problems.push(`${whole}: "${r.failedAt}" is illegal after ${[...pre.played, ...r.played].map((p) => p.san).join(' ') || 'the start'} (legal moves there: ${r.legal.slice(0, 30).join(' ')}).`);
      return '';
    }
    if (!r.played.length) { problems.push(`${whole}: the line has no moves after the colon.`); return ''; }
    const tag = { kind, root, prefix: pre.played, fen, moves: r.played, opening: namedOpening(book, [...pre.played, ...r.played].map((p) => p.fen)) };
    tags.push(tag);
    jobs.push(endEval(r.fen, engine).then((e) => { tag.eval = e; }));
    return `[[#${tags.length - 1}]]`;
  });
  await Promise.all(jobs);
  return { text: out, tags, problems };
}

// Engine view of a position, as plain text for the check tool.
export async function describePosition(fen, engine, multipv = 3) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return 'Checkmate. No moves.';
  if (c.isDraw()) return 'Draw.';
  const lines = await engine.analyse(fen, { depth: 16, multipv });
  return lines.map((l, i) => `${i + 1}. ${fmt(whiteScore(fen, l))}  ${uciToSan(fen, l.pv, 8).join(' ')}`).join('\n');
}
