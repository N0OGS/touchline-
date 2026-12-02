import { and, asc, desc, eq, gt, ilike, isNotNull, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  activities,
  activityFeed,
  activityResults,
  coaches,
  players,
  sessionAttendance,
  sessions,
  squads,
  staffMembers,
  staffMessages,
  syncChangelog,
} from '../db/schema.ts';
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
  StaffRole,
  SyncChangelogEntry,
  SyncEntityType,
  TombstoneRecord,
} from '../types/coach.ts';
import { normalizeShareCode } from '../utils/shareCode.ts';
import { parseIsoTimestamp } from '../utils/syncEngine.ts';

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

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type DbExecutor = typeof db | DbTransaction;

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

function wrapDbError(context: string, error: unknown): never {
  console.error(`[CloudSquadRepo] ${context}:`, error);
  throw new Error('Database operation failed. Please try again later.', { cause: error });
}

async function generateUniqueShareCode(exec: DbExecutor): Promise<string> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const candidate = `TL-${Math.floor(1000 + Math.random() * 9000)}`;
    const existing = await exec
      .select({ id: squads.id })
      .from(squads)
      .where(eq(squads.shareCode, candidate))
      .limit(1);
    if (existing.length === 0) return candidate;
  }
  return `TL-${Date.now().toString().slice(-4)}`;
}

async function upsertStaffRowInternal(
  exec: DbExecutor,
  squadId: string,
  staff: Partial<StaffMember>,
  fallbackTs: string
) {
  if (!staff || !staff.name) return;
  const id = staff.id || `staff_${simpleHash(staff.name + (staff.email || ''))}`;
  const existingRows = await exec
    .select()
    .from(staffMembers)
    .where(and(eq(staffMembers.id, id), eq(staffMembers.squadId, squadId)))
    .limit(1);
  const existing = existingRows[0];

  await exec
    .insert(staffMembers)
    .values({
      id,
      squadId,
      name: staff.name.trim(),
      role: staff.role || existing?.role || 'Assistant Coach',
      email: staff.email ?? existing?.email ?? '',
      isOwner: Boolean(staff.isOwner || existing?.isOwner),
      avatarInitials: staff.avatarInitials || existing?.avatarInitials || makeInitials(staff.name),
      joinedAt: staff.joinedAt || existing?.joinedAt || fallbackTs,
      lastActiveAt: staff.lastActiveAt || fallbackTs,
      isOnline: Boolean(staff.isOnline),
      coachId: staff.coachId ?? existing?.coachId ?? null,
      instanceId: staff.instanceId ?? existing?.instanceId ?? null,
    })
    .onConflictDoUpdate({
      target: staffMembers.id,
      set: {
        squadId,
        name: staff.name.trim(),
        role: staff.role || existing?.role || 'Assistant Coach',
        email: staff.email ?? existing?.email ?? '',
        isOwner: Boolean(staff.isOwner || existing?.isOwner),
        avatarInitials: staff.avatarInitials || existing?.avatarInitials || makeInitials(staff.name),
        joinedAt: staff.joinedAt || existing?.joinedAt || fallbackTs,
        lastActiveAt: staff.lastActiveAt || fallbackTs,
        isOnline: Boolean(staff.isOnline),
        coachId: staff.coachId ?? existing?.coachId ?? null,
        instanceId: staff.instanceId ?? existing?.instanceId ?? null,
      },
    });
}

async function upsertPlayerRowInternal(
  exec: DbExecutor,
  squadId: string,
  player: Player,
  fallbackTs: string
) {
  if (!player || !player.id) return;
  const incomingTs = player.updatedAt || player.createdAt || fallbackTs;
  const existingRows = await exec
    .select({
      updatedAt: players.updatedAt,
      deletedAt: players.deletedAt,
      version: players.version,
    })
    .from(players)
    .where(and(eq(players.squadId, squadId), eq(players.id, player.id)))
    .limit(1);
  const existing = existingRows[0];

  if (existing) {
    const existingDeletedMs = parseIsoTimestamp(existing.deletedAt);
    const incomingMs = parseIsoTimestamp(incomingTs);
    if (existingDeletedMs > incomingMs) return;
    if (parseIsoTimestamp(existing.updatedAt) > incomingMs) return;
  }

  const nextVer = Math.max(Number(existing?.version || 0) + 1, Number(player.version || 1));
  await exec
    .insert(players)
    .values({
      squadId,
      id: player.id,
      name: player.name,
      shirtNumber: Number(player.shirtNumber || 0),
      team: player.team || 'CDBS',
      position: player.position || 'CM',
      medicalNote: player.medicalNote ?? null,
      isInjured: Boolean(player.isInjured),
      isArchived: Boolean(player.isArchived),
      updatedByCoach: player.updatedByCoach ?? null,
      createdAt: player.createdAt || fallbackTs,
      updatedAt: incomingTs,
      deletedAt: null,
      version: nextVer,
    })
    .onConflictDoUpdate({
      target: [players.squadId, players.id],
      set: {
        name: player.name,
        shirtNumber: Number(player.shirtNumber || 0),
        team: player.team || 'CDBS',
        position: player.position || 'CM',
        medicalNote: player.medicalNote ?? null,
        isInjured: Boolean(player.isInjured),
        isArchived: Boolean(player.isArchived),
        updatedByCoach: player.updatedByCoach ?? null,
        updatedAt: incomingTs,
        deletedAt: null,
        version: nextVer,
      },
    });
}

async function upsertActivityRowInternal(
  exec: DbExecutor,
  squadId: string,
  activity: Activity,
  fallbackTs: string
) {
  if (!activity || !activity.id) return;
  const incomingTs = activity.updatedAt || fallbackTs;
  const existingRows = await exec
    .select({
      updatedAt: activities.updatedAt,
      deletedAt: activities.deletedAt,
      benchmarksJson: activities.benchmarksJson,
      version: activities.version,
    })
    .from(activities)
    .where(and(eq(activities.squadId, squadId), eq(activities.id, activity.id)))
    .limit(1);
  const existing = existingRows[0];

  if (existing) {
    const existingDeletedMs = parseIsoTimestamp(existing.deletedAt);
    const incomingMs = parseIsoTimestamp(incomingTs);
    if (existingDeletedMs > incomingMs) return;
    if (parseIsoTimestamp(existing.updatedAt) > incomingMs) return;
  }

  let mergedBenchmarks = activity.benchmarks || {};
  if (existing?.benchmarksJson) {
    try {
      const oldBench = JSON.parse(existing.benchmarksJson);
      const teams = new Set([...Object.keys(oldBench || {}), ...Object.keys(mergedBenchmarks)]);
      const combined: Record<string, Record<string, number>> = {};
      for (const t of teams) {
        combined[t] = { ...(oldBench?.[t] || {}), ...(mergedBenchmarks[t] || {}) };
      }
      mergedBenchmarks = combined;
    } catch {}
  }

  const nextVer = Math.max(Number(existing?.version || 0) + 1, Number(activity.version || 1));
  await exec
    .insert(activities)
    .values({
      squadId,
      id: activity.id,
      name: activity.name,
      category: activity.category,
      unit: activity.unit,
      winningRule: activity.winningRule,
      description: activity.description || '',
      benchmarksJson: JSON.stringify(mergedBenchmarks),
      updatedAt: incomingTs,
      deletedAt: null,
      version: nextVer,
    })
    .onConflictDoUpdate({
      target: [activities.squadId, activities.id],
      set: {
        name: activity.name,
        category: activity.category,
        unit: activity.unit,
        winningRule: activity.winningRule,
        description: activity.description || '',
        benchmarksJson: JSON.stringify(mergedBenchmarks),
        updatedAt: incomingTs,
        deletedAt: null,
        version: nextVer,
      },
    });
}

async function upsertAttendanceRowInternal(
  exec: DbExecutor,
  squadId: string,
  sessionId: string,
  playerId: string,
  status: AttendanceStatus,
  incomingTs: string,
  staffId?: string
) {
  const parentRows = await exec
    .select({ id: sessions.id, deletedAt: sessions.deletedAt })
    .from(sessions)
    .where(and(eq(sessions.squadId, squadId), eq(sessions.id, sessionId)))
    .limit(1);
  const parent = parentRows[0];
  if (!parent || parent.deletedAt) return;

  const existingRows = await exec
    .select({ updatedAt: sessionAttendance.updatedAt })
    .from(sessionAttendance)
    .where(
      and(
        eq(sessionAttendance.squadId, squadId),
        eq(sessionAttendance.sessionId, sessionId),
        eq(sessionAttendance.playerId, playerId)
      )
    )
    .limit(1);
  const existing = existingRows[0];

  if (existing && parseIsoTimestamp(existing.updatedAt) > parseIsoTimestamp(incomingTs)) {
    return;
  }

  await exec
    .insert(sessionAttendance)
    .values({
      squadId,
      sessionId,
      playerId,
      status,
      updatedAt: incomingTs,
      updatedByStaffId: staffId ?? null,
    })
    .onConflictDoUpdate({
      target: [sessionAttendance.squadId, sessionAttendance.sessionId, sessionAttendance.playerId],
      set: {
        status,
        updatedAt: incomingTs,
        updatedByStaffId: staffId ?? null,
      },
    });
}

async function upsertActivityResultRowInternal(
  exec: DbExecutor,
  squadId: string,
  resItem: ActivityResult,
  fallbackTs: string
) {
  const parentRows = await exec
    .select({ id: sessions.id, deletedAt: sessions.deletedAt })
    .from(sessions)
    .where(and(eq(sessions.squadId, squadId), eq(sessions.id, resItem.sessionId)))
    .limit(1);
  const parent = parentRows[0];
  if (!parent || parent.deletedAt) return;

  const incomingTs = resItem.updatedAt || resItem.timestamp || fallbackTs;
  const existingRows = await exec
    .select({
      updatedAt: activityResults.updatedAt,
      deletedAt: activityResults.deletedAt,
    })
    .from(activityResults)
    .where(and(eq(activityResults.squadId, squadId), eq(activityResults.id, resItem.id)))
    .limit(1);
  const existing = existingRows[0];

  if (existing) {
    if (existing.deletedAt && parseIsoTimestamp(existing.deletedAt) > parseIsoTimestamp(incomingTs)) {
      return;
    }
    if (parseIsoTimestamp(existing.updatedAt) > parseIsoTimestamp(incomingTs)) {
      return;
    }
  }

  await exec
    .insert(activityResults)
    .values({
      squadId,
      id: resItem.id,
      sessionId: resItem.sessionId,
      activityId: resItem.activityId,
      playerId: resItem.playerId,
      result: Number(resItem.result),
      unit: resItem.unit,
      timestamp: resItem.timestamp || incomingTs,
      updatedAt: incomingTs,
      notes: resItem.notes ?? null,
      isInvalid: Boolean(resItem.isInvalid),
      isPB: Boolean(resItem.isPB),
      targetHit: Boolean(resItem.targetHit),
      recordedByCoach: resItem.recordedByCoach ?? null,
      deletedAt: null,
    })
    .onConflictDoUpdate({
      target: [activityResults.squadId, activityResults.id],
      set: {
        sessionId: resItem.sessionId,
        activityId: resItem.activityId,
        playerId: resItem.playerId,
        result: Number(resItem.result),
        unit: resItem.unit,
        timestamp: resItem.timestamp || incomingTs,
        updatedAt: incomingTs,
        notes: resItem.notes ?? null,
        isInvalid: Boolean(resItem.isInvalid),
        isPB: Boolean(resItem.isPB),
        targetHit: Boolean(resItem.targetHit),
        recordedByCoach: resItem.recordedByCoach ?? null,
        deletedAt: null,
      },
    });
}

async function upsertSessionRowInternal(
  exec: DbExecutor,
  squadId: string,
  session: Session,
  fallbackTs: string,
  staffId?: string
) {
  if (!session || !session.id) return;
  const incomingTs = session.updatedAt || fallbackTs;
  const existingRows = await exec
    .select()
    .from(sessions)
    .where(and(eq(sessions.squadId, squadId), eq(sessions.id, session.id)))
    .limit(1);
  const existing = existingRows[0];

  if (existing?.deletedAt && parseIsoTimestamp(existing.deletedAt) > parseIsoTimestamp(incomingTs)) {
    return;
  }

  const existingTsMs = parseIsoTimestamp(existing?.updatedAt);
  const incomingTsMs = parseIsoTimestamp(incomingTs);
  const useIncomingHeader = !existing || incomingTsMs >= existingTsMs;

  let mergedMatchDetails = session.matchDetails;
  if (existing?.matchDetailsJson && (session.matchDetails || !useIncomingHeader)) {
    try {
      const oldMatch = JSON.parse(existing.matchDetailsJson);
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

  const nextVersion = Math.max(Number(existing?.baseVersion || 0) + 1, Number(session.baseVersion || 1));

  if (useIncomingHeader) {
    await exec
      .insert(sessions)
      .values({
        squadId,
        id: session.id,
        title: session.title,
        type: session.type || 'training',
        date: session.date,
        time: session.time || '08:00',
        location: session.location || 'Main Pitch',
        team: session.team || 'CDBS',
        notes: session.notes ?? null,
        attachmentUrl: session.attachmentUrl ?? null,
        matchDetailsJson: mergedMatchDetails ? JSON.stringify(mergedMatchDetails) : null,
        baseVersion: nextVersion,
        coachName: session.coachName ?? existing?.coachName ?? null,
        coachRole: session.coachRole ?? existing?.coachRole ?? null,
        updatedAt: incomingTs,
        deletedAt: null,
      })
      .onConflictDoUpdate({
        target: [sessions.squadId, sessions.id],
        set: {
          title: session.title,
          type: session.type || 'training',
          date: session.date,
          time: session.time || '08:00',
          location: session.location || 'Main Pitch',
          team: session.team || 'CDBS',
          notes: session.notes ?? null,
          attachmentUrl: session.attachmentUrl ?? null,
          matchDetailsJson: mergedMatchDetails ? JSON.stringify(mergedMatchDetails) : null,
          baseVersion: nextVersion,
          coachName: session.coachName ?? existing?.coachName ?? null,
          coachRole: session.coachRole ?? existing?.coachRole ?? null,
          updatedAt: incomingTs,
          deletedAt: null,
        },
      });
  } else if (mergedMatchDetails) {
    await exec
      .update(sessions)
      .set({
        matchDetailsJson: JSON.stringify(mergedMatchDetails),
        baseVersion: nextVersion,
      })
      .where(and(eq(sessions.squadId, squadId), eq(sessions.id, session.id)));
  }

  if (session.attendance) {
    for (const [playerId, status] of Object.entries(session.attendance)) {
      const attTs = session.attendanceUpdatedAt?.[playerId] || incomingTs;
      await upsertAttendanceRowInternal(exec, squadId, session.id, playerId, status, attTs, staffId);
    }
  }

  if (Array.isArray(session.results)) {
    for (const resItem of session.results) {
      if (!resItem || !resItem.id) continue;
      await upsertActivityResultRowInternal(
        exec,
        squadId,
        { ...resItem, sessionId: session.id },
        resItem.updatedAt || resItem.timestamp || incomingTs
      );
    }
  }
}

async function insertChatRowInternal(exec: DbExecutor, squadId: string, msg: StaffChatMessage) {
  if (!msg || !msg.id || !msg.text) return;
  await exec
    .insert(staffMessages)
    .values({
      id: msg.id,
      squadId,
      senderId: msg.senderId || 'staff_unknown',
      senderName: msg.senderName || 'Coach',
      senderRole: msg.senderRole || 'Coach',
      senderInitials: msg.senderInitials || makeInitials(msg.senderName || 'Coach'),
      text: msg.text,
      category: msg.category || 'general',
      timestamp: msg.timestamp || new Date().toISOString(),
    })
    .onConflictDoNothing({ target: staffMessages.id });
}

async function insertActivityFeedRowInternal(
  exec: DbExecutor,
  squadId: string,
  item: SharedProfileActivityItem
) {
  if (!item || !item.id) return;
  await exec
    .insert(activityFeed)
    .values({
      id: item.id,
      squadId,
      staffId: item.staffId || 'staff_unknown',
      staffName: item.staffName || 'Coach',
      staffRole: item.staffRole || 'Coach',
      action: item.action || 'Updated squad',
      details: item.details ?? null,
      entityType: item.entityType || 'session',
      timestamp: item.timestamp || new Date().toISOString(),
    })
    .onConflictDoNothing({ target: activityFeed.id });
}

async function getSquadSnapshotWithExec(
  exec: DbExecutor,
  squadId: string,
  onlineStaffIds?: Set<string>
): Promise<SquadSnapshot | null> {
  const squadRows = await exec.select().from(squads).where(eq(squads.id, squadId)).limit(1);
  const squadRow = squadRows[0];
  if (!squadRow) return null;

  const [
    staffRows,
    feedRows,
    msgRows,
    playerRows,
    activityRows,
    sessionRows,
    attendanceRows,
    resultRows,
  ] = await Promise.all([
    exec
      .select()
      .from(staffMembers)
      .where(eq(staffMembers.squadId, squadId))
      .orderBy(desc(staffMembers.isOwner), asc(staffMembers.joinedAt)),
    exec
      .select()
      .from(activityFeed)
      .where(eq(activityFeed.squadId, squadId))
      .orderBy(desc(activityFeed.timestamp))
      .limit(50),
    exec
      .select()
      .from(staffMessages)
      .where(eq(staffMessages.squadId, squadId))
      .orderBy(asc(staffMessages.timestamp))
      .limit(100),
    exec
      .select()
      .from(players)
      .where(eq(players.squadId, squadId))
      .orderBy(asc(players.shirtNumber), asc(players.name)),
    exec
      .select()
      .from(activities)
      .where(eq(activities.squadId, squadId))
      .orderBy(asc(activities.name)),
    exec
      .select()
      .from(sessions)
      .where(eq(sessions.squadId, squadId))
      .orderBy(desc(sessions.date), desc(sessions.time)),
    exec.select().from(sessionAttendance).where(eq(sessionAttendance.squadId, squadId)),
    exec
      .select()
      .from(activityResults)
      .where(eq(activityResults.squadId, squadId))
      .orderBy(asc(activityResults.timestamp)),
  ]);

  const tombstones: TombstoneRecord[] = [];
  const parsedPlayers: Player[] = [];
  for (const r of playerRows) {
    if (r.deletedAt) {
      tombstones.push({ entity: 'player', entityId: r.id, deletedAt: r.deletedAt });
      continue;
    }
    parsedPlayers.push({
      id: r.id,
      name: r.name,
      shirtNumber: Number(r.shirtNumber),
      team: r.team,
      position: r.position as Player['position'],
      medicalNote: r.medicalNote ?? undefined,
      isInjured: Boolean(r.isInjured),
      isArchived: Boolean(r.isArchived),
      updatedByCoach: r.updatedByCoach ?? undefined,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      version: Number(r.version || 1),
    });
  }

  const parsedActivities: Activity[] = [];
  for (const r of activityRows) {
    if (r.deletedAt) {
      tombstones.push({ entity: 'activity', entityId: r.id, deletedAt: r.deletedAt });
      continue;
    }
    let benchmarks = {};
    try {
      benchmarks = r.benchmarksJson ? JSON.parse(r.benchmarksJson) : {};
    } catch {
      benchmarks = {};
    }
    parsedActivities.push({
      id: r.id,
      name: r.name,
      category: r.category as Activity['category'],
      unit: r.unit as Activity['unit'],
      winningRule: r.winningRule as Activity['winningRule'],
      description: r.description || '',
      benchmarks,
      updatedAt: r.updatedAt,
      version: Number(r.version || 1),
    });
  }

  const attBySession = new Map<
    string,
    { attendance: Record<string, AttendanceStatus>; attendanceUpdatedAt: Record<string, string> }
  >();
  for (const a of attendanceRows) {
    if (!attBySession.has(a.sessionId)) {
      attBySession.set(a.sessionId, { attendance: {}, attendanceUpdatedAt: {} });
    }
    const bucket = attBySession.get(a.sessionId)!;
    bucket.attendance[a.playerId] = a.status as AttendanceStatus;
    bucket.attendanceUpdatedAt[a.playerId] = a.updatedAt;
  }

  const resultsBySession = new Map<string, ActivityResult[]>();
  for (const r of resultRows) {
    if (r.deletedAt) {
      tombstones.push({ entity: 'activity_result', entityId: r.id, deletedAt: r.deletedAt });
      continue;
    }
    if (!resultsBySession.has(r.sessionId)) {
      resultsBySession.set(r.sessionId, []);
    }
    resultsBySession.get(r.sessionId)!.push({
      id: r.id,
      sessionId: r.sessionId,
      activityId: r.activityId,
      playerId: r.playerId,
      result: Number(r.result),
      unit: r.unit as ActivityResult['unit'],
      timestamp: r.timestamp,
      updatedAt: r.updatedAt,
      notes: r.notes ?? undefined,
      isInvalid: Boolean(r.isInvalid),
      isPB: Boolean(r.isPB),
      targetHit: Boolean(r.targetHit),
      recordedByCoach: r.recordedByCoach ?? undefined,
    });
  }

  const parsedSessions: Session[] = [];
  for (const r of sessionRows) {
    if (r.deletedAt) {
      tombstones.push({ entity: 'session', entityId: r.id, deletedAt: r.deletedAt });
      continue;
    }
    let matchDetails: Session['matchDetails'] | undefined;
    if (r.matchDetailsJson) {
      try {
        matchDetails = JSON.parse(r.matchDetailsJson);
      } catch {
        matchDetails = undefined;
      }
    }
    const att = attBySession.get(r.id);
    parsedSessions.push({
      id: r.id,
      title: r.title,
      type: r.type as Session['type'],
      date: r.date,
      time: r.time,
      location: r.location,
      team: r.team,
      notes: r.notes ?? undefined,
      attachmentUrl: r.attachmentUrl ?? undefined,
      attendance: att?.attendance || {},
      attendanceUpdatedAt: att?.attendanceUpdatedAt || {},
      matchDetails,
      results: resultsBySession.get(r.id) || [],
      baseVersion: Number(r.baseVersion || 1),
      updatedAt: r.updatedAt,
      coachName: r.coachName ?? undefined,
      coachRole: r.coachRole ?? undefined,
    });
  }

  const staff: StaffMember[] = staffRows.map((s) => ({
    id: s.id,
    name: s.name,
    role: s.role as StaffRole,
    email: s.email || '',
    isOwner: Boolean(s.isOwner),
    avatarInitials: s.avatarInitials,
    joinedAt: s.joinedAt,
    lastActiveAt: s.lastActiveAt,
    isOnline: onlineStaffIds ? onlineStaffIds.has(s.id) : Boolean(s.isOnline),
    coachId: s.coachId ?? undefined,
    instanceId: s.instanceId ?? undefined,
  }));

  const parsedFeed: SharedProfileActivityItem[] = feedRows.map((f) => ({
    id: f.id,
    staffId: f.staffId,
    staffName: f.staffName,
    staffRole: f.staffRole,
    action: f.action,
    details: f.details ?? undefined,
    entityType: f.entityType as SharedProfileActivityItem['entityType'],
    timestamp: f.timestamp,
  }));

  const parsedMessages: StaffChatMessage[] = msgRows.map((m) => ({
    id: m.id,
    profileId: m.squadId,
    senderId: m.senderId,
    senderName: m.senderName,
    senderRole: m.senderRole,
    senderInitials: m.senderInitials,
    text: m.text,
    category: (m.category || 'general') as StaffChatMessage['category'],
    timestamp: m.timestamp,
  }));

  const profile: SharedProfile = {
    id: squadRow.id,
    shareCode: squadRow.shareCode,
    name: squadRow.name,
    club: squadRow.club,
    team: squadRow.team,
    createdAt: squadRow.createdAt,
    updatedAt: squadRow.updatedAt,
    version: Number(squadRow.version || 1),
    lastSeq: Number(squadRow.lastSeq || 0),
    staff,
    activityFeed: parsedFeed,
    messages: parsedMessages,
  };

  return {
    profile,
    players: parsedPlayers,
    sessions: parsedSessions,
    activities: parsedActivities,
    tombstones,
    currentSeq: Number(squadRow.lastSeq || 0),
  };
}

export async function findSquadId(codeOrId: string | null | undefined): Promise<string | null> {
  if (!codeOrId) return null;
  const raw = String(codeOrId).trim();
  if (!raw) return null;

  try {
    const byId = await db
      .select({ id: squads.id })
      .from(squads)
      .where(sql`LOWER(${squads.id}) = LOWER(${raw})`)
      .limit(1);
    if (byId[0]) return byId[0].id;

    const norm = normalizeShareCode(raw);
    if (norm) {
      const byCode = await db
        .select({ id: squads.id })
        .from(squads)
        .where(sql`UPPER(${squads.shareCode}) = UPPER(${norm})`)
        .limit(1);
      if (byCode[0]) return byCode[0].id;
    }

    const cleanCoachId = raw.startsWith('profile_') ? raw.slice('profile_'.length) : raw;
    const byCoach = await db
      .select({ squadId: coaches.squadId })
      .from(coaches)
      .where(sql`LOWER(${coaches.coachId}) = LOWER(${cleanCoachId})`)
      .limit(1);
    if (byCoach[0]) return byCoach[0].squadId;

    const digits = raw.replace(/\D/g, '');
    if (digits.length >= 4) {
      const byDigits = await db
        .select({ id: squads.id })
        .from(squads)
        .where(ilike(squads.shareCode, `%${digits}`))
        .limit(1);
      if (byDigits[0]) return byDigits[0].id;
    }

    return null;
  } catch (error) {
    wrapDbError('findSquadId', error);
  }
}

export async function getSquadSnapshot(
  squadId: string,
  onlineStaffIds?: Set<string>
): Promise<SquadSnapshot | null> {
  try {
    return await getSquadSnapshotWithExec(db, squadId, onlineStaffIds);
  } catch (error) {
    wrapDbError('getSquadSnapshot', error);
  }
}

export async function createSquad(params: {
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
}): Promise<SquadSnapshot> {
  try {
    const now = new Date().toISOString();
    const squadId =
      params.id || `profile_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;

    await db.transaction(async (tx) => {
      let shareCode = normalizeShareCode(params.shareCode || params.coachProfile?.shareCode);
      if (!shareCode) {
        shareCode = await generateUniqueShareCode(tx);
      } else {
        const collision = await tx
          .select({ id: squads.id })
          .from(squads)
          .where(eq(squads.shareCode, shareCode))
          .limit(1);
        if (collision[0] && collision[0].id !== squadId) {
          shareCode = await generateUniqueShareCode(tx);
        }
      }

      await tx.insert(squads).values({
        id: squadId,
        shareCode,
        name: params.name.trim(),
        club: (params.club || 'Touchline FC').trim(),
        team: params.team.trim(),
        version: 1,
        lastSeq: 0,
        createdAt: now,
        updatedAt: now,
      });

      const ownerName = params.owner?.name || params.coachProfile?.name || 'Lead Coach';
      const ownerStaff: StaffMember = {
        id: params.owner?.id || `staff_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
        name: ownerName,
        role: (params.owner?.role || params.coachProfile?.role || 'Lead Academy Coach') as StaffRole,
        email: params.owner?.email ?? params.coachProfile?.email ?? '',
        isOwner: true,
        avatarInitials: params.owner?.avatarInitials || makeInitials(ownerName),
        joinedAt: params.owner?.joinedAt || now,
        lastActiveAt: now,
        isOnline: true,
        coachId: params.owner?.coachId || params.coachProfile?.id,
        instanceId: params.owner?.instanceId,
      };
      await upsertStaffRowInternal(tx, squadId, ownerStaff, now);

      if (Array.isArray(params.staff)) {
        for (const st of params.staff) {
          await upsertStaffRowInternal(tx, squadId, st, now);
        }
      }

      if (params.coachProfile) {
        const coachId = params.coachProfile.id || `coach_${Date.now()}`;
        const coachJson = JSON.stringify({
          ...params.coachProfile,
          id: coachId,
          shareCode,
          squadId,
        });
        await tx
          .insert(coaches)
          .values({
            coachId,
            squadId,
            profileJson: coachJson,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: coaches.coachId,
            set: {
              squadId,
              profileJson: coachJson,
              updatedAt: now,
            },
          });
      }

      if (Array.isArray(params.players)) {
        for (const p of params.players) {
          await upsertPlayerRowInternal(tx, squadId, p, now);
        }
      }
      if (Array.isArray(params.activities)) {
        for (const a of params.activities) {
          await upsertActivityRowInternal(tx, squadId, a, now);
        }
      }
      if (Array.isArray(params.sessions)) {
        for (const s of params.sessions) {
          await upsertSessionRowInternal(tx, squadId, s, now);
        }
      }

      await insertActivityFeedRowInternal(tx, squadId, {
        id: `act_create_${Date.now()}`,
        staffId: ownerStaff.id,
        staffName: ownerStaff.name,
        staffRole: ownerStaff.role,
        action: `Created squad "${params.name.trim()}" (${shareCode})`,
        timestamp: now,
        entityType: 'staff',
      });
    });

    return (await getSquadSnapshotWithExec(db, squadId))!;
  } catch (error) {
    wrapDbError('createSquad', error);
  }
}

export async function joinSquad(
  codeOrId: string,
  staffInput: Partial<StaffMember> & { name: string },
  onlineStaffIds?: Set<string>
): Promise<{
  snapshot: SquadSnapshot;
  activeStaff: StaffMember;
  newActivity: SharedProfileActivityItem;
} | null> {
  try {
    const squadId = await findSquadId(codeOrId);
    if (!squadId) return null;

    const now = new Date().toISOString();
    let registeredStaff!: StaffMember;
    let joinActivity!: SharedProfileActivityItem;

    await db.transaction(async (tx) => {
      const existingStaffRows = await tx
        .select()
        .from(staffMembers)
        .where(eq(staffMembers.squadId, squadId));

      const cleanName = staffInput.name.trim();
      const incomingId = staffInput.id ? String(staffInput.id).trim() : '';
      const incomingInstance = staffInput.instanceId ? String(staffInput.instanceId).trim() : '';
      const incomingCoachId = staffInput.coachId ? String(staffInput.coachId).trim() : '';
      const incomingEmail = (staffInput.email || '').trim().toLowerCase();

      const matched = existingStaffRows.find((s) => {
        if (incomingId && s.id === incomingId) return true;
        if (
          incomingInstance &&
          s.instanceId &&
          s.instanceId === incomingInstance &&
          (s.coachId || '') === incomingCoachId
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
        role: (staffInput.role || matched?.role || 'Assistant Coach') as StaffRole,
        email: staffInput.email ?? matched?.email ?? '',
        isOwner: Boolean(matched?.isOwner || staffInput.isOwner),
        avatarInitials: initials,
        joinedAt: matched?.joinedAt || now,
        lastActiveAt: now,
        isOnline: true,
        coachId: incomingCoachId || matched?.coachId || undefined,
        instanceId: incomingInstance || matched?.instanceId || undefined,
      };

      await upsertStaffRowInternal(tx, squadId, registeredStaff, now);

      if (incomingCoachId) {
        const squadRows = await tx.select().from(squads).where(eq(squads.id, squadId)).limit(1);
        const squadRow = squadRows[0];
        const existingCoachRows = await tx
          .select({ profileJson: coaches.profileJson, createdAt: coaches.createdAt })
          .from(coaches)
          .where(eq(coaches.coachId, incomingCoachId))
          .limit(1);
        const existingCoachRow = existingCoachRows[0];

        let baseCoach: Partial<CoachProfile> = {};
        if (existingCoachRow?.profileJson) {
          try {
            baseCoach = JSON.parse(existingCoachRow.profileJson);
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
          shareCode: squadRow?.shareCode || baseCoach.shareCode,
          squadId,
          createdAt: existingCoachRow?.createdAt || now,
          updatedAt: now,
        };

        const profileStr = JSON.stringify(linkedProfile);
        await tx
          .insert(coaches)
          .values({
            coachId: incomingCoachId,
            squadId,
            profileJson: profileStr,
            createdAt: existingCoachRow?.createdAt || now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: coaches.coachId,
            set: {
              squadId,
              profileJson: profileStr,
              updatedAt: now,
            },
          });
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
      await insertActivityFeedRowInternal(tx, squadId, joinActivity);

      await tx
        .update(squads)
        .set({
          version: sql`${squads.version} + 1`,
          updatedAt: now,
        })
        .where(eq(squads.id, squadId));
    });

    const snapshot = (await getSquadSnapshotWithExec(db, squadId, onlineStaffIds))!;
    return { snapshot, activeStaff: registeredStaff, newActivity: joinActivity };
  } catch (error) {
    wrapDbError('joinSquad', error);
  }
}

export async function applyMutations(
  squadId: string,
  mutations: DeltaMutation[],
  defaultAuthor?: { id?: string; name?: string; role?: string }
): Promise<ApplyMutationsResult | null> {
  try {
    const existingSquad = await db
      .select({ id: squads.id })
      .from(squads)
      .where(eq(squads.id, squadId))
      .limit(1);
    if (!existingSquad[0]) return null;

    const now = new Date().toISOString();
    const appliedEntries: SyncChangelogEntry[] = [];
    const deduplicatedIds: string[] = [];
    const newActivityFeedItems: SharedProfileActivityItem[] = [];

    await db.transaction(async (tx) => {
      for (const mut of mutations) {
        if (!mut || !mut.clientMutationId || !mut.entity || !mut.entityId) continue;

        const alreadyApplied = await tx
          .select({ seq: syncChangelog.seq })
          .from(syncChangelog)
          .where(eq(syncChangelog.clientMutationId, mut.clientMutationId))
          .limit(1);
        if (alreadyApplied.length > 0) {
          deduplicatedIds.push(mut.clientMutationId);
          continue;
        }

        const mutTs = mut.updatedAt || now;
        const incomingMs = parseIsoTimestamp(mutTs);
        const staffId = mut.staffMember?.id || defaultAuthor?.id || 'staff_system';
        const staffName = mut.staffMember?.name || defaultAuthor?.name || 'Coaching Staff';
        const staffRole = mut.staffMember?.role || defaultAuthor?.role || 'Coach';

        if (mut.staffMember?.id) {
          await tx
            .update(staffMembers)
            .set({ lastActiveAt: now, isOnline: true })
            .where(and(eq(staffMembers.id, mut.staffMember.id), eq(staffMembers.squadId, squadId)));
        }

        if (mut.entity === 'player') {
          if (mut.op === 'delete') {
            const cur = await tx
              .select({ updatedAt: players.updatedAt, version: players.version })
              .from(players)
              .where(and(eq(players.squadId, squadId), eq(players.id, mut.entityId)))
              .limit(1);
            if (cur[0] && parseIsoTimestamp(cur[0].updatedAt) <= incomingMs) {
              await tx
                .update(players)
                .set({
                  deletedAt: mutTs,
                  updatedAt: mutTs,
                  version: Number(cur[0].version || 1) + 1,
                })
                .where(and(eq(players.squadId, squadId), eq(players.id, mut.entityId)));
            }
          } else if (mut.payload) {
            await upsertPlayerRowInternal(tx, squadId, mut.payload as Player, mutTs);
          }
        } else if (mut.entity === 'activity') {
          if (mut.op === 'delete') {
            const cur = await tx
              .select({ updatedAt: activities.updatedAt, version: activities.version })
              .from(activities)
              .where(and(eq(activities.squadId, squadId), eq(activities.id, mut.entityId)))
              .limit(1);
            if (cur[0] && parseIsoTimestamp(cur[0].updatedAt) <= incomingMs) {
              await tx
                .update(activities)
                .set({
                  deletedAt: mutTs,
                  updatedAt: mutTs,
                  version: Number(cur[0].version || 1) + 1,
                })
                .where(and(eq(activities.squadId, squadId), eq(activities.id, mut.entityId)));
            }
          } else if (mut.payload) {
            await upsertActivityRowInternal(tx, squadId, mut.payload as Activity, mutTs);
          }
        } else if (mut.entity === 'session') {
          if (mut.op === 'delete') {
            const cur = await tx
              .select({ updatedAt: sessions.updatedAt, baseVersion: sessions.baseVersion })
              .from(sessions)
              .where(and(eq(sessions.squadId, squadId), eq(sessions.id, mut.entityId)))
              .limit(1);
            if (cur[0] && parseIsoTimestamp(cur[0].updatedAt) <= incomingMs) {
              await tx
                .update(sessions)
                .set({
                  deletedAt: mutTs,
                  updatedAt: mutTs,
                  baseVersion: Number(cur[0].baseVersion || 1) + 1,
                })
                .where(and(eq(sessions.squadId, squadId), eq(sessions.id, mut.entityId)));
            }
          } else if (mut.payload) {
            await upsertSessionRowInternal(tx, squadId, mut.payload as Session, mutTs, staffId);
          }
        } else if (mut.entity === 'session_attendance' && mut.payload) {
          const { sessionId, playerId, status } = mut.payload as {
            sessionId: string;
            playerId: string;
            status: AttendanceStatus;
          };
          if (sessionId && playerId && status) {
            await upsertAttendanceRowInternal(
              tx,
              squadId,
              sessionId,
              playerId,
              status,
              mutTs,
              staffId
            );
          }
        } else if (mut.entity === 'activity_result') {
          if (mut.op === 'delete') {
            const cur = await tx
              .select({ updatedAt: activityResults.updatedAt })
              .from(activityResults)
              .where(and(eq(activityResults.squadId, squadId), eq(activityResults.id, mut.entityId)))
              .limit(1);
            if (cur[0] && parseIsoTimestamp(cur[0].updatedAt) <= incomingMs) {
              await tx
                .update(activityResults)
                .set({ deletedAt: mutTs, updatedAt: mutTs })
                .where(
                  and(eq(activityResults.squadId, squadId), eq(activityResults.id, mut.entityId))
                );
            }
          } else if (mut.payload) {
            await upsertActivityResultRowInternal(
              tx,
              squadId,
              mut.payload as ActivityResult,
              mutTs
            );
          }
        }

        const inserted = await tx
          .insert(syncChangelog)
          .values({
            squadId,
            clientMutationId: mut.clientMutationId,
            entity: mut.entity,
            op: mut.op,
            entityId: mut.entityId,
            payloadJson: mut.payload !== undefined ? JSON.stringify(mut.payload) : null,
            staffId,
            staffName,
            staffRole,
            actionDescription: mut.actionDescription || `${mut.op} ${mut.entity}`,
            createdAt: now,
          })
          .returning({ seq: syncChangelog.seq });

        const seq = Number(inserted[0].seq);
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

        await tx
          .update(squads)
          .set({
            lastSeq: sql`GREATEST(${squads.lastSeq}, ${seq})`,
            version: sql`${squads.version} + 1`,
            updatedAt: now,
          })
          .where(eq(squads.id, squadId));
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
        await insertActivityFeedRowInternal(tx, squadId, feedItem);
        newActivityFeedItems.push(feedItem);
      }
    });

    const refreshedRows = await db
      .select({
        version: squads.version,
        lastSeq: squads.lastSeq,
        updatedAt: squads.updatedAt,
      })
      .from(squads)
      .where(eq(squads.id, squadId))
      .limit(1);
    const refreshed = refreshedRows[0];

    return {
      success: true,
      currentSeq: Number(refreshed?.lastSeq || 0),
      version: Number(refreshed?.version || 1),
      updatedAt: refreshed?.updatedAt || now,
      appliedEntries,
      deduplicatedIds,
      newActivityFeedItems,
    };
  } catch (error) {
    wrapDbError('applyMutations', error);
  }
}

export async function getChangesSince(
  squadId: string,
  sinceSeq: number = 0
): Promise<{
  squadId: string;
  currentSeq: number;
  version: number;
  entries: SyncChangelogEntry[];
  tombstones: TombstoneRecord[];
} | null> {
  try {
    const squadRows = await db
      .select({ id: squads.id, lastSeq: squads.lastSeq, version: squads.version })
      .from(squads)
      .where(eq(squads.id, squadId))
      .limit(1);
    const squadRow = squadRows[0];
    if (!squadRow) return null;

    const [rows, delPlayers, delSessions, delActivities] = await Promise.all([
      db
        .select()
        .from(syncChangelog)
        .where(and(eq(syncChangelog.squadId, squadId), gt(syncChangelog.seq, sinceSeq)))
        .orderBy(asc(syncChangelog.seq))
        .limit(1000),
      db
        .select({ id: players.id, deletedAt: players.deletedAt })
        .from(players)
        .where(and(eq(players.squadId, squadId), isNotNull(players.deletedAt))),
      db
        .select({ id: sessions.id, deletedAt: sessions.deletedAt })
        .from(sessions)
        .where(and(eq(sessions.squadId, squadId), isNotNull(sessions.deletedAt))),
      db
        .select({ id: activities.id, deletedAt: activities.deletedAt })
        .from(activities)
        .where(and(eq(activities.squadId, squadId), isNotNull(activities.deletedAt))),
    ]);

    const entries: SyncChangelogEntry[] = rows.map((r) => ({
      seq: Number(r.seq),
      squadId: r.squadId,
      clientMutationId: r.clientMutationId,
      entity: r.entity as SyncEntityType,
      op: r.op as 'upsert' | 'delete',
      entityId: r.entityId,
      payload: r.payloadJson ? JSON.parse(r.payloadJson) : undefined,
      staffId: r.staffId ?? undefined,
      staffName: r.staffName ?? undefined,
      staffRole: r.staffRole ?? undefined,
      actionDescription: r.actionDescription ?? undefined,
      createdAt: r.createdAt,
    }));

    const tombstones: TombstoneRecord[] = [
      ...delPlayers.map((r) => ({
        entity: 'player' as const,
        entityId: r.id,
        deletedAt: r.deletedAt!,
      })),
      ...delSessions.map((r) => ({
        entity: 'session' as const,
        entityId: r.id,
        deletedAt: r.deletedAt!,
      })),
      ...delActivities.map((r) => ({
        entity: 'activity' as const,
        entityId: r.id,
        deletedAt: r.deletedAt!,
      })),
    ];

    return {
      squadId,
      currentSeq: Number(squadRow.lastSeq || 0),
      version: Number(squadRow.version || 1),
      entries,
      tombstones,
    };
  } catch (error) {
    wrapDbError('getChangesSince', error);
  }
}

export async function addChatMessage(
  squadId: string,
  msg: Partial<StaffChatMessage>
): Promise<StaffChatMessage | null> {
  try {
    const exists = await db
      .select({ id: squads.id })
      .from(squads)
      .where(eq(squads.id, squadId))
      .limit(1);
    if (!exists[0]) return null;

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

    await db.transaction(async (tx) => {
      await insertChatRowInternal(tx, squadId, fullMsg);
      await tx
        .update(squads)
        .set({ updatedAt: new Date().toISOString() })
        .where(eq(squads.id, squadId));
    });

    return fullMsg;
  } catch (error) {
    wrapDbError('addChatMessage', error);
  }
}

export async function upsertStaffMember(
  squadId: string,
  member: Partial<StaffMember> & { name: string }
): Promise<StaffMember[] | null> {
  try {
    const exists = await db
      .select({ id: squads.id })
      .from(squads)
      .where(eq(squads.id, squadId))
      .limit(1);
    if (!exists[0]) return null;

    const now = new Date().toISOString();
    const st: StaffMember = {
      id: member.id || `staff_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
      name: member.name.trim(),
      role: (member.role || 'Assistant Coach') as StaffRole,
      email: member.email || '',
      isOwner: Boolean(member.isOwner),
      avatarInitials: member.avatarInitials || makeInitials(member.name),
      joinedAt: member.joinedAt || now,
      lastActiveAt: now,
      isOnline: member.isOnline !== undefined ? member.isOnline : true,
      coachId: member.coachId,
      instanceId: member.instanceId,
    };

    await db.transaction(async (tx) => {
      await upsertStaffRowInternal(tx, squadId, st, now);
      await tx
        .update(squads)
        .set({ version: sql`${squads.version} + 1`, updatedAt: now })
        .where(eq(squads.id, squadId));
    });

    const snap = await getSquadSnapshotWithExec(db, squadId);
    return snap ? snap.profile.staff : null;
  } catch (error) {
    wrapDbError('upsertStaffMember', error);
  }
}

export async function getStaffMember(
  squadId: string,
  staffId: string
): Promise<{ id: string; name: string; role: string; isOwner: boolean } | null> {
  try {
    const rows = await db
      .select({
        id: staffMembers.id,
        name: staffMembers.name,
        role: staffMembers.role,
        isOwner: staffMembers.isOwner,
      })
      .from(staffMembers)
      .where(and(eq(staffMembers.squadId, squadId), eq(staffMembers.id, staffId)))
      .limit(1);
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      name: row.name,
      role: row.role,
      isOwner: Boolean(row.isOwner),
    };
  } catch (error) {
    wrapDbError('getStaffMember', error);
  }
}

export async function removeStaffMember(
  squadId: string,
  staffId: string,
  actor?: Partial<StaffMember>
): Promise<StaffMember[] | null> {
  try {
    const rows = await db
      .select({
        id: staffMembers.id,
        name: staffMembers.name,
        role: staffMembers.role,
        isOwner: staffMembers.isOwner,
      })
      .from(staffMembers)
      .where(and(eq(staffMembers.squadId, squadId), eq(staffMembers.id, staffId)))
      .limit(1);
    const target = rows[0];
    if (!target || target.isOwner) return null;

    const now = new Date().toISOString();
    await db.transaction(async (tx) => {
      await tx
        .delete(staffMembers)
        .where(and(eq(staffMembers.squadId, squadId), eq(staffMembers.id, staffId)));
      await tx
        .update(squads)
        .set({ version: sql`${squads.version} + 1`, updatedAt: now })
        .where(eq(squads.id, squadId));
      await insertActivityFeedRowInternal(tx, squadId, {
        id: `act_staff_rm_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        staffId: actor?.id || 'staff_system',
        staffName: actor?.name || 'Coaching Staff',
        staffRole: (actor?.role as string) || 'Coach',
        action: `Removed ${target.name} (${target.role}) from coaching staff`,
        entityType: 'staff',
        timestamp: now,
      });
    });

    const snap = await getSquadSnapshotWithExec(db, squadId);
    return snap ? snap.profile.staff : null;
  } catch (error) {
    wrapDbError('removeStaffMember', error);
  }
}

export async function listCoachAccounts(): Promise<
  Array<{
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
  }>
> {
  try {
    const coachRows = await db.select().from(coaches).orderBy(desc(coaches.updatedAt));
    const list = [];

    for (const c of coachRows) {
      let profile: any = {};
      try {
        profile = JSON.parse(c.profileJson);
      } catch {}

      const snap = await getSquadSnapshotWithExec(db, c.squadId);
      list.push({
        coachId: c.coachId,
        squadId: c.squadId,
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
        updatedAt: c.updatedAt,
        createdAt: c.createdAt,
      });
    }

    return list;
  } catch (error) {
    wrapDbError('listCoachAccounts', error);
  }
}

export async function getCoachAccount(coachId: string, onlineStaffIds?: Set<string>) {
  try {
    const rows = await db
      .select()
      .from(coaches)
      .where(eq(coaches.coachId, coachId))
      .limit(1);
    const row = rows[0];
    if (!row) return null;

    const snap = await getSquadSnapshotWithExec(db, row.squadId, onlineStaffIds);
    if (!snap) return null;

    const profile: CoachProfile = JSON.parse(row.profileJson);
    profile.shareCode = snap.profile.shareCode;
    profile.squadId = snap.profile.id;

    return {
      coachId: row.coachId,
      squadId: row.squadId,
      profile,
      players: snap.players,
      staff: snap.profile.staff,
      sessions: snap.sessions,
      activities: snap.activities,
      tombstones: snap.tombstones,
      currentSeq: snap.currentSeq,
      version: snap.profile.version,
      createdAt: row.createdAt,
      updatedAt: snap.profile.updatedAt,
    };
  } catch (error) {
    wrapDbError('getCoachAccount', error);
  }
}

export async function saveCoachAccount(params: {
  coachId: string;
  shareCode?: string;
  profile: CoachProfile;
  players?: Player[];
  staff?: StaffMember[];
  sessions?: Session[];
  activities?: Activity[];
  allowEmptyOverwrite?: boolean;
}): Promise<{
  coachId: string;
  squadId: string;
  version: number;
  currentSeq: number;
  updatedAt: string;
}> {
  try {
    const now = new Date().toISOString();
    const normCode = normalizeShareCode(params.shareCode || params.profile.shareCode);

    let targetSquadId: string | null = null;
    const existingCoachRows = await db
      .select({ squadId: coaches.squadId, createdAt: coaches.createdAt })
      .from(coaches)
      .where(eq(coaches.coachId, params.coachId))
      .limit(1);
    const existingCoach = existingCoachRows[0];

    if (existingCoach?.squadId) {
      targetSquadId = existingCoach.squadId;
    } else if (normCode) {
      targetSquadId = await findSquadId(normCode);
    }

    if (!targetSquadId) {
      const created = await createSquad({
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

    const ensuredSquadId = targetSquadId;
    await db.transaction(async (tx) => {
      const squadRows = await tx
        .select()
        .from(squads)
        .where(eq(squads.id, ensuredSquadId))
        .limit(1);
      const squadRow = squadRows[0];
      const effectiveCode = squadRow?.shareCode || normCode || 'TL-8492';

      const enrichedProfile: CoachProfile = {
        ...params.profile,
        id: params.coachId,
        shareCode: effectiveCode,
        squadId: ensuredSquadId,
        updatedAt: now,
        createdAt: existingCoach?.createdAt || params.profile.createdAt || now,
      };

      const profileStr = JSON.stringify(enrichedProfile);
      await tx
        .insert(coaches)
        .values({
          coachId: params.coachId,
          squadId: ensuredSquadId,
          profileJson: profileStr,
          createdAt: existingCoach?.createdAt || now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: coaches.coachId,
          set: {
            squadId: ensuredSquadId,
            profileJson: profileStr,
            updatedAt: now,
          },
        });

      if (Array.isArray(params.staff)) {
        for (const st of params.staff) {
          await upsertStaffRowInternal(tx, ensuredSquadId, st, now);
        }
      }

      if (Array.isArray(params.players) && (params.players.length > 0 || params.allowEmptyOverwrite)) {
        for (const pl of params.players) {
          await upsertPlayerRowInternal(tx, ensuredSquadId, pl, now);
        }
      }

      if (
        Array.isArray(params.activities) &&
        (params.activities.length > 0 || params.allowEmptyOverwrite)
      ) {
        for (const act of params.activities) {
          await upsertActivityRowInternal(tx, ensuredSquadId, act, now);
        }
      }

      if (
        Array.isArray(params.sessions) &&
        (params.sessions.length > 0 || params.allowEmptyOverwrite)
      ) {
        for (const sess of params.sessions) {
          await upsertSessionRowInternal(tx, ensuredSquadId, sess, now);
        }
      }

      await tx
        .update(squads)
        .set({ version: sql`${squads.version} + 1`, updatedAt: now })
        .where(eq(squads.id, ensuredSquadId));
    });

    const snap = (await getSquadSnapshotWithExec(db, ensuredSquadId))!;
    return {
      coachId: params.coachId,
      squadId: ensuredSquadId,
      version: snap.profile.version,
      currentSeq: snap.currentSeq,
      updatedAt: snap.profile.updatedAt,
    };
  } catch (error) {
    wrapDbError('saveCoachAccount', error);
  }
}

export async function deleteCoachAccount(coachId: string): Promise<boolean> {
  try {
    const existingRows = await db
      .select({ coachId: coaches.coachId, squadId: coaches.squadId })
      .from(coaches)
      .where(eq(coaches.coachId, coachId))
      .limit(1);
    const existing = existingRows[0];
    if (!existing) return false;

    await db.transaction(async (tx) => {
      await tx.delete(coaches).where(eq(coaches.coachId, coachId));
      const remaining = await tx
        .select({ coachId: coaches.coachId })
        .from(coaches)
        .where(eq(coaches.squadId, existing.squadId));
      if (remaining.length === 0 && existing.squadId === `profile_${coachId}`) {
        await tx.delete(squads).where(eq(squads.id, existing.squadId));
      }
    });
    return true;
  } catch (error) {
    wrapDbError('deleteCoachAccount', error);
  }
}

export async function deleteSquad(codeOrId: string): Promise<string | null> {
  try {
    const squadId = await findSquadId(codeOrId);
    if (!squadId) return null;
    await db.delete(squads).where(eq(squads.id, squadId));
    return squadId;
  } catch (error) {
    wrapDbError('deleteSquad', error);
  }
}
