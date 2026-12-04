import { badgeSvg, LABELS } from './labels.js';

export default function Badge({ cls, size = 18, className = '' }) {
  if (!LABELS[cls]) return null;
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={`shrink-0 ${className}`}
      aria-label={LABELS[cls].name} role="img" dangerouslySetInnerHTML={{ __html: badgeSvg(cls) }} />
  );
}
