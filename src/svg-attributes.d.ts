// Preact sets SVG props with setAttribute, and SVG attribute names are case-sensitive, so focusable
// SVG elements need lowercase `tabindex`. Firefox and WebKit ignore `tabIndex` there.
export {};

declare module 'react' {
  interface SVGAttributes<T> {
    tabindex?: number;
  }
}
