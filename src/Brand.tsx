/** Shared wordmark for the benchmark workspace and its changelog. */
export function Brand() {
  return (
    <a href="/" aria-label="Atlas home" className="brand">
      <svg width="22" height="22" viewBox="0 0 26 26" fill="none" aria-hidden="true">
        <path d="M3 21V13M10 21V8M17 21V4M24 21V10" stroke="currentColor" strokeWidth="3.5" />
      </svg>
      <strong className="brand-name">Atlas</strong>
    </a>
  );
}
