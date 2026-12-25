const TICK_THROTTLE_MS = 35;

let lastTickAt = 0;

function vibrate(durationMs: number) {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false;
  try {
    return navigator.vibrate(durationMs);
  } catch {
    return false;
  }
}

/** Subtle selection tick for scrubbing across points, stepping reasoning levels, or cycling overlaps. */
export function hapticTick(now = performance.now()) {
  if (now - lastTickAt < TICK_THROTTLE_MS) return false;
  lastTickAt = now;
  return vibrate(6);
}

/** Crisp confirmation pulse when engaging press-and-hold scrub or pinning via touch tap. */
export function hapticEngage(now = performance.now()) {
  lastTickAt = now;
  return vibrate(10);
}

/** Reset throttle state between unit tests. */
export function resetHaptics() {
  lastTickAt = 0;
}
