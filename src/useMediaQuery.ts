import { useLayoutEffect, useState } from 'preact/hooks';

export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(false);
  useLayoutEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const media = matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);
  return matches;
}
