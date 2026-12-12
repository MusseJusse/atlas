import { useEffect, useState } from 'preact/hooks';

/** Keep chart markup consistent until hydration can measure the actual viewport. */
export function useHydrated() {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  return hydrated;
}
