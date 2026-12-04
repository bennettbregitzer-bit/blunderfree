import { useState } from 'react';
import { APP_NAME, APP_TAGLINE, REPO_URL } from '../core/brand.mjs';
import { chesscomArchives } from '../core/sources.mjs';

// First visit on the website: which accounts to pull games from. Saved on this device only.
export default function Welcome({ profile, onSave, onCancel }) {
  const [cc, setCc] = useState(profile?.chesscom || '');
  const [li, setLi] = useState(profile?.lichess || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    const chesscom = cc.trim() || null, lichess = li.trim() || null;
    if (!chesscom && !lichess) return setError('Add at least one username.');
    setBusy(true); setError(null);
    try {
      if (chesscom) await chesscomArchives(chesscom);
      if (lichess) {
        const r = await fetch(`https://lichess.org/api/user/${encodeURIComponent(lichess)}`);
        if (!r.ok) throw new Error(`Lichess has no player called ${lichess}.`);
      }
      onSave({ name: chesscom || lichess, chesscom, lichess });
    } catch (err) { setError(err.message); setBusy(false); }
  };

  const field = 'tap w-full rounded-xl border border-[#3b332c] bg-[#1c1815] px-3.5 text-[16px] text-[#ece4d8] placeholder:text-[#6f655a] focus:border-[#c9a66b]/70 focus:outline-none';
  return (
    <div className="mx-auto flex min-h-[calc(100dvh-64px)] max-w-[560px] flex-col justify-center px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-8">
      <p className="text-[11px] font-bold uppercase tracking-[.2em] text-[#c9a66b]">Free game review</p>
      <h1 className="mt-2 font-display text-[46px] leading-[1.02] text-[#f1e9dc] lg:text-[58px]">{onCancel ? 'Your accounts' : `Welcome to ${APP_NAME}`}</h1>
      {!onCancel && <p className="mt-3 text-[15px] leading-relaxed text-[#a09382]">{APP_TAGLINE}</p>}

      <form onSubmit={submit} className="mt-7 space-y-3">
        <label className="block">
          <span className="mb-1.5 block text-[12px] font-semibold uppercase tracking-[.12em] text-[#8f8374]">chess.com username</span>
          <input value={cc} onChange={(e) => setCc(e.target.value)} placeholder="e.g. hikaru" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={field} />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-[12px] font-semibold uppercase tracking-[.12em] text-[#8f8374]">Lichess username</span>
          <input value={li} onChange={(e) => setLi(e.target.value)} placeholder="optional" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={field} />
        </label>
        {error && <p className="text-[14px] text-[#e0646a]">{error}</p>}
        <div className="flex gap-2 pt-1">
          <button disabled={busy} className="tap flex-1 rounded-xl bg-[#c9a66b] text-[15px] font-semibold text-[#1a1410] transition hover:brightness-110 disabled:opacity-50">
            {busy ? 'Checking…' : onCancel ? 'Save' : 'Show my games'}
          </button>
          {onCancel && <button type="button" onClick={onCancel} className="tap rounded-xl px-4 text-[14px] font-semibold text-[#a09382] ring-1 ring-[#3b332c] hover:text-[#ece4d8]">Cancel</button>}
        </div>
      </form>

      <div className="mt-8 space-y-2 border-t border-[#2e2722] pt-5 text-[13px] leading-relaxed text-[#7d7266]">
        <p>No account and no sign-in. Your games come straight from chess.com and Lichess, Stockfish reviews them inside this browser, and the results stay on this device.</p>
        <p>Want an AI coach that explains every move and answers questions?{' '}
          {REPO_URL ? <a href={REPO_URL} className="text-[#c9a66b] underline">Run {APP_NAME} on your own computer</a> : `Run ${APP_NAME} on your own computer`} and connect your own AI.</p>
      </div>
    </div>
  );
}
