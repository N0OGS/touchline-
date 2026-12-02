/**
 * Touchline Coach - Unified Offline-First Outbox & Delta Sync Service
 * Backs the client's local-first writes into `touchline_sync_queue`, persists the monotonic
 * `lastSyncedSeq` cursor per squad, and flushes idempotent DeltaMutations to `/api/squad/:squadId/mutations`.
 */

import { DeltaMutation, StaffMember, SyncQueueItem } from '../types/coach';
import { getNextBackoffDelay } from '../utils/coachMath';
import { createClientMutationId } from '../utils/syncEngine';
import { authedFetch, getAuthState, onUserAuthenticated } from '../lib/authClient';
import { persistOfflineKey, readOfflineKey } from './offlineStore';

export interface SyncStatus {
  isOnline: boolean;
  isSyncing: boolean;
  wsConnected: boolean;
  authRequired: boolean;
  queuedCount: number;
  lastSyncedAt: string | null;
  serverSeq: number;
  conflictCount: number;
}

type SyncStatusListener = (status: SyncStatus) => void;
type SyncCompleteListener = (result: {
  squadId: string;
  currentSeq: number;
  version: number;
  appliedCount: number;
}) => void;

const STORAGE_KEYS = {
  QUEUE: 'touchline_sync_queue',
  LAST_SYNCED_AT: 'touchline_last_synced_at',
  SEQ_PREFIX: 'touchline_last_seq_',
};

class SyncService {
  private queue: SyncQueueItem[] = [];
  private isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private isSyncing: boolean = false;
  private wsConnected: boolean = false;
  private authRequired: boolean = false;
  private lastSyncedAt: string | null = null;
  private serverSeq: number = 0;
  private conflictCount: number = 0;
  private listeners: Set<SyncStatusListener> = new Set();
  private completeListeners: Set<SyncCompleteListener> = new Set();
  private syncTimer: any = null;

  constructor() {
    this.loadQueueFromStorage();
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => this.handleNetworkChange(true));
      window.addEventListener('offline', () => this.handleNetworkChange(false));
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && this.isOnline) {
          this.triggerSync();
        }
      });
      onUserAuthenticated(() => {
        this.authRequired = false;
        this.notify();
        this.triggerSync();
      });
    }
  }

  private loadQueueFromStorage() {
    try {
      if (typeof localStorage === 'undefined') return;
      const stored = localStorage.getItem(STORAGE_KEYS.QUEUE);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          // Drop legacy whole-array items that have no entityId to avoid clobbering
          this.queue = parsed.filter(
            (q) => q && (!Array.isArray(q.payload) || Boolean(q.entityId))
          );
        }
      }
      const lastSync = localStorage.getItem(STORAGE_KEYS.LAST_SYNCED_AT);
      if (lastSync) {
        this.lastSyncedAt = lastSync;
      }
      const activeSquad = this.resolveActiveSquadId();
      if (activeSquad) {
        this.serverSeq = this.getLastSeq(activeSquad);
      }
    } catch {
      this.queue = [];
    }
  }

  private saveQueueToStorage() {
    try {
      const serialized = JSON.stringify(this.queue);
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEYS.QUEUE, serialized);
        if (this.lastSyncedAt) {
          localStorage.setItem(STORAGE_KEYS.LAST_SYNCED_AT, this.lastSyncedAt);
        }
      }
      void persistOfflineKey(STORAGE_KEYS.QUEUE, serialized);
      if (this.lastSyncedAt) {
        void persistOfflineKey(STORAGE_KEYS.LAST_SYNCED_AT, this.lastSyncedAt);
      }
    } catch (e) {
      console.warn('Failed to save sync queue', e);
    }
  }

  public async hydrateFromOfflineStore(): Promise<boolean> {
    if (typeof localStorage === 'undefined') return false;
    let changed = false;
    try {
      const existingRaw = localStorage.getItem(STORAGE_KEYS.QUEUE);
      const idbRaw = await readOfflineKey(STORAGE_KEYS.QUEUE);
      if ((!existingRaw || existingRaw === '[]') && idbRaw && idbRaw !== '[]') {
        localStorage.setItem(STORAGE_KEYS.QUEUE, idbRaw);
        changed = true;
      }
      if (!localStorage.getItem(STORAGE_KEYS.LAST_SYNCED_AT)) {
        const idbLast = await readOfflineKey(STORAGE_KEYS.LAST_SYNCED_AT);
        if (idbLast) {
          localStorage.setItem(STORAGE_KEYS.LAST_SYNCED_AT, idbLast);
          changed = true;
        }
      }
      this.loadQueueFromStorage();
      this.notify();
    } catch {}
    return changed;
  }

  public getLastSeq(squadId: string): number {
    if (typeof localStorage === 'undefined' || !squadId) return 0;
    try {
      const raw = localStorage.getItem(`${STORAGE_KEYS.SEQ_PREFIX}${squadId}`);
      return raw ? Math.max(0, parseInt(raw, 10) || 0) : 0;
    } catch {
      return 0;
    }
  }

  public setLastSeq(squadId: string, seq: number) {
    if (!squadId || typeof seq !== 'number' || !Number.isFinite(seq)) return;
    const prev = this.getLastSeq(squadId);
    const next = Math.max(prev, seq);
    this.serverSeq = next;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(`${STORAGE_KEYS.SEQ_PREFIX}${squadId}`, String(next));
      }
      void persistOfflineKey(`${STORAGE_KEYS.SEQ_PREFIX}${squadId}`, String(next));
    } catch {}
    this.notify();
  }

  public resetSeqForSquad(squadId: string, seq: number) {
    if (!squadId) return;
    this.serverSeq = Math.max(0, seq);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(`${STORAGE_KEYS.SEQ_PREFIX}${squadId}`, String(this.serverSeq));
      }
      void persistOfflineKey(`${STORAGE_KEYS.SEQ_PREFIX}${squadId}`, String(this.serverSeq));
    } catch {}
    this.notify();
  }

  public setWsConnected(connected: boolean) {
    if (this.wsConnected !== connected) {
      this.wsConnected = connected;
      this.notify();
    }
  }

  public subscribe(listener: SyncStatusListener): () => void {
    this.listeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public onSyncComplete(listener: SyncCompleteListener): () => void {
    this.completeListeners.add(listener);
    return () => {
      this.completeListeners.delete(listener);
    };
  }

  private notify() {
    const status = this.getStatus();
    this.listeners.forEach((listener) => {
      try {
        listener(status);
      } catch (err) {
        console.error('Error notifying sync listener', err);
      }
    });
  }

  public getStatus(): SyncStatus {
    const pendingCount = this.queue.filter(
      (q) => q.status === 'pending' || q.status === 'syncing' || q.status === 'failed'
    ).length;
    const auth = getAuthState();
    return {
      isOnline: this.isOnline,
      isSyncing: this.isSyncing,
      wsConnected: this.wsConnected,
      authRequired:
        this.authRequired ||
        (this.isOnline && pendingCount > 0 && auth.isAuthReady && !auth.user),
      queuedCount: pendingCount,
      lastSyncedAt: this.lastSyncedAt,
      serverSeq: this.serverSeq,
      conflictCount: this.conflictCount,
    };
  }

  public getQueueItems(): SyncQueueItem[] {
    return [...this.queue];
  }

  private handleNetworkChange(isOnline: boolean) {
    this.isOnline = isOnline;
    if (!isOnline) {
      this.wsConnected = false;
    }
    this.notify();
    if (isOnline) {
      this.triggerSync();
    }
  }

  private resolveActiveSquadId(): string | null {
    if (typeof localStorage === 'undefined') return null;
    try {
      const spRaw = localStorage.getItem('touchline_shared_profile');
      if (spRaw) {
        const sp = JSON.parse(spRaw);
        if (sp?.id) return String(sp.id);
      }
      const coachRaw = localStorage.getItem('touchline_coach_profile');
      if (coachRaw) {
        const cp = JSON.parse(coachRaw);
        if (cp?.squadId) return String(cp.squadId);
        if (cp?.shareCode) return String(cp.shareCode);
        if (cp?.id) return `profile_${cp.id}`;
      }
    } catch {}
    return 'profile_cdbs_touchline';
  }

  private resolveActiveStaff(): Partial<StaffMember> | undefined {
    if (typeof localStorage === 'undefined') return undefined;
    try {
      const raw = localStorage.getItem('touchline_active_staff_member');
      if (raw) return JSON.parse(raw);
    } catch {}
    return undefined;
  }

  /**
   * Enqueues granular entity-level DeltaMutations into the persistent offline outbox.
   * Deduplicates pending updates to the exact same entityId unless it's a delete override.
   */
  public enqueueDeltas(deltas: DeltaMutation[], explicitSquadId?: string) {
    if (!Array.isArray(deltas) || deltas.length === 0) return;

    const squadId = explicitSquadId || this.resolveActiveSquadId() || 'profile_cdbs_touchline';
    const now = new Date().toISOString();

    for (const d of deltas) {
      const clientMutationId = d.clientMutationId || createClientMutationId('mut');
      const queueItem: SyncQueueItem = {
        id: clientMutationId,
        clientMutationId,
        squadId,
        entityId: d.entityId,
        action: d.op === 'delete' ? 'delete' : 'update',
        entity: d.entity,
        payload: d.payload,
        updatedAt: d.updatedAt || now,
        actionDescription: d.actionDescription,
        attempts: 0,
        status: 'pending',
        nextRetryTimestamp: Date.now(),
      };

      // Collapse redundant pending upserts for the exact same entity+entityId to minimize wire traffic
      const existingPendingIdx = this.queue.findIndex(
        (q) =>
          q.status !== 'syncing' &&
          q.squadId === squadId &&
          q.entity === queueItem.entity &&
          q.entityId === queueItem.entityId
      );

      if (existingPendingIdx >= 0) {
        // Replace with newer state & fresh clientMutationId so server applies latest payload
        this.queue[existingPendingIdx] = queueItem;
      } else {
        this.queue.push(queueItem);
      }
    }

    this.saveQueueToStorage();
    this.notify();
    this.triggerSync();
  }

  /**
   * Legacy single-item enqueue compatibility
   */
  public enqueue(item: Omit<SyncQueueItem, 'id' | 'attempts' | 'status' | 'nextRetryTimestamp'>) {
    const entityId =
      item.entityId || (item.payload && !Array.isArray(item.payload) ? item.payload.id : undefined);
    if (!entityId) return;

    this.enqueueDeltas(
      [
        {
          clientMutationId: item.clientMutationId || createClientMutationId('mut'),
          entity: item.entity,
          op: item.action === 'delete' ? 'delete' : 'upsert',
          entityId: String(entityId),
          payload: item.payload,
          updatedAt: item.updatedAt || new Date().toISOString(),
          actionDescription: item.actionDescription,
        },
      ],
      item.squadId
    );
  }

  /**
   * Flushes pending offline outbox mutations to the authoritative cloud sync server
   * with idempotent clientMutationIds and exponential backoff (1s, 3s, 7s, 15s).
   */
  public async triggerSync() {
    if (this.isSyncing) return;
    if (!this.isOnline) return;

    const nowMs = Date.now();
    const ready = this.queue.filter(
      (item) =>
        item.status === 'pending' || (item.status === 'failed' && item.nextRetryTimestamp <= nowMs)
    );

    if (ready.length === 0) return;

    const auth = getAuthState();
    if (auth.isAuthReady && !auth.user) {
      this.authRequired = true;
      this.notify();
      return;
    }

    this.isSyncing = true;
    for (const item of ready) {
      item.status = 'syncing';
    }
    this.notify();

    // Group ready mutations by squadId cleanly
    const bySquad = new Map<string, SyncQueueItem[]>();
    for (const item of ready) {
      const sq = item.squadId || this.resolveActiveSquadId() || 'profile_cdbs_touchline';
      if (!bySquad.has(sq)) bySquad.set(sq, []);
      bySquad.get(sq)!.push(item);
    }

    const activeStaff = this.resolveActiveStaff();
    let hadFailure = false;
    let hitAuthRequired = false;

    try {
      for (const [squadId, items] of bySquad.entries()) {
        const mutations: DeltaMutation[] = items.map((item) => ({
          clientMutationId: item.clientMutationId || item.id,
          entity: item.entity,
          op: item.action === 'delete' ? 'delete' : 'upsert',
          entityId:
            item.entityId ||
            (typeof item.payload === 'object' && item.payload?.id ? String(item.payload.id) : item.id),
          payload: item.payload,
          updatedAt: item.updatedAt || new Date().toISOString(),
          actionDescription: item.actionDescription,
          staffMember: activeStaff
            ? {
                id: activeStaff.id || 'staff_local',
                name: activeStaff.name || 'Coach',
                role: activeStaff.role || 'Coach',
                email: activeStaff.email,
                avatarInitials: activeStaff.avatarInitials,
                coachId: activeStaff.coachId,
                instanceId: activeStaff.instanceId,
              }
            : undefined,
        }));

        const res = await authedFetch(`/api/squad/${encodeURIComponent(squadId)}/mutations`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mutations,
            staffMember: activeStaff,
          }),
        });

        if (res.status === 401) {
          hitAuthRequired = true;
          this.authRequired = true;
          for (const item of ready) {
            const inQueue = this.queue.find((q) => q.id === item.id);
            if (inQueue) {
              inQueue.status = 'pending';
              inQueue.error = undefined;
            }
          }
          this.saveQueueToStorage();
          return;
        }

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        const data = await res.json();
        const nowIso = new Date().toISOString();
        const sentIds = new Set(items.map((i) => i.id));

        this.authRequired = false;
        this.queue = this.queue.filter((q) => !sentIds.has(q.id));
        this.lastSyncedAt = nowIso;

        if (typeof data.currentSeq === 'number') {
          this.setLastSeq(squadId, data.currentSeq);
        }

        this.completeListeners.forEach((fn) => {
          try {
            fn({
              squadId,
              currentSeq: data.currentSeq || 0,
              version: data.version || 1,
              appliedCount: Array.isArray(data.appliedEntries) ? data.appliedEntries.length : items.length,
            });
          } catch {}
        });
      }

      this.saveQueueToStorage();
    } catch (err: any) {
      hadFailure = true;
      console.warn('Outbox sync failed, scheduling exponential backoff retry:', err?.message || err);
      for (const item of ready) {
        // Restore failed status on any items still in queue
        const inQueue = this.queue.find((q) => q.id === item.id);
        if (inQueue) {
          inQueue.attempts += 1;
          inQueue.status = 'failed';
          inQueue.lastAttemptAt = new Date().toISOString();
          const delay = getNextBackoffDelay(inQueue.attempts);
          inQueue.nextRetryTimestamp = Date.now() + delay;
          inQueue.error = err?.message || 'Network timeout';
        }
      }
      this.saveQueueToStorage();

      if (this.syncTimer) clearTimeout(this.syncTimer);
      this.syncTimer = setTimeout(() => this.triggerSync(), 3000);
    } finally {
      this.isSyncing = false;
      this.notify();
      if (!hadFailure && !hitAuthRequired && this.isOnline && this.queue.some((item) => item.status === 'pending')) {
        setTimeout(() => this.triggerSync(), 50);
      }
    }
  }

  public purgeSessionItems() {
    const before = this.queue.length;
    this.queue = this.queue.filter(
      (item) =>
        item.entity !== 'session' &&
        item.entity !== 'session_attendance' &&
        item.entity !== 'activity_result'
    );
    if (this.queue.length !== before) {
      this.saveQueueToStorage();
      this.notify();
    }
  }

  public purgeActivityItems() {
    const before = this.queue.length;
    this.queue = this.queue.filter((item) => item.entity !== 'activity');
    if (this.queue.length !== before) {
      this.saveQueueToStorage();
      this.notify();
    }
  }

  public clearQueue() {
    this.queue = [];
    this.saveQueueToStorage();
    this.notify();
  }
}

export const syncService = new SyncService();
