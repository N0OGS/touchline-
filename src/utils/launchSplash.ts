export const FIRST_LAUNCH_STORAGE_KEY = 'touchline_first_launch_v1';

export const LAUNCH_SPLASH_DURATION_MS = 1650;
export const LAUNCH_SPLASH_REDUCED_DURATION_MS = 420;

export interface LaunchSplashCheckInput {
  search?: string;
  storageValue?: string | null;
}

/**
 * Determines whether the launch animation should play when opening the app.
 * Plays every time the app is launched cleanly, while still supporting:
 * - `?splash=1` to force playback even alongside quick-start params
 * - `?skip_splash=1` or `?autostart=1` to bypass during automated/deep-link flows
 */
export function shouldShowLaunchSplash({
  search = '',
}: LaunchSplashCheckInput): boolean {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);

  if (params.get('splash') === '1') {
    return true;
  }

  if (params.get('skip_splash') === '1' || params.get('autostart') === '1') {
    return false;
  }

  return true;
}

export const shouldShowFirstLaunchSplash = shouldShowLaunchSplash;

export function getLaunchSplashDurationMs(prefersReducedMotion: boolean): number {
  return prefersReducedMotion
    ? LAUNCH_SPLASH_REDUCED_DURATION_MS
    : LAUNCH_SPLASH_DURATION_MS;
}
