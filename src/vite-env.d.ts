/// <reference types="vite/client" />

declare module 'virtual:benchmarks' {
  const snapshot: import('./data/schema').Snapshot;
  export default snapshot;
}

declare module 'virtual:changelog' {
  const history: import('./data/changelog').SummaryChangeHistory;
  export default history;
}

declare module 'virtual:changelog-archive' {
  const archive: import('./data/changelog').ChangelogArchive;
  export default archive;
}

declare module 'virtual:subscriptions' {
  const snapshot: import('./data/subscription-schema').SubscriptionSnapshot;
  export default snapshot;
}
