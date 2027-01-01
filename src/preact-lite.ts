import { options } from 'preact';

// Components use React's types and prop names. This maps the few that Preact passes to the DOM unchanged.
const svgProp = /^(?:stroke|fill|text|font|clip|dominant|pointer)[A-Z]/;
const unitless = /^(?:opacity|zIndex|flex|flexGrow|flexShrink|fontWeight|lineHeight|order|zoom|fillOpacity|strokeOpacity)$/;
const eventProps: Partial<Record<string, string>> = { onFocus: 'onFocusIn', onBlur: 'onFocusOut' };
const textInput = { onChange: 'onInput' };

function withUnits(style: object) {
  return Object.fromEntries(Object.entries(style).map(([name, value]: [string, unknown]) =>
    [name, typeof value === 'number' && value !== 0 && !name.startsWith('--') && !unitless.test(name) ? `${value}px` : value]));
}

const previous = options.vnode?.bind(options);
options.vnode = (vnode) => {
  if (typeof vnode.type === 'string') {
    const names = vnode.type === 'input' || vnode.type === 'textarea' ? { ...eventProps, ...textInput } : eventProps;
    const props = Object.entries(vnode.props).map(([name, value]: [string, unknown]) => [
      svgProp.test(name) ? name.replace(/[A-Z]/g, '-$&').toLowerCase() : names[name] ?? name,
      name === 'style' && typeof value === 'object' && value ? withUnits(value) : value,
    ]);
    vnode.props = { ...Object.fromEntries(props), children: vnode.props.children };
  }
  previous?.(vnode);
};
