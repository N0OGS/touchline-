/**
 * Touchline Coach - Relational SQLite Database Engine (Node.js v22 node:sqlite)
 * Single authoritative multi-coach persistence layer with WAL concurrency,
 * per-row session attendance & drill results, monotonic sequence changelog,
 * idempotent clientMutationId deduplication, and deletion tombstones.
 */

import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';
import path from 'path';
import {
  Activity,
  ActivityResult,
  AttendanceStatus,
  CoachProfile,
  DeltaMutation,
  Player,
  Session,
  SharedProfile,
  SharedProfileActivityItem,
  StaffChatMessage,
  StaffMember,
  SyncChangelogEntry,
  SyncEntityType,
  TombstoneRecord,
} from '../types/coach';
import { normalizeShareCode } from '../utils/shareCode';
import { parseIsoTimestamp } from '../utils/syncEngine';

export interface SquadSnapshot {
  profile: SharedProfile;
  players: Player[];
  sessions: Session[];
  activities: Activity[];
  tombstones: TombstoneRecord[];
  currentSeq: number;
}

export interface ApplyMutationsResult {
  success: boolean;
  currentSeq: number;
  version: number;
  updatedAt: string;
  appliedEntries: SyncChangelogEntry[];
  deduplicatedIds: string[];
  newActivityFeedItems: SharedProfileActivityItem[];
}

export interface LegacySeedDefaults {
  players: Player[];
  sessions: Session[];
  activities: Activity[];
  staff: StaffMember[];
  coachProfile: CoachProfile;
}

function simpleHash(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

function makeInitials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .map((s) => s[0])
      .join('')
      .substring(0, 2)
      .toUpperCase() || 'CO'
  );
}

export class SquadDatabase {
  private db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      const dir = path.dirname(dbPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }

    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;
    `);
    this.initSchema();
  }

  public close() {
    this.db.close();
  }

  private initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS squads (
        id TEXT PRIMARY KEY,
        share_code TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        club TEXT NOT NULL,
        team TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        last_seq INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS coaches (
        coach_id TEXT PRIMARY KEY,
        squad_id TEXT NOT NULL,
        profile_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (squad_id) REFERENCES squads(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS staff_members (
        id TEXT PRIMARY KEY,
        squad_id TEXT NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL,
        email TEXT NOT NULL DEFAULT '',
        is_owner INTEGER NOT NULL DEFAULT 0,
        avatar_initials TEXT NOT NULL,
        joined_at TEXT NOT NULL,
        last_active_at TEXT NOT NULL,
        is_online INTEGER NOT NULL DEFAULT 0,
        coach_id TEXT,
        instance_id TEXT,
        FOREIGN KEY (squad_id) REFERENCES squads(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS players (
        squad_id TEXT NOT NULL,
        id TEXT NOT NULL,
        name TEXT NOT NULL,
        shirt_number INTEGER NOT NULL,
        team TEXT NOT NULL,
        position TEXT NOT NULL,
        medical_note TEXT,
        is_injured INTEGER NOT NULL DEFAULT 0,
        is_archived INTEGER NOT NULL DEFAULT 0,
        updated_by_coach TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        version INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (squad_id, id),
        FOREIGN KEY (squad_id) REFERENCES squads(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS sessions (
        squad_id TEXT NOT NULL,
        id TEXT NOT NULL,
        title TEXT NOT NULL,
        type TEXT NOT NULL,
        date TEXT NOT NULL,
        time TEXT NOT NULL,
        location TEXT NOT NULL,
        team TEXT NOT NULL,
        notes TEXT,
        attachment_url TEXT,
        match_details_json TEXT,
        base_version INTEGER NOT NULL DEFAULT 1,
        coach_name TEXT,
        coach_role TEXT,
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        PRIMARY KEY (squad_id, id),
        FOREIGN KEY (squad_id) REFERENCES squads(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS session_attendance (
        squad_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        player_id TEXT NOT NULL,
        status TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        updated_by_staff_id TEXT,
        PRIMARY KEY (squad_id, session_id, player_id),
        FOREIGN KEY (squad_id, session_id) REFERENCES sessions(squad_id, id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS activity_results (
        squad_id TEXT NOT NULL,
        id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        activity_id TEXT NOT NULL,
        player_id TEXT NOT NULL,
        result REAL NOT NULL,
        unit TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        notes TEXT,
        is_invalid INTEGER NOT NULL DEFAULT 0,
        is_pb INTEGER NOT NULL DEFAULT 0,
        target_hit INTEGER NOT NULL DEFAULT 0,
        recorded_by_coach TEXT,
        deleted_at TEXT,
        PRIMARY KEY (squad_id, id),
        FOREIGN KEY (squad_id, session_id) REFERENCES sessions(squad_id, id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS activities (
        squad_id TEXT NOT NULL,
        id TEXT NOT NULL,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        unit TEXT NOT NULL,
        winning_rule TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        benchmarks_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL,
        deleted_at TEXT,
        version INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (squad_id, id),
        FOREIGN KEY (squad_id) REFERENCES squads(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS sync_changelog (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        squad_id TEXT NOT NULL,
        client_mutation_id TEXT UNIQUE NOT NULL,
        entity TEXT NOT NULL,
        op TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        payload_json TEXT,
        staff_id TEXT,
        staff_name TEXT,
        staff_role TEXT,
        action_description TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (squad_id) REFERENCES squads(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS staff_messages (
        id TEXT PRIMARY KEY,
        squad_id TEXT NOT NULL,
        sender_id TEXT NOT NULL,
        sender_name TEXT NOT NULL,
        sender_role TEXT NOT NULL,
        sender_initials TEXT NOT NULL,
        text TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'general',
        timestamp TEXT NOT NULL,
        FOREIGN KEY (squad_id) REFERENCES squads(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS activity_feed (
        id TEXT PRIMARY KEY,
        squad_id TEXT NOT NULL,
        staff_id TEXT NOT NULL,
        staff_name TEXT NOT NULL,
        staff_role TEXT NOT NULL,
        action TEXT NOT NULL,
        details TEXT,
        entity_type TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        FOREIGN KEY (squad_id) REFERENCES squads(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_changelog_squad_seq ON sync_changelog(squad_id, seq);
      CREATE INDEX IF NOT EXISTS idx_results_squad_session ON activity_results(squad_id, session_id);
      CREATE INDEX IF NOT EXISTS idx_attendance_squad_session ON session_attendance(squad_id, session_id);
      CREATE INDEX IF NOT EXISTS idx_staff_squad ON staff_members(squad_id);
      CREATE INDEX IF NOT EXISTS idx_messages_squad_time ON staff_messages(squad_id, timestamp);
      CREATE INDEX IF NOT EXISTS idx_feed_squad_time ON activity_feed(squad_id, timestamp DESC);
    `);
  }

  private runTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback failure if already rolled back
      }
      throw err;
    }
  }

  public getSquadCount(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS cnt FROM squads').get() as { cnt: number };
    return Number(row?.cnt || 0);
  }

  /**
   * One-time automatic migration from legacy flat JSON files (`shared_profiles.json` + `coaches/*.json`)
   * into the unified relational SQLite database. Runs only when SQLite has zero squads.
   */
  public migrateFromLegacyJson(dataDir: string, defaults: LegacySeedDefaults) {
    if (this.getSquadCount() > 0) return;

    const sharedProfilesPath = path.join(dataDir, 'shared_profiles.json');
    const coachesDir = path.join(dataDir, 'coaches');

    const legacyProfiles: any[] = [];
    if (fs.existsSync(sharedProfilesPath)) {
      try {
        const raw = fs.readFileSync(sharedProfilesPath, 'utf-8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) legacyProfiles.push(...parsed);
      } catch (err) {
        console.warn('[SquadDb] Failed reading legacy shared_profiles.json during migration:', err);
      }
    }

    const legacyCoaches: any[] = [];
    if (fs.existsSync(coachesDir)) {
      try {
        for (const f of fs.readdirSync(coachesDir)) {
          if (!f.endsWith('.json')) continue;
          try {
            const raw = fs.readFileSync(path.join(coachesDir, f), 'utf-8');
            const parsed = JSON.parse(raw);
            if (parsed && parsed.coachId) legacyCoaches.push(parsed);
          } catch {
            // Skip corrupt legacy file
          }
        }
      } catch {
        // Ignore missing dir
      }
    }

    if (legacyProfiles.length === 0 && legacyCoaches.length === 0) {
      // Seed clean default CDBS squad
      this.seedDefaultSquad(defaults);
      console.log('[SquadDb] Seeded clean default CDBS squad (TL-8492) in SQLite.');
      return;
    }

    this.runTransaction(() => {
      const shareCodeToSquadId = new Map<string, string>();
      const now = new Date().toISOString();

      // 1. Import shared profiles first
      for (const p of legacyProfiles) {
        if (!p || !p.id) continue;
        const shareCode = normalizeShareCode(p.shareCode) || `TL-${(simpleHash(p.id) % 8999) + 1000}`;
        let squadId = shareCodeToSquadId.get(shareCode);

        if (!squadId) {
          squadId = String(p.id);
          shareCodeToSquadId.set(shareCode, squadId);
          this.db
            .prepare(
              `INSERT OR IGNORE INTO squads (id, share_code, name, club, team, version, last_seq, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`
            )
            .run(
              squadId,
              shareCode,
              p.name || 'CDBS Coaching Staff',
              p.club || 'CDBS',
              p.team || 'CDBS',
              Number(p.version || 1),
              p.createdAt || now,
              p.updatedAt || now
            );
        }

        if (Array.isArray(p.staff)) {
          for (const st of p.staff) {
            this.upsertStaffRowInternal(squadId, st, now);
          }
        }
        if (Array.isArray(p.players)) {
          for (const pl of p.players) {
            this.upsertPlayerRowInternal(squadId, pl, p.updatedAt || now);
          }
        }
        if (Array.isArray(p.activities)) {
          for (const act of p.activities) {
            const normAct =
              act?.id === 'act_beep_test' && act?.name === 'Multi-Stage Fitness Test (Beep Test)'
                ? { ...act, name: '20m Beep Test' }
                : act;
            this.upsertActivityRowInternal(squadId, normAct, p.updatedAt || now);
          }
        }
        if (Array.isArray(p.sessions)) {
          for (const sess of p.sessions) {
            this.upsertSessionRowInternal(squadId, sess, p.updatedAt || now);
          }
        }
        if (Array.isArray(p.messages)) {
          for (const msg of p.messages) {
            this.insertChatRowInternal(squadId, msg);
          }
        }
        if (Array.isArray(p.activityFeed)) {
          for (const feed of p.activityFeed) {
            this.insertActivityFeedRowInternal(squadId, feed);
          }
        }
      }

      // 2. Import coach records and link them cleanly by shareCode
      for (const c of legacyCoaches) {
        const shareCode =
          normalizeShareCode(c.profile?.shareCode || c.shareCode) ||
          (String(c.coachId).includes('joseph') || String(c.coachId).includes('marcus')
            ? 'TL-8492'
            : `TL-${(simpleHash(c.coachId) % 8999) + 1000}`);

        let squadId = shareCodeToSquadId.get(shareCode);
        if (!squadId) {
          squadId = `profile_${c.coachId}`;
          shareCodeToSquadId.set(shareCode, squadId);
          this.db
            .prepare(
              `INSERT OR IGNORE INTO squads (id, share_code, name, club, team, version, last_seq, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`
            )
            .run(
              squadId,
              shareCode,
              `${c.profile?.club || 'CDBS'} ${c.profile?.activeTeam || 'Squad'} Staff`,
              c.profile?.club || 'CDBS',
              c.profile?.activeTeam || 'CDBS',
              Number(c.version || 1),
              c.createdAt || now,
              c.updatedAt || now
            );
        }

        const profileObj: CoachProfile = {
          ...(c.profile || {}),
          id: c.coachId,
          shareCode,
          squadId,
        };
        this.db
          .prepare(
            `INSERT OR REPLACE INTO coaches (coach_id, squad_id, profile_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?)`
          )
          .run(c.coachId, squadId, JSON.stringify(profileObj), c.createdAt || now, c.updatedAt || now);

        if (Array.isArray(c.staff)) {
          for (const st of c.staff) this.upsertStaffRowInternal(squadId, st, now);
        }
        if (Array.isArray(c.players)) {
          for (const pl of c.players) this.upsertPlayerRowInternal(squadId, pl, c.updatedAt || now);
        }
        if (Array.isArray(c.activities)) {
          for (const act of c.activities) this.upsertActivityRowInternal(squadId, act, c.updatedAt || now);
        }
        if (Array.isArray(c.sessions)) {
          for (const sess of c.sessions) this.upsertSessionRowInternal(squadId, sess, c.updatedAt || now);
        }
      }
    });

    console.log(
      `[SquadDb] Migrated ${legacyProfiles.length} legacy profiles and ${legacyCoaches.length} coach DBs into SQLite (${this.getSquadCount()} unified squads).`
    );
  }

  public seedDefaultSquad(defaults: LegacySeedDefaults) {
    const now = new Date().toISOString();
    const squadId = 'profile_cdbs_touchline';
    const shareCode = normalizeShareCode(defaults.coachProfile.shareCode) || 'TL-8492';

    this.runTransaction(() => {
      this.db
        .prepare(
          `INSERT OR IGNORE INTO squads (id, share_code, name, club, team, version, last_seq, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?)`
        )
        .run(
          squadId,
          shareCode,
          'CDBS Coaching Staff',
          defaults.coachProfile.club || 'CDBS',
          defaults.coachProfile.activeTeam || 'CDBS',
          now,
          now
        );

      const coachId = defaults.coachProfile.id || 'coach_joseph_macatangay_cdbs';
      const coachProf: CoachProfile = {
        ...defaults.coachProfile,
        id: coachId,
        shareCode,
        squadId,
      };
      this.db
        .prepare(
          `INSERT OR IGNORE INTO coaches (coach_id, squad_id, profile_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(coachId, squadId, JSON.stringify(coachProf), now, now);

      for (const st of defaults.staff) {
        this.upsertStaffRowInternal(squadId, st, now);
      }
      for (const pl of defaults.players) {
        this.upsertPlayerRowInternal(squadId, pl, now);
      }
      for (const act of defaults.activities) {
        this.upsertActivityRowInternal(squadId, act, now);
      }
      for (const sess of defaults.sessions) {
        this.upsertSessionRowInternal(squadId, sess, now);
      }

      this.insertActivityFeedRowInternal(squadId, {
        id: 'act_seed_cdbs',
        staffId: defaults.staff[0]?.id || 'staff_macatangay',
        staffName: defaults.staff[0]?.name || 'Joseph Macatangay',
        staffRole: defaults.staff[0]?.role || 'Lead Academy Coach',
        action: `Initialized CDBS ${defaults.players.length}-player squad roster`,
        details: 'Unified SQLite & WebSocket live sync ready',
        timestamp: now,
        entityType: 'player',
      });
    });
  }

  public createSquad(params: {
    id?: string;
    shareCode?: string;
    name: string;
    club: string;
    team: string;
    owner?: Partial<StaffMember>;
    coachProfile?: CoachProfile;
    players?: Player[];
    sessions?: Session[];
    activities?: Activity[];
    staff?: StaffMember[];
  }): SquadSnapshot {
    const now = new Date().toISOString();
    const squadId =
      params.id || `profile_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    let shareCode = normalizeShareCode(params.shareCode || params.coachProfile?.shareCode);
    if (!shareCode) {
      shareCode = this.generateUniqueShareCode();
    } else {
      // Ensure unique shareCode if caller didn't specify existing
      const collision = this.db
        .prepare('SELECT id FROM squads WHERE share_code = ?')
        .get(shareCode) as { id: string } | undefined;
      if (collision && collision.id !== squadId) {
        shareCode = this.generateUniqueShareCode();
      }
    }

    this.runTransaction(() => {
      this.db
        .prepare(
          `INSERT INTO squads (id, share_code, name, club, team, version, last_seq, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?)`
        )
        .run(
          squadId,
          shareCode,
          params.name.trim(),
          (params.club || 'Touchline FC').trim(),
          params.team.trim(),
          now,
          now
        );

      const ownerName = params.owner?.name || params.coachProfile?.name || 'Lead Coach';
      const ownerStaff: StaffMember = {
        id: params.owner?.id || `staff_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
        name: ownerName,
        role: (params.owner?.role || params.coachProfile?.role || 'Lead Academy Coach') as any,
        email: params.owner?.email ?? params.coachProfile?.email ?? '',
        isOwner: true,
        avatarInitials: params.owner?.avatarInitials || makeInitials(ownerName),
        joinedAt: params.owner?.joinedAt || now,
        lastActiveAt: now,
        isOnline: true,
        coachId: params.owner?.coachId || params.coachProfile?.id,
        instanceId: params.owner?.instanceId,
      };
      this.upsertStaffRowInternal(squadId, ownerStaff, now);

      if (Array.isArray(params.staff)) {
        for (const st of params.staff) {
          this.upsertStaffRowInternal(squadId, st, now);
        }
      }

      if (params.coachProfile) {
        const coachId = params.coachProfile.id || `coach_${Date.now()}`;
        this.db
          .prepare(
            `INSERT OR REPLACE INTO coaches (coach_id, squad_id, profile_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?)`
          )
          .run(
            coachId,
            squadId,
            JSON.stringify({ ...params.coachProfile, id: coachId, shareCode, squadId }),
            now,
            now
          );
      }

      if (Array.isArray(params.players)) {
        for (const p of params.players) this.upsertPlayerRowInternal(squadId, p, now);
      }
      if (Array.isArray(params.activities)) {
        for (const a of params.activities) this.upsertActivityRowInternal(squadId, a, now);
      }
      if (Array.isArray(params.sessions)) {
        for (const s of params.sessions) this.upsertSessionRowInternal(squadId, s, now);
      }

      this.insertActivityFeedRowInternal(squadId, {
        id: `act_create_${Date.now()}`,
        staffId: ownerStaff.id,
        staffName: ownerStaff.name,
        staffRole: ownerStaff.role,
        action: `Created squad "${params.name.trim()}" (${shareCode})`,
        timestamp: now,
        entityType: 'staff',
      });
    });

    return this.getSquadSnapshot(squadId)!;
  }

  private generateUniqueShareCode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      const candidate = `TL-${Math.floor(1000 + Math.random() * 9000)}`;
      const exists = this.db
        .prepare('SELECT id FROM squads WHERE share_code = ?')
        .get(candidate);
      if (!exists) return candidate;
    }
    return `TL-${Date.now().toString().slice(-4)}`;
  }

  /**
   * Finds a squad by ID, exact/normalized shareCode, or linked coachId.
   */
  public findSquadId(codeOrId: string | null | undefined): string | null {
    if (!codeOrId) return null;
    const raw = String(codeOrId).trim();
    if (!raw) return null;

    // 1. Direct squad ID match
    const byId = this.db
      .prepare('SELECT id FROM squads WHERE LOWER(id) = LOWER(?) LIMIT 1')
      .get(raw) as { id: string } | undefined;
    if (byId) return byId.id;

    // 2. Normalized share code match
    const norm = normalizeShareCode(raw);
    if (norm) {
      const byCode = this.db
        .prepare('SELECT id FROM squads WHERE UPPER(share_code) = UPPER(?) LIMIT 1')
        .get(norm) as { id: string } | undefined;
      if (byCode) return byCode.id;
    }

    // 3. Linked coachId match (e.g. profile_<coachId> or <coachId>)
    const cleanCoachId = raw.startsWith('profile_') ? raw.slice('profile_'.length) : raw;
    const byCoach = this.db
      .prepare('SELECT squad_id FROM coaches WHERE LOWER(coach_id) = LOWER(?) LIMIT 1')
      .get(cleanCoachId) as { squad_id: string } | undefined;
    if (byCoach) return byCoach.squad_id;

    // 4. Digits suffix fallback (e.g. "8492" -> "TL-8492")
    const digits = raw.replace(/\D/g, '');
    if (digits.length >= 4) {
      const byDigits = this.db
        .prepare('SELECT id FROM squads WHERE share_code LIKE ? LIMIT 1')
        .get(`%${digits}`) as { id: string } | undefined;
      if (byDigits) return byDigits.id;
    }

    return null;
  }

  public getSquadSnapshot(squadId: string, onlineStaffIds?: Set<string>): SquadSnapshot | null {
    const squadRow = this.db
      .prepare('SELECT * FROM squads WHERE id = ?')
      .get(squadId) as any;
    if (!squadRow) return null;

    const staffRows = this.db
      .prepare('SELECT * FROM staff_members WHERE squad_id = ? ORDER BY is_owner DESC, joined_at ASC')
      .all(squadId) as any[];

    const feedRows = this.db
      .prepare('SELECT * FROM activity_feed WHERE squad_id = ? ORDER BY timestamp DESC LIMIT 50')
      .all(squadId) as any[];

    const msgRows = this.db
      .prepare('SELECT * FROM staff_messages WHERE squad_id = ? ORDER BY timestamp ASC LIMIT 100')
      .all(squadId) as any[];

    const playerRows = this.db
      .prepare('SELECT * FROM players WHERE squad_id = ? ORDER BY shirt_number ASC, name ASC')
      .all(squadId) as any[];

    const activityRows = this.db
      .prepare('SELECT * FROM activities WHERE squad_id = ? ORDER BY name ASC')
      .all(squadId) as any[];

    const sessionRows = this.db
      .prepare('SELECT * FROM sessions WHERE squad_id = ? ORDER BY date DESC, time DESC')
      .all(squadId) as any[];

    const attendanceRows = this.db
      .prepare('SELECT * FROM session_attendance WHERE squad_id = ?')
      .all(squadId) as any[];

    const resultRows = this.db
      .prepare('SELECT * FROM activity_results WHERE squad_id = ? ORDER BY timestamp ASC')
      .all(squadId) as any[];

    const tombstones: TombstoneRecord[] = [];

    const players: Player[] = [];
    for (const r of playerRows) {
      if (r.deleted_at) {
        tombstones.push({ entity: 'player', entityId: r.id, deletedAt: r.deleted_at });
        continue;
      }
      players.push({
        id: r.id,
        name: r.name,
        shirtNumber: Number(r.shirt_number),
        team: r.team,
        position: r.position,
        medicalNote: r.medical_note ?? undefined,
        isInjured: Boolean(r.is_injured),
        isArchived: Boolean(r.is_archived),
        updatedByCoach: r.updated_by_coach ?? undefined,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        version: Number(r.version || 1),
      });
    }

    const activities: Activity[] = [];
    for (const r of activityRows) {
      if (r.deleted_at) {
        tombstones.push({ entity: 'activity', entityId: r.id, deletedAt: r.deleted_at });
        continue;
      }
      let benchmarks = {};
      try {
        benchmarks = r.benchmarks_json ? JSON.parse(r.benchmarks_json) : {};
      } catch {
        benchmarks = {};
      }
      activities.push({
        id: r.id,
        name: r.name,
        category: r.category,
        unit: r.unit,
        winningRule: r.winning_rule,
        description: r.description || '',
        benchmarks,
        updatedAt: r.updated_at,
        version: Number(r.version || 1),
      });
    }

    // Group attendance & results by session_id
    const attBySession = new Map<
      string,
      { attendance: Record<string, AttendanceStatus>; attendanceUpdatedAt: Record<string, string> }
    >();
    for (const a of attendanceRows) {
      if (!attBySession.has(a.session_id)) {
        attBySession.set(a.session_id, { attendance: {}, attendanceUpdatedAt: {} });
      }
      const bucket = attBySession.get(a.session_id)!;
      bucket.attendance[a.player_id] = a.status as AttendanceStatus;
      bucket.attendanceUpdatedAt[a.player_id] = a.updated_at;
    }

    const resultsBySession = new Map<string, ActivityResult[]>();
    for (const r of resultRows) {
      if (r.deleted_at) {
        tombstones.push({ entity: 'activity_result', entityId: r.id, deletedAt: r.deleted_at });
        continue;
      }
      if (!resultsBySession.has(r.session_id)) {
        resultsBySession.set(r.session_id, []);
      }
      resultsBySession.get(r.session_id)!.push({
        id: r.id,
        sessionId: r.session_id,
        activityId: r.activity_id,
        playerId: r.player_id,
        result: Number(r.result),
        unit: r.unit,
        timestamp: r.timestamp,
        updatedAt: r.updated_at,
        notes: r.notes ?? undefined,
        isInvalid: Boolean(r.is_invalid),
        isPB: Boolean(r.is_pb),
        targetHit: Boolean(r.target_hit),
        recordedByCoach: r.recorded_by_coach ?? undefined,
      });
    }

    const sessions: Session[] = [];
    for (const r of sessionRows) {
      if (r.deleted_at) {
        tombstones.push({ entity: 'session', entityId: r.id, deletedAt: r.deleted_at });
        continue;
      }
      let matchDetails: Session['matchDetails'] | undefined;
      if (r.match_details_json) {
        try {
          matchDetails = JSON.parse(r.match_details_json);
        } catch {
          matchDetails = undefined;
        }
      }
      const att = attBySession.get(r.id);
      sessions.push({
        id: r.id,
        title: r.title,
        type: r.type,
        date: r.date,
        time: r.time,
        location: r.location,
        team: r.team,
        notes: r.notes ?? undefined,
        attachmentUrl: r.attachment_url ?? undefined,
        attendance: att?.attendance || {},
        attendanceUpdatedAt: att?.attendanceUpdatedAt || {},
        matchDetails,
        results: resultsBySession.get(r.id) || [],
        baseVersion: Number(r.base_version || 1),
        updatedAt: r.updated_at,
        coachName: r.coach_name ?? undefined,
        coachRole: r.coach_role ?? undefined,
      });
    }

    const staff: StaffMember[] = staffRows.map((s) => ({
      id: s.id,
      name: s.name,
      role: s.role,
      email: s.email || '',
      isOwner: Boolean(s.is_owner),
      avatarInitials: s.avatar_initials,
      joinedAt: s.joined_at,
      lastActiveAt: s.last_active_at,
      isOnline: onlineStaffIds ? onlineStaffIds.has(s.id) : Boolean(s.is_online),
      coachId: s.coach_id ?? undefined,
      instanceId: s.instance_id ?? undefined,
    }));

    const activityFeed: SharedProfileActivityItem[] = feedRows.map((f) => ({
      id: f.id,
      staffId: f.staff_id,
      staffName: f.staff_name,
      staffRole: f.staff_role,
      action: f.action,
      details: f.details ?? undefined,
      entityType: f.entity_type,
      timestamp: f.timestamp,
    }));

    const messages: StaffChatMessage[] = msgRows.map((m) => ({
      id: m.id,
      profileId: m.squad_id,
      senderId: m.sender_id,
      senderName: m.sender_name,
      senderRole: m.sender_role,
      senderInitials: m.sender_initials,
      text: m.text,
      category: m.category,
      timestamp: m.timestamp,
    }));

    const profile: SharedProfile = {
      id: squadRow.id,
      shareCode: squadRow.share_code,
      name: squadRow.name,
      club: squadRow.club,
      team: squadRow.team,
      createdAt: squadRow.created_at,
      updatedAt: squadRow.updated_at,
      version: Number(squadRow.version || 1),
      lastSeq: Number(squadRow.last_seq || 0),
      staff,
      activityFeed,
      messages,
    };

    return {
      profile,
      players,
      sessions,
      activities,
      tombstones,
      currentSeq: Number(squadRow.last_seq || 0),
    };
  }

  public joinSquad(
    codeOrId: string,
    staffInput: Partial<StaffMember> & { name: string },
    onlineStaffIds?: Set<string>
  ): { snapshot: SquadSnapshot; activeStaff: StaffMember; newActivity: SharedProfileActivityItem } | null {
    const squadId = this.findSquadId(codeOrId);
    if (!squadId) return null;

    const now = new Date().toISOString();
    let registeredStaff!: StaffMember;
    let joinActivity!: SharedProfileActivityItem;

    this.runTransaction(() => {
      const existingStaffRows = this.db
        .prepare('SELECT * FROM staff_members WHERE squad_id = ?')
        .all(squadId) as any[];

      const cleanName = staffInput.name.trim();
      const incomingId = staffInput.id ? String(staffInput.id).trim() : '';
      const incomingInstance = staffInput.instanceId ? String(staffInput.instanceId).trim() : '';
      const incomingCoachId = staffInput.coachId ? String(staffInput.coachId).trim() : '';
      const incomingEmail = (staffInput.email || '').trim().toLowerCase();

      const matched = existingStaffRows.find((s) => {
        if (incomingId && s.id === incomingId) return true;
        if (
          incomingInstance &&
          s.instance_id &&
          s.instance_id === incomingInstance &&
          (s.coach_id || '') === incomingCoachId
        ) {
          return true;
        }
        if (
          !incomingInstance &&
          !incomingId &&
          ((incomingEmail && (s.email || '').toLowerCase() === incomingEmail) ||
            s.name.toLowerCase() === cleanName.toLowerCase())
        ) {
          return true;
        }
        return false;
      });

      const initials = makeInitials(cleanName);
      registeredStaff = {
        id:
          matched?.id ||
          incomingId ||
          `staff_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: cleanName,
        role: (staffInput.role || matched?.role || 'Assistant Coach') as any,
        email: staffInput.email ?? matched?.email ?? '',
        isOwner: Boolean(matched?.is_owner || staffInput.isOwner),
        avatarInitials: initials,
        joinedAt: matched?.joined_at || now,
        lastActiveAt: now,
        isOnline: true,
        coachId: incomingCoachId || matched?.coach_id || undefined,
        instanceId: incomingInstance || matched?.instance_id || undefined,
      };

      this.upsertStaffRowInternal(squadId, registeredStaff, now);

      // Link coach account to this squad if coachId is provided
      if (incomingCoachId) {
        const squadRow = this.db.prepare('SELECT * FROM squads WHERE id = ?').get(squadId) as any;
        const existingCoachRow = this.db
          .prepare('SELECT profile_json, created_at FROM coaches WHERE coach_id = ?')
          .get(incomingCoachId) as any;
        let baseCoach: Partial<CoachProfile> = {};
        if (existingCoachRow?.profile_json) {
          try {
            baseCoach = JSON.parse(existingCoachRow.profile_json);
          } catch {}
        }
        const linkedProfile: CoachProfile = {
          licenseLevel: baseCoach.licenseLevel || 'UEFA B License',
          ...baseCoach,
          id: incomingCoachId,
          name: cleanName,
          role: registeredStaff.role,
          email: registeredStaff.email,
          club: squadRow?.club || baseCoach.club || 'CDBS',
          activeTeam: baseCoach.activeTeam || squadRow?.team || 'CDBS',
          shareCode: squadRow?.share_code || baseCoach.shareCode,
          squadId,
          createdAt: existingCoachRow?.created_at || now,
          updatedAt: now,
        };
        this.db
          .prepare(
            `INSERT OR REPLACE INTO coaches (coach_id, squad_id, profile_json, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?)`
          )
          .run(
            incomingCoachId,
            squadId,
            JSON.stringify(linkedProfile),
            existingCoachRow?.created_at || now,
            now
          );
      }

      joinActivity = {
        id: `act_join_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
        staffId: registeredStaff.id,
        staffName: registeredStaff.name,
        staffRole: registeredStaff.role,
        action: `Joined shared squad as ${registeredStaff.role}`,
        timestamp: now,
        entityType: 'staff',
      };
      this.insertActivityFeedRowInternal(squadId, joinActivity);

      this.db
        .prepare('UPDATE squads SET version = version + 1, updated_at = ? WHERE id = ?')
        .run(now, squadId);
    });

    const snapshot = this.getSquadSnapshot(squadId, onlineStaffIds)!;
    return { snapshot, activeStaff: registeredStaff, newActivity: joinActivity };
  }

  /**
   * Atomically applies granular DeltaMutations inside a BEGIN IMMEDIATE transaction.
   * Deduplicates by clientMutationId so offline retries are 100% idempotent.
   */
  public applyMutations(
    squadId: string,
    mutations: DeltaMutation[],
    defaultAuthor?: { id?: string; name?: string; role?: string }
  ): ApplyMutationsResult | null {
    const squadRow = this.db.prepare('SELECT * FROM squads WHERE id = ?').get(squadId) as any;
    if (!squadRow) return null;

    const now = new Date().toISOString();
    const appliedEntries: SyncChangelogEntry[] = [];
    const deduplicatedIds: string[] = [];
    const newActivityFeedItems: SharedProfileActivityItem[] = [];

    this.runTransaction(() => {
      for (const mut of mutations) {
        if (!mut || !mut.clientMutationId || !mut.entity || !mut.entityId) continue;

        // 1. Idempotency check
        const alreadyApplied = this.db
          .prepare('SELECT * FROM sync_changelog WHERE client_mutation_id = ?')
          .get(mut.clientMutationId) as any;
        if (alreadyApplied) {
          deduplicatedIds.push(mut.clientMutationId);
          continue;
        }

        const mutTs = mut.updatedAt || now;
        const staffId = mut.staffMember?.id || defaultAuthor?.id || 'staff_system';
        const staffName = mut.staffMember?.name || defaultAuthor?.name || 'Coaching Staff';
        const staffRole = mut.staffMember?.role || defaultAuthor?.role || 'Coach';

        if (mut.staffMember?.id) {
          this.db
            .prepare(
              'UPDATE staff_members SET last_active_at = ?, is_online = 1 WHERE id = ? AND squad_id = ?'
            )
            .run(now, mut.staffMember.id, squadId);
        }

        // 2. Apply entity mutation with row-level conflict-free merging
        if (mut.entity === 'player') {
          if (mut.op === 'delete') {
            this.db
              .prepare(
                `UPDATE players SET deleted_at = ?, updated_at = ?, version = version + 1
                 WHERE squad_id = ? AND id = ? AND (updated_at IS NULL OR updated_at <= ?)`
              )
              .run(mutTs, mutTs, squadId, mut.entityId, mutTs);
          } else if (mut.payload) {
            this.upsertPlayerRowInternal(squadId, mut.payload as Player, mutTs);
          }
        } else if (mut.entity === 'activity') {
          if (mut.op === 'delete') {
            this.db
              .prepare(
                `UPDATE activities SET deleted_at = ?, updated_at = ?, version = version + 1
                 WHERE squad_id = ? AND id = ? AND (updated_at IS NULL OR updated_at <= ?)`
              )
              .run(mutTs, mutTs, squadId, mut.entityId, mutTs);
          } else if (mut.payload) {
            this.upsertActivityRowInternal(squadId, mut.payload as Activity, mutTs);
          }
        } else if (mut.entity === 'session') {
          if (mut.op === 'delete') {
            this.db
              .prepare(
                `UPDATE sessions SET deleted_at = ?, updated_at = ?, base_version = base_version + 1
                 WHERE squad_id = ? AND id = ? AND (updated_at IS NULL OR updated_at <= ?)`
              )
              .run(mutTs, mutTs, squadId, mut.entityId, mutTs);
          } else if (mut.payload) {
            this.upsertSessionRowInternal(squadId, mut.payload as Session, mutTs, staffId);
          }
        } else if (mut.entity === 'session_attendance' && mut.payload) {
          const { sessionId, playerId, status } = mut.payload as {
            sessionId: string;
            playerId: string;
            status: AttendanceStatus;
          };
          if (sessionId && playerId && status) {
            this.upsertAttendanceRowInternal(squadId, sessionId, playerId, status, mutTs, staffId);
          }
        } else if (mut.entity === 'activity_result') {
          if (mut.op === 'delete') {
            this.db
              .prepare(
                `UPDATE activity_results SET deleted_at = ?, updated_at = ?
                 WHERE squad_id = ? AND id = ? AND (updated_at IS NULL OR updated_at <= ?)`
              )
              .run(mutTs, mutTs, squadId, mut.entityId, mutTs);
          } else if (mut.payload) {
            this.upsertActivityResultRowInternal(squadId, mut.payload as ActivityResult, mutTs);
          }
        }

        // 3. Append monotonic sequence entry in sync_changelog
        const info = this.db
          .prepare(
            `INSERT INTO sync_changelog (
              squad_id, client_mutation_id, entity, op, entity_id, payload_json,
              staff_id, staff_name, staff_role, action_description, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            squadId,
            mut.clientMutationId,
            mut.entity,
            mut.op,
            mut.entityId,
            mut.payload !== undefined ? JSON.stringify(mut.payload) : null,
            staffId,
            staffName,
            staffRole,
            mut.actionDescription || `${mut.op} ${mut.entity}`,
            now
          );

        const seq = Number(info.lastInsertRowid);
        appliedEntries.push({
          seq,
          squadId,
          clientMutationId: mut.clientMutationId,
          entity: mut.entity,
          op: mut.op,
          entityId: mut.entityId,
          payload: mut.payload,
          staffId,
          staffName,
          staffRole,
          actionDescription: mut.actionDescription,
          createdAt: now,
        });

        this.db
          .prepare('UPDATE squads SET last_seq = MAX(last_seq, ?), version = version + 1, updated_at = ? WHERE id = ?')
          .run(seq, now, squadId);
      }

      if (appliedEntries.length > 0) {
        const last = appliedEntries[appliedEntries.length - 1];
        const summaryAction =
          appliedEntries.length === 1
            ? last.actionDescription || `Updated ${last.entity}`
            : `Synced ${appliedEntries.length} squad updates`;
        const entityType: SharedProfileActivityItem['entityType'] =
          last.entity === 'player'
            ? 'player'
            : last.entity === 'activity'
              ? 'activity'
              : 'session';

        const feedItem: SharedProfileActivityItem = {
          id: `act_mut_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
          staffId: last.staffId || 'staff_system',
          staffName: last.staffName || 'Coaching Staff',
          staffRole: last.staffRole || 'Coach',
          action: summaryAction,
          timestamp: now,
          entityType,
        };
        this.insertActivityFeedRowInternal(squadId, feedItem);
        newActivityFeedItems.push(feedItem);
      }
    });

    const refreshed = this.db
      .prepare('SELECT version, last_seq, updated_at FROM squads WHERE id = ?')
      .get(squadId) as any;

    return {
      success: true,
      currentSeq: Number(refreshed?.last_seq || 0),
      version: Number(refreshed?.version || 1),
      updatedAt: refreshed?.updated_at || now,
      appliedEntries,
      deduplicatedIds,
      newActivityFeedItems,
    };
  }

  public getChangesSince(squadId: string, sinceSeq: number = 0): {
    squadId: string;
    currentSeq: number;
    version: number;
    entries: SyncChangelogEntry[];
    tombstones: TombstoneRecord[];
  } | null {
    const squadRow = this.db
      .prepare('SELECT id, last_seq, version FROM squads WHERE id = ?')
      .get(squadId) as any;
    if (!squadRow) return null;

    const rows = this.db
      .prepare('SELECT * FROM sync_changelog WHERE squad_id = ? AND seq > ? ORDER BY seq ASC LIMIT 1000')
      .all(squadId, sinceSeq) as any[];

    const entries: SyncChangelogEntry[] = rows.map((r) => ({
      seq: Number(r.seq),
      squadId: r.squad_id,
      clientMutationId: r.client_mutation_id,
      entity: r.entity as SyncEntityType,
      op: r.op as 'upsert' | 'delete',
      entityId: r.entity_id,
      payload: r.payload_json ? JSON.parse(r.payload_json) : undefined,
      staffId: r.staff_id ?? undefined,
      staffName: r.staff_name ?? undefined,
      staffRole: r.staff_role ?? undefined,
      actionDescription: r.action_description ?? undefined,
      createdAt: r.created_at,
    }));

    const tombstones: TombstoneRecord[] = [];
    for (const r of this.db
      .prepare('SELECT id, deleted_at FROM players WHERE squad_id = ? AND deleted_at IS NOT NULL')
      .all(squadId) as any[]) {
      tombstones.push({ entity: 'player', entityId: r.id, deletedAt: r.deleted_at });
    }
    for (const r of this.db
      .prepare('SELECT id, deleted_at FROM sessions WHERE squad_id = ? AND deleted_at IS NOT NULL')
      .all(squadId) as any[]) {
      tombstones.push({ entity: 'session', entityId: r.id, deletedAt: r.deleted_at });
    }
    for (const r of this.db
      .prepare('SELECT id, deleted_at FROM activities WHERE squad_id = ? AND deleted_at IS NOT NULL')
      .all(squadId) as any[]) {
      tombstones.push({ entity: 'activity', entityId: r.id, deletedAt: r.deleted_at });
    }

    return {
      squadId,
      currentSeq: Number(squadRow.last_seq || 0),
      version: Number(squadRow.version || 1),
      entries,
      tombstones,
    };
  }

  public addChatMessage(squadId: string, msg: Partial<StaffChatMessage>): StaffChatMessage | null {
    const exists = this.db.prepare('SELECT id FROM squads WHERE id = ?').get(squadId);
    if (!exists) return null;

    const senderName = (msg.senderName || 'Coach').trim();
    const fullMsg: StaffChatMessage = {
      id: msg.id || `msg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      profileId: squadId,
      senderId: msg.senderId || 'staff_unknown',
      senderName,
      senderRole: msg.senderRole || 'Coach',
      senderInitials: msg.senderInitials || makeInitials(senderName),
      text: (msg.text || '').trim(),
      category: msg.category || 'general',
      timestamp: msg.timestamp || new Date().toISOString(),
    };

    this.runTransaction(() => {
      this.insertChatRowInternal(squadId, fullMsg);
      this.db
        .prepare('UPDATE squads SET updated_at = ? WHERE id = ?')
        .run(new Date().toISOString(), squadId);
    });

    return fullMsg;
  }

  public upsertStaffMember(squadId: string, member: Partial<StaffMember> & { name: string }): StaffMember[] | null {
    const exists = this.db.prepare('SELECT id FROM squads WHERE id = ?').get(squadId);
    if (!exists) return null;

    const now = new Date().toISOString();
    const st: StaffMember = {
      id: member.id || `staff_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
      name: member.name.trim(),
      role: (member.role || 'Assistant Coach') as any,
      email: member.email || '',
      isOwner: Boolean(member.isOwner),
      avatarInitials: member.avatarInitials || makeInitials(member.name),
      joinedAt: member.joinedAt || now,
      lastActiveAt: now,
      isOnline: member.isOnline !== undefined ? member.isOnline : true,
      coachId: member.coachId,
      instanceId: member.instanceId,
    };

    this.runTransaction(() => {
      this.upsertStaffRowInternal(squadId, st, now);
      this.db
        .prepare('UPDATE squads SET version = version + 1, updated_at = ? WHERE id = ?')
        .run(now, squadId);
    });

    return this.getSquadSnapshot(squadId)!.profile.staff;
  }

  public getStaffMember(
    squadId: string,
    staffId: string
  ): { id: string; name: string; role: string; isOwner: boolean } | null {
    const row = this.db
      .prepare('SELECT id, name, role, is_owner FROM staff_members WHERE squad_id = ? AND id = ?')
      .get(squadId, staffId) as any;
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      role: row.role,
      isOwner: Boolean(row.is_owner),
    };
  }

  public removeStaffMember(
    squadId: string,
    staffId: string,
    actor?: Partial<StaffMember>
  ): StaffMember[] | null {
    const target = this.db
      .prepare('SELECT id, name, role, is_owner FROM staff_members WHERE squad_id = ? AND id = ?')
      .get(squadId, staffId) as any;
    if (!target || target.is_owner) return null;

    const now = new Date().toISOString();
    this.runTransaction(() => {
      this.db.prepare('DELETE FROM staff_members WHERE squad_id = ? AND id = ?').run(squadId, staffId);
      this.db
        .prepare('UPDATE squads SET version = version + 1, updated_at = ? WHERE id = ?')
        .run(now, squadId);
      this.insertActivityFeedRowInternal(squadId, {
        id: `act_staff_rm_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        staffId: actor?.id || 'staff_system',
        staffName: actor?.name || 'Coaching Staff',
        staffRole: (actor?.role as any) || 'Coach',
        action: `Removed ${target.name} (${target.role}) from coaching staff`,
        entityType: 'staff',
        timestamp: now,
      });
    });

    return this.getSquadSnapshot(squadId)!.profile.staff;
  }

  public listCoachAccounts(): Array<{
    coachId: string;
    squadId: string;
    name: string;
    role: string;
    club: string;
    activeTeam: string;
    email: string;
    licenseLevel: string;
    shareCode: string;
    playerCount: number;
    staffCount: number;
    sessionCount: number;
    version: number;
    updatedAt: string;
    createdAt: string;
  }> {
    const coachRows = this.db.prepare('SELECT * FROM coaches ORDER BY updated_at DESC').all() as any[];
    const list = [];

    for (const c of coachRows) {
      let profile: any = {};
      try {
        profile = JSON.parse(c.profile_json);
      } catch {}

      const snap = this.getSquadSnapshot(c.squad_id);
      list.push({
        coachId: c.coach_id,
        squadId: c.squad_id,
        name: profile.name || 'Coach',
        role: profile.role || 'Coach',
        club: profile.club || snap?.profile.club || 'CDBS',
        activeTeam: profile.activeTeam || snap?.profile.team || 'CDBS',
        email: profile.email || '',
        licenseLevel: profile.licenseLevel || '',
        shareCode: snap?.profile.shareCode || profile.shareCode || 'TL-8492',
        playerCount: snap?.players.length || 0,
        staffCount: snap?.profile.staff.length || 0,
        sessionCount: snap?.sessions.length || 0,
        version: snap?.profile.version || 1,
        updatedAt: c.updated_at,
        createdAt: c.created_at,
      });
    }

    return list;
  }

  public getCoachAccount(coachId: string, onlineStaffIds?: Set<string>) {
    const row = this.db
      .prepare('SELECT * FROM coaches WHERE coach_id = ?')
      .get(coachId) as any;
    if (!row) return null;

    const snap = this.getSquadSnapshot(row.squad_id, onlineStaffIds);
    if (!snap) return null;

    let profile: CoachProfile = JSON.parse(row.profile_json);
    profile.shareCode = snap.profile.shareCode;
    profile.squadId = snap.profile.id;

    return {
      coachId: row.coach_id,
      squadId: row.squad_id,
      profile,
      players: snap.players,
      staff: snap.profile.staff,
      sessions: snap.sessions,
      activities: snap.activities,
      tombstones: snap.tombstones,
      currentSeq: snap.currentSeq,
      version: snap.profile.version,
      createdAt: row.created_at,
      updatedAt: snap.profile.updatedAt,
    };
  }

  public saveCoachAccount(params: {
    coachId: string;
    shareCode?: string;
    profile: CoachProfile;
    players?: Player[];
    staff?: StaffMember[];
    sessions?: Session[];
    activities?: Activity[];
    allowEmptyOverwrite?: boolean;
  }): { coachId: string; squadId: string; version: number; currentSeq: number; updatedAt: string } {
    const now = new Date().toISOString();
    const normCode = normalizeShareCode(params.shareCode || params.profile.shareCode);

    let targetSquadId: string | null = null;
    const existingCoach = this.db
      .prepare('SELECT squad_id, created_at FROM coaches WHERE coach_id = ?')
      .get(params.coachId) as any;

    if (existingCoach?.squad_id) {
      targetSquadId = existingCoach.squad_id;
    } else if (normCode) {
      targetSquadId = this.findSquadId(normCode);
    }

    if (!targetSquadId) {
      const created = this.createSquad({
        id: `profile_${params.coachId}`,
        shareCode: normCode || undefined,
        name: `${params.profile.club || 'CDBS'} ${params.profile.activeTeam || 'Squad'} Staff`,
        club: params.profile.club || 'CDBS',
        team: params.profile.activeTeam || 'CDBS',
        coachProfile: { ...params.profile, id: params.coachId },
        players: params.players || [],
        sessions: params.sessions || [],
        activities: params.activities || [],
        staff: params.staff || [],
      });
      return {
        coachId: params.coachId,
        squadId: created.profile.id,
        version: created.profile.version,
        currentSeq: created.currentSeq,
        updatedAt: created.profile.updatedAt,
      };
    }

    this.runTransaction(() => {
      const squadRow = this.db.prepare('SELECT * FROM squads WHERE id = ?').get(targetSquadId!) as any;
      const effectiveCode = squadRow?.share_code || normCode || 'TL-8492';

      const enrichedProfile: CoachProfile = {
        ...params.profile,
        id: params.coachId,
        shareCode: effectiveCode,
        squadId: targetSquadId!,
        updatedAt: now,
        createdAt: existingCoach?.created_at || params.profile.createdAt || now,
      };

      this.db
        .prepare(
          `INSERT OR REPLACE INTO coaches (coach_id, squad_id, profile_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(
          params.coachId,
          targetSquadId!,
          JSON.stringify(enrichedProfile),
          existingCoach?.created_at || now,
          now
        );

      if (Array.isArray(params.staff)) {
        for (const st of params.staff) {
          this.upsertStaffRowInternal(targetSquadId!, st, now);
        }
      }

      if (Array.isArray(params.players) && (params.players.length > 0 || params.allowEmptyOverwrite)) {
        for (const pl of params.players) {
          this.upsertPlayerRowInternal(targetSquadId!, pl, now);
        }
      }

      if (Array.isArray(params.activities) && (params.activities.length > 0 || params.allowEmptyOverwrite)) {
        for (const act of params.activities) {
          this.upsertActivityRowInternal(targetSquadId!, act, now);
        }
      }

      if (Array.isArray(params.sessions) && (params.sessions.length > 0 || params.allowEmptyOverwrite)) {
        for (const sess of params.sessions) {
          this.upsertSessionRowInternal(targetSquadId!, sess, now);
        }
      }

      this.db
        .prepare('UPDATE squads SET version = version + 1, updated_at = ? WHERE id = ?')
        .run(now, targetSquadId!);
    });

    const snap = this.getSquadSnapshot(targetSquadId)!;
    return {
      coachId: params.coachId,
      squadId: targetSquadId,
      version: snap.profile.version,
      currentSeq: snap.currentSeq,
      updatedAt: snap.profile.updatedAt,
    };
  }

  public deleteCoachAccount(coachId: string): boolean {
    const existing = this.db
      .prepare('SELECT coach_id, squad_id FROM coaches WHERE coach_id = ?')
      .get(coachId) as any;
    if (!existing) return false;

    this.runTransaction(() => {
      this.db.prepare('DELETE FROM coaches WHERE coach_id = ?').run(coachId);
      const remainingCoaches = this.db
        .prepare('SELECT COUNT(*) AS cnt FROM coaches WHERE squad_id = ?')
        .get(existing.squad_id) as any;
      // Only delete shared squad if zero coaches remain linked AND it is not the active squad used by others
      if (Number(remainingCoaches?.cnt || 0) === 0 && existing.squad_id === `profile_${coachId}`) {
        this.db.prepare('DELETE FROM squads WHERE id = ?').run(existing.squad_id);
      }
    });
    return true;
  }

  public deleteSquad(codeOrId: string): string | null {
    const squadId = this.findSquadId(codeOrId);
    if (!squadId) return null;
    this.db.prepare('DELETE FROM squads WHERE id = ?').run(squadId);
    return squadId;
  }

  // =========================================================================
  // INTERNAL ROW-LEVEL UPSERT HELPERS (Called inside BEGIN IMMEDIATE tx)
  // =========================================================================

  private upsertStaffRowInternal(squadId: string, staff: Partial<StaffMember>, fallbackTs: string) {
    if (!staff || !staff.name) return;
    const id = staff.id || `staff_${simpleHash(staff.name + (staff.email || ''))}`;
    const existing = this.db
      .prepare('SELECT * FROM staff_members WHERE id = ? AND squad_id = ?')
      .get(id, squadId) as any;

    this.db
      .prepare(
        `INSERT OR REPLACE INTO staff_members (
          id, squad_id, name, role, email, is_owner, avatar_initials,
          joined_at, last_active_at, is_online, coach_id, instance_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        squadId,
        staff.name.trim(),
        staff.role || existing?.role || 'Assistant Coach',
        staff.email ?? existing?.email ?? '',
        staff.isOwner || existing?.is_owner ? 1 : 0,
        staff.avatarInitials || existing?.avatar_initials || makeInitials(staff.name),
        staff.joinedAt || existing?.joined_at || fallbackTs,
        staff.lastActiveAt || fallbackTs,
        staff.isOnline ? 1 : 0,
        staff.coachId ?? existing?.coach_id ?? null,
        staff.instanceId ?? existing?.instance_id ?? null
      );
  }

  private upsertPlayerRowInternal(squadId: string, player: Player, fallbackTs: string) {
    if (!player || !player.id) return;
    const incomingTs = player.updatedAt || player.createdAt || fallbackTs;
    const existing = this.db
      .prepare('SELECT updated_at, deleted_at, version FROM players WHERE squad_id = ? AND id = ?')
      .get(squadId, player.id) as any;

    if (existing) {
      const existingDeletedMs = parseIsoTimestamp(existing.deleted_at);
      const incomingMs = parseIsoTimestamp(incomingTs);
      if (existingDeletedMs > incomingMs) return; // Tombstone wins over older update
      if (parseIsoTimestamp(existing.updated_at) > incomingMs) return; // Stale update ignored
    }

    const nextVer = Math.max(Number(existing?.version || 0) + 1, Number(player.version || 1));
    this.db
      .prepare(
        `INSERT OR REPLACE INTO players (
          squad_id, id, name, shirt_number, team, position, medical_note,
          is_injured, is_archived, updated_by_coach, created_at, updated_at, deleted_at, version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
      )
      .run(
        squadId,
        player.id,
        player.name,
        Number(player.shirtNumber || 0),
        player.team || 'CDBS',
        player.position || 'CM',
        player.medicalNote ?? null,
        player.isInjured ? 1 : 0,
        player.isArchived ? 1 : 0,
        player.updatedByCoach ?? null,
        player.createdAt || fallbackTs,
        incomingTs,
        nextVer
      );
  }

  private upsertActivityRowInternal(squadId: string, activity: Activity, fallbackTs: string) {
    if (!activity || !activity.id) return;
    const incomingTs = activity.updatedAt || fallbackTs;
    const existing = this.db
      .prepare('SELECT updated_at, deleted_at, benchmarks_json, version FROM activities WHERE squad_id = ? AND id = ?')
      .get(squadId, activity.id) as any;

    if (existing) {
      const existingDeletedMs = parseIsoTimestamp(existing.deleted_at);
      const incomingMs = parseIsoTimestamp(incomingTs);
      if (existingDeletedMs > incomingMs) return;
      if (parseIsoTimestamp(existing.updated_at) > incomingMs) return;
    }

    let mergedBenchmarks = activity.benchmarks || {};
    if (existing?.benchmarks_json) {
      try {
        const oldBench = JSON.parse(existing.benchmarks_json);
        const teams = new Set([...Object.keys(oldBench || {}), ...Object.keys(mergedBenchmarks)]);
        const combined: Record<string, Record<string, number>> = {};
        for (const t of teams) {
          combined[t] = { ...(oldBench?.[t] || {}), ...(mergedBenchmarks[t] || {}) };
        }
        mergedBenchmarks = combined;
      } catch {}
    }

    const nextVer = Math.max(Number(existing?.version || 0) + 1, Number(activity.version || 1));
    this.db
      .prepare(
        `INSERT OR REPLACE INTO activities (
          squad_id, id, name, category, unit, winning_rule, description,
          benchmarks_json, updated_at, deleted_at, version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
      )
      .run(
        squadId,
        activity.id,
        activity.name,
        activity.category,
        activity.unit,
        activity.winningRule,
        activity.description || '',
        JSON.stringify(mergedBenchmarks),
        incomingTs,
        nextVer
      );
  }

  private upsertSessionRowInternal(
    squadId: string,
    session: Session,
    fallbackTs: string,
    staffId?: string
  ) {
    if (!session || !session.id) return;
    const incomingTs = session.updatedAt || fallbackTs;
    const existing = this.db
      .prepare('SELECT * FROM sessions WHERE squad_id = ? AND id = ?')
      .get(squadId, session.id) as any;

    if (existing?.deleted_at && parseIsoTimestamp(existing.deleted_at) > parseIsoTimestamp(incomingTs)) {
      return; // Session was deleted more recently than this offline update
    }

    const existingTsMs = parseIsoTimestamp(existing?.updated_at);
    const incomingTsMs = parseIsoTimestamp(incomingTs);

    // Header fields follow LWW, but child tables (attendance, results) ALWAYS merge per-row!
    const useIncomingHeader = !existing || incomingTsMs >= existingTsMs;

    let mergedMatchDetails = session.matchDetails;
    if (existing?.match_details_json && (session.matchDetails || !useIncomingHeader)) {
      try {
        const oldMatch = JSON.parse(existing.match_details_json);
        if (useIncomingHeader && session.matchDetails) {
          mergedMatchDetails = {
            ...oldMatch,
            ...session.matchDetails,
            playerStats: {
              ...(oldMatch?.playerStats || {}),
              ...(session.matchDetails.playerStats || {}),
            },
          };
        } else {
          mergedMatchDetails = oldMatch;
        }
      } catch {}
    }

    const nextVersion = Math.max(Number(existing?.base_version || 0) + 1, Number(session.baseVersion || 1));

    if (useIncomingHeader) {
      this.db
        .prepare(
          `INSERT OR REPLACE INTO sessions (
            squad_id, id, title, type, date, time, location, team, notes,
            attachment_url, match_details_json, base_version, coach_name, coach_role, updated_at, deleted_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
        )
        .run(
          squadId,
          session.id,
          session.title,
          session.type || 'training',
          session.date,
          session.time || '08:00',
          session.location || 'Main Pitch',
          session.team || 'CDBS',
          session.notes ?? null,
          session.attachmentUrl ?? null,
          mergedMatchDetails ? JSON.stringify(mergedMatchDetails) : null,
          nextVersion,
          session.coachName ?? existing?.coach_name ?? null,
          session.coachRole ?? existing?.coach_role ?? null,
          incomingTs
        );
    } else if (mergedMatchDetails) {
      this.db
        .prepare('UPDATE sessions SET match_details_json = ?, base_version = ? WHERE squad_id = ? AND id = ?')
        .run(JSON.stringify(mergedMatchDetails), nextVersion, squadId, session.id);
    }

    // Merge attendance per player row cleanly
    if (session.attendance) {
      for (const [playerId, status] of Object.entries(session.attendance)) {
        const attTs = session.attendanceUpdatedAt?.[playerId] || incomingTs;
        this.upsertAttendanceRowInternal(squadId, session.id, playerId, status, attTs, staffId);
      }
    }

    // Merge activity_results row-by-row by result.id (never wipes other coaches' results!)
    if (Array.isArray(session.results)) {
      for (const resItem of session.results) {
        if (!resItem || !resItem.id) continue;
        this.upsertActivityResultRowInternal(
          squadId,
          { ...resItem, sessionId: session.id },
          resItem.updatedAt || resItem.timestamp || incomingTs
        );
      }
    }
  }

  private upsertAttendanceRowInternal(
    squadId: string,
    sessionId: string,
    playerId: string,
    status: AttendanceStatus,
    incomingTs: string,
    staffId?: string
  ) {
    // Verify parent session exists & is not deleted
    const parent = this.db
      .prepare('SELECT id, deleted_at FROM sessions WHERE squad_id = ? AND id = ?')
      .get(squadId, sessionId) as any;
    if (!parent || parent.deleted_at) return;

    const existing = this.db
      .prepare(
        'SELECT updated_at FROM session_attendance WHERE squad_id = ? AND session_id = ? AND player_id = ?'
      )
      .get(squadId, sessionId, playerId) as any;

    if (existing && parseIsoTimestamp(existing.updated_at) > parseIsoTimestamp(incomingTs)) {
      return; // Existing attendance entry is newer
    }

    this.db
      .prepare(
        `INSERT OR REPLACE INTO session_attendance (
          squad_id, session_id, player_id, status, updated_at, updated_by_staff_id
        ) VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(squadId, sessionId, playerId, status, incomingTs, staffId ?? null);
  }

  private upsertActivityResultRowInternal(
    squadId: string,
    resItem: ActivityResult,
    fallbackTs: string
  ) {
    const parent = this.db
      .prepare('SELECT id, deleted_at FROM sessions WHERE squad_id = ? AND id = ?')
      .get(squadId, resItem.sessionId) as any;
    if (!parent || parent.deleted_at) return;

    const incomingTs = resItem.updatedAt || resItem.timestamp || fallbackTs;
    const existing = this.db
      .prepare('SELECT updated_at, deleted_at FROM activity_results WHERE squad_id = ? AND id = ?')
      .get(squadId, resItem.id) as any;

    if (existing) {
      if (existing.deleted_at && parseIsoTimestamp(existing.deleted_at) > parseIsoTimestamp(incomingTs)) {
        return;
      }
      if (parseIsoTimestamp(existing.updated_at) > parseIsoTimestamp(incomingTs)) {
        return;
      }
    }

    this.db
      .prepare(
        `INSERT OR REPLACE INTO activity_results (
          squad_id, id, session_id, activity_id, player_id, result, unit,
          timestamp, updated_at, notes, is_invalid, is_pb, target_hit, recorded_by_coach, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`
      )
      .run(
        squadId,
        resItem.id,
        resItem.sessionId,
        resItem.activityId,
        resItem.playerId,
        Number(resItem.result),
        resItem.unit,
        resItem.timestamp || incomingTs,
        incomingTs,
        resItem.notes ?? null,
        resItem.isInvalid ? 1 : 0,
        resItem.isPB ? 1 : 0,
        resItem.targetHit ? 1 : 0,
        resItem.recordedByCoach ?? null
      );
  }

  private insertChatRowInternal(squadId: string, msg: StaffChatMessage) {
    if (!msg || !msg.id || !msg.text) return;
    this.db
      .prepare(
        `INSERT OR IGNORE INTO staff_messages (
          id, squad_id, sender_id, sender_name, sender_role, sender_initials, text, category, timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        msg.id,
        squadId,
        msg.senderId || 'staff_unknown',
        msg.senderName || 'Coach',
        msg.senderRole || 'Coach',
        msg.senderInitials || makeInitials(msg.senderName || 'Coach'),
        msg.text,
        msg.category || 'general',
        msg.timestamp || new Date().toISOString()
      );
  }

  private insertActivityFeedRowInternal(squadId: string, item: SharedProfileActivityItem) {
    if (!item || !item.id) return;
    this.db
      .prepare(
        `INSERT OR IGNORE INTO activity_feed (
          id, squad_id, staff_id, staff_name, staff_role, action, details, entity_type, timestamp
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        item.id,
        squadId,
        item.staffId || 'staff_unknown',
        item.staffName || 'Coach',
        item.staffRole || 'Coach',
        item.action || 'Updated squad',
        item.details ?? null,
        item.entityType || 'session',
        item.timestamp || new Date().toISOString()
      );
  }
}
