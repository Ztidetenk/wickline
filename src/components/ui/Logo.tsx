/** A W cut like two candle troughs, with a lit wick rising from the centre peak. */
export function Logo({ size = 20, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden className={`logo ${className}`}>
      <path pathLength={1} d="M2.5 9 7 21 12 11.2 17 21 21.5 9" stroke="currentColor" strokeWidth="2.6" strokeMiterlimit="10" />
      <path pathLength={1} d="M12 2v6" stroke="var(--color-ember)" strokeWidth="2.6" />
    </svg>
  );
}

/** Ember's mark: a faceted flame. */
export function EmberMark({ size = 14, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden className={`ember-mark shrink-0 text-ember ${className}`}>
      <path d="M8 .5 13 9l-5 6.5L3 9Z" fill="currentColor" opacity=".45" />
      <path d="M8 .5V8L5.4 10.4 8 15.5 3 9Z" fill="currentColor" />
      <path d="M8 8l2.6 2.4L8 15.5 5.4 10.4Z" fill="currentColor" />
    </svg>
  );
}
