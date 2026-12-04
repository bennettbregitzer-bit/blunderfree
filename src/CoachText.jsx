// Renders coach text: paragraphs, **bold**, and [[#n]] tokens as buttons that play on the board.
export function lineLabel(fen, moves, max = 6) {
  const [, turn, , , , full] = fen.split(' ');
  let n = Number(full) || 1;
  let white = turn === 'w';
  const out = [];
  moves.slice(0, max).forEach((m, i) => {
    if (white) out.push(`${n}. ${m.san}`);
    else out.push(i === 0 ? `${n}... ${m.san}` : m.san);
    if (!white) n++;
    white = !white;
  });
  return out.join(' ') + (moves.length > max ? ' …' : '');
}

function Chip({ tag, active, onClick }) {
  if (tag.kind === 'arrows') {
    return (
      <button onClick={onClick}
        className={`tap mx-0.5 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 align-middle text-[12.5px] font-medium transition-colors ${
          active ? 'border-[#c9a66b] bg-[#c9a66b]/20 text-[#f1dfb8]' : 'border-[#c9a66b]/40 bg-[#c9a66b]/10 text-[#e3c891] hover:bg-[#c9a66b]/20'}`}>
        <svg width="12" height="12" viewBox="0 0 12 12"><path d="M1 11L10 2M5 2h5v5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        Show on board
      </button>
    );
  }
  return (
    <button onClick={onClick}
      className={`tap group my-1 flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors ${
        active ? 'border-[#c9a66b] bg-[#c9a66b]/15' : 'border-[#3b332c] bg-[#1c1815] hover:border-[#c9a66b]/60'}`}>
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#c9a66b] text-[#1a1410]">
        <svg width="10" height="10" viewBox="0 0 10 10"><path d="M2 1l7 4-7 4z" fill="currentColor" /></svg>
      </span>
      <span className="min-w-0 flex-1 truncate font-medium tabular-nums text-[13px] text-[#ece4d8]">{lineLabel(tag.fen, tag.moves)}</span>
      {tag.eval?.text && <span className="shrink-0 rounded bg-black/30 px-1.5 py-0.5 text-[11.5px] font-semibold tabular-nums text-[#c9bfae]">{tag.eval.text}</span>}
    </button>
  );
}

function inline(text, key) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**')
      ? <strong key={`${key}-${i}`} className="font-semibold text-[#f3e6cc]">{part.slice(2, -2)}</strong>
      : part);
}

export default function CoachText({ text, tags = [], activeTag, onTag, streaming }) {
  const paragraphs = String(text || '').split(/\n{2,}/).filter((p) => p.trim());
  return (
    <div className={`space-y-2.5 text-[14px] leading-relaxed text-[#ddd3c4] ${streaming ? 'caret' : ''}`}>
      {paragraphs.map((p, pi) => {
        // Hide half-written tags while streaming.
        const clean = p.replace(/\[\[(?!#)[^\]]*(\]\])?/g, '');
        const parts = clean.split(/(\[\[#\d+\]\])/g);
        const onlyChip = parts.filter((x) => x.trim()).length === 1 && /^\[\[#\d+\]\]$/.test(clean.trim());
        return (
          <div key={pi} className={onlyChip ? '' : 'whitespace-pre-line'}>
            {parts.map((part, i) => {
              const m = part.match(/^\[\[#(\d+)\]\]$/);
              if (!m) return <span key={i}>{inline(part, `${pi}-${i}`)}</span>;
              const tag = tags[Number(m[1])];
              return tag ? <Chip key={i} tag={tag} active={activeTag === tag} onClick={() => onTag(tag)} /> : null;
            })}
          </div>
        );
      })}
    </div>
  );
}
