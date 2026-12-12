import { createElement, options, type ComponentType } from 'preact';
import type { FC } from 'react';

const svgPropMap: Record<string, string> = {
  strokeWidth: 'stroke-width',
  strokeLinecap: 'stroke-linecap',
  strokeLinejoin: 'stroke-linejoin',
  strokeDasharray: 'stroke-dasharray',
  strokeOpacity: 'stroke-opacity',
  fillOpacity: 'fill-opacity',
  textAnchor: 'text-anchor',
  pointerEvents: 'pointer-events',
  fontSize: 'font-size',
  fontWeight: 'font-weight',
  dominantBaseline: 'dominant-baseline',
  clipPath: 'clip-path',
  fillRule: 'fill-rule',
  clipRule: 'clip-rule',
};

const unitless = /^(?:opacity|zIndex|flex|flexGrow|flexShrink|fontWeight|lineHeight|order|zoom|fillOpacity|strokeOpacity)$/;

const prevVnode = options.vnode;
options.vnode = (vnode) => {
  if (typeof vnode.type === 'string' && vnode.props) {
    const props = vnode.props as Record<string, unknown>;
    for (const key in props) {
      const mapped = svgPropMap[key];
      if (mapped !== undefined && !(mapped in props)) {
        props[mapped] = props[key];
        delete props[key];
      }
    }
    const style = props.style;
    if (style && typeof style === 'object') {
      const s = style as Record<string, unknown>;
      for (const k in s) {
        const v = s[k];
        if (typeof v === 'number' && v !== 0 && !k.startsWith('--') && !unitless.test(k)) {
          s[k] = `${v}px`;
        }
      }
    }
  }
  prevVnode?.(vnode);
};

function shallowDiff(a: Record<string, unknown>, b: Record<string, unknown>) {
  for (const k in a) if (a[k] !== b[k]) return true;
  for (const k in b) if (!(k in a)) return true;
  return false;
}

export function memo<P extends object>(Comp: FC<P>): FC<P> {
  function Memoed(this: { props: P; shouldComponentUpdate?: (next: P) => boolean }, props: P) {
    this.shouldComponentUpdate = (next) => shallowDiff(this.props as Record<string, unknown>, next as Record<string, unknown>);
    return createElement(Comp as unknown as ComponentType<P>, props);
  }
  (Memoed as unknown as { prototype: { isReactComponent: boolean } }).prototype.isReactComponent = true;
  return Memoed as unknown as FC<P>;
}
