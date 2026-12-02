import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeSessionRecords,
  mergeEntityCollection,
  computeCollectionDeltas,
  computeSessionGranularDeltas,
  applyDeltaToCollections,
  reconcileLocalWithServer,
  mergePlayerRecords,
  mergeActivityRecords,
} from './syncEngine';
import { Activity, Player, Session, SyncQueueItem } from '../types/coach';

function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    id: 'sess_1',
    title: 'Morning Speed & Conditioning',
    type: 'training',
    date: '2026-11-18',
    time: '08:00',
    location: 'Pitch 1',
    team: 'CDBS',
    attendance: {},
    attendanceUpdatedAt: {},
    results: [],
    baseVersion: 1,
    updatedAt: '2026-11-18T08:00:00.000Z',
    ...overrides,
  };
}

test('mergeSessionRecords - merges concurrent attendance and distinct drill results from two coaches on the same session without overwriting either coach', () => {
  const coachASession = makeSession({
    attendance: { ply_2: 'Available' },
    attendanceUpdatedAt: { ply_2: '2026-11-18T08:05:00.000Z' },
    results: [
      {
        id: 'res_curve_p2',
        sessionId: 'sess_1',
        activityId: 'act_curve_20m',
        playerId: 'ply_2',
        result: 5.76,
        unit: 'seconds',
        timestamp: '2026-11-18T08:10:00.000Z',
        recordedByCoach: 'Joseph Macatangay',
      },
    ],
    baseVersion: 2,
    updatedAt: '2026-11-18T08:10:00.000Z',
  });

  const coachBSession = makeSession({
    attendance: { ply_4: 'Absent', ply_7: 'Available' },
    attendanceUpdatedAt: {
      ply_4: '2026-11-18T08:06:00.000Z',
      ply_7: '2026-11-18T08:06:30.000Z',
    },
    results: [
      {
        id: 'res_beep_p7',
        sessionId: 'sess_1',
        activityId: 'act_beep_test',
        playerId: 'ply_7',
        result: 903,
        unit: 'level-shuttle',
        timestamp: '2026-11-18T08:12:00.000Z',
        recordedByCoach: 'Raj Regaspi',
      },
    ],
    baseVersion: 2,
    updatedAt: '2026-11-18T08:12:00.000Z',
  });

  const merged = mergeSessionRecords(coachASession, coachBSession);

  assert.equal(merged.attendance.ply_2, 'Available');
  assert.equal(merged.attendance.ply_4, 'Absent');
  assert.equal(merged.attendance.ply_7, 'Available');
  assert.equal(merged.results.length, 2);
  assert.ok(merged.results.some((r) => r.id === 'res_curve_p2' && r.result === 5.76));
  assert.ok(merged.results.some((r) => r.id === 'res_beep_p7' && r.result === 903));
});

test('mergeSessionRecords - resolves same-player attendance conflict by newer attendanceUpdatedAt timestamp', () => {
  const earlierCoach = makeSession({
    attendance: { ply_2: 'Absent' },
    attendanceUpdatedAt: { ply_2: '2026-11-18T08:05:00.000Z' },
    updatedAt: '2026-11-18T08:20:00.000Z', // Later general edit on something else
  });

  const newerAttendanceCoach = makeSession({
    attendance: { ply_2: 'Available' },
    attendanceUpdatedAt: { ply_2: '2026-11-18T08:09:00.000Z' },
    updatedAt: '2026-11-18T08:09:00.000Z',
  });

  const merged = mergeSessionRecords(earlierCoach, newerAttendanceCoach);
  assert.equal(merged.attendance.ply_2, 'Available');
});

test('mergeEntityCollection - deletion tombstone prevents stale offline cache from resurrecting deleted session', () => {
  const staleOfflineSession = makeSession({
    id: 'sess_deleted',
    updatedAt: '2026-11-18T07:00:00.000Z',
  });
  const activeSession = makeSession({
    id: 'sess_active',
    updatedAt: '2026-11-18T09:00:00.000Z',
  });

  const merged = mergeEntityCollection(
    [staleOfflineSession],
    [activeSession],
    [{ entityId: 'sess_deleted', deletedAt: '2026-11-18T08:30:00.000Z' }],
    mergeSessionRecords
  );

  assert.equal(merged.length, 1);
  assert.equal(merged[0].id, 'sess_active');
});

test('computeCollectionDeltas - emits exact upsert and delete deltas without touching unmodified items', () => {
  const prev: Player[] = [
    {
      id: 'p1',
      name: 'Player One',
      shirtNumber: 1,
      team: 'CDBS',
      position: 'GK',
      isInjured: false,
      isArchived: false,
      createdAt: '2026-10-01',
      updatedAt: '2026-10-01T00:00:00.000Z',
    },
    {
      id: 'p2',
      name: 'Player Two',
      shirtNumber: 2,
      team: 'CDBS',
      position: 'CB',
      isInjured: false,
      isArchived: false,
      createdAt: '2026-10-01',
      updatedAt: '2026-10-01T00:00:00.000Z',
    },
  ];

  const next: Player[] = [
    prev[0],
    {
      id: 'p3',
      name: 'Player Three',
      shirtNumber: 3,
      team: 'CDBS',
      position: 'CM',
      isInjured: false,
      isArchived: false,
      createdAt: '2026-11-18',
      updatedAt: '2026-11-18T10:00:00.000Z',
    },
  ];

  const deltas = computeCollectionDeltas(prev, next, 'player', '2026-11-18T10:00:00.000Z');
  assert.equal(deltas.length, 2);

  const upsert = deltas.find((d) => d.op === 'upsert' && d.entityId === 'p3');
  const del = deltas.find((d) => d.op === 'delete' && d.entityId === 'p2');
  assert.ok(upsert);
  assert.ok(del);
});

test('reconcileLocalWithServer - applies server tombstones, keeps remote teammate work, and replays pending offline outbox cleanly', () => {
  const offlineQueuedResult = {
    id: 'res_offline_1',
    sessionId: 'sess_shared',
    activityId: 'act_1',
    playerId: 'ply_5',
    result: 5.91,
    unit: 'seconds' as const,
    timestamp: '2026-11-18T09:15:00.000Z',
    recordedByCoach: 'Raj Regaspi',
  };

  const serverSession = makeSession({
    id: 'sess_shared',
    attendance: { ply_2: 'Available' },
    attendanceUpdatedAt: { ply_2: '2026-11-18T09:10:00.000Z' },
    results: [
      {
        id: 'res_remote_coach',
        sessionId: 'sess_shared',
        activityId: 'act_1',
        playerId: 'ply_2',
        result: 5.76,
        unit: 'seconds',
        timestamp: '2026-11-18T09:11:00.000Z',
        recordedByCoach: 'Joseph Macatangay',
      },
    ],
    updatedAt: '2026-11-18T09:11:00.000Z',
  });

  const pendingOutbox: SyncQueueItem[] = [
    {
      id: 'q1',
      clientMutationId: 'mut_offline_res',
      entity: 'activity_result',
      action: 'create',
      entityId: 'res_offline_1',
      payload: offlineQueuedResult,
      updatedAt: '2026-11-18T09:15:00.000Z',
      attempts: 0,
      nextRetryTimestamp: 0,
      status: 'pending',
    },
  ];

  const reconciled = reconcileLocalWithServer({
    local: {
      players: [],
      sessions: [
        makeSession({ id: 'sess_deleted_remotely', updatedAt: '2026-11-18T07:00:00.000Z' }),
      ],
      activities: [],
    },
    server: {
      players: [],
      sessions: [serverSession],
      activities: [],
      tombstones: [
        { entity: 'session', entityId: 'sess_deleted_remotely', deletedAt: '2026-11-18T08:00:00.000Z' },
      ],
    },
    pendingOutbox,
  });

  assert.equal(reconciled.sessions.length, 1);
  assert.equal(reconciled.sessions[0].id, 'sess_shared');
  assert.equal(reconciled.sessions[0].attendance.ply_2, 'Available');
  assert.equal(reconciled.sessions[0].results.length, 2);
  assert.ok(reconciled.sessions[0].results.some((r) => r.id === 'res_remote_coach'));
  assert.ok(reconciled.sessions[0].results.some((r) => r.id === 'res_offline_1'));
});

test('mergeActivityRecords & applyDeltaToCollections - preserves benchmarks from multiple teams and applies granular attendance deltas', () => {
  const actLocal: Activity = {
    id: 'act_1',
    name: 'Curve 20m',
    category: 'Speed & Agility',
    unit: 'seconds',
    winningRule: 'lower_is_better',
    description: '20m curve',
    benchmarks: { CDBS: { CM: 5.9 } },
    updatedAt: '2026-11-18T08:00:00.000Z',
    version: 1,
  };
  const actRemote: Activity = {
    ...actLocal,
    benchmarks: { 'CDBS U19': { ST: 5.75 } },
    updatedAt: '2026-11-18T08:05:00.000Z',
    version: 2,
  };

  const mergedAct = mergeActivityRecords(actLocal, actRemote);
  assert.equal(mergedAct.benchmarks.CDBS.CM, 5.9);
  assert.equal(mergedAct.benchmarks['CDBS U19'].ST, 5.75);

  const applied = applyDeltaToCollections(
    {
      players: [],
      sessions: [makeSession()],
      activities: [mergedAct],
    },
    {
      entity: 'session_attendance',
      op: 'upsert',
      entityId: 'sess_1:ply_10',
      payload: { sessionId: 'sess_1', playerId: 'ply_10', status: 'Injured' },
      updatedAt: '2026-11-18T09:00:00.000Z',
    }
  );
  assert.equal(applied.sessions[0].attendance.ply_10, 'Injured');
});

test('mergePlayerRecords - resolves player updates by timestamp and version cleanly', () => {
  const older: Player = {
    id: 'p1',
    name: 'Liam',
    shirtNumber: 7,
    team: 'CDBS',
    position: 'CM',
    isInjured: false,
    isArchived: false,
    createdAt: '2026-10-01',
    updatedAt: '2026-11-18T08:00:00.000Z',
    version: 1,
  };
  const newer: Player = {
    ...older,
    isInjured: true,
    medicalNote: 'Hamstring tightness',
    updatedAt: '2026-11-18T09:00:00.000Z',
    version: 2,
  };

  const merged = mergePlayerRecords(older, newer);
  assert.equal(merged.isInjured, true);
  assert.equal(merged.medicalNote, 'Hamstring tightness');
});

test('computeSessionGranularDeltas - emits surgical header, attendance, result, and deletion deltas without clobbering sibling fields', () => {
  const baseSession = makeSession({
    id: 'sess_granular',
    title: 'Speed Gates',
    attendance: { ply_1: 'Available' },
    attendanceUpdatedAt: { ply_1: '2026-11-18T08:00:00.000Z' },
    results: [
      {
        id: 'res_keep',
        sessionId: 'sess_granular',
        activityId: 'act_1',
        playerId: 'ply_1',
        result: 5.8,
        unit: 'seconds',
        timestamp: '2026-11-18T08:05:00.000Z',
        recordedByCoach: 'Joseph Macatangay',
      },
      {
        id: 'res_remove',
        sessionId: 'sess_granular',
        activityId: 'act_1',
        playerId: 'ply_2',
        result: 6.1,
        unit: 'seconds',
        timestamp: '2026-11-18T08:06:00.000Z',
        recordedByCoach: 'Joseph Macatangay',
      },
    ],
  });

  const editedSession = makeSession({
    ...baseSession,
    location: 'Main Turf',
    attendance: { ply_1: 'Available', ply_3: 'Absent' },
    attendanceUpdatedAt: {
      ply_1: '2026-11-18T08:00:00.000Z',
      ply_3: '2026-11-18T09:05:00.000Z',
    },
    results: [
      baseSession.results[0],
      {
        id: 'res_new',
        sessionId: 'sess_granular',
        activityId: 'act_1',
        playerId: 'ply_4',
        result: 5.65,
        unit: 'seconds',
        timestamp: '2026-11-18T09:06:00.000Z',
        recordedByCoach: 'Raj Regaspi',
      },
    ],
  });

  const extraToDelete = makeSession({ id: 'sess_gone', title: 'Cancelled Drill' });

  const deltas = computeSessionGranularDeltas(
    [baseSession, extraToDelete],
    [editedSession],
    '2026-11-18T09:06:00.000Z'
  );

  assert.ok(deltas.some((d) => d.entity === 'session' && d.op === 'upsert' && d.entityId === 'sess_granular'));
  assert.ok(
    deltas.some(
      (d) =>
        d.entity === 'session_attendance' &&
        d.op === 'upsert' &&
        d.entityId === 'sess_granular:ply_3' &&
        d.updatedAt === '2026-11-18T09:05:00.000Z'
    )
  );
  assert.ok(deltas.some((d) => d.entity === 'activity_result' && d.op === 'upsert' && d.entityId === 'res_new'));
  assert.ok(deltas.some((d) => d.entity === 'activity_result' && d.op === 'delete' && d.entityId === 'res_remove'));
  assert.ok(deltas.some((d) => d.entity === 'session' && d.op === 'delete' && d.entityId === 'sess_gone'));
});

test('reconcileLocalWithServer - preserves non-tombstoned offline entities when outbox is empty and emits recoveryDeltas', () => {
  const localActivity: Activity = {
    id: 'act_juggles_offline',
    name: 'Juggles',
    category: 'Technical',
    unit: 'reps',
    winningRule: 'higher_is_better',
    description: '1-minute ball juggles',
    benchmarks: {},
    updatedAt: '2026-11-23T10:00:00.000Z',
  };

  const localSession = makeSession({
    id: 'sess_offline_new',
    title: 'Offline Juggles Session',
    attendance: { ply_2: 'Available' },
    attendanceUpdatedAt: { ply_2: '2026-11-23T10:01:00.000Z' },
    results: [
      {
        id: 'res_juggles_1',
        sessionId: 'sess_offline_new',
        activityId: 'act_juggles_offline',
        playerId: 'ply_2',
        result: 42,
        unit: 'reps',
        timestamp: '2026-11-23T10:02:00.000Z',
      },
    ],
    updatedAt: '2026-11-23T10:02:00.000Z',
  });

  const existingServerSessionWithOfflineEdits = makeSession({
    id: 'sess_server_1',
    title: 'Server Session',
    attendance: { ply_2: 'Available' },
    attendanceUpdatedAt: { ply_2: '2026-11-23T10:05:00.000Z' },
    results: [
      {
        id: 'res_juggles_1',
        sessionId: 'sess_server_1',
        activityId: 'act_juggles_offline',
        playerId: 'ply_2',
        result: 42,
        unit: 'reps',
        timestamp: '2026-11-23T10:06:00.000Z',
      },
    ],
    updatedAt: '2026-11-23T10:06:00.000Z',
  });

  const deletedLocally = makeSession({
    id: 'sess_deleted_by_teammate',
    title: 'Old Deleted Session',
    updatedAt: '2026-11-22T08:00:00.000Z',
  });

  const reconciled = reconcileLocalWithServer({
    local: {
      players: [],
      sessions: [localSession, existingServerSessionWithOfflineEdits, deletedLocally],
      activities: [localActivity],
    },
    server: {
      players: [],
      sessions: [makeSession({ id: 'sess_server_1', title: 'Server Session' })],
      activities: [],
      tombstones: [
        {
          entity: 'session',
          entityId: 'sess_deleted_by_teammate',
          deletedAt: '2026-11-23T09:00:00.000Z',
        },
      ],
    },
    pendingOutbox: [],
    localMatchesSquad: true,
  });

  assert.ok(reconciled.activities.some((a) => a.id === 'act_juggles_offline'));
  assert.ok(reconciled.sessions.some((s) => s.id === 'sess_offline_new'));
  assert.ok(reconciled.sessions.some((s) => s.id === 'sess_server_1'));
  assert.ok(!reconciled.sessions.some((s) => s.id === 'sess_deleted_by_teammate'));

  // Emits recovery deltas for offline activity, new session, granular attendance/result on existing session (never for tombstoned session)
  assert.ok(
    reconciled.recoveryDeltas.some(
      (d) => d.entity === 'activity' && d.entityId === 'act_juggles_offline' && d.op === 'upsert'
    )
  );
  assert.ok(
    reconciled.recoveryDeltas.some(
      (d) => d.entity === 'session' && d.entityId === 'sess_offline_new' && d.op === 'upsert'
    )
  );
  assert.ok(
    reconciled.recoveryDeltas.some(
      (d) =>
        d.entity === 'session_attendance' &&
        d.entityId === 'sess_server_1:ply_2' &&
        d.op === 'upsert'
    )
  );
  assert.ok(
    reconciled.recoveryDeltas.some(
      (d) =>
        d.entity === 'activity_result' &&
        d.entityId === 'res_juggles_1' &&
        d.op === 'upsert'
    )
  );
  assert.ok(
    !reconciled.recoveryDeltas.some((d) => d.entityId === 'sess_deleted_by_teammate')
  );
});

test('reconcileLocalWithServer - replaces local collection cleanly when localMatchesSquad is false (squad switch)', () => {
  const reconciled = reconcileLocalWithServer({
    local: {
      players: [],
      sessions: [makeSession({ id: 'sess_previous_squad', title: 'Previous Squad Session' })],
      activities: [],
    },
    server: {
      players: [],
      sessions: [makeSession({ id: 'sess_new_squad', title: 'New Squad Session' })],
      activities: [],
      tombstones: [],
    },
    pendingOutbox: [],
    localMatchesSquad: false,
  });

  assert.equal(reconciled.sessions.length, 1);
  assert.equal(reconciled.sessions[0].id, 'sess_new_squad');
  assert.equal(reconciled.recoveryDeltas.length, 0);
});
