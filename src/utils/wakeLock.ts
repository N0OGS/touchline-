import { useEffect, useRef, useState } from 'react';

export interface WakeLockDecisionInput {
  isRunning: boolean;
  isPrepCountdownActive: boolean;
  documentHidden: boolean;
}

/**
 * Pure predicate deciding whether a screen wake lock should be held.
 */
export function shouldAcquireWakeLock({
  isRunning,
  isPrepCountdownActive,
  documentHidden,
}: WakeLockDecisionInput): boolean {
  if (documentHidden) return false;
  return isRunning || isPrepCountdownActive;
}

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
}

/**
 * Acquires the browser Screen Wake Lock API while `active` is true,
 * automatically re-acquiring on visibilitychange and releasing cleanly on pause/unmount.
 */
export function useScreenWakeLock(active: boolean): {
  isSupported: boolean;
  isWakeLocked: boolean;
} {
  const isSupported =
    typeof navigator !== 'undefined' &&
    Boolean((navigator as NavigatorWithWakeLock).wakeLock?.request);

  const [isWakeLocked, setIsWakeLocked] = useState<boolean>(false);
  const sentinelRef = useRef<WakeLockSentinelLike | null>(null);
  const activeRef = useRef<boolean>(active);
  activeRef.current = active;

  useEffect(() => {
    if (!isSupported || typeof document === 'undefined') {
      setIsWakeLocked(false);
      return;
    }

    let cancelled = false;

    const releaseCurrent = async () => {
      const sentinel = sentinelRef.current;
      sentinelRef.current = null;
      if (sentinel && !sentinel.released) {
        try {
          await sentinel.release();
        } catch {
          // ignore already-released errors
        }
      }
      if (!cancelled) {
        setIsWakeLocked(false);
      }
    };

    const acquire = async () => {
      if (
        cancelled ||
        !activeRef.current ||
        document.visibilityState !== 'visible'
      ) {
        return;
      }

      if (sentinelRef.current && !sentinelRef.current.released) {
        setIsWakeLocked(true);
        return;
      }

      try {
        const nav = navigator as NavigatorWithWakeLock;
        const sentinel = await nav.wakeLock!.request('screen');
        if (cancelled || !activeRef.current) {
          sentinel.release().catch(() => {});
          return;
        }
        sentinelRef.current = sentinel;
        setIsWakeLocked(true);
        sentinel.addEventListener?.('release', () => {
          if (sentinelRef.current === sentinel) {
            sentinelRef.current = null;
          }
          if (!cancelled) {
            setIsWakeLocked(false);
          }
        });
      } catch {
        if (!cancelled) {
          setIsWakeLocked(false);
        }
      }
    };

    if (active) {
      acquire();
    } else {
      releaseCurrent();
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && activeRef.current) {
        acquire();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      releaseCurrent();
    };
  }, [active, isSupported]);

  return { isSupported, isWakeLocked };
}
