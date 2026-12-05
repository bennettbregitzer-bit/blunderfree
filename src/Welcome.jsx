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

  const field = 'tap w-full rounded-lg border border-line-2 bg-surface-2 px-3.5 text-[16px] text-ink placeholder:text-ink-3 focus:border-accent/70 focus:outline-none';
  return (
    <div className="mx-auto flex min-h-full max-w-[560px] flex-col justify-center px-5 pb-[max(2rem,env(safe-area-inset-bottom))] pt-8">
      <h1 className="text-[34px] font-bold leading-[1.08] tracking-[-0.025em] text-ink lg:text-[44px]">{onCancel ? 'Your accounts' : `Welcome to ${APP_NAME}`}</h1>
      {!onCancel && <p className="mt-3 text-[17px] leading-relaxed text-ink-2">Free game review. {APP_TAGLINE}</p>}

      <form onSubmit={submit} className="mt-7 space-y-3">
        <label className="block">
          <span className="mb-1.5 block text-[14px] font-semibold text-ink-2">chess.com username</span>
          <input value={cc} onChange={(e) => setCc(e.target.value)} placeholder="e.g. hikaru" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={field} />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-[14px] font-semibold text-ink-2">Lichess username</span>
          <input value={li} onChange={(e) => setLi(e.target.value)} placeholder="optional" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={field} />
        </label>
        {error && <p className="text-[14px] text-loss">{error}</p>}
        <div className="flex gap-2 pt-1">
          <button disabled={busy} className="tap flex-1 rounded-lg bg-accent text-[16px] font-semibold text-on-accent transition duration-150 hover:brightness-110 disabled:opacity-50">
            {busy ? 'Checking…' : onCancel ? 'Save' : 'Show my games'}
          </button>
          {onCancel && <button type="button" onClick={onCancel} className="tap rounded-lg px-4 text-[15px] font-semibold text-ink-2 ring-1 ring-line-2 hover:text-ink">Cancel</button>}
        </div>
      </form>

      <div className="mt-8 space-y-2 border-t border-line pt-5 text-[15px] leading-relaxed text-ink-3">
        <p>No account and no sign-in. Your games come straight from chess.com and Lichess, Stockfish reviews them inside this browser, and the results stay on this device.</p>
        <p>Want an AI coach that explains every move and answers questions?{' '}
          {REPO_URL ? <a href={REPO_URL} className="text-ink-2 underline decoration-line-2 underline-offset-[3px] hover:text-ink">Run {APP_NAME} on your own computer</a> : `Run ${APP_NAME} on your own computer`} and connect your own AI.</p>
      </div>
    </div>
  );
}
