/**
 * Touchline Coach - Pure Merge, Delta-Diff & Pull-Before-Push Reconciliation Engine
 * Shared by both the Cloud backend and React offline-first client.
 */

import {
  Activity,
  ActivityResult,
  AttendanceStatus,
  DeltaMutation,
  Player,
  Session,
  SyncQueueItem,
  TombstoneRecord,
} from '../types/coach';

export function parseIsoTimestamp(iso?: string | null): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export function createClientMutationId(prefix: string = 'mut'): string {
  const rand = Math.random().toString(36).substring(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

/**
 * Merges two Player records cleanly using LWW (updatedAt / version).
 */
export function mergePlayerRecords(local: Player, remote: Player): Player {
  const localTs = parseIsoTimestamp(local.updatedAt || local.createdAt);
  const remoteTs = parseIsoTimestamp(remote.updatedAt || remote.createdAt);
  const localVer = local.version || 0;
  const remoteVer = remote.version || 0;

  const remoteWins = remoteTs > localTs || (remoteTs === localTs && remoteVer >= localVer);
  const winner = remoteWins ? remote : local;
  const loser = remoteWins ? local : remote;

  return {
    ...loser,
    ...winner,
    medicalNote: winner.medicalNote !== undefined ? winner.medicalNote : loser.medicalNote,
    updatedAt: winner.updatedAt || loser.updatedAt || new Date().toISOString(),
    version: Math.max(localVer, remoteVer, 1),
  };
}

/**
 * Merges two Activity records, preserving benchmark definitions per team/position cleanly.
 */
export function mergeActivityRecords(local: Activity, remote: Activity): Activity {
  const localTs = parseIsoTimestamp(local.updatedAt);
  const remoteTs = parseIsoTimestamp(remote.updatedAt);
  const localVer = local.version || 0;
  const remoteVer = remote.version || 0;
  const remoteWins = remoteTs > localTs || (remoteTs === localTs && remoteVer >= localVer);

  const winner = remoteWins ? remote : local;
  const loser = remoteWins ? local : remote;

  const mergedBenchmarks: Record<string, Record<string, number>> = {};
  const allTeams = new Set([
    ...Object.keys(loser.benchmarks || {}),
    ...Object.keys(winner.benchmarks || {}),
  ]);

  for (const team of allTeams) {
    mergedBenchmarks[team] = {
      ...(loser.benchmarks?.[team] || {}),
      ...(winner.benchmarks?.[team] || {}),
    };
  }

  return {
    ...loser,
    ...winner,
    benchmarks: mergedBenchmarks,
    updatedAt: winner.updatedAt || loser.updatedAt || new Date().toISOString(),
    version: Math.max(localVer, remoteVer, 1),
  };
}

/**
 * Merges two ActivityResult records cleanly by updatedAt / timestamp.
 */
export function mergeActivityResultRecords(
  local: ActivityResult,
  remote: ActivityResult
): ActivityResult {
  const localTs = parseIsoTimestamp(local.updatedAt || local.timestamp);
  const remoteTs = parseIsoTimestamp(remote.updatedAt || remote.timestamp);
  const remoteWins = remoteTs >= localTs;
  const winner = remoteWins ? remote : local;
  const loser = remoteWins ? local : remote;

  return {
    ...loser,
    ...winner,
    updatedAt: winner.updatedAt || winner.timestamp || loser.updatedAt || loser.timestamp,
  };
}

/**
 * Deep-merges two Session records so concurrent coaches editing different
 * players' attendance or recording results for different drills/players
 * NEVER overwrite each other's work.
 */
export function mergeSessionRecords(local: Session, remote: Session): Session {
  const localTs = parseIsoTimestamp(local.updatedAt);
  const remoteTs = parseIsoTimestamp(remote.updatedAt);
  const remoteWinsHeader =
    remoteTs > localTs || (remoteTs === localTs && (remote.baseVersion || 0) >= (local.baseVersion || 0));

  const primary = remoteWinsHeader ? remote : local;
  const secondary = remoteWinsHeader ? local : remote;

  // 1. Merge per-player attendance using attendanceUpdatedAt timestamps
  const mergedAttendance: Record<string, AttendanceStatus> = {};
  const mergedAttendanceTs: Record<string, string> = {};

  const allPlayerIds = new Set([
    ...Object.keys(local.attendance || {}),
    ...Object.keys(remote.attendance || {}),
  ]);

  for (const playerId of allPlayerIds) {
    const localStatus = local.attendance?.[playerId];
    const remoteStatus = remote.attendance?.[playerId];

    if (localStatus !== undefined && remoteStatus === undefined) {
      mergedAttendance[playerId] = localStatus;
      if (local.attendanceUpdatedAt?.[playerId] || local.updatedAt) {
        mergedAttendanceTs[playerId] = local.attendanceUpdatedAt?.[playerId] || local.updatedAt;
      }
      continue;
    }

    if (remoteStatus !== undefined && localStatus === undefined) {
      mergedAttendance[playerId] = remoteStatus;
      if (remote.attendanceUpdatedAt?.[playerId] || remote.updatedAt) {
        mergedAttendanceTs[playerId] = remote.attendanceUpdatedAt?.[playerId] || remote.updatedAt;
      }
      continue;
    }

    if (localStatus !== undefined && remoteStatus !== undefined) {
      const lAttTs = parseIsoTimestamp(local.attendanceUpdatedAt?.[playerId] || local.updatedAt);
      const rAttTs = parseIsoTimestamp(remote.attendanceUpdatedAt?.[playerId] || remote.updatedAt);
      if (rAttTs >= lAttTs) {
        mergedAttendance[playerId] = remoteStatus;
        mergedAttendanceTs[playerId] =
          remote.attendanceUpdatedAt?.[playerId] || remote.updatedAt || local.updatedAt;
      } else {
        mergedAttendance[playerId] = localStatus;
        mergedAttendanceTs[playerId] =
          local.attendanceUpdatedAt?.[playerId] || local.updatedAt || remote.updatedAt;
      }
    }
  }

  // 2. Merge results[] by result.id (union + newer wins per ID, skipping deleted tombstones)
  const resultsMap = new Map<string, ActivityResult>();
  for (const r of [...(local.results || []), ...(remote.results || [])]) {
    if (!r || !r.id) continue;
    const existing = resultsMap.get(r.id);
    if (!existing) {
      resultsMap.set(r.id, r);
    } else {
      resultsMap.set(r.id, mergeActivityResultRecords(existing, r));
    }
  }

  const mergedResults = Array.from(resultsMap.values())
    .filter((r) => !r.deletedAt)
    .sort((a, b) => parseIsoTimestamp(a.timestamp) - parseIsoTimestamp(b.timestamp));

  // 3. Merge matchDetails.playerStats per playerId if present
  let mergedMatchDetails = primary.matchDetails || secondary.matchDetails;
  if (local.matchDetails || remote.matchDetails) {
    const winnerMatch = remoteWinsHeader
      ? remote.matchDetails || local.matchDetails!
      : local.matchDetails || remote.matchDetails!;
    mergedMatchDetails = {
      ...winnerMatch,
      playerStats: {
        ...(secondary.matchDetails?.playerStats || {}),
        ...(primary.matchDetails?.playerStats || {}),
      },
    };
  }

  const maxUpdatedAt =
    remoteTs >= localTs ? remote.updatedAt || local.updatedAt : local.updatedAt || remote.updatedAt;

  return {
    ...secondary,
    ...primary,
    attendance: mergedAttendance,
    attendanceUpdatedAt: mergedAttendanceTs,
    matchDetails: mergedMatchDetails,
    results: mergedResults,
    baseVersion: Math.max(local.baseVersion || 1, remote.baseVersion || 1),
    updatedAt: maxUpdatedAt || new Date().toISOString(),
  };
}

/**
 * Merges two entity collections (local + remote) while honoring deletion tombstones.
 */
export function mergeEntityCollection<
  T extends { id: string; updatedAt?: string; createdAt?: string; deletedAt?: string | null }
>(
  localItems: T[],
  remoteItems: T[],
  tombstones: Array<{ entityId: string; deletedAt: string }>,
  mergeFn: (a: T, b: T) => T
): T[] {
  const tombstoneMap = new Map<string, number>();
  for (const t of tombstones) {
    const ms = parseIsoTimestamp(t.deletedAt);
    const prev = tombstoneMap.get(t.entityId) || 0;
    if (ms > prev) tombstoneMap.set(t.entityId, ms);
  }

  const mergedMap = new Map<string, T>();

  const considerItem = (item: T) => {
    if (!item || !item.id) return;
    if (item.deletedAt) {
      const delMs = parseIsoTimestamp(item.deletedAt);
      const prevDel = tombstoneMap.get(item.id) || 0;
      if (delMs > prevDel) tombstoneMap.set(item.id, delMs);
      return;
    }
    const existing = mergedMap.get(item.id);
    if (!existing) {
      mergedMap.set(item.id, item);
    } else {
      mergedMap.set(item.id, mergeFn(existing, item));
    }
  };

  for (const item of localItems) considerItem(item);
  for (const item of remoteItems) considerItem(item);

  const output: T[] = [];
  for (const [id, item] of mergedMap.entries()) {
    const deletedMs = tombstoneMap.get(id);
    if (deletedMs !== undefined) {
      const itemTs = parseIsoTimestamp(item.updatedAt || item.createdAt);
      if (deletedMs >= itemTs) {
        continue; // Deleted more recently than last edit
      }
    }
    output.push(item);
  }

  return output;
}

/**
 * Computes exact minimal delta mutations between two states of an entity collection.
 */
export function computeCollectionDeltas<T extends { id: string; updatedAt?: string }>(
  prevList: T[],
  nextList: T[],
  entity: 'player' | 'session' | 'activity',
  nowIso: string = new Date().toISOString()
): DeltaMutation[] {
  const prevMap = new Map<string, T>();
  for (const item of prevList) {
    prevMap.set(item.id, item);
  }

  const nextMap = new Map<string, T>();
  for (const item of nextList) {
    nextMap.set(item.id, item);
  }

  const mutations: DeltaMutation[] = [];

  for (const [id, nextItem] of nextMap.entries()) {
    const prevItem = prevMap.get(id);
    if (!prevItem) {
      mutations.push({
        clientMutationId: createClientMutationId(`add_${entity}`),
        entity,
        op: 'upsert',
        entityId: id,
        payload: { ...nextItem, updatedAt: nextItem.updatedAt || nowIso },
        updatedAt: nextItem.updatedAt || nowIso,
      });
    } else if (JSON.stringify(prevItem) !== JSON.stringify(nextItem)) {
      const bumpedIso =
        parseIsoTimestamp(nextItem.updatedAt) > parseIsoTimestamp(prevItem.updatedAt)
          ? nextItem.updatedAt!
          : nowIso;
      mutations.push({
        clientMutationId: createClientMutationId(`upd_${entity}`),
        entity,
        op: 'upsert',
        entityId: id,
        payload: { ...nextItem, updatedAt: bumpedIso },
        updatedAt: bumpedIso,
      });
    }
  }

  for (const [id] of prevMap.entries()) {
    if (!nextMap.has(id)) {
      mutations.push({
        clientMutationId: createClientMutationId(`del_${entity}`),
        entity,
        op: 'delete',
        entityId: id,
        payload: { id, deletedAt: nowIso },
        updatedAt: nowIso,
      });
    }
  }

  return mutations;
}

/**
 * Splits Session updates into granular entity deltas (session create/delete/header,
 * per-player `session_attendance`, and per-item `activity_result`) so concurrent
 * coaches modifying the same session never overwrite each other's rows.
 */
export function computeSessionGranularDeltas(
  prevList: Session[],
  nextList: Session[],
  nowIso: string = new Date().toISOString()
): DeltaMutation[] {
  const prevMap = new Map<string, Session>();
  for (const s of prevList) prevMap.set(s.id, s);

  const nextMap = new Map<string, Session>();
  for (const s of nextList) nextMap.set(s.id, s);

  const mutations: DeltaMutation[] = [];

  for (const [id, nextSess] of nextMap.entries()) {
    const prevSess = prevMap.get(id);
    if (!prevSess) {
      mutations.push({
        clientMutationId: createClientMutationId('add_session'),
        entity: 'session',
        op: 'upsert',
        entityId: id,
        payload: { ...nextSess, updatedAt: nextSess.updatedAt || nowIso },
        updatedAt: nextSess.updatedAt || nowIso,
        actionDescription: `Scheduled ${nextSess.title}`,
      });
      continue;
    }

    // 1. Check session header/metadata changes (ignoring attendance & results)
    const headerChanged =
      prevSess.title !== nextSess.title ||
      prevSess.type !== nextSess.type ||
      prevSess.date !== nextSess.date ||
      prevSess.time !== nextSess.time ||
      prevSess.location !== nextSess.location ||
      prevSess.team !== nextSess.team ||
      prevSess.notes !== nextSess.notes ||
      prevSess.attachmentUrl !== nextSess.attachmentUrl ||
      JSON.stringify(prevSess.matchDetails || null) !== JSON.stringify(nextSess.matchDetails || null);

    if (headerChanged) {
      mutations.push({
        clientMutationId: createClientMutationId('upd_session'),
        entity: 'session',
        op: 'upsert',
        entityId: id,
        payload: { ...nextSess, updatedAt: nowIso },
        updatedAt: nowIso,
        actionDescription: `Updated session ${nextSess.title}`,
      });
    }

    // 2. Diff per-player attendance rows
    const prevAtt = prevSess.attendance || {};
    const nextAtt = nextSess.attendance || {};
    for (const [playerId, status] of Object.entries(nextAtt)) {
      if (prevAtt[playerId] !== status) {
        const ts = nextSess.attendanceUpdatedAt?.[playerId] || nowIso;
        mutations.push({
          clientMutationId: createClientMutationId('att'),
          entity: 'session_attendance',
          op: 'upsert',
          entityId: `${id}:${playerId}`,
          payload: { sessionId: id, playerId, status },
          updatedAt: ts,
          actionDescription: `Marked player attendance (${status}) in ${nextSess.title}`,
        });
      }
    }

    // 3. Diff individual activity results
    const prevResMap = new Map((prevSess.results || []).map((r) => [r.id, r]));
    const nextResMap = new Map((nextSess.results || []).map((r) => [r.id, r]));

    for (const [resId, nextRes] of nextResMap.entries()) {
      const prevRes = prevResMap.get(resId);
      if (!prevRes || JSON.stringify(prevRes) !== JSON.stringify(nextRes)) {
        const displayVal =
          nextRes.unit === 'level-shuttle'
            ? (() => {
                let v = Math.round(nextRes.result);
                while (v >= 10000 && v % 100 === 0) v = Math.round(v / 100);
                return `${Math.floor(v / 100)}-${Math.round(v % 100)}`;
              })()
            : `${nextRes.result}`;
        mutations.push({
          clientMutationId: createClientMutationId('res'),
          entity: 'activity_result',
          op: 'upsert',
          entityId: resId,
          payload: { ...nextRes, sessionId: id, updatedAt: nextRes.updatedAt || nowIso },
          updatedAt: nextRes.updatedAt || nowIso,
          actionDescription: prevRes
            ? `Updated result in ${nextSess.title}`
            : `Recorded result (${displayVal} ${nextRes.unit}) in ${nextSess.title}`,
        });
      }
    }

    for (const [resId] of prevResMap.entries()) {
      if (!nextResMap.has(resId)) {
        mutations.push({
          clientMutationId: createClientMutationId('del_res'),
          entity: 'activity_result',
          op: 'delete',
          entityId: resId,
          payload: { id: resId, sessionId: id, deletedAt: nowIso },
          updatedAt: nowIso,
          actionDescription: `Removed result in ${nextSess.title}`,
        });
      }
    }
  }

  for (const [id, prevSess] of prevMap.entries()) {
    if (!nextMap.has(id)) {
      mutations.push({
        clientMutationId: createClientMutationId('del_session'),
        entity: 'session',
        op: 'delete',
        entityId: id,
        payload: { id, deletedAt: nowIso },
        updatedAt: nowIso,
        actionDescription: `Deleted session ${prevSess.title}`,
      });
    }
  }

  return mutations;
}

/**
 * Applies a single DeltaMutation cleanly onto current local collections (idempotently).
 */
export function applyDeltaToCollections(
  state: {
    players: Player[];
    sessions: Session[];
    activities: Activity[];
  },
  mutation: Pick<DeltaMutation, 'entity' | 'op' | 'entityId' | 'payload' | 'updatedAt'>
): {
  players: Player[];
  sessions: Session[];
  activities: Activity[];
} {
  const { entity, op, entityId, payload, updatedAt } = mutation;

  if (entity === 'player') {
    if (op === 'delete') {
      return {
        ...state,
        players: state.players.filter((p) => p.id !== entityId),
      };
    }
    const incoming = payload as Player;
    const exists = state.players.some((p) => p.id === incoming.id);
    return {
      ...state,
      players: exists
        ? state.players.map((p) => (p.id === incoming.id ? mergePlayerRecords(p, incoming) : p))
        : [...state.players, incoming],
    };
  }

  if (entity === 'activity') {
    if (op === 'delete') {
      return {
        ...state,
        activities: state.activities.filter((a) => a.id !== entityId),
      };
    }
    const incoming = payload as Activity;
    const exists = state.activities.some((a) => a.id === incoming.id);
    return {
      ...state,
      activities: exists
        ? state.activities.map((a) => (a.id === incoming.id ? mergeActivityRecords(a, incoming) : a))
        : [...state.activities, incoming],
    };
  }

  if (entity === 'session') {
    if (op === 'delete') {
      return {
        ...state,
        sessions: state.sessions.filter((s) => s.id !== entityId),
      };
    }
    const incoming = payload as Session;
    const exists = state.sessions.some((s) => s.id === incoming.id);
    return {
      ...state,
      sessions: exists
        ? state.sessions.map((s) => (s.id === incoming.id ? mergeSessionRecords(s, incoming) : s))
        : [incoming, ...state.sessions],
    };
  }

  if (entity === 'session_attendance' && payload) {
    const { sessionId, playerId, status } = payload as {
      sessionId: string;
      playerId: string;
      status: AttendanceStatus;
    };
    const ts = updatedAt || new Date().toISOString();
    return {
      ...state,
      sessions: state.sessions.map((s) => {
        if (s.id !== sessionId) return s;
        const prevTs = parseIsoTimestamp(s.attendanceUpdatedAt?.[playerId] || s.updatedAt);
        if (parseIsoTimestamp(ts) < prevTs) return s;
        return {
          ...s,
          attendance: { ...(s.attendance || {}), [playerId]: status },
          attendanceUpdatedAt: { ...(s.attendanceUpdatedAt || {}), [playerId]: ts },
          updatedAt:
            parseIsoTimestamp(ts) > parseIsoTimestamp(s.updatedAt) ? ts : s.updatedAt,
        };
      }),
    };
  }

  if (entity === 'activity_result' && payload) {
    const resItem = payload as ActivityResult;
    const targetSessionId = resItem.sessionId;
    return {
      ...state,
      sessions: state.sessions.map((s) => {
        if (s.id !== targetSessionId) return s;
        if (op === 'delete') {
          return {
            ...s,
            results: (s.results || []).filter((r) => r.id !== entityId),
          };
        }
        const existingIdx = (s.results || []).findIndex((r) => r.id === resItem.id);
        const nextResults = [...(s.results || [])];
        if (existingIdx >= 0) {
          nextResults[existingIdx] = mergeActivityResultRecords(nextResults[existingIdx], resItem);
        } else {
          nextResults.push(resItem);
        }
        return {
          ...s,
          results: nextResults,
          updatedAt:
            parseIsoTimestamp(updatedAt) > parseIsoTimestamp(s.updatedAt)
              ? updatedAt
              : s.updatedAt,
        };
      }),
    };
  }

  return state;
}

/**
 * Pull-Before-Push Reconciliation:
 * Starts from authoritative server snapshot (+ tombstones), merges cleanly,
 * replays any unsynced local outbox mutations on top so neither offline work
 * nor teammates' remote updates are ever lost, and computes self-healing
 * recoveryDeltas for any non-tombstoned local data absent from or newer than server.
 */
export function reconcileLocalWithServer(params: {
  local: { players: Player[]; sessions: Session[]; activities: Activity[] };
  server: {
    players: Player[];
    sessions: Session[];
    activities: Activity[];
    tombstones?: TombstoneRecord[];
  };
  pendingOutbox: SyncQueueItem[];
  localMatchesSquad?: boolean;
}): {
  players: Player[];
  sessions: Session[];
  activities: Activity[];
  recoveryDeltas: DeltaMutation[];
} {
  const tombstones = params.server.tombstones || [];

  const playerTombstones = tombstones.filter((t) => t.entity === 'player');
  const sessionTombstones = tombstones.filter((t) => t.entity === 'session');
  const activityTombstones = tombstones.filter((t) => t.entity === 'activity');

  const hasPending = params.pendingOutbox.some((q) => q.status !== 'synced');
  const shouldMergeLocal = params.localMatchesSquad !== false || hasPending;

  const reconciledPlayers = shouldMergeLocal
    ? mergeEntityCollection(params.local.players, params.server.players, playerTombstones, mergePlayerRecords)
    : mergeEntityCollection([], params.server.players, playerTombstones, mergePlayerRecords);

  const reconciledSessions = shouldMergeLocal
    ? mergeEntityCollection(params.local.sessions, params.server.sessions, sessionTombstones, mergeSessionRecords)
    : mergeEntityCollection([], params.server.sessions, sessionTombstones, mergeSessionRecords);

  const reconciledActivities = shouldMergeLocal
    ? mergeEntityCollection(params.local.activities, params.server.activities, activityTombstones, mergeActivityRecords)
    : mergeEntityCollection([], params.server.activities, activityTombstones, mergeActivityRecords);

  // Replay pending offline outbox items cleanly on top of merged state
  let state = {
    players: reconciledPlayers,
    sessions: reconciledSessions,
    activities: reconciledActivities,
  };

  for (const item of params.pendingOutbox) {
    if (item.status === 'synced') continue;
    const op = item.action === 'delete' ? 'delete' : 'upsert';
    const entityId =
      item.entityId || (typeof item.payload === 'object' && item.payload?.id ? String(item.payload.id) : '');
    if (!entityId || Array.isArray(item.payload)) continue;
    state = applyDeltaToCollections(state, {
      entity: item.entity,
      op,
      entityId,
      payload: item.payload,
      updatedAt: item.updatedAt || new Date().toISOString(),
    });
  }

  // Compute self-healing recovery deltas for non-tombstoned local items missing from or newer than server
  const recoveryDeltas: DeltaMutation[] = [];
  if (shouldMergeLocal) {
    const nowIso = new Date().toISOString();
    const pendingKeys = new Set(
      params.pendingOutbox
        .filter((q) => q.status !== 'synced' && q.entityId)
        .map((q) => `${q.entity}:${q.entityId}`)
    );

    const serverPlayerMap = new Map(params.server.players.map((p) => [p.id, p]));
    for (const p of state.players) {
      if (pendingKeys.has(`player:${p.id}`)) continue;
      const srv = serverPlayerMap.get(p.id);
      if (!srv || parseIsoTimestamp(p.updatedAt || p.createdAt) > parseIsoTimestamp(srv.updatedAt || srv.createdAt)) {
        recoveryDeltas.push({
          clientMutationId: createClientMutationId('heal_player'),
          entity: 'player',
          op: 'upsert',
          entityId: p.id,
          payload: { ...p, updatedAt: p.updatedAt || p.createdAt || nowIso },
          updatedAt: p.updatedAt || p.createdAt || nowIso,
          actionDescription: `Synced local player ${p.name}`,
        });
      }
    }

    const serverActivityMap = new Map(params.server.activities.map((a) => [a.id, a]));
    for (const a of state.activities) {
      if (pendingKeys.has(`activity:${a.id}`)) continue;
      const srv = serverActivityMap.get(a.id);
      if (!srv || parseIsoTimestamp(a.updatedAt) > parseIsoTimestamp(srv.updatedAt)) {
        recoveryDeltas.push({
          clientMutationId: createClientMutationId('heal_activity'),
          entity: 'activity',
          op: 'upsert',
          entityId: a.id,
          payload: { ...a, updatedAt: a.updatedAt || nowIso },
          updatedAt: a.updatedAt || nowIso,
          actionDescription: `Synced local activity ${a.name}`,
        });
      }
    }

    const serverSessionMap = new Map(params.server.sessions.map((s) => [s.id, s]));
    for (const s of state.sessions) {
      const srv = serverSessionMap.get(s.id);
      if (!srv) {
        if (!pendingKeys.has(`session:${s.id}`)) {
          recoveryDeltas.push({
            clientMutationId: createClientMutationId('heal_session'),
            entity: 'session',
            op: 'upsert',
            entityId: s.id,
            payload: { ...s, updatedAt: s.updatedAt || nowIso },
            updatedAt: s.updatedAt || nowIso,
            actionDescription: `Synced local session ${s.title}`,
          });
        }
        continue;
      }

      // Check per-player attendance missing/newer on server
      for (const [playerId, status] of Object.entries(s.attendance || {})) {
        const key = `session_attendance:${s.id}:${playerId}`;
        if (pendingKeys.has(key)) continue;
        const srvStatus = srv.attendance?.[playerId];
        const locTs = parseIsoTimestamp(s.attendanceUpdatedAt?.[playerId] || s.updatedAt);
        const srvTs = parseIsoTimestamp(srv.attendanceUpdatedAt?.[playerId] || srv.updatedAt);
        if (srvStatus === undefined || (srvStatus !== status && locTs > srvTs)) {
          const ts = s.attendanceUpdatedAt?.[playerId] || s.updatedAt || nowIso;
          recoveryDeltas.push({
            clientMutationId: createClientMutationId('heal_att'),
            entity: 'session_attendance',
            op: 'upsert',
            entityId: `${s.id}:${playerId}`,
            payload: { sessionId: s.id, playerId, status },
            updatedAt: ts,
            actionDescription: `Synced local attendance in ${s.title}`,
          });
        }
      }

      // Check per-item results missing/newer on server
      const srvResMap = new Map((srv.results || []).map((r) => [r.id, r]));
      for (const res of s.results || []) {
        if (pendingKeys.has(`activity_result:${res.id}`)) continue;
        const srvRes = srvResMap.get(res.id);
        const locTs = parseIsoTimestamp(res.updatedAt || res.timestamp);
        const srvTs = srvRes ? parseIsoTimestamp(srvRes.updatedAt || srvRes.timestamp) : 0;
        if (!srvRes || locTs > srvTs) {
          const ts = res.updatedAt || res.timestamp || nowIso;
          recoveryDeltas.push({
            clientMutationId: createClientMutationId('heal_res'),
            entity: 'activity_result',
            op: 'upsert',
            entityId: res.id,
            payload: { ...res, sessionId: s.id, updatedAt: ts },
            updatedAt: ts,
            actionDescription: `Synced local result in ${s.title}`,
          });
        }
      }
    }
  }

  return {
    ...state,
    recoveryDeltas,
  };
}

