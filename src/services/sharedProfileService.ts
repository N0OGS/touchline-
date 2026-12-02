/**
 * Touchline Coach - Shared Squad Profile & WebSocket Real-Time Sync Service
 * Implements:
 * 1. Real bidirectional WebSocket (`/ws`) room subscription per squad with live online presence
 * 2. Pull-Before-Push delta catch-up (`sinceSeq`) + `reconcileLocalWithServer()` so concurrent
 *    teammates never overwrite each other and deletions propagate safely via tombstones
 * 3. Instant cross-tab BroadcastChannel + Cloud-backed team joining via share code / QR
 */

import {
  Activity,
  CoachProfile,
  Player,
  Session,
  SharedProfile,
  StaffChatMessage,
  StaffMember,
  StaffRole,
  SyncChangelogEntry,
  TombstoneRecord,
} from '../types/coach';
import { normalizeShareCode } from '../utils/shareCode';
import {
  applyDeltaToCollections,
  reconcileLocalWithServer,
} from '../utils/syncEngine';
import {
  authedFetch,
  getAuthState,
  getIdTokenOrNull,
  onUserAuthenticated,
} from '../lib/authClient';
import { persistOfflineKey, removeOfflineKey } from './offlineStore';
import { syncService } from './syncService';

export interface SharedProfileState {
  profile: SharedProfile | null;
  activeStaff: StaffMember;
  isOnline: boolean;
  isSyncing: boolean;
  sseConnected: boolean; // True when live WebSocket stream is open
  wsConnected: boolean;
  authRequired: boolean;
  onlineStaffIds: string[];
  lastSyncedAt: string | null;
  messages: StaffChatMessage[];
  recentToast: {
    id: string;
    message: string;
    authorName: string;
    authorRole: string;
    timestamp: number;
  } | null;
}

type SharedProfileListener = (state: SharedProfileState) => void;
type RemoteDataListener = (data: {
  players?: Player[];
  sessions?: Session[];
  activities?: Activity[];
  author: StaffMember;
  action: string;
}) => void;

const STORAGE_KEYS = {
  SHARED_PROFILE: 'touchline_shared_profile',
  ACTIVE_STAFF: 'touchline_active_staff_member',
  DEVICE_INSTANCE_ID: 'touchline_device_instance_id',
  LOCAL_SQUAD_ID: 'touchline_local_squad_id',
};

function getOrCreateDeviceInstanceId(): string {
  if (typeof window === 'undefined') return 'server';
  try {
    let existing = localStorage.getItem(STORAGE_KEYS.DEVICE_INSTANCE_ID);
    if (!existing) {
      existing = `inst_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 7)}`;
      localStorage.setItem(STORAGE_KEYS.DEVICE_INSTANCE_ID, existing);
    }
    return existing;
  } catch {
    return `inst_${Date.now().toString(36)}`;
  }
}

export const DEFAULT_STAFF_MEMBERS: StaffMember[] = [
  {
    id: 'staff_macatangay',
    name: 'Joseph Macatangay',
    role: 'Lead Academy Coach',
    email: 'j.macatangay@touchlinecoach.app',
    isOwner: true,
    avatarInitials: 'JM',
    joinedAt: '2026-10-01T08:00:00Z',
    lastActiveAt: new Date().toISOString(),
    isOnline: true,
  },
  {
    id: 'staff_nunag',
    name: 'Oliver Nunag',
    role: 'Assistant Coach',
    email: 'o.nunag@touchlinecoach.app',
    isOwner: false,
    avatarInitials: 'ON',
    joinedAt: '2026-10-05T09:00:00Z',
    lastActiveAt: new Date().toISOString(),
    isOnline: true,
  },
  {
    id: 'staff_regaspi',
    name: 'Raj Regaspi',
    role: 'Fitness & Conditioning Trainer',
    email: 'r.regaspi@touchlinecoach.app',
    isOwner: false,
    avatarInitials: 'RR',
    joinedAt: '2026-10-10T10:00:00Z',
    lastActiveAt: new Date().toISOString(),
    isOnline: true,
  },
];

class SharedProfileService {
  private profile: SharedProfile | null = null;
  private activeStaff: StaffMember = DEFAULT_STAFF_MEMBERS[0];
  private isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private isSyncing: boolean = false;
  private wsConnected: boolean = false;
  private authRequired: boolean = false;
  private onlineStaffIds: Set<string> = new Set();
  private lastSyncedAt: string | null = null;
  private recentToast: SharedProfileState['recentToast'] = null;
  private listeners: Set<SharedProfileListener> = new Set();
  private remoteDataListeners: Set<RemoteDataListener> = new Set();

  private ws: WebSocket | null = null;
  private wsReconnectTimer: any = null;
  private wsHeartbeatTimer: any = null;
  private wsReconnectAttempts: number = 0;
  private broadcastChannel: BroadcastChannel | null = null;
  private isApplyingRemoteUpdate: boolean = false;
  private toastTimer: any = null;

  constructor() {
    this.init();
  }

  private init() {
    if (typeof window === 'undefined') return;

    // One-time clean session & activities start migrations
    try {
      if (localStorage.getItem('touchline_sessions_wiped_v1') !== 'true') {
        localStorage.setItem('touchline_sessions', '[]');
        syncService.purgeSessionItems();
        localStorage.setItem('touchline_sessions_wiped_v1', 'true');
      }
      if (localStorage.getItem('touchline_activities_wiped_v1') !== 'true') {
        localStorage.setItem('touchline_activities', '[]');
        syncService.purgeActivityItems();
        localStorage.setItem('touchline_activities_wiped_v1', 'true');
      }
    } catch {}

    // Load active staff persona from localStorage
    try {
      const storedStaff = localStorage.getItem(STORAGE_KEYS.ACTIVE_STAFF);
      if (storedStaff) {
        this.activeStaff = JSON.parse(storedStaff);
      }
    } catch {
      this.activeStaff = DEFAULT_STAFF_MEMBERS[0];
    }

    // Load shared profile from localStorage
    try {
      const storedProfile = localStorage.getItem(STORAGE_KEYS.SHARED_PROFILE);
      if (storedProfile) {
        this.profile = JSON.parse(storedProfile);
      }
    } catch {
      this.profile = null;
    }

    // Cross-Tab BroadcastChannel for zero-latency multi-tab updates in same browser
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        this.broadcastChannel = new BroadcastChannel('touchline_shared_profile_channel');
        this.broadcastChannel.onmessage = (event) => {
          this.handleBroadcastMessage(event.data);
        };
      }
    } catch {}

    // Listen to outbox completion to keep profile metadata fresh
    syncService.onSyncComplete(({ squadId, currentSeq, version }) => {
      if (this.profile && this.profile.id === squadId) {
        this.profile.version = Math.max(this.profile.version || 1, version);
        this.profile.lastSeq = Math.max(this.profile.lastSeq || 0, currentSeq);
        this.lastSyncedAt = new Date().toISOString();
        this.saveToStorage();
        this.notify();
      }
    });

    // Listen to network status
    window.addEventListener('online', () => {
      this.isOnline = true;
      this.notify();
      // Pull server state/deltas FIRST, then flush pending offline mutations!
      this.pullAndReconcile().finally(() => {
        void this.connectWebSocket();
        syncService.triggerSync();
      });
    });

    window.addEventListener('offline', () => {
      this.isOnline = false;
      this.disconnectWebSocket();
      this.notify();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.isOnline) {
        this.pullAndReconcile().finally(() => {
          void this.connectWebSocket();
          syncService.triggerSync();
        });
      }
    });

    onUserAuthenticated(() => {
      this.authRequired = false;
      this.notify();
      this.pullAndReconcile().finally(() => {
        void this.connectWebSocket();
        syncService.triggerSync();
      });
    });

    // Boot: Resolve profile reference if absent
    if (!this.profile) {
      let existingCoach: CoachProfile | null = null;
      try {
        const storedCoach = localStorage.getItem('touchline_coach_profile');
        if (storedCoach) existingCoach = JSON.parse(storedCoach);
      } catch {
        existingCoach = null;
      }

      if (
        existingCoach &&
        existingCoach.shareCode &&
        normalizeShareCode(existingCoach.shareCode) !== 'TL-8492'
      ) {
        this.initLocalProfileFromCoach(existingCoach);
      } else {
        this.initDefaultLocalProfile();
      }
    }
  }

  private initLocalProfileFromCoach(coach: CoachProfile) {
    this.syncActiveStaffFromCoachProfile(coach);
    const shareCode =
      normalizeShareCode(coach.shareCode) || `TL-${Math.floor(1000 + Math.random() * 9000)}`;
    const profileId =
      coach.squadId || (coach.id ? `profile_${coach.id}` : `profile_${Date.now()}`);
    this.profile = {
      id: profileId,
      shareCode,
      name: `${coach.club || 'My Club'} ${coach.activeTeam || 'Squad'} Staff`.trim(),
      club: coach.club || 'My Club',
      team: coach.activeTeam || 'All Teams',
      createdAt: coach.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      version: 1,
      lastSeq: 0,
      staff: [{ ...this.activeStaff, isOwner: true }],
      activityFeed: [],
      messages: [],
    };
    this.saveToStorage();
    this.notify();
  }

  private initDefaultLocalProfile() {
    this.profile = {
      id: 'profile_cdbs_touchline',
      shareCode: 'TL-8492',
      name: 'CDBS Coaching Staff',
      club: 'CDBS',
      team: 'CDBS',
      createdAt: '2026-10-01T08:00:00Z',
      updatedAt: new Date().toISOString(),
      version: 1,
      lastSeq: 0,
      staff: DEFAULT_STAFF_MEMBERS,
      activityFeed: [],
      messages: [],
    };
    this.saveToStorage();
    this.notify();
  }

  private saveToStorage() {
    try {
      if (this.profile) {
        const serializedProfile = JSON.stringify(this.profile);
        localStorage.setItem(STORAGE_KEYS.SHARED_PROFILE, serializedProfile);
        localStorage.setItem(STORAGE_KEYS.LOCAL_SQUAD_ID, this.profile.id);
        void persistOfflineKey(STORAGE_KEYS.SHARED_PROFILE, serializedProfile);
        void persistOfflineKey(STORAGE_KEYS.LOCAL_SQUAD_ID, this.profile.id);
      } else {
        localStorage.removeItem(STORAGE_KEYS.SHARED_PROFILE);
        void removeOfflineKey(STORAGE_KEYS.SHARED_PROFILE);
      }
      const serializedStaff = JSON.stringify(this.activeStaff);
      localStorage.setItem(STORAGE_KEYS.ACTIVE_STAFF, serializedStaff);
      void persistOfflineKey(STORAGE_KEYS.ACTIVE_STAFF, serializedStaff);
    } catch (e) {
      console.warn('Failed to save shared profile to localStorage', e);
    }
  }

  public hydrateFromOfflineStore() {
    if (typeof localStorage === 'undefined') return;
    try {
      const storedStaff = localStorage.getItem(STORAGE_KEYS.ACTIVE_STAFF);
      if (storedStaff) {
        this.activeStaff = JSON.parse(storedStaff);
      }
      const storedProfile = localStorage.getItem(STORAGE_KEYS.SHARED_PROFILE);
      if (storedProfile) {
        this.profile = JSON.parse(storedProfile);
      }
      const lastSynced = localStorage.getItem('touchline_last_synced_at');
      if (lastSynced) {
        this.lastSyncedAt = lastSynced;
      }
      this.notify();
    } catch {}
  }

  public subscribe(listener: SharedProfileListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public onRemoteData(listener: RemoteDataListener): () => void {
    this.remoteDataListeners.add(listener);
    return () => {
      this.remoteDataListeners.delete(listener);
    };
  }

  public getState(): SharedProfileState {
    const onlineIds = Array.from(this.onlineStaffIds);
    const enrichedProfile = this.profile
      ? {
          ...this.profile,
          staff: (this.profile.staff || []).map((st) => ({
            ...st,
            isOnline:
              this.wsConnected && (st.id === this.activeStaff.id || this.onlineStaffIds.has(st.id))
                ? true
                : this.onlineStaffIds.has(st.id),
          })),
        }
      : null;

    const auth = getAuthState();
    return {
      profile: enrichedProfile,
      activeStaff: this.activeStaff,
      isOnline: this.isOnline,
      isSyncing: this.isSyncing,
      sseConnected: this.wsConnected,
      wsConnected: this.wsConnected,
      authRequired: this.authRequired || (this.isOnline && auth.isAuthReady && !auth.user),
      onlineStaffIds: onlineIds,
      lastSyncedAt: this.lastSyncedAt,
      messages: this.profile?.messages || [],
      recentToast: this.recentToast,
    };
  }

  private notify() {
    const state = this.getState();
    this.listeners.forEach((listener) => {
      try {
        listener(state);
      } catch (err) {
        console.error('Error notifying shared profile listener', err);
      }
    });
  }

  public isRemoteSyncing(): boolean {
    return this.isApplyingRemoteUpdate;
  }

  // =========================================================================
  // REAL-TIME WEBSOCKET CONNECTION (`/ws`)
  // =========================================================================

  private getWebSocketUrl(): string {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws`;
  }

  public async connectWebSocket() {
    if (!this.profile || typeof window === 'undefined' || !this.isOnline) return;

    const idToken = await getIdTokenOrNull();
    if (!idToken) {
      const auth = getAuthState();
      if (auth.isAuthReady) {
        this.authRequired = true;
      }
      this.wsConnected = false;
      syncService.setWsConnected(false);
      this.notify();
      return;
    }

    if (this.wsReconnectTimer) {
      clearTimeout(this.wsReconnectTimer);
      this.wsReconnectTimer = null;
    }

    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      // Already connected or connecting; re-subscribe to ensure latest squadId
      if (this.ws.readyState === WebSocket.OPEN) {
        void this.sendWsSubscribe();
      }
      return;
    }

    this.disconnectWebSocket(true);

    try {
      const socket = new WebSocket(this.getWebSocketUrl());
      this.ws = socket;

      socket.onopen = () => {
        if (this.ws !== socket) return;
        this.wsConnected = true;
        this.authRequired = false;
        this.wsReconnectAttempts = 0;
        syncService.setWsConnected(true);
        void this.sendWsSubscribe();

        // Client-side heartbeat ping every 20s
        if (this.wsHeartbeatTimer) clearInterval(this.wsHeartbeatTimer);
        this.wsHeartbeatTimer = setInterval(() => {
          if (this.ws?.readyState === WebSocket.OPEN) {
            this.ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 20000);

        this.notify();
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          this.handleWebSocketMessage(msg);
        } catch (err) {
          console.warn('Failed parsing WebSocket frame:', err);
        }
      };

      socket.onclose = () => {
        if (this.ws !== socket) return;
        this.ws = null;
        this.wsConnected = false;
        syncService.setWsConnected(false);
        if (this.wsHeartbeatTimer) {
          clearInterval(this.wsHeartbeatTimer);
          this.wsHeartbeatTimer = null;
        }
        this.notify();
        if (!this.authRequired) {
          this.scheduleWsReconnect();
        }
      };

      socket.onerror = () => {
        // Error handler triggers close which schedules reconnect cleanly
      };
    } catch (err) {
      console.warn('WebSocket setup error:', err);
      this.wsConnected = false;
      syncService.setWsConnected(false);
      this.scheduleWsReconnect();
    }
  }

  private async sendWsSubscribe() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.profile) return;
    const idToken = await getIdTokenOrNull();
    if (!idToken) {
      this.authRequired = true;
      this.disconnectWebSocket();
      return;
    }
    const sinceSeq = syncService.getLastSeq(this.profile.id);
    this.ws.send(
      JSON.stringify({
        type: 'subscribe',
        squadId: this.profile.id,
        shareCode: this.profile.shareCode,
        staffId: this.activeStaff.id,
        staffName: this.activeStaff.name,
        staffRole: this.activeStaff.role,
        sinceSeq,
        idToken,
      })
    );
  }

  private scheduleWsReconnect() {
    if (typeof window === 'undefined' || !this.isOnline || !this.profile || this.authRequired) return;
    if (this.wsReconnectTimer) clearTimeout(this.wsReconnectTimer);
    this.wsReconnectAttempts += 1;
    const delay = Math.min(15000, 1000 * Math.pow(2, Math.min(this.wsReconnectAttempts - 1, 3)));
    this.wsReconnectTimer = setTimeout(() => {
      this.pullAndReconcile().finally(() => {
        void this.connectWebSocket();
        syncService.triggerSync();
      });
    }, delay);
  }

  private disconnectWebSocket(skipStatusNotify: boolean = false) {
    if (this.wsReconnectTimer) {
      clearTimeout(this.wsReconnectTimer);
      this.wsReconnectTimer = null;
    }
    if (this.wsHeartbeatTimer) {
      clearInterval(this.wsHeartbeatTimer);
      this.wsHeartbeatTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client disconnect');
      } catch {}
      this.ws = null;
    }
    this.wsConnected = false;
    syncService.setWsConnected(false);
    if (!skipStatusNotify) {
      this.notify();
    }
  }

  private handleWebSocketMessage(msg: any) {
    if (!msg || !this.profile) return;

    if (msg.type === 'auth_error') {
      this.authRequired = true;
      this.disconnectWebSocket();
      return;
    }

    if (msg.type === 'subscribed') {
      if (Array.isArray(msg.onlineStaffIds)) {
        this.onlineStaffIds = new Set(msg.onlineStaffIds);
      }
      if (typeof msg.currentSeq === 'number') {
        syncService.setLastSeq(this.profile.id, msg.currentSeq);
        this.profile.lastSeq = msg.currentSeq;
      }
      if (typeof msg.version === 'number') {
        this.profile.version = msg.version;
      }

      // Apply any missed incremental deltas caught during WS connect
      if (Array.isArray(msg.entries) && msg.entries.length > 0) {
        this.applyChangelogEntriesToLocal(msg.entries, msg.tombstones || []);
      }

      this.saveToStorage();
      this.notify();
      return;
    }

    if (msg.type === 'presence') {
      if (msg.squadId === this.profile.id && Array.isArray(msg.onlineStaffIds)) {
        this.onlineStaffIds = new Set(msg.onlineStaffIds);
        this.notify();
      }
      return;
    }

    if (msg.type === 'delta') {
      if (msg.squadId && msg.squadId !== this.profile.id) return;

      if (typeof msg.seq === 'number') {
        syncService.setLastSeq(this.profile.id, msg.seq);
        this.profile.lastSeq = msg.seq;
      }
      if (typeof msg.version === 'number') {
        this.profile.version = msg.version;
      }
      if (msg.updatedAt) {
        this.profile.updatedAt = msg.updatedAt;
      }
      if (msg.newActivity) {
        const exists = (this.profile.activityFeed || []).some((a) => a.id === msg.newActivity.id);
        if (!exists) {
          this.profile.activityFeed = [msg.newActivity, ...(this.profile.activityFeed || [])].slice(0, 50);
        }
      }

      this.lastSyncedAt = new Date().toISOString();
      this.saveToStorage();

      const author = msg.author || { name: 'Co-Coach', role: 'Staff Member' };
      const isFromOtherDevice =
        !author.id ||
        author.id !== this.activeStaff.id ||
        (author.instanceId && author.instanceId !== this.activeStaff.instanceId);

      if (Array.isArray(msg.entries) && msg.entries.length > 0) {
        // Apply incoming cloud deltas cleanly (using mergeSessionRecords / row merges so local state stays intact)
        this.applyChangelogEntriesToLocal(
          msg.entries,
          [],
          isFromOtherDevice ? author : undefined
        );
      }

      this.notify();
      return;
    }

    if (msg.type === 'staff_joined' || msg.type === 'staff_updated') {
      if (Array.isArray(msg.allStaff)) {
        this.profile.staff = msg.allStaff;
      }
      if (Array.isArray(msg.activityFeed)) {
        this.profile.activityFeed = msg.activityFeed;
      }
      if (Array.isArray(msg.onlineStaffIds)) {
        this.onlineStaffIds = new Set(msg.onlineStaffIds);
      }
      if (typeof msg.version === 'number') {
        this.profile.version = msg.version;
      }
      if (msg.removedStaffId) {
        this.onlineStaffIds.delete(msg.removedStaffId);
        if (
          msg.removedStaffId === this.activeStaff.id &&
          Array.isArray(this.profile.staff) &&
          this.profile.staff.length > 0
        ) {
          const fallback =
            this.profile.staff.find((s) => s.isOwner) || this.profile.staff[0];
          this.activeStaff = {
            ...fallback,
            instanceId: this.activeStaff.instanceId,
            isOnline: true,
          };
          try {
            localStorage.setItem(STORAGE_KEYS.ACTIVE_STAFF, JSON.stringify(this.activeStaff));
          } catch {}
        }
      }
      this.saveToStorage();

      if (msg.staff && msg.staff.id !== this.activeStaff.id) {
        this.showSyncToast(
          `Joined the coaching staff as ${msg.staff.role}`,
          msg.staff.name,
          msg.staff.role
        );
      } else if (msg.removedStaffName && msg.actor?.id !== this.activeStaff.id) {
        this.showSyncToast(
          `Removed ${msg.removedStaffName} from coaching staff`,
          msg.actor?.name || 'Co-Coach',
          msg.actor?.role || 'Staff'
        );
      }
      this.notify();
      return;
    }

    if (msg.type === 'chat_message' && msg.message) {
      const chatMsg: StaffChatMessage = msg.message;
      if (!this.profile.messages) {
        this.profile.messages = [];
      }
      if (!this.profile.messages.some((m) => m.id === chatMsg.id)) {
        this.profile.messages.push(chatMsg);
        this.saveToStorage();

        if (chatMsg.senderId !== this.activeStaff.id) {
          this.showSyncToast(chatMsg.text, chatMsg.senderName, chatMsg.senderRole);
        }
        this.notify();
      }
    }
  }

  /**
   * Applies incremental SyncChangelogEntry[] cleanly onto localStorage and notifies App.tsx.
   */
  private applyChangelogEntriesToLocal(
    entries: SyncChangelogEntry[],
    tombstones: TombstoneRecord[] = [],
    toastAuthor?: any
  ) {
    if (typeof window === 'undefined') return;
    if (entries.length === 0 && tombstones.length === 0) return;

    let currentPlayers: Player[] = [];
    let currentSessions: Session[] = [];
    let currentActivities: Activity[] = [];
    try {
      const p = localStorage.getItem('touchline_players');
      if (p) currentPlayers = JSON.parse(p);
      const s = localStorage.getItem('touchline_sessions');
      if (s) currentSessions = JSON.parse(s);
      const a = localStorage.getItem('touchline_activities');
      if (a) currentActivities = JSON.parse(a);
    } catch {}

    let state = {
      players: currentPlayers,
      sessions: currentSessions,
      activities: currentActivities,
    };

    for (const entry of entries) {
      state = applyDeltaToCollections(state, {
        entity: entry.entity,
        op: entry.op,
        entityId: entry.entityId,
        payload: entry.payload,
        updatedAt: entry.createdAt,
      });
    }

    // Apply any deletion tombstones
    for (const t of tombstones) {
      if (t.entity === 'player') {
        state.players = state.players.filter((p) => p.id !== t.entityId);
      } else if (t.entity === 'session') {
        state.sessions = state.sessions.filter((s) => s.id !== t.entityId);
      } else if (t.entity === 'activity') {
        state.activities = state.activities.filter((a) => a.id !== t.entityId);
      }
    }

    this.isApplyingRemoteUpdate = true;
    try {
      const lastEntry = entries[entries.length - 1];
      const actionLabel =
        lastEntry?.actionDescription ||
        (entries.length === 1 ? `Synced ${lastEntry.entity}` : `Synced ${entries.length} updates`);

      const authorObj: StaffMember = toastAuthor || {
        id: lastEntry?.staffId || 'staff_remote',
        name: lastEntry?.staffName || 'Co-Coach',
        role: (lastEntry?.staffRole as StaffRole) || 'Coach',
        email: '',
        avatarInitials: (lastEntry?.staffName || 'CC').slice(0, 2).toUpperCase(),
        joinedAt: new Date().toISOString(),
        lastActiveAt: new Date().toISOString(),
      };

      this.remoteDataListeners.forEach((fn) => {
        fn({
          players: state.players,
          sessions: state.sessions,
          activities: state.activities,
          author: authorObj,
          action: actionLabel,
        });
      });

      if (toastAuthor && toastAuthor.id !== this.activeStaff.id) {
        this.showSyncToast(
          actionLabel,
          toastAuthor.name || lastEntry?.staffName || 'Co-Coach',
          toastAuthor.role || lastEntry?.staffRole || 'Staff'
        );
      }
    } finally {
      this.isApplyingRemoteUpdate = false;
    }
  }

  /**
   * Cross-tab broadcast listener for zero-latency sync between tabs on the same browser
   */
  private handleBroadcastMessage(data: any) {
    if (!data || !this.profile) return;
    if (data.profileId !== this.profile.id) return;

    if (data.type === 'local_deltas' && Array.isArray(data.deltas)) {
      if (data.senderInstanceId === this.activeStaff.instanceId && data.author?.id === this.activeStaff.id) {
        return;
      }
      const entries: SyncChangelogEntry[] = data.deltas.map((d: any, i: number) => ({
        seq: i,
        squadId: this.profile!.id,
        clientMutationId: d.clientMutationId,
        entity: d.entity,
        op: d.op,
        entityId: d.entityId,
        payload: d.payload,
        staffId: data.author?.id,
        staffName: data.author?.name,
        staffRole: data.author?.role,
        actionDescription: d.actionDescription,
        createdAt: d.updatedAt,
      }));
      this.applyChangelogEntriesToLocal(entries, [], data.author);
    } else if (data.type === 'chat_message' && data.message) {
      const msg: StaffChatMessage = data.message;
      if (!this.profile.messages) this.profile.messages = [];
      if (!this.profile.messages.some((m) => m.id === msg.id)) {
        this.profile.messages.push(msg);
        this.saveToStorage();
        if (msg.senderId !== this.activeStaff.id) {
          this.showSyncToast(msg.text, msg.senderName, msg.senderRole);
        }
        this.notify();
      }
    } else if (data.type === 'staff_updated' && Array.isArray(data.allStaff)) {
      this.profile.staff = data.allStaff;
      if (Array.isArray(data.activityFeed)) {
        this.profile.activityFeed = data.activityFeed;
      }
      if (typeof data.version === 'number') {
        this.profile.version = data.version;
      }
      if (data.removedStaffId) {
        this.onlineStaffIds.delete(data.removedStaffId);
      }
      this.saveToStorage();
      this.notify();
    }
  }

  private showSyncToast(message: string, authorName: string, authorRole: string) {
    if (this.toastTimer) clearTimeout(this.toastTimer);

    this.recentToast = {
      id: `toast_${Date.now()}`,
      message,
      authorName,
      authorRole,
      timestamp: Date.now(),
    };
    this.notify();

    this.toastTimer = setTimeout(() => {
      this.recentToast = null;
      this.notify();
    }, 4500);
  }

  /**
   * Pull-Before-Push Reconciliation:
   * Fetches authoritative cloud snapshot for the active squad, applies tombstones, merges
   * cleanly with pending unsynced local outbox mutations, and updates React state.
   */
  public async pullAndReconcile(): Promise<SharedProfile | null> {
    if (!this.profile || typeof window === 'undefined' || !this.isOnline) return this.profile;

    const token = await getIdTokenOrNull();
    if (!token) {
      const auth = getAuthState();
      if (auth.isAuthReady) {
        this.authRequired = true;
        this.notify();
      }
      return this.profile;
    }

    try {
      const lookupKey = this.profile.shareCode || this.profile.id;
      const res = await authedFetch(`/api/squad/${encodeURIComponent(lookupKey)}/snapshot`);

      if (res.status === 401) {
        this.authRequired = true;
        this.notify();
        return this.profile;
      }

      if (res.status === 404) {
        // Profile does not exist yet on server -> register cleanly
        await this.ensureProfileOnline();
        return this.profile;
      }

      if (!res.ok) return this.profile;

      const data = await res.json();
      if (!data.success || !data.profile) return this.profile;

      this.authRequired = false;

      // Guard against mismatch if coachProfile was switched to a different shareCode
      let matchesLocalCoach = true;
      try {
        const storedCoachRaw = localStorage.getItem('touchline_coach_profile');
        if (storedCoachRaw) {
          const storedCoach = JSON.parse(storedCoachRaw);
          if (storedCoach?.shareCode && data.profile.shareCode) {
            matchesLocalCoach =
              normalizeShareCode(storedCoach.shareCode) ===
              normalizeShareCode(data.profile.shareCode);
          }
        }
      } catch {}

      if (!matchesLocalCoach) {
        return this.profile;
      }

      const fetchedProfile: SharedProfile = data.profile;
      const previousLocalSquadId = localStorage.getItem(STORAGE_KEYS.LOCAL_SQUAD_ID);
      const localMatchesSquad =
        !previousLocalSquadId || previousLocalSquadId === fetchedProfile.id;

      if (typeof data.currentSeq === 'number') {
        syncService.setLastSeq(fetchedProfile.id, data.currentSeq);
        fetchedProfile.lastSeq = data.currentSeq;
      }
      this.profile = fetchedProfile;
      if (Array.isArray(data.onlineStaffIds)) {
        this.onlineStaffIds = new Set(data.onlineStaffIds);
      }
      this.lastSyncedAt = new Date().toISOString();
      this.saveToStorage();

      // Reconcile server snapshot + tombstones + any offline unsynced local queue items or offline edits
      let localPlayers: Player[] = [];
      let localSessions: Session[] = [];
      let localActivities: Activity[] = [];
      try {
        localPlayers = JSON.parse(localStorage.getItem('touchline_players') || '[]');
        localSessions = JSON.parse(localStorage.getItem('touchline_sessions') || '[]');
        localActivities = JSON.parse(localStorage.getItem('touchline_activities') || '[]');
      } catch {}

      const reconciled = reconcileLocalWithServer({
        local: {
          players: localPlayers,
          sessions: localSessions,
          activities: localActivities,
        },
        server: {
          players: Array.isArray(data.players) ? data.players : [],
          sessions: Array.isArray(data.sessions) ? data.sessions : [],
          activities: Array.isArray(data.activities) ? data.activities : [],
          tombstones: Array.isArray(data.tombstones) ? data.tombstones : [],
        },
        pendingOutbox: syncService.getQueueItems(),
        localMatchesSquad,
      });

      try {
        const playersJson = JSON.stringify(reconciled.players);
        const sessionsJson = JSON.stringify(reconciled.sessions);
        const activitiesJson = JSON.stringify(reconciled.activities);
        localStorage.setItem('touchline_players', playersJson);
        localStorage.setItem('touchline_sessions', sessionsJson);
        localStorage.setItem('touchline_activities', activitiesJson);
        localStorage.setItem(STORAGE_KEYS.LOCAL_SQUAD_ID, fetchedProfile.id);
        void persistOfflineKey('touchline_players', playersJson);
        void persistOfflineKey('touchline_sessions', sessionsJson);
        void persistOfflineKey('touchline_activities', activitiesJson);
        void persistOfflineKey(STORAGE_KEYS.LOCAL_SQUAD_ID, fetchedProfile.id);
      } catch {}

      if (reconciled.recoveryDeltas.length > 0) {
        syncService.enqueueDeltas(reconciled.recoveryDeltas, fetchedProfile.id);
      }

      this.isApplyingRemoteUpdate = true;
      try {
        this.remoteDataListeners.forEach((fn) => {
          fn({
            players: reconciled.players,
            sessions: reconciled.sessions,
            activities: reconciled.activities,
            author: this.activeStaff,
            action: 'Reconciled squad state from Cloud sync',
          });
        });
      } finally {
        this.isApplyingRemoteUpdate = false;
      }

      this.notify();
      return this.profile;
    } catch (e) {
      console.warn('pullAndReconcile failed (offline):', e);
      return this.profile;
    }
  }

  /**
   * Ensures profile exists in Cloud DB (used only on initial creation / 404 recovery or manual verify).
   */
  public async ensureProfileOnline(): Promise<{ success: boolean; error?: string }> {
    if (!this.profile) return { success: false, error: 'No profile loaded' };

    const token = await getIdTokenOrNull();
    if (!token) {
      this.authRequired = true;
      this.notify();
      return { success: false, error: 'Sign in with Google to sync to Cloud Squad' };
    }

    // First check if profile already exists on server so we don't blindly overwrite
    try {
      const checkRes = await authedFetch(
        `/api/squad/${encodeURIComponent(this.profile.shareCode || this.profile.id)}/snapshot`
      );
      if (checkRes.status === 401) {
        this.authRequired = true;
        this.notify();
        return { success: false, error: 'Sign in with Google to sync to Cloud Squad' };
      }
      if (checkRes.ok) {
        await this.pullAndReconcile();
        await syncService.triggerSync();
        return { success: true };
      }
    } catch {}

    let playersData: Player[] = [];
    let sessionsData: Session[] = [];
    let activitiesData: Activity[] = [];
    try {
      if (typeof window !== 'undefined') {
        const p = localStorage.getItem('touchline_players');
        if (p) playersData = JSON.parse(p);
        const s = localStorage.getItem('touchline_sessions');
        if (s) sessionsData = JSON.parse(s);
        const a = localStorage.getItem('touchline_activities');
        if (a) activitiesData = JSON.parse(a);
      }
    } catch {}

    try {
      const res = await authedFetch('/api/shared-profile/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profile: this.profile,
          players: playersData,
          sessions: sessionsData,
          activities: activitiesData,
        }),
      });

      if (res.status === 401) {
        this.authRequired = true;
        this.notify();
        return { success: false, error: 'Sign in with Google to sync to Cloud Squad' };
      }

      if (res.ok) {
        this.authRequired = false;
        const data = await res.json();
        if (data.profile) {
          this.profile = { ...this.profile, ...data.profile };
          this.lastSyncedAt = new Date().toISOString();
          this.saveToStorage();
          this.notify();
        }
        return { success: true };
      }
      return { success: false, error: `Server error ${res.status}` };
    } catch (e: any) {
      return { success: false, error: e?.message || 'Network error' };
    }
  }

  public syncActiveStaffFromCoachProfile(coach: CoachProfile) {
    if (!coach || !coach.name) return;
    const cleanName = coach.name.trim();
    const initials =
      cleanName
        .split(/\s+/)
        .map((s) => s[0])
        .join('')
        .substring(0, 2)
        .toUpperCase() || 'CO';
    const instanceId = getOrCreateDeviceInstanceId();
    const safeCoach = (coach.id || cleanName).toLowerCase().replace(/[^a-z0-9]/g, '_');

    this.activeStaff = {
      ...this.activeStaff,
      id: `staff_${safeCoach}_${instanceId}`,
      name: cleanName,
      role: (coach.role as StaffRole) || this.activeStaff.role || 'Assistant Coach',
      email: coach.email ?? this.activeStaff.email ?? '',
      avatarInitials: initials,
      lastActiveAt: new Date().toISOString(),
      isOnline: true,
      coachId: coach.id,
      instanceId,
    };
    this.saveToStorage();
    this.notify();
  }

  public async fetchLatestProfile(): Promise<SharedProfile | null> {
    return this.pullAndReconcile();
  }

  /**
   * Join an existing squad via share code (e.g. TL-8492) or QR.
   * Downloads authoritative cloud snapshot, links coach account, and opens live WebSocket room.
   */
  public async joinProfile(
    rawCode: string,
    staffDetails: { name: string; role: StaffRole; email?: string; coachId?: string },
    currentCoachProfile?: CoachProfile
  ): Promise<{ success: boolean; error?: string; resolvedTeam?: string }> {
    this.isSyncing = true;
    this.notify();

    const code = normalizeShareCode(rawCode);
    if (!code) {
      this.isSyncing = false;
      this.notify();
      return { success: false, error: 'Please enter a valid share code or scan a squad QR.' };
    }

    const token = await getIdTokenOrNull();
    if (!token) {
      this.authRequired = true;
      this.isSyncing = false;
      this.notify();
      return { success: false, error: 'Please sign in with Google to join a cloud squad.' };
    }

    let baseCoach: CoachProfile | null = currentCoachProfile || null;
    if (!baseCoach && typeof window !== 'undefined') {
      try {
        const storedCoach = localStorage.getItem('touchline_coach_profile');
        if (storedCoach) baseCoach = JSON.parse(storedCoach);
      } catch {}
    }

    const instanceId = getOrCreateDeviceInstanceId();
    const effectiveName = (staffDetails.name || baseCoach?.name || 'Coach').trim();
    const effectiveRole = (staffDetails.role ||
      (baseCoach?.role as StaffRole) ||
      'Assistant Coach') as StaffRole;
    const effectiveEmail = staffDetails.email ?? baseCoach?.email ?? '';
    const effectiveCoachId =
      staffDetails.coachId ||
      baseCoach?.id ||
      `coach_${effectiveName.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${instanceId}`;
    const safeCoachSlug = effectiveCoachId.toLowerCase().replace(/[^a-z0-9]/g, '_');
    const perInstanceStaffId = `staff_${safeCoachSlug}_${instanceId}`;

    try {
      const res = await authedFetch('/api/squad/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          staffMember: {
            id: perInstanceStaffId,
            name: effectiveName,
            role: effectiveRole,
            email: effectiveEmail,
            coachId: effectiveCoachId,
            instanceId,
          },
        }),
      });

      if (res.status === 401) {
        this.authRequired = true;
        this.notify();
        return { success: false, error: 'Please sign in with Google to join a cloud squad.' };
      }

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Failed to join squad' }));
        return { success: false, error: err.error || `Squad not found for "${code}"` };
      }

      this.authRequired = false;
      const data = await res.json();
      this.profile = data.profile;
      if (data.activeStaff) {
        this.activeStaff = data.activeStaff;
      }
      if (typeof data.currentSeq === 'number' && this.profile) {
        syncService.resetSeqForSquad(this.profile.id, data.currentSeq);
        this.profile.lastSeq = data.currentSeq;
      }
      this.lastSyncedAt = new Date().toISOString();
      this.saveToStorage();

      const joinedPlayers: Player[] = Array.isArray(data.players) ? data.players : [];
      const joinedSessions: Session[] = Array.isArray(data.sessions) ? data.sessions : [];
      const joinedActivities: Activity[] =
        Array.isArray(data.activities) ? data.activities : [];

      const distinctTeams = Array.from(
        new Set(
          [...joinedPlayers.map((p) => p.team), ...joinedSessions.map((s) => s.team)]
            .map((t) => (t || '').trim())
            .filter(Boolean)
        )
      );
      const resolvedTeam =
        distinctTeams.length === 1
          ? distinctTeams[0]
          : distinctTeams.length > 1
            ? 'All Teams'
            : data.profile.team || 'All Teams';

      if (typeof window !== 'undefined') {
        try {
          syncService.clearQueue();

          const playersJson = JSON.stringify(joinedPlayers);
          const sessionsJson = JSON.stringify(joinedSessions);
          const activitiesJson = JSON.stringify(joinedActivities);
          localStorage.setItem('touchline_players', playersJson);
          localStorage.setItem('touchline_sessions', sessionsJson);
          localStorage.setItem('touchline_activities', activitiesJson);
          localStorage.setItem(STORAGE_KEYS.LOCAL_SQUAD_ID, data.profile.id);
          void persistOfflineKey('touchline_players', playersJson);
          void persistOfflineKey('touchline_sessions', sessionsJson);
          void persistOfflineKey('touchline_activities', activitiesJson);
          void persistOfflineKey(STORAGE_KEYS.LOCAL_SQUAD_ID, data.profile.id);

          const updatedCoach: CoachProfile = {
            ...(baseCoach || {
              licenseLevel: 'UEFA B License',
              club: data.profile.club || 'CDBS',
            }),
            id: effectiveCoachId,
            squadId: data.profile.id,
            name: effectiveName,
            role: effectiveRole,
            email: effectiveEmail,
            club: data.profile.club || baseCoach?.club || 'CDBS',
            shareCode: data.profile.shareCode,
            activeTeam: resolvedTeam,
            createdAt: baseCoach?.createdAt || data.profile.createdAt || new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };

          const coachJson = JSON.stringify(updatedCoach);
          localStorage.setItem('touchline_coach_profile', coachJson);
          localStorage.setItem('touchline_active_team_filter', resolvedTeam);
          localStorage.setItem('touchline_onboarding_completed', 'true');
          void persistOfflineKey('touchline_coach_profile', coachJson);
          void persistOfflineKey('touchline_active_team_filter', resolvedTeam);
          void persistOfflineKey('touchline_onboarding_completed', 'true');
        } catch (err) {
          console.warn('Failed to hydrate local storage on join:', err);
        }
      }

      // Connect WebSocket immediately to joined squad room
      this.disconnectWebSocket(true);
      void this.connectWebSocket();

      this.isApplyingRemoteUpdate = true;
      try {
        this.remoteDataListeners.forEach((fn) => {
          try {
            fn({
              players: joinedPlayers,
              sessions: joinedSessions,
              activities: joinedActivities,
              author: this.activeStaff,
              action: `Joined ${data.profile.name || data.profile.team} (${joinedPlayers.length} players)`,
            });
          } catch {}
        });
      } finally {
        this.isApplyingRemoteUpdate = false;
      }

      this.notify();
      return { success: true, resolvedTeam };
    } catch (e: any) {
      return { success: false, error: e.message || 'Network error connecting to squad' };
    } finally {
      this.isSyncing = false;
      this.notify();
    }
  }

  public async createProfile(
    name: string,
    club: string,
    team: string,
    owner: { name: string; role: StaffRole; email?: string }
  ): Promise<{ success: boolean; profile?: SharedProfile; error?: string }> {
    this.isSyncing = true;
    this.notify();

    try {
      const res = await authedFetch('/api/squad/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, club, team, owner }),
      });

      if (res.status === 401) {
        this.authRequired = true;
        return { success: false, error: 'Sign in with Google to create a cloud squad profile.' };
      }

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Failed to create squad' }));
        return { success: false, error: err.error || 'Failed to create squad' };
      }

      this.authRequired = false;
      const data = await res.json();
      this.profile = data.profile;
      if (data.profile.staff?.[0]) {
        this.activeStaff = data.profile.staff[0];
      }
      this.lastSyncedAt = new Date().toISOString();
      this.saveToStorage();
      this.disconnectWebSocket(true);
      void this.connectWebSocket();
      this.notify();

      return { success: true, profile: this.profile ?? undefined };
    } catch (e: any) {
      return { success: false, error: e.message || 'Network error' };
    } finally {
      this.isSyncing = false;
      this.notify();
    }
  }

  public switchStaffMember(staff: StaffMember) {
    this.activeStaff = { ...staff, lastActiveAt: new Date().toISOString() };
    this.saveToStorage();

    if (this.profile) {
      authedFetch(`/api/squad/${encodeURIComponent(this.profile.id)}/staff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ staffMember: this.activeStaff }),
      }).catch(() => {});
      void this.sendWsSubscribe();
    }

    this.notify();
  }

  public broadcastLocalDeltas(deltas: any[]) {
    if (!this.profile || !this.broadcastChannel || deltas.length === 0) return;
    try {
      this.broadcastChannel.postMessage({
        type: 'local_deltas',
        profileId: this.profile.id,
        author: this.activeStaff,
        senderInstanceId: this.activeStaff.instanceId,
        deltas,
      });
    } catch {}
  }

  public initProfileForCoach(
    coachProfile: CoachProfile,
    players: Player[],
    staffList?: StaffMember[]
  ): SharedProfile {
    const initials =
      coachProfile.name
        .split(' ')
        .map((s: string) => s[0])
        .join('')
        .substring(0, 2)
        .toUpperCase() || 'JM';

    const leadStaff: StaffMember = {
      id: `staff_lead_${Date.now()}`,
      name: coachProfile.name,
      role: (coachProfile.role as StaffRole) || 'Lead Academy Coach',
      email:
        coachProfile.email ||
        `${coachProfile.name.toLowerCase().replace(/\s+/g, '.')}@${(coachProfile.club || 'cdbs')
          .toLowerCase()
          .replace(/\s+/g, '')}.app`,
      isOwner: true,
      avatarInitials: initials,
      joinedAt: new Date().toISOString(),
      lastActiveAt: new Date().toISOString(),
      isOnline: true,
      coachId: coachProfile.id,
      instanceId: getOrCreateDeviceInstanceId(),
    };

    const sourceStaff = staffList && staffList.length > 0 ? staffList : DEFAULT_STAFF_MEMBERS;
    const combinedStaff: StaffMember[] = [leadStaff];
    sourceStaff.forEach((st) => {
      if (!combinedStaff.some((s) => s.name.toLowerCase() === st.name.toLowerCase())) {
        combinedStaff.push({
          ...st,
          isOwner: false,
        });
      }
    });

    const shareCode =
      normalizeShareCode(coachProfile.shareCode) || `TL-${Math.floor(1000 + Math.random() * 9000)}`;
    coachProfile.shareCode = shareCode;
    const profileId =
      coachProfile.squadId || (coachProfile.id ? `profile_${coachProfile.id}` : `profile_${Date.now()}`);
    coachProfile.squadId = profileId;

    const newProfile: SharedProfile = {
      id: profileId,
      shareCode,
      name: `${coachProfile.club} ${coachProfile.activeTeam} Staff`,
      club: coachProfile.club,
      team: coachProfile.activeTeam,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      version: 1,
      lastSeq: 0,
      staff: combinedStaff,
      activityFeed: [
        {
          id: `act_${Date.now()}`,
          staffId: leadStaff.id,
          staffName: leadStaff.name,
          staffRole: leadStaff.role,
          action: `Initialized squad with ${players.length} players & ${combinedStaff.length} staff`,
          timestamp: new Date().toISOString(),
          entityType: 'staff',
        },
      ],
      messages: [],
    };

    this.profile = newProfile;
    this.activeStaff = leadStaff;
    this.lastSyncedAt = new Date().toISOString();
    this.saveToStorage();
    this.disconnectWebSocket(true);
    this.connectWebSocket();
    this.notify();

    return newProfile;
  }

  public async addStaffMember(
    name: string,
    role: StaffRole,
    email: string = '',
    isOwner: boolean = false
  ): Promise<{ success: boolean; staff?: StaffMember; error?: string }> {
    const cleanName = name.trim();
    if (!cleanName) return { success: false, error: 'Staff name is required' };

    const initials =
      cleanName
        .split(' ')
        .map((s) => s[0])
        .join('')
        .substring(0, 2)
        .toUpperCase() || 'ST';

    const newStaff: StaffMember = {
      id: `staff_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
      name: cleanName,
      role,
      email: email.trim(),
      avatarInitials: initials,
      joinedAt: new Date().toISOString(),
      lastActiveAt: new Date().toISOString(),
      isOnline: false,
      isOwner,
    };

    if (!this.profile) {
      this.initDefaultLocalProfile();
    }

    if (this.profile) {
      const exists = this.profile.staff.some(
        (s) => s.id === newStaff.id || s.name.toLowerCase() === newStaff.name.toLowerCase()
      );
      if (!exists) {
        this.profile.staff.push(newStaff);
      }
      this.profile.activityFeed.unshift({
        id: `act_${Date.now()}`,
        staffId: this.activeStaff.id,
        staffName: this.activeStaff.name,
        staffRole: this.activeStaff.role,
        action: `Added ${newStaff.name} as ${newStaff.role}`,
        timestamp: new Date().toISOString(),
        entityType: 'staff',
      });
      this.saveToStorage();
      this.notify();

      if (this.isOnline) {
        authedFetch(`/api/squad/${encodeURIComponent(this.profile.id)}/staff`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ staffMember: newStaff }),
        }).catch(() => {});
      }
    }

    return { success: true, staff: newStaff };
  }

  public removeStaffMember(staffId: string): boolean {
    if (!this.profile) return false;
    const staff = this.profile.staff.find((s) => s.id === staffId);
    if (!staff || staff.isOwner || staff.id === this.activeStaff.id) return false;

    const prevStaff = [...this.profile.staff];
    const prevFeed = [...(this.profile.activityFeed || [])];
    const prevVersion = this.profile.version || 1;
    const now = new Date().toISOString();

    this.profile.staff = this.profile.staff.filter((s) => s.id !== staffId);
    this.onlineStaffIds.delete(staffId);
    this.profile.activityFeed = [
      {
        id: `act_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        staffId: this.activeStaff.id,
        staffName: this.activeStaff.name,
        staffRole: this.activeStaff.role,
        action: `Removed ${staff.name} (${staff.role}) from coaching staff`,
        timestamp: now,
        entityType: 'staff',
      },
      ...(this.profile.activityFeed || []),
    ];
    this.profile.version = prevVersion + 1;
    this.saveToStorage();
    this.notify();

    try {
      this.broadcastChannel?.postMessage({
        type: 'staff_updated',
        profileId: this.profile.id,
        allStaff: this.profile.staff,
        activityFeed: this.profile.activityFeed,
        version: this.profile.version,
        removedStaffId: staffId,
        removedStaffName: staff.name,
        actor: this.activeStaff,
      });
    } catch {}

    if (this.isOnline) {
      const profileId = this.profile.id;
      authedFetch(`/api/squad/${encodeURIComponent(profileId)}/staff/${encodeURIComponent(staffId)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ actor: this.activeStaff }),
      })
        .then(async (res) => {
          if (res.status === 401) {
            this.authRequired = true;
            this.notify();
            this.showSyncToast(
              'Sign in with Google to sync staff removal to Cloud',
              'Sync',
              'System'
            );
            return;
          }
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            if ((res.status === 400 || res.status === 403) && this.profile?.id === profileId) {
              this.profile.staff = prevStaff;
              this.profile.activityFeed = prevFeed;
              this.profile.version = prevVersion;
              this.saveToStorage();
              this.notify();
              this.showSyncToast(
                data?.error || 'Cannot remove this staff member',
                'Sync',
                'System'
              );
            }
            return;
          }
          if (this.profile?.id === profileId && Array.isArray(data?.staff)) {
            this.profile.staff = data.staff;
            if (Array.isArray(data.activityFeed)) {
              this.profile.activityFeed = data.activityFeed;
            }
            if (typeof data.version === 'number') {
              this.profile.version = data.version;
            }
            this.saveToStorage();
            this.notify();
          }
        })
        .catch(() => {});
    }

    return true;
  }

  public async sendChatMessage(
    text: string,
    category: 'general' | 'availability' | 'session' | 'medical' = 'general'
  ): Promise<{ success: boolean; message?: StaffChatMessage; error?: string }> {
    if (!this.profile || !text.trim()) {
      return { success: false, error: 'Cannot send empty message or no active profile' };
    }

    const newMessage: StaffChatMessage = {
      id: `msg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      profileId: this.profile.id,
      senderId: this.activeStaff.id,
      senderName: this.activeStaff.name,
      senderRole: this.activeStaff.role,
      senderInitials: this.activeStaff.avatarInitials,
      text: text.trim(),
      category,
      timestamp: new Date().toISOString(),
    };

    if (!this.profile.messages) this.profile.messages = [];
    this.profile.messages.push(newMessage);
    this.saveToStorage();
    this.notify();

    if (this.broadcastChannel) {
      try {
        this.broadcastChannel.postMessage({
          type: 'chat_message',
          profileId: this.profile.id,
          message: newMessage,
        });
      } catch {}
    }

    try {
      const token = await getIdTokenOrNull();
      if (this.isOnline && token) {
        await authedFetch(`/api/squad/${encodeURIComponent(this.profile.id)}/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: newMessage }),
        });
      }
    } catch {}

    return { success: true, message: newMessage };
  }

  public getShareableLink(): string {
    if (typeof window === 'undefined' || !this.profile) return '';
    return `${window.location.origin}/?join_code=${this.profile.shareCode}`;
  }

  public disconnect() {
    this.disconnectWebSocket();
    this.profile = null;
    this.onlineStaffIds.clear();
    this.saveToStorage();
    this.notify();
  }
}

export const sharedProfileService = new SharedProfileService();
