import { Activity, CoachProfile, Player, Session, TacticalPlay } from '../types/coach';
import { authedFetch, getIdTokenOrNull } from '../lib/authClient';
import { persistOfflineKey, removeOfflineKey } from './offlineStore';
import { syncService } from './syncService';
import { sharedProfileService } from './sharedProfileService';
import { computeCollectionDeltas, computeSessionGranularDeltas } from '../utils/syncEngine';
import { repairCorruptedBeepTestSessions } from '../utils/coachMath';

const STORAGE_KEYS = {
  PLAYERS: 'touchline_players',
  SESSIONS: 'touchline_sessions',
  ACTIVITIES: 'touchline_activities',
  TACTICAL_PLAYS: 'touchline_tactical_plays',
  COACH_PROFILE: 'touchline_coach_profile',
  THEME: 'touchline_theme',
  ONBOARDING_COMPLETED: 'touchline_onboarding_completed',
  ACTIVE_TEAM_FILTER: 'touchline_active_team_filter',
  ANDROID_FRAME_ENABLED: 'touchline_android_frame_mode',
  DEVICE_FRAME_MODE: 'touchline_device_frame_mode',
  CLEAN_SESSIONS_V1: 'touchline_sessions_wiped_v1',
  CLEAN_ACTIVITIES_V1: 'touchline_activities_wiped_v1',
};

export const DEFAULT_ACTIVITIES: Activity[] = [];

export const SAMPLE_PLAYERS: Player[] = [
  { id: 'ply_1', name: 'Zsigmund', shirtNumber: 1, team: 'CDBS', position: 'GK', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_2', name: 'Jonathan Soliman', shirtNumber: 2, team: 'CDBS', position: 'CB', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_3', name: 'Gabriel Grajo', shirtNumber: 3, team: 'CDBS', position: 'CB', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_4', name: 'Boaz Marzan', shirtNumber: 4, team: 'CDBS', position: 'CB', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_5', name: 'Calix Nuñez', shirtNumber: 5, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_6', name: 'Gerris Elbo', shirtNumber: 6, team: 'CDBS', position: 'CB', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_7', name: 'Liam Escaño', shirtNumber: 7, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_8', name: 'Nathan Ayon-Ayon', shirtNumber: 9, team: 'CDBS', position: 'ST', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_9', name: 'Eurwyn Tagum', shirtNumber: 10, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_10', name: 'Noah Non', shirtNumber: 11, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_11', name: 'Marcus Asinas', shirtNumber: 12, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_12', name: 'Ezekiel Ipac', shirtNumber: 13, team: 'CDBS', position: 'ST', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_13', name: "Kalvine O'coner", shirtNumber: 14, team: 'CDBS', position: 'GK', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_14', name: 'Renz Cerdena', shirtNumber: 19, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_15', name: 'Elkan Cacayuran', shirtNumber: 20, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_16', name: 'Josh Cipres', shirtNumber: 21, team: 'CDBS', position: 'CB', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_17', name: 'Jacob Leyco', shirtNumber: 22, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_18', name: 'Gavin Salting', shirtNumber: 23, team: 'CDBS', position: 'CB', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_19', name: 'Gavin Manguiat', shirtNumber: 24, team: 'CDBS', position: 'ST', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_20', name: 'Rylie Quinñones', shirtNumber: 26, team: 'CDBS', position: 'CB', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_21', name: 'Kian Cordova', shirtNumber: 30, team: 'CDBS', position: 'CB', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_22', name: 'Johann Cordova', shirtNumber: 31, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_23', name: 'Andre Fernandez', shirtNumber: 32, team: 'CDBS', position: 'CB', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_24', name: 'Grayson Salting', shirtNumber: 34, team: 'CDBS', position: 'CB', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_25', name: 'Matthew Fuentes', shirtNumber: 35, team: 'CDBS', position: 'CB', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_26', name: 'Jayden Rivera', shirtNumber: 51, team: 'CDBS', position: 'CB', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_27', name: 'Xavi Serrano', shirtNumber: 67, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'ply_28', name: 'Rowan Limin', shirtNumber: 99, team: 'CDBS', position: 'CB', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
];

export function createDefaultSamplePlayers(teamName: string = 'CDBS'): Player[] {
  const cleanTeam = teamName.trim() || 'CDBS';
  return SAMPLE_PLAYERS.map((p) => ({
    ...p,
    team: cleanTeam,
  }));
}

export const DEFAULT_COACH_PROFILE: CoachProfile = {
  id: 'coach_joseph_macatangay_cdbs',
  name: 'Joseph Macatangay',
  role: 'Lead Academy Coach',
  club: 'CDBS',
  licenseLevel: 'UEFA A License',
  activeTeam: 'CDBS',
  email: 'j.macatangay@touchlinecoach.app',
  shareCode: 'TL-8492',
};

export const SAMPLE_SESSIONS: Session[] = [];

class StorageService {
  private onlineSyncTimeout: any = null;

  public ensureCoachId(profile: CoachProfile): CoachProfile {
    if (!profile.id) {
      const safeName = profile.name.toLowerCase().replace(/[^a-z0-9]/g, '_');
      const safeClub = (profile.club || 'cdbs').toLowerCase().replace(/[^a-z0-9]/g, '_');
      profile.id = `coach_${safeName}_${safeClub}`;
    }
    if (!profile.shareCode) {
      if (profile.id.includes('joseph') || profile.id.includes('marcus')) {
        profile.shareCode = 'TL-8492';
      } else {
        try {
          const storedSp = typeof window !== 'undefined' ? localStorage.getItem('touchline_shared_profile') : null;
          if (storedSp) {
            const parsed = JSON.parse(storedSp);
            if (parsed.shareCode) profile.shareCode = parsed.shareCode;
          }
        } catch {}
      }
      if (!profile.shareCode) {
        profile.shareCode = 'TL-8492';
      }
    }
    if (!profile.createdAt) {
      profile.createdAt = new Date().toISOString();
    }
    profile.updatedAt = new Date().toISOString();
    return profile;
  }

  public getPlayers(): Player[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.PLAYERS);
      if (data !== null) {
        return JSON.parse(data);
      }
      return SAMPLE_PLAYERS;
    } catch {
      return SAMPLE_PLAYERS;
    }
  }

  public savePlayers(players: Player[], isRemote: boolean = false) {
    let prevPlayers: Player[] = [];
    try {
      const prevRaw = localStorage.getItem(STORAGE_KEYS.PLAYERS);
      if (prevRaw) prevPlayers = JSON.parse(prevRaw);
    } catch {}

    const serialized = JSON.stringify(players);
    localStorage.setItem(STORAGE_KEYS.PLAYERS, serialized);
    void persistOfflineKey(STORAGE_KEYS.PLAYERS, serialized);

    if (!isRemote && !sharedProfileService.isRemoteSyncing()) {
      const deltas = computeCollectionDeltas(prevPlayers, players, 'player');
      if (deltas.length > 0) {
        const activeStaff = sharedProfileService.getState().activeStaff;
        const enriched = deltas.map((d) => ({
          ...d,
          staffMember: activeStaff,
          actionDescription:
            d.op === 'delete'
              ? 'Removed player from squad'
              : `Updated player ${(d.payload as Player)?.name || ''}`.trim(),
        }));
        const squadId = sharedProfileService.getState().profile?.id;
        syncService.enqueueDeltas(enriched, squadId);
        sharedProfileService.broadcastLocalDeltas(enriched);
      }
    }
  }

  public ensureCleanSessionStart(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      if (localStorage.getItem(STORAGE_KEYS.CLEAN_SESSIONS_V1) === 'true') {
        return false;
      }
      localStorage.setItem(STORAGE_KEYS.SESSIONS, '[]');
      void persistOfflineKey(STORAGE_KEYS.SESSIONS, '[]');
      syncService.purgeSessionItems();
      localStorage.setItem(STORAGE_KEYS.CLEAN_SESSIONS_V1, 'true');
      void persistOfflineKey(STORAGE_KEYS.CLEAN_SESSIONS_V1, 'true');
      return true;
    } catch {
      return false;
    }
  }

  public getSessions(): Session[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.SESSIONS);
      if (data !== null) {
        const parsed: Session[] = JSON.parse(data);
        let acts: Activity[] = DEFAULT_ACTIVITIES;
        try {
          const actRaw = localStorage.getItem(STORAGE_KEYS.ACTIVITIES);
          if (actRaw) acts = JSON.parse(actRaw);
        } catch {}
        const { sessions: repaired, changed } = repairCorruptedBeepTestSessions(parsed, acts);
        if (changed) {
          this.saveSessions(repaired);
        }
        return repaired;
      }
      return SAMPLE_SESSIONS;
    } catch {
      return SAMPLE_SESSIONS;
    }
  }

  public saveSessions(sessions: Session[], isRemote: boolean = false) {
    let prevSessions: Session[] = [];
    try {
      const prevRaw = localStorage.getItem(STORAGE_KEYS.SESSIONS);
      if (prevRaw) prevSessions = JSON.parse(prevRaw);
    } catch {}

    let acts: Activity[] = DEFAULT_ACTIVITIES;
    try {
      const actRaw = localStorage.getItem(STORAGE_KEYS.ACTIVITIES);
      if (actRaw) acts = JSON.parse(actRaw);
    } catch {}
    const { sessions: normalizedSessions } = repairCorruptedBeepTestSessions(sessions, acts);

    const serialized = JSON.stringify(normalizedSessions);
    localStorage.setItem(STORAGE_KEYS.SESSIONS, serialized);
    void persistOfflineKey(STORAGE_KEYS.SESSIONS, serialized);

    if (!isRemote && !sharedProfileService.isRemoteSyncing()) {
      const deltas = computeSessionGranularDeltas(prevSessions, normalizedSessions);
      if (deltas.length > 0) {
        const activeStaff = sharedProfileService.getState().activeStaff;
        const enriched = deltas.map((d) => ({
          ...d,
          staffMember: activeStaff,
        }));
        const squadId = sharedProfileService.getState().profile?.id;
        syncService.enqueueDeltas(enriched, squadId);
        sharedProfileService.broadcastLocalDeltas(enriched);
      }
    }
  }

  public ensureCleanActivitiesStart(): boolean {
    if (typeof window === 'undefined') return false;
    try {
      if (localStorage.getItem(STORAGE_KEYS.CLEAN_ACTIVITIES_V1) === 'true') {
        return false;
      }
      localStorage.setItem(STORAGE_KEYS.ACTIVITIES, '[]');
      void persistOfflineKey(STORAGE_KEYS.ACTIVITIES, '[]');
      syncService.purgeActivityItems();
      localStorage.setItem(STORAGE_KEYS.CLEAN_ACTIVITIES_V1, 'true');
      void persistOfflineKey(STORAGE_KEYS.CLEAN_ACTIVITIES_V1, 'true');
      return true;
    } catch {
      return false;
    }
  }

  private normalizeActivitiesList(list: Activity[]): { activities: Activity[]; changed: boolean } {
    let changed = false;
    const normalized = list.map((a) => {
      if (a.id === 'act_beep_test' && a.name === 'Multi-Stage Fitness Test (Beep Test)') {
        changed = true;
        return {
          ...a,
          name: '20m Beep Test',
          description:
            '20-meter progressive multi-stage shuttle run (Léger protocol) scored as level-shuttle (e.g. 9-3, 10-1). Ranked by level first, then shuttle.',
        };
      }
      return a;
    });
    return {
      activities: normalized,
      changed,
    };
  }

  public getActivities(): Activity[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.ACTIVITIES);
      if (data !== null) {
        const parsed: Activity[] = JSON.parse(data);
        const { activities, changed } = this.normalizeActivitiesList(parsed);
        if (changed) {
          const serialized = JSON.stringify(activities);
          localStorage.setItem(STORAGE_KEYS.ACTIVITIES, serialized);
          void persistOfflineKey(STORAGE_KEYS.ACTIVITIES, serialized);
        }
        return activities;
      }
      return DEFAULT_ACTIVITIES;
    } catch {
      return DEFAULT_ACTIVITIES;
    }
  }

  public saveActivities(activities: Activity[], isRemote: boolean = false) {
    let prevActivities: Activity[] = [];
    try {
      const prevRaw = localStorage.getItem(STORAGE_KEYS.ACTIVITIES);
      if (prevRaw) prevActivities = JSON.parse(prevRaw);
    } catch {}

    const { activities: normalized } = this.normalizeActivitiesList(activities);
    const serialized = JSON.stringify(normalized);
    localStorage.setItem(STORAGE_KEYS.ACTIVITIES, serialized);
    void persistOfflineKey(STORAGE_KEYS.ACTIVITIES, serialized);

    if (!isRemote && !sharedProfileService.isRemoteSyncing()) {
      const deltas = computeCollectionDeltas(prevActivities, normalized, 'activity');
      if (deltas.length > 0) {
        const activeStaff = sharedProfileService.getState().activeStaff;
        const enriched = deltas.map((d) => ({
          ...d,
          staffMember: activeStaff,
          actionDescription:
            d.op === 'delete'
              ? 'Deleted drill activity'
              : `Saved drill ${(d.payload as Activity)?.name || ''}`.trim(),
        }));
        const squadId = sharedProfileService.getState().profile?.id;
        syncService.enqueueDeltas(enriched, squadId);
        sharedProfileService.broadcastLocalDeltas(enriched);
      }
    }
  }

  public getCoachProfile(): CoachProfile {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.COACH_PROFILE);
      if (data) {
        const parsed: CoachProfile = JSON.parse(data);
        return this.ensureCoachId(parsed);
      }
      return this.ensureCoachId(DEFAULT_COACH_PROFILE);
    } catch {
      return this.ensureCoachId(DEFAULT_COACH_PROFILE);
    }
  }

  public saveCoachProfile(profile: CoachProfile, pushOnline: boolean = true) {
    const enriched = this.ensureCoachId(profile);
    const serialized = JSON.stringify(enriched);
    localStorage.setItem(STORAGE_KEYS.COACH_PROFILE, serialized);
    void persistOfflineKey(STORAGE_KEYS.COACH_PROFILE, serialized);
    if (enriched.squadId) {
      localStorage.setItem('touchline_local_squad_id', enriched.squadId);
      void persistOfflineKey('touchline_local_squad_id', enriched.squadId);
    }
    if (pushOnline) {
      this.scheduleOnlineSync();
    }
  }

  /**
   * Sync coach account metadata (or explicit full seed during onboarding) to unified Cloud DB.
   */
  public async syncCoachDatabaseOnline(
    customProfile?: CoachProfile,
    customPlayers?: Player[],
    customStaff?: any[]
  ): Promise<{ success: boolean; coachId?: string; version?: number; error?: string }> {
    try {
      const token = await getIdTokenOrNull();
      if (!token) {
        return { success: false, error: 'Sign in with Google to save coach database online.' };
      }

      const prof = customProfile ? this.ensureCoachId(customProfile) : this.getCoachProfile();
      const players = customPlayers !== undefined ? customPlayers : this.getPlayers();
      const staff = customStaff !== undefined ? customStaff : (sharedProfileService.getState().profile?.staff || []);
      const sessions = this.getSessions();
      const activities = this.getActivities();

      const shareCode = prof.shareCode || sharedProfileService.getState().profile?.shareCode || 'TL-8492';
      prof.shareCode = shareCode;

      const payload = {
        coachId: prof.id,
        shareCode,
        profile: prof,
        players,
        staff,
        sessions,
        activities,
      };

      const res = await authedFetch('/api/coach/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.status === 401) {
        return { success: false, error: 'Sign in with Google to save coach database online.' };
      }

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        return { success: false, error: errJson.error || `HTTP ${res.status}` };
      }

      const json = await res.json();
      if (json.squadId) {
        prof.squadId = json.squadId;
        const profJson = JSON.stringify(prof);
        localStorage.setItem(STORAGE_KEYS.COACH_PROFILE, profJson);
        localStorage.setItem('touchline_local_squad_id', json.squadId);
        void persistOfflineKey(STORAGE_KEYS.COACH_PROFILE, profJson);
        void persistOfflineKey('touchline_local_squad_id', json.squadId);
      }
      return { success: true, coachId: json.coachId, version: json.version };
    } catch (err: any) {
      console.warn('Online coach database sync failed (offline or queued):', err);
      return { success: false, error: err.message || 'Network error' };
    }
  }

  /**
   * Fetch and switch to a specific coach account & its linked unified Cloud squad
   */
  public async loadCoachDatabaseOnline(
    coachId: string
  ): Promise<{ success: boolean; data?: any; error?: string }> {
    try {
      const token = await getIdTokenOrNull();
      if (!token) {
        return { success: false, error: 'Please sign in with Google to load cloud coach data.' };
      }

      const res = await authedFetch(`/api/coach/${encodeURIComponent(coachId)}`);
      if (res.status === 401) {
        return { success: false, error: 'Please sign in with Google to load cloud coach data.' };
      }
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        return { success: false, error: errJson.error || `HTTP ${res.status}` };
      }

      const json = await res.json();
      if (!json.success || !json.data) {
        return { success: false, error: 'Invalid database response' };
      }

      const rec = json.data;
      syncService.clearQueue();

      if (rec.profile) {
        this.saveCoachProfile(rec.profile, false);
      }
      if (Array.isArray(rec.players)) {
        this.savePlayers(rec.players, true);
      }
      if (Array.isArray(rec.sessions)) {
        this.saveSessions(rec.sessions, true);
      }
      if (Array.isArray(rec.activities)) {
        this.saveActivities(rec.activities, true);
      }

      if (rec.profile?.activeTeam) {
        this.setActiveTeamFilter(rec.profile.activeTeam);
      }

      if (typeof rec.currentSeq === 'number' && rec.squadId) {
        syncService.resetSeqForSquad(rec.squadId, rec.currentSeq);
      }

      sharedProfileService.initProfileForCoach(rec.profile, rec.players, rec.staff);
      return { success: true, data: rec };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to load coach database' };
    }
  }

  public async listOnlineCoachDatabases(): Promise<Array<any>> {
    try {
      const token = await getIdTokenOrNull();
      if (!token) return [];
      const res = await authedFetch('/api/coaches');
      if (!res.ok) return [];
      const json = await res.json();
      return json.coaches || [];
    } catch {
      return [];
    }
  }

  public async deleteOnlineCoachDatabase(coachId: string): Promise<boolean> {
    try {
      const token = await getIdTokenOrNull();
      if (!token) return false;
      const res = await authedFetch(`/api/coach/${encodeURIComponent(coachId)}`, { method: 'DELETE' });
      return res.ok;
    } catch {
      return false;
    }
  }

  public async deleteCoachProfile(coachId: string): Promise<{
    success: boolean;
    wasActive: boolean;
    remainingCoaches: Array<any>;
    switchedToCoachId: string | null;
    error?: string;
  }> {
    try {
      const current = this.getCoachProfile();
      const wasActive = current.id === coachId || current.name === coachId;

      await this.deleteOnlineCoachDatabase(coachId);

      const remaining = await this.listOnlineCoachDatabases();
      const filtered = remaining.filter((c) => c.coachId !== coachId);

      let switchedToCoachId: string | null = null;

      if (wasActive) {
        syncService.clearQueue();

        if (filtered.length > 0 && typeof filtered[0]?.coachId === 'string') {
          const nextCoachId: string = filtered[0].coachId;
          switchedToCoachId = nextCoachId;
          await this.loadCoachDatabaseOnline(nextCoachId);
        } else {
          const cleanProfile: CoachProfile = {
            id: `coach_${Date.now()}`,
            name: 'Joseph Macatangay',
            role: 'Lead Academy Coach',
            club: 'CDBS',
            activeTeam: 'CDBS',
            licenseLevel: 'UEFA A License',
            email: 'j.macatangay@touchlinecoach.app',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };

          this.saveCoachProfile(cleanProfile, false);
          this.savePlayers([], true);
          this.saveSessions([], true);
          this.saveActivities(DEFAULT_ACTIVITIES, true);
          this.setActiveTeamFilter('CDBS');
          sharedProfileService.disconnect();
        }
      }

      return {
        success: true,
        wasActive,
        remainingCoaches: filtered,
        switchedToCoachId,
      };
    } catch (err: any) {
      console.warn('deleteCoachProfile error:', err);
      return {
        success: false,
        wasActive: false,
        remainingCoaches: [],
        switchedToCoachId: null,
        error: err.message || 'Failed to delete coach profile',
      };
    }
  }

  /**
   * Debounced trigger for syncing coach profile metadata updates
   */
  public scheduleOnlineSync() {
    if (typeof window === 'undefined') return;
    if (this.onlineSyncTimeout) {
      clearTimeout(this.onlineSyncTimeout);
    }
    this.onlineSyncTimeout = setTimeout(() => {
      this.syncCoachDatabaseOnline();
    }, 800);
  }

  public getActiveTeamFilter(): string | null {
    return localStorage.getItem(STORAGE_KEYS.ACTIVE_TEAM_FILTER);
  }

  public setActiveTeamFilter(team: string) {
    localStorage.setItem(STORAGE_KEYS.ACTIVE_TEAM_FILTER, team);
    void persistOfflineKey(STORAGE_KEYS.ACTIVE_TEAM_FILTER, team);
  }

  public isOnboardingCompleted(): boolean {
    return localStorage.getItem(STORAGE_KEYS.ONBOARDING_COMPLETED) === 'true';
  }

  public setOnboardingCompleted(completed: boolean) {
    const val = completed ? 'true' : 'false';
    localStorage.setItem(STORAGE_KEYS.ONBOARDING_COMPLETED, val);
    void persistOfflineKey(STORAGE_KEYS.ONBOARDING_COMPLETED, val);
  }

  public getTheme(): 'dark' | 'light' {
    return (localStorage.getItem(STORAGE_KEYS.THEME) as 'dark' | 'light') || 'dark';
  }

  public setTheme(theme: 'dark' | 'light') {
    localStorage.setItem(STORAGE_KEYS.THEME, theme);
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }

  public isAndroidFrameMode(): boolean {
    return this.getDeviceFrameMode() === 'android';
  }

  public setAndroidFrameMode(enabled: boolean) {
    this.setDeviceFrameMode(enabled ? 'android' : 'none');
  }

  public getDeviceFrameMode(): 'none' | 'iphone14promax' | 'android' {
    const mode = localStorage.getItem(STORAGE_KEYS.DEVICE_FRAME_MODE);
    if (mode === 'iphone14promax' || mode === 'android' || mode === 'none') {
      return mode;
    }
    return localStorage.getItem(STORAGE_KEYS.ANDROID_FRAME_ENABLED) === 'true' ? 'android' : 'none';
  }

  public setDeviceFrameMode(mode: 'none' | 'iphone14promax' | 'android') {
    localStorage.setItem(STORAGE_KEYS.DEVICE_FRAME_MODE, mode);
    localStorage.setItem(STORAGE_KEYS.ANDROID_FRAME_ENABLED, mode === 'android' ? 'true' : 'false');
  }

  public loadSampleData() {
    this.savePlayers(SAMPLE_PLAYERS);
    this.saveSessions(SAMPLE_SESSIONS);
    this.saveActivities(DEFAULT_ACTIVITIES);
    this.saveCoachProfile(DEFAULT_COACH_PROFILE);
    this.setActiveTeamFilter(DEFAULT_COACH_PROFILE.activeTeam);
    this.setOnboardingCompleted(true);
    sharedProfileService.initProfileForCoach(DEFAULT_COACH_PROFILE, SAMPLE_PLAYERS);
  }

  public getTacticalPlays(): TacticalPlay[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.TACTICAL_PLAYS);
      if (data) {
        const parsed = JSON.parse(data);
        return Array.isArray(parsed) ? parsed : [];
      }
      return [];
    } catch {
      return [];
    }
  }

  public saveTacticalPlays(plays: TacticalPlay[]) {
    try {
      const serialized = JSON.stringify(plays);
      localStorage.setItem(STORAGE_KEYS.TACTICAL_PLAYS, serialized);
      void persistOfflineKey(STORAGE_KEYS.TACTICAL_PLAYS, serialized);
    } catch (e) {
      console.warn('Failed to save tactical plays', e);
    }
  }

  public exportFullBackupJson(): string {
    const backup = {
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      coachProfile: this.getCoachProfile(),
      players: this.getPlayers(),
      sessions: this.getSessions(),
      activities: this.getActivities(),
      tacticalPlays: this.getTacticalPlays(),
    };
    return JSON.stringify(backup, null, 2);
  }

  public restoreFullBackupJson(jsonString: string): boolean {
    try {
      const parsed = JSON.parse(jsonString);
      if (parsed.players && Array.isArray(parsed.players)) {
        this.savePlayers(parsed.players);
      }
      if (parsed.sessions && Array.isArray(parsed.sessions)) {
        this.saveSessions(parsed.sessions);
      }
      if (parsed.activities && Array.isArray(parsed.activities)) {
        this.saveActivities(parsed.activities);
      }
      if (parsed.tacticalPlays && Array.isArray(parsed.tacticalPlays)) {
        this.saveTacticalPlays(parsed.tacticalPlays);
      }
      if (parsed.coachProfile) {
        this.saveCoachProfile(parsed.coachProfile);
      }
      this.setOnboardingCompleted(true);
      return true;
    } catch (e) {
      console.error('Failed to restore backup', e);
      return false;
    }
  }

  public purgeAllData() {
    localStorage.removeItem(STORAGE_KEYS.PLAYERS);
    localStorage.removeItem(STORAGE_KEYS.SESSIONS);
    localStorage.removeItem(STORAGE_KEYS.ACTIVITIES);
    localStorage.removeItem(STORAGE_KEYS.TACTICAL_PLAYS);
    localStorage.removeItem(STORAGE_KEYS.COACH_PROFILE);
    localStorage.removeItem(STORAGE_KEYS.ONBOARDING_COMPLETED);
    void removeOfflineKey(STORAGE_KEYS.PLAYERS);
    void removeOfflineKey(STORAGE_KEYS.SESSIONS);
    void removeOfflineKey(STORAGE_KEYS.ACTIVITIES);
    void removeOfflineKey(STORAGE_KEYS.TACTICAL_PLAYS);
    void removeOfflineKey(STORAGE_KEYS.COACH_PROFILE);
    void removeOfflineKey(STORAGE_KEYS.ONBOARDING_COMPLETED);
  }
}

export const storageService = new StorageService();
