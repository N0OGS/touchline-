import test from 'node:test';
import assert from 'node:assert/strict';
import { isHapticSupported, triggerHaptic, setHapticEnabled, isHapticEnabled } from './haptics';

test('isHapticSupported - gracefully handles non-browser environment', () => {
  assert.equal(typeof isHapticSupported(), 'boolean');
});

test('triggerHaptic - safely executes without throwing exceptions in non-browser context', () => {
  assert.doesNotThrow(() => {
    triggerHaptic('light');
    triggerHaptic('heavy');
    triggerHaptic('success');
  });
});
