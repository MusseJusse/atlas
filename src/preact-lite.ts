import { createElement, options, type ComponentType } from 'preact';
import type { FC } from 'react';

const svgAttr = /^(?:stroke|fill|text|font|clip|dominant|pointer)[A-Z]/;
const upper = /[A-Z]/g;
const unitless = /^(?:opacity|zIndex|flex|flexGrow|flexShrink|fontWeight|lineHeight|order|zoom|fillOpacity|strokeOpacity)$/;
const nonTextInput = /^(?:checkbox|radio|file)$/;

const prevVnode = options.vnode;
options.vnode = (vnode) => {
  if (typeof vnode.type === 'string' && vnode.props) {
    const type = vnode.type;
    const props = vnode.props as Record<string, unknown>;
    if ((type === 'input' || type === 'textarea') && props.onChange && !props.onInput && !nonTextInput.test(String(props.type ?? ''))) {
      props.onInput = props.onChange;
      delete props.onChange;
    }
    if (props.onFocus && !props.onFocusIn) {
      props.onFocusIn = props.onFocus;
      delete props.onFocus;
    }
    if (props.onBlur && !props.onFocusOut) {
      props.onFocusOut = props.onBlur;
      delete props.onBlur;
    }
    for (const key in props) {
      if (svgAttr.test(key)) {
        const mapped = key.replace(upper, '-$&').toLowerCase();
        if (!(mapped in props)) {
          props[mapped] = props[key];
          delete props[key];
        }
      }
    }
    const style = props.style;
    if (style && typeof style === 'object') {
      // Copy first, since callers share style objects and still read their numbers.
      const s = (props.style = { ...style }) as Record<string, unknown>;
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

const runTransition = (callback: () => void) => {
  callback();
};

export function useDeferredValue<T>(value: T): T {
  return value;
}

export function useTransition(): [boolean, (callback: () => void) => void] {
  return [false, runTransition];
}

export function flushSync<R>(callback: () => R): R {
  let flush: (() => void) | undefined;
  const prev = options.debounceRendering;
  options.debounceRendering = (cb) => {
    flush = cb;
  };
  try {
    const result = callback();
    if (flush) flush();
    return result;
  } finally {
    options.debounceRendering = prev;
  }
}
