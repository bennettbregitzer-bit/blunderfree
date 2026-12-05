// Swipe down from the top of a page to refresh it, like a phone app. The page lock in
// styles.css turns off the browser's own bounce, so the gesture is drawn here instead.
import { useEffect, useRef, useState } from 'react';
import { tick } from './haptics.js';

export const PULL_AT = 64; // pixels of pull that count as "refresh"
const MAX = 110;

export function usePull(scroller, { enabled, onPull }) {
  const [pull, setPull] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const onPullRef = useRef(onPull);
  onPullRef.current = onPull;
  const busyRef = useRef(false);

  useEffect(() => {
    const el = scroller.current;
    if (!el || !enabled) return;
    let startY = null, dist = 0, armed = false;
    const down = (e) => {
      if (busyRef.current || el.scrollTop > 0 || e.touches.length !== 1) return;
      if (e.target.closest?.('.rr-board, input, textarea, select')) return;
      startY = e.touches[0].clientY; dist = 0; armed = false;
    };
    const move = (e) => {
      if (startY == null) return;
      const dy = e.touches[0].clientY - startY;
      if (dy <= 0 || el.scrollTop > 0) { if (dist) { dist = 0; setPull(0); setDragging(false); } return; }
      e.preventDefault();
      dist = Math.min(MAX, dy * 0.5);
      if (!armed && dist >= PULL_AT) { armed = true; tick(); } // a tap when it will refresh, like iOS
      else if (armed && dist < PULL_AT) armed = false;
      setDragging(true); setPull(dist);
    };
    const up = async () => {
      if (startY == null) return;
      startY = null; setDragging(false);
      if (dist < PULL_AT) { dist = 0; setPull(0); return; }
      dist = 0; busyRef.current = true; setBusy(true); setPull(PULL_AT);
      const t0 = Date.now();
      try { await onPullRef.current(); } catch {}
      await new Promise((r) => setTimeout(r, Math.max(0, 600 - (Date.now() - t0))));
      busyRef.current = false; setBusy(false); setPull(0);
    };
    el.addEventListener('touchstart', down, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', up);
    el.addEventListener('touchcancel', up);
    return () => {
      el.removeEventListener('touchstart', down);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', up);
      el.removeEventListener('touchcancel', up);
    };
  }, [enabled, scroller.current]);

  return { pull, dragging, busy };
}

// The little brass circle that turns as you pull, then spins while it checks.
export function PullIndicator({ pull, busy, dragging }) {
  if (!pull && !busy) return null;
  const ready = pull >= PULL_AT;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-center"
      style={{ transform: `translateY(${pull - 40}px)`, transition: dragging ? 'none' : 'transform .25s ease', opacity: Math.min(1, pull / PULL_AT) }}>
      <div className={`flex h-9 w-9 items-center justify-center rounded-full bg-[#1c1815] ring-1 ${ready || busy ? 'ring-[#c9a66b]/70' : 'ring-[#3b332c]'} shadow-lg`}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={ready || busy ? '#e3c891' : '#8f8374'} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
          className={busy ? 'animate-spin' : ''} style={busy ? undefined : { transform: `rotate(${pull * 3}deg)` }}>
          <path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v4h-4" />
        </svg>
      </div>
    </div>
  );
}
