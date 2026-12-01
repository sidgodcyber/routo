/**
 * Routo's mark: a start stop joined to a destination ring, the same drawing
 * as the apps' icons (scripts/make-placeholder-icons.mjs), in brand green.
 */
export function RouteMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <rect width="100" height="100" rx="22" fill="#0B4D3F" />
      <line x1="30" y1="70" x2="68" y2="32" stroke="#fff" strokeWidth="8" strokeLinecap="round" />
      <circle cx="30" cy="70" r="10" fill="#fff" />
      <circle cx="68" cy="32" r="11" fill="none" stroke="#fff" strokeWidth="8" />
    </svg>
  );
}
