import type { Model } from './models';

const logos = new Set(['openai', 'anthropic', 'google', 'xai', 'meta', 'kimi', 'zai', 'deepseek', 'xiaomi']);
const monochrome = new Set(['openai', 'anthropic', 'xai', 'zai']);
const shared = 'shrink-0 align-middle group-[:not([aria-pressed=true])]:opacity-80 group-hover:opacity-100';

/** A lab's mark, or its initial. `tint` gives single-colour marks the text colour. */
export function Logo({ model: { lab, labName }, size = 15, tint = false }: { model: Model; size?: number; tint?: boolean }) {
  if (!logos.has(lab)) {
    return (
      <span className={`${shared} inline-flex items-center justify-center rounded-[4px] bg-surface ring-1 ring-inset ring-line font-semibold text-fg-2 leading-none`}
        style={{ width: size, height: size, fontSize: size * 0.62 }} aria-hidden="true">
        {labName[0]}
      </span>
    );
  }
  if (tint && monochrome.has(lab))
    return <span aria-hidden="true" style={{ width: size, height: size, background: 'currentColor', mask: `url(/logos/${lab}.svg) center / contain no-repeat` }} />;
  return <img className={`${shared} object-contain ${monochrome.has(lab) ? 'logo-mono' : ''}`} src={`/logos/${lab}.svg`} width={size} height={size} alt="" />;
}

// Inlined because an SVG <image> can't take the text colour.
const inkMarks: Partial<Record<string, { box: number; path: string }>> = {
  openai: { box: 100, path: 'M37 2C46-1 55 2 61 8C70 6 79 8 85 15C92 21 94 31 92 39V39C98 45 101 54 99 63C96 72 89 79 81 81C79 89 72 96 63 99C54 101 45 98 39 92C31 94 21 92 15 85C8 79 6 70 8 61C2 55-1 46 2 37C4 28 11 22 19 19C22 11 28 4 37 2ZM67 75C67 76 67 77 66 78L45 90C49 93 56 95 62 93C70 91 76 83 76 75V53C76 52 76 52 75 51L67 47V75ZM37 77C36 78 35 78 34 77L13 65C12 71 14 77 19 82H19C25 88 34 89 42 85L60 74C61 74 61 73 61 72V63L37 77ZM66 29C65 29 64 29 64 29L56 34L80 48C81 49 82 50 82 50V75C87 72 91 68 93 62C95 53 92 44 84 40L66 29ZM18 26C13 28 9 33 7 39C5 47 9 56 16 60L34 71C35 71 36 71 36 71L44 67L20 52C19 52 18 51 18 50V26ZM39 44V57L50 63L61 57V44L50 37L39 44ZM55 11C51 7 45 6 39 7C30 9 24 17 24 26V47C24 48 25 48 25 49L33 53V25C33 24 34 23 34 23L55 11ZM82 19C75 12 66 11 58 16L40 26C39 27 39 27 39 28V37L63 23C64 22 65 22 66 23L87 35C88 29 86 23 82 19H82Z' },
  anthropic: { box: 24, path: 'M13.827 3.52h3.603L24 20h-3.603l-6.57-16.48zm-7.258 0h3.767L16.906 20h-3.674l-1.343-3.461H5.017l-1.344 3.46H0L6.57 3.522zm4.132 9.959L8.453 7.687 6.205 13.48H10.7z' },
};

/** The same mark inside a chart's SVG. */
export function SvgLogo({ model: { lab, labName }, x, y, size }: { model: Model; x: number; y: number; size: number }) {
  const ink = inkMarks[lab];
  if (ink) return <path d={ink.path} transform={`translate(${x},${y}) scale(${size / ink.box})`} fill="var(--fg)" fillRule="evenodd" />;
  if (logos.has(lab)) return <image className={monochrome.has(lab) ? 'logo-mono' : undefined} href={`/logos/${lab}.svg`} x={x} y={y} width={size} height={size} />;
  return (
    // A rounded chip, so a lab initial never reads as a reasoning letter.
    <g>
      <rect x={x} y={y} width={size} height={size} rx={3} fill="var(--hover)" />
      <text x={x + size / 2} y={y + size * 0.74} textAnchor="middle" fill="var(--fg-2)" fontSize={size * 0.65} fontWeight={600}>{labName[0]}</text>
    </g>
  );
}
