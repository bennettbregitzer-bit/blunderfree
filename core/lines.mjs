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
    jobs.push((async () => {
      const end = new Chess(r.fen);
      if (end.isCheckmate()) tag.eval = { mate: 0, text: 'checkmate' };
      else if (end.isDraw()) tag.eval = { cp: 0, text: 'draw' };
      else {
        const [best] = await engine.analyse(r.fen, { depth: 14 });
        const ws = whiteScore(r.fen, best);
        tag.eval = { ...ws, text: fmt(ws) };
      }
    })());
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
