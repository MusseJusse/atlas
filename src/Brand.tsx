export function Brand() {
  return (
    <a href="/" aria-label="Atlas home" className="inline-flex min-h-11 shrink-0 items-center gap-1.5 text-fg">
      <svg width="39" height="30" viewBox="0 0 46 34" fill="currentColor" aria-hidden="true" className="phone:w-8 narrow:w-6">
        <circle cx="34" cy="9" r="7" fill="#fa703d" />
        <path d="M0 31 17 2l7 12 4-5 17 22zm9-8 9-6 5 3-6-12z" fillRule="evenodd" />
      </svg>
      <strong className="font-serif text-[31px] tracking-[-0.065em] phone:text-[26px] narrow:text-[23px]">Atlas</strong>
    </a>
  );
}
