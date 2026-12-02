/**
 * Touchline Coach - IndexedDB Offline Mirror Store
 * Mirrors critical localStorage coaching keys into IndexedDB so offline-created
 * activities, sessions, players, attendance, and queued sync mutations survive
 * aggressive browser cache eviction or reload edge cases.
 */

const DB_NAME = 'touchline_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'kv';

export const OFFLINE_MIRROR_KEYS = [
  'touchline_players',
  'touchline_sessions',
  'touchline_activities',
  'touchline_sync_queue',
  'touchline_coach_profile',
  'touchline_shared_profile',
  'touchline_active_staff_member',
  'touchline_local_squad_id',
  'touchline_last_synced_at',
  'touchline_active_team_filter',
  'touchline_onboarding_completed',
  'touchline_sessions_wiped_v1',
  'touchline_activities_wiped_v1',
  'touchline_tactical_plays',
] as const;

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

export async function persistOfflineKey(key: string, value: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function readOfflineKey(key: string): Promise<string | null> {
  const db = await openOfflineDb();
  if (!db) return null;

  return new Promise<string | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => {
        resolve(typeof req.result === 'string' ? req.result : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function removeOfflineKey(key: string): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function mirrorAllLocalKeysToIndexedDb(): Promise<void> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  const db = await openOfflineDb();
  if (!db) return;

  const entries: Array<[string, string]> = [];
  for (const key of OFFLINE_MIRROR_KEYS) {
    const val = localStorage.getItem(key);
    if (val !== null) {
      entries.push([key, val]);
    }
  }

  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith('touchline_last_seq_')) {
      const val = localStorage.getItem(key);
      if (val !== null) {
        entries.push([key, val]);
      }
    }
  }

  if (entries.length === 0) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const [k, v] of entries) {
        store.put(v, k);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Restores any missing localStorage keys from the IndexedDB mirror on mount.
 * Returns true if one or more keys were restored into localStorage.
 */
export async function hydrateMissingLocalStorageFromOfflineStore(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return false;
  const db = await openOfflineDb();
  if (!db) return false;

  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const keysReq = store.getAllKeys();
      const valsReq = store.getAll();

      tx.oncomplete = () => {
        const keys = Array.isArray(keysReq.result) ? keysReq.result : [];
        const vals = Array.isArray(valsReq.result) ? valsReq.result : [];
        let recovered = false;

        for (let i = 0; i < keys.length; i++) {
          const k = typeof keys[i] === 'string' ? (keys[i] as string) : null;
          const v = typeof vals[i] === 'string' ? (vals[i] as string) : null;
          if (!k || v === null) continue;

          if (localStorage.getItem(k) === null) {
            localStorage.setItem(k, v);
            recovered = true;
          }
        }
        resolve(recovered);
      };

      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}
