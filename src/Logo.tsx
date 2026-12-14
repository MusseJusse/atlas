import type { Model } from './models';

const logos = new Set([
  'openai',
  'anthropic',
  'google',
  'xai',
  'meta',
  'kimi',
  'zai',
  'deepseek',
  'xiaomi',
]);
const monochrome = new Set(['openai', 'anthropic', 'xai', 'zai']);

export function Logo({ model, size = 15, tint = false }: { model: Model; size?: number; tint?: boolean }) {
  if (tint && monochrome.has(model.lab)) {
    return <span aria-hidden="true" style={{
      width: size, height: size, background: 'currentColor', mask: `url(/logos/${model.lab}.svg) center / contain no-repeat`,
    }} />;
  }
  return logos.has(model.lab) ? (
    <img
      className={`shrink-0 object-contain align-middle group-[:not([aria-pressed=true])]:opacity-40 group-aria-pressed:opacity-100 group-hover:opacity-100 ${monochrome.has(model.lab) ? 'logo-mono' : ''}`}
      src={`/logos/${model.lab}.svg`}
      width={size}
      height={size}
      alt=""
    />
  ) : (
    <span
      className="shrink-0 object-contain align-middle group-[:not([aria-pressed=true])]:opacity-40 group-aria-pressed:opacity-100 group-hover:opacity-100 inline-flex items-center justify-center rounded-[3px] bg-hover font-semibold text-fg-2 leading-none"
      style={{ width: size, height: size, fontSize: size * 0.65 }}
      aria-hidden="true"
    >
      {model.labName[0]}
    </span>
  );
}

const openaiPath =
  'M37 2C46-1 55 2 61 8C70 6 79 8 85 15C92 21 94 31 92 39V39C98 45 101 54 99 63C96 72 89 79 81 81C79 89 72 96 63 99C54 101 45 98 39 92C31 94 21 92 15 85C8 79 6 70 8 61C2 55-1 46 2 37C4 28 11 22 19 19C22 11 28 4 37 2ZM67 75C67 76 67 77 66 78L45 90C49 93 56 95 62 93C70 91 76 83 76 75V53C76 52 76 52 75 51L67 47V75ZM37 77C36 78 35 78 34 77L13 65C12 71 14 77 19 82H19C25 88 34 89 42 85L60 74C61 74 61 73 61 72V63L37 77ZM66 29C65 29 64 29 64 29L56 34L80 48C81 49 82 50 82 50V75C87 72 91 68 93 62C95 53 92 44 84 40L66 29ZM18 26C13 28 9 33 7 39C5 47 9 56 16 60L34 71C35 71 36 71 36 71L44 67L20 52C19 52 18 51 18 50V26ZM39 44V57L50 63L61 57V44L50 37L39 44ZM55 11C51 7 45 6 39 7C30 9 24 17 24 26V47C24 48 25 48 25 49L33 53V25C33 24 34 23 34 23L55 11ZM82 19C75 12 66 11 58 16L40 26C39 27 39 27 39 28V37L63 23C64 22 65 22 66 23L87 35C88 29 86 23 82 19H82Z';
const anthropicPath =
  'M13.827 3.52h3.603L24 20h-3.603l-6.57-16.48zm-7.258 0h3.767L16.906 20h-3.674l-1.343-3.461H5.017l-1.344 3.46H0L6.57 3.522zm4.132 9.959L8.453 7.687 6.205 13.48H10.7z';

export function SvgLogo({
  model,
  x,
  y,
  size = 16,
}: {
  model: Model;
  x: number;
  y: number;
  size?: number;
}) {
  if (model.lab === 'openai') {
    return (
      <g transform={`translate(${x},${y}) scale(${size / 100})`}>
        <path d={openaiPath} fill="var(--fg)" fillRule="evenodd" />
      </g>
    );
  }
  if (model.lab === 'anthropic') {
    return (
      <g transform={`translate(${x},${y}) scale(${size / 24})`}>
        <path d={anthropicPath} fill="var(--fg)" fillRule="evenodd" />
      </g>
    );
  }
  if (model.lab === 'google') {
    return (
      <g transform={`translate(${x},${y}) scale(${size / 24})`}>
        <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.4H12v4.5h6.5a5.5 5.5 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z" />
        <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-3l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.2 0-5.8-2.1-6.8-5H1.2v3.1A12 12 0 0 0 12 24z" />
        <path fill="#FBBC05" d="M5.2 14.2a7.2 7.2 0 0 1 0-4.4V6.7H1.2a12 12 0 0 0 0 10.6l4-3.1z" />
        <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.2 6.7l4 3.1c1-2.9 3.6-5 6.8-5z" />
      </g>
    );
  }
  return logos.has(model.lab) ? (
    <image
      className={monochrome.has(model.lab) ? 'logo-mono' : undefined}
      href={`/logos/${model.lab}.svg`}
      x={x}
      y={y}
      width={size}
      height={size}
    />
  ) : (
    // A rounded chip, like the HTML Logo, so a lab initial never reads as a reasoning letter.
    <g>
      <rect x={x} y={y} width={size} height={size} rx={3} fill="var(--hover)" />
      <text
        x={x + size / 2}
        y={y + size * 0.74}
        textAnchor="middle"
        fill="var(--fg-2)"
        fontSize={size * 0.65}
        fontWeight={600}
      >
        {model.labName[0]}
      </text>
    </g>
  );
}
