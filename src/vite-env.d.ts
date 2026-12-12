/// <reference types="vite/client" />

declare module 'virtual:benchmarks' {
  const snapshot: import('./data/schema').Snapshot;
  export default snapshot;
}

declare module 'virtual:benchmarks-core' {
  const snapshot: import('./data/schema').Snapshot;
  export default snapshot;
}

declare module 'virtual:benchmarks-efficiency' {
  const snapshot: import('./data/schema').Snapshot;
  export default snapshot;
}

declare module 'virtual:benchmarks-vibes' {
  const snapshot: import('./data/schema').Snapshot;
  export default snapshot;
}

declare module 'virtual:changelog' {
  const history: import('./data/changelog').SummaryChangeHistory;
  export default history;
}

declare module 'virtual:changelog-archive-url' {
  const url: string;
  export default url;
}

declare module 'virtual:subscriptions' {
  const snapshot: import('./data/subscription-schema').SubscriptionSnapshot;
  export default snapshot;
}
