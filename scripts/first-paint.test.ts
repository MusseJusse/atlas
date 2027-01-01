import { expect, it } from 'vitest';
import { injectFirstPaint } from './first-paint';

const template = '<link rel="stylesheet" href="/assets/app.css"><div id="root"></div>';

it('injects markup and CSS without interpreting replacement characters', () => {
  expect(injectFirstPaint(template, '<main>$&</main>', 'a::after{content:"$&"}'))
    .toBe('<style>a::after{content:"$&"}</style><div id="root"><main>$&</main></div>');
});

it('fails on template drift, missing markup, and missing CSS instead of silently degrading', () => {
  const inject = (html: string, markup = '<main/>', css = 'a{}') => () => injectFirstPaint(html, markup, css);
  for (const attempt of [inject(template.replace('root', 'app')), inject(template + template), inject('<div id="root"></div>'), inject(template, ''), inject(template, undefined, '')])
    expect(attempt).toThrow('First paint needs');
});
