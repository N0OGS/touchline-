import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  shouldShowLaunchSplash,
  getLaunchSplashDurationMs,
  LAUNCH_SPLASH_DURATION_MS,
  LAUNCH_SPLASH_REDUCED_DURATION_MS,
} from './launchSplash';

describe('Launch Splash Decision Logic', () => {
  it('shows launch animation every time the app is opened regardless of prior visits', () => {
    assert.equal(shouldShowLaunchSplash({ search: '', storageValue: null }), true);
    assert.equal(shouldShowLaunchSplash({ search: '', storageValue: 'seen' }), true);
    assert.equal(shouldShowLaunchSplash({ search: '', storageValue: '1' }), true);
    assert.equal(shouldShowLaunchSplash({ search: '?tab=home' }), true);
  });

  it('respects ?autostart=1 and ?skip_splash=1 unless ?splash=1 is requested', () => {
    assert.equal(
      shouldShowLaunchSplash({ search: '?autostart=1', storageValue: null }),
      false
    );
    assert.equal(
      shouldShowLaunchSplash({ search: '?skip_splash=1', storageValue: 'seen' }),
      false
    );
    assert.equal(
      shouldShowLaunchSplash({ search: '?splash=1', storageValue: 'seen' }),
      true
    );
    assert.equal(
      shouldShowLaunchSplash({ search: '?autostart=1&splash=1', storageValue: 'seen' }),
      true
    );
  });

  it('returns reduced duration when prefers-reduced-motion is active', () => {
    assert.equal(getLaunchSplashDurationMs(false), LAUNCH_SPLASH_DURATION_MS);
    assert.equal(getLaunchSplashDurationMs(true), LAUNCH_SPLASH_REDUCED_DURATION_MS);
  });
});
