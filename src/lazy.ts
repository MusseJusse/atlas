import { useEffect, useState } from 'preact/hooks';

/** A lazy chunk: `load` imports it once and retries after a failure, `get` reads it synchronously once loaded. */
export function lazyModule<Module>(importer: () => Promise<Module>) {
  let loaded: Module | null = null;
  let pending: Promise<Module> | null = null;
  return {
    get: () => loaded,
    load: () =>
      (pending ??= importer().then(
        (mod) => (loaded = mod),
        (error) => {
          pending = null;
          throw error;
        },
      )),
  };
}

/**
 * Load a lazy chunk while `need` is truthy. A new `need` value retries a failed load.
 * `warm` starts loading early, for hover or focus, and is undefined once loaded.
 */
export function useLazyModule<Module>(
  { get, load }: { get: () => Module | null; load: () => Promise<Module> },
  need: unknown,
) {
  const [mod, setMod] = useState(get);
  useEffect(() => {
    if (!need || mod) return;
    let active = true;
    void load().then((loaded) => { if (active) setMod(() => loaded); });
    return () => { active = false; };
  }, [need, mod]);
  const warm = !mod ? () => void load().then((loaded) => setMod(() => loaded)).catch(() => {}) : undefined;
  return [mod, warm] as const;
}

/** A value that a lazy chunk registers when it loads. Later registrations are ignored. */
export function lateStore<Value extends object>() {
  let value: Value | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    register(next: Value) {
      if (value) return;
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** Read a late store and rerender once its value arrives. */
export function useLateStore<Value extends object>(store: ReturnType<typeof lateStore<Value>>) {
  const [value, setValue] = useState(store.get);
  useEffect(() => store.subscribe(() => setValue(store.get)), [store]);
  return value;
}
