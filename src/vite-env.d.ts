/// <reference types="vite/client" />

declare module 'virtual:benchmarks' {
  const snapshot: import('./data/schema').Snapshot;
  export default snapshot;
}

declare module 'virtual:changelog' {
  const summary: import('./data/changelog').ChangeSummary;
  export default summary;
}

declare module 'virtual:changelog-archive-url' {
  const url: string;
  export default url;
}

declare module 'virtual:subscriptions' {
  const snapshot: import('./data/subscription-schema').SubscriptionSnapshot;
  export default snapshot;
}
