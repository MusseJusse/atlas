import { afterEach, expect, it, vi } from 'vitest';
import { hapticEngage, hapticTick, resetHaptics } from './haptics';

const originalNavigator = globalThis.navigator;

afterEach(() => {
  resetHaptics();
  Object.defineProperty(globalThis, 'navigator', { value: originalNavigator, configurable: true });
});

it('vibrates subtly on tick and throttles rapid scrub pulses', () => {
  const vibrate = vi.fn(() => true);
  Object.defineProperty(globalThis, 'navigator', { value: { vibrate }, configurable: true });

  expect(hapticTick(100)).toBe(true);
  expect(vibrate).toHaveBeenCalledWith(6);

  // Within the 35ms throttle window: suppressed.
  expect(hapticTick(120)).toBe(false);
  expect(vibrate).toHaveBeenCalledTimes(1);

  // Past the throttle window: fires again.
  expect(hapticTick(140)).toBe(true);
  expect(vibrate).toHaveBeenCalledTimes(2);

  // Engage fires immediately with a slightly firmer pulse and updates throttle timestamp.
  expect(hapticEngage(150)).toBe(true);
  expect(vibrate).toHaveBeenLastCalledWith(10);
  expect(hapticTick(165)).toBe(false);
});

it('degrades gracefully when navigator.vibrate is missing or throws', () => {
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
  expect(hapticTick(100)).toBe(false);
  expect(hapticEngage(200)).toBe(false);

  const vibrate = vi.fn(() => {
    throw new Error('Blocked');
  });
  Object.defineProperty(globalThis, 'navigator', { value: { vibrate }, configurable: true });
  expect(hapticTick(300)).toBe(false);
  expect(hapticEngage(400)).toBe(false);
});
