export const loadChangelog = () => import('./Changelog');
export const loadEfficiency = () => import('./Efficiency');
export const loadVibes = () => import('./Vibes');

export function preloadSection(href: string) {
  if (href === '?page=changelog') void loadChangelog().catch(() => {});
  else if (href === '?page=efficiency') void loadEfficiency().catch(() => {});
  else if (href === '?page=vibes') void loadVibes().catch(() => {});
}
