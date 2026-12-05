// A segmented control: one row of options, one selected. Replaces pill buttons.
// Scrolls sideways on a narrow phone rather than wrapping.
export default function Segments({ items, value, onChange, size = 'md', label }) {
  return (
    <div className="scroll-thin -mx-1 overflow-x-auto px-1" role="radiogroup" aria-label={label}>
      <div className="inline-flex gap-0.5 rounded-lg bg-surface-2 p-0.5 ring-1 ring-line">
        {items.map(([k, text]) => (
          <button key={k} role="radio" aria-checked={value === k} onClick={() => onChange(k)}
            className={`tap shrink-0 whitespace-nowrap rounded-md px-3.5 font-semibold transition-colors duration-150 ${size === 'sm' ? 'text-[13px]' : 'text-[14px]'} ${value === k ? 'bg-surface-3 text-ink shadow-[inset_0_0_0_1px_var(--color-line-2)]' : 'text-ink-3 hover:text-ink-2'}`}>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
