// Preact sets SVG props with setAttribute, and SVG attribute names are case-sensitive, so focusable
// SVG elements need lowercase `tabindex`. Firefox and WebKit ignore `tabIndex` there.
export {};

declare module 'react' {
  interface SVGAttributes<T> {
    tabindex?: number;
  }
  /** The custom properties that components set inline. */
  interface CSSProperties {
    '--accent'?: string;
    '--ink'?: string;
    '--model-color'?: string;
    '--x'?: string;
  }
}
