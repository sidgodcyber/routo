/**
 * Doorway's mark: the connection loop with a pin on Midnight Navy, the same
 * drawing as the apps' icons (design/doorway-mark.svg).
 */
export function RouteMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 1024 1024" aria-hidden="true">
      <rect width="1024" height="1024" rx="224" fill="#10264A" />
      <g fill="none" strokeLinecap="round" strokeWidth="76">
        <path d="M512 600 C632 440 858 440 858 600 C858 760 632 760 512 600" stroke="#168C88" />
        <path d="M512 600 C392 440 166 440 166 600 C166 760 392 760 512 600" stroke="#FFFFFF" />
      </g>
      <path d="M746 226 a88 88 0 0 1 88 88 c0 64 -58 112 -88 162 c-30 -50 -88 -98 -88 -162 a88 88 0 0 1 88 -88 z" fill="#168C88" />
      <circle cx="746" cy="312" r="32" fill="#10264A" />
    </svg>
  );
}
