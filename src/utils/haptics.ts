/**
 * Native Haptic Feedback Engine for Android and mobile browsers.
 * Leverages the standard Navigator.vibrate API for authentic native physical response.
 */

export type HapticType = 'light' | 'medium' | 'heavy' | 'success' | 'warning';

const HAPTIC_STORAGE_KEY = 'touchline_haptics_enabled';

// Standardized physical vibration patterns (in milliseconds)
const PATTERNS: Record<HapticType, number | number[]> = {
  light: 12,                  // Subtle click/tap feedback
  medium: 26,                 // Standard action feedback
  heavy: 48,                  // Timer triggers and mass split capture
  success: [15, 35, 25],      // PB achieved / Target hit rhythm
  warning: [30, 40, 30],      // Undo false start / Medical alert
};

/**
 * Checks if the device and browser support the native Vibration API.
 */
export function isHapticSupported(): boolean {
  return typeof window !== 'undefined' && typeof navigator !== 'undefined' && 'vibrate' in navigator && typeof navigator.vibrate === 'function';
}

/**
 * Retrieves the coach's haptic preference (default: true).
 */
export function isHapticEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  const stored = localStorage.getItem(HAPTIC_STORAGE_KEY);
  return stored === null ? true : stored === 'true';
}

/**
 * Updates the coach's haptic feedback preference.
 */
export function setHapticEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(HAPTIC_STORAGE_KEY, enabled ? 'true' : 'false');
  if (enabled && isHapticSupported()) {
    try {
      navigator.vibrate(15);
    } catch {
      // Ignore vibration error on unsupported context
    }
  }
}

/**
 * Triggers a subtle native haptic pulse.
 */
export function triggerHaptic(type: HapticType = 'light'): void {
  if (!isHapticEnabled() || !isHapticSupported()) return;

  try {
    const pattern = PATTERNS[type] ?? PATTERNS.light;
    navigator.vibrate(pattern);
  } catch {
    // Non-blocking fallback for browsers in restricted iFrames
  }
}

/**
 * Initializes global delegation for subtle haptics on any interactive control tap.
 */
let isGlobalInitialized = false;

export function initGlobalHaptics(): void {
  if (typeof window === 'undefined' || isGlobalInitialized) return;
  isGlobalInitialized = true;

  document.addEventListener(
    'pointerdown',
    (event: PointerEvent) => {
      // Only fire for primary touch or pen interactions on mobile, or mouse if testable
      const target = event.target as HTMLElement | null;
      if (!target) return;

      const interactive = target.closest(
        'button, [role="button"], input[type="button"], input[type="submit"], input[type="checkbox"], select, a, .cursor-pointer'
      );

      if (interactive) {
        triggerHaptic('light');
      }
    },
    { passive: true, capture: true }
  );
}
