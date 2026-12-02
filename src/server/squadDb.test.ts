import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { SquadDatabase } from './squadDb';
import { Session } from '../types/coach';

function createSeedDefaults() {
  return {
    players: [
      {
        id: 'ply_1',
        name: 'Zsigmund',
        shirtNumber: 1,
        team: 'CDBS',
        position: 'GK' as const,
        isInjured: false,
        isArchived: false,
        createdAt: '2026-10-01',
      },
      {
        id: 'ply_2',
        name: 'Jonathan Soliman',
        shirtNumber: 2,
        team: 'CDBS',
        position: 'CB' as const,
        isInjured: false,
        isArchived: false,
        createdAt: '2026-10-01',
      },
      {
        id: 'ply_4',
        name: 'Boaz Marzan',
        shirtNumber: 4,
        team: 'CDBS',
        position: 'CB' as const,
        isInjured: false,
        isArchived: false,
        createdAt: '2026-10-01',
      },
    ],
    sessions: [],
    activities: [],
    staff: [
      {
        id: 'staff_macatangay',
        name: 'Joseph Macatangay',
        role: 'Lead Academy Coach' as const,
        email: 'j.macatangay@touchlinecoach.app',
        isOwner: true,
        avatarInitials: 'JM',
        joinedAt: '2026-10-01T08:00:00Z',
        lastActiveAt: '2026-10-01T08:00:00Z',
        isOnline: true,
      },
    ],
    coachProfile: {
      id: 'coach_joseph_macatangay_cdbs',
      name: 'Joseph Macatangay',
      role: 'Lead Academy Coach',
      club: 'CDBS',
      licenseLevel: 'UEFA A License',
      activeTeam: 'CDBS',
      email: 'j.macatangay@touchlinecoach.app',
      shareCode: 'TL-8492',
    },
  };
}

test('SquadDatabase - multi-coach concurrent edits on the SAME session preserve BOTH attendance updates and BOTH drill results', () => {
  const db = new SquadDatabase(':memory:');
  db.seedDefaultSquad(createSeedDefaults());
  const squadId = 'profile_cdbs_touchline';

  // Coach Joseph joins & Trainer Raj joins same squad
  const joinRes = db.joinSquad('TL-8492', {
    id: 'staff_raj_inst2',
    name: 'Raj Regaspi',
    role: 'Fitness & Conditioning Trainer',
    coachId: 'coach_raj',
    instanceId: 'inst_2',
  });
  assert.ok(joinRes);
  assert.equal(joinRes!.snapshot.profile.staff.length, 2);

  // Coach Joseph creates a shared training session
  const baseSession: Session = {
    id: 'sess_today',
    title: 'Speed & Conditioning',
    type: 'training',
    date: '2026-11-18',
    time: '16:00',
    location: 'Main Pitch',
    team: 'CDBS',
    attendance: {},
    results: [],
    baseVersion: 1,
    updatedAt: '2026-11-18T08:00:00.000Z',
  };

  const createRes = db.applyMutations(squadId, [
    {
      clientMutationId: 'mut_create_sess',
      entity: 'session',
      op: 'upsert',
      entityId: 'sess_today',
      payload: baseSession,
      updatedAt: '2026-11-18T08:00:00.000Z',
      staffMember: { id: 'staff_macatangay', name: 'Joseph Macatangay', role: 'Lead Academy Coach' },
      actionDescription: 'Scheduled Speed & Conditioning',
    },
  ]);
  assert.ok(createRes);
  assert.equal(createRes!.currentSeq, 1);

  // Coach Joseph marks ply_2 Available & records Curve 20m result (5.76s)
  const josephRes = db.applyMutations(squadId, [
    {
      clientMutationId: 'mut_att_p2',
      entity: 'session_attendance',
      op: 'upsert',
      entityId: 'sess_today:ply_2',
      payload: { sessionId: 'sess_today', playerId: 'ply_2', status: 'Available' },
      updatedAt: '2026-11-18T08:05:00.000Z',
      staffMember: { id: 'staff_macatangay', name: 'Joseph Macatangay', role: 'Lead Academy Coach' },
    },
    {
      clientMutationId: 'mut_res_p2',
      entity: 'activity_result',
      op: 'upsert',
      entityId: 'res_curve_p2',
      payload: {
        id: 'res_curve_p2',
        sessionId: 'sess_today',
        activityId: 'act_curve',
        playerId: 'ply_2',
        result: 5.76,
        unit: 'seconds',
        timestamp: '2026-11-18T08:06:00.000Z',
        recordedByCoach: 'Joseph Macatangay',
      },
      updatedAt: '2026-11-18T08:06:00.000Z',
      staffMember: { id: 'staff_macatangay', name: 'Joseph Macatangay', role: 'Lead Academy Coach' },
    },
  ]);
  assert.equal(josephRes!.currentSeq, 3);

  // Concurrently, Trainer Raj pushes session update from slightly older snapshot with ply_4 Absent & Beep Test result (903)
  const rajRes = db.applyMutations(squadId, [
    {
      clientMutationId: 'mut_raj_att_p4',
      entity: 'session_attendance',
      op: 'upsert',
      entityId: 'sess_today:ply_4',
      payload: { sessionId: 'sess_today', playerId: 'ply_4', status: 'Absent' },
      updatedAt: '2026-11-18T08:05:30.000Z',
      staffMember: { id: 'staff_raj_inst2', name: 'Raj Regaspi', role: 'Fitness & Conditioning Trainer' },
    },
    {
      clientMutationId: 'mut_raj_beep_p4',
      entity: 'activity_result',
      op: 'upsert',
      entityId: 'res_beep_p4',
      payload: {
        id: 'res_beep_p4',
        sessionId: 'sess_today',
        activityId: 'act_beep',
        playerId: 'ply_4',
        result: 903,
        unit: 'level-shuttle',
        timestamp: '2026-11-18T08:07:00.000Z',
        recordedByCoach: 'Raj Regaspi',
      },
      updatedAt: '2026-11-18T08:07:00.000Z',
      staffMember: { id: 'staff_raj_inst2', name: 'Raj Regaspi', role: 'Fitness & Conditioning Trainer' },
    },
  ]);
  assert.equal(rajRes!.currentSeq, 5);

  const snap = db.getSquadSnapshot(squadId)!;
  assert.equal(snap.sessions.length, 1);
  assert.equal(snap.sessions[0].attendance.ply_2, 'Available');
  assert.equal(snap.sessions[0].attendance.ply_4, 'Absent');
  assert.equal(snap.sessions[0].results.length, 2);
  assert.ok(snap.sessions[0].results.some((r) => r.id === 'res_curve_p2' && r.result === 5.76));
  assert.ok(snap.sessions[0].results.some((r) => r.id === 'res_beep_p4' && r.result === 903));

  db.close();
});

test('SquadDatabase - idempotent retry with duplicate clientMutationId does not duplicate results or changelog entries', () => {
  const db = new SquadDatabase(':memory:');
  db.seedDefaultSquad(createSeedDefaults());
  const squadId = 'profile_cdbs_touchline';

  db.applyMutations(squadId, [
    {
      clientMutationId: 'mut_sess_1',
      entity: 'session',
      op: 'upsert',
      entityId: 'sess_1',
      payload: {
        id: 'sess_1',
        title: 'Sprint Session',
        type: 'training',
        date: '2026-11-18',
        time: '09:00',
        location: 'Field A',
        team: 'CDBS',
        attendance: {},
        results: [],
        baseVersion: 1,
        updatedAt: '2026-11-18T09:00:00.000Z',
      },
      updatedAt: '2026-11-18T09:00:00.000Z',
    },
  ]);

  const mutationPayload = {
    clientMutationId: 'mut_res_dup_test',
    entity: 'activity_result' as const,
    op: 'upsert' as const,
    entityId: 'res_1',
    payload: {
      id: 'res_1',
      sessionId: 'sess_1',
      activityId: 'act_1',
      playerId: 'ply_1',
      result: 4.12,
      unit: 'seconds',
      timestamp: '2026-11-18T09:05:00.000Z',
    },
    updatedAt: '2026-11-18T09:05:00.000Z',
  };

  const first = db.applyMutations(squadId, [mutationPayload])!;
  const retry = db.applyMutations(squadId, [mutationPayload])!;

  assert.equal(first.appliedEntries.length, 1);
  assert.equal(retry.appliedEntries.length, 0);
  assert.deepEqual(retry.deduplicatedIds, ['mut_res_dup_test']);

  const snap = db.getSquadSnapshot(squadId)!;
  assert.equal(snap.sessions[0].results.length, 1);

  db.close();
});

test('SquadDatabase - deletion tombstone blocks stale upsert and propagates via getChangesSince', () => {
  const db = new SquadDatabase(':memory:');
  db.seedDefaultSquad(createSeedDefaults());
  const squadId = 'profile_cdbs_touchline';

  db.applyMutations(squadId, [
    {
      clientMutationId: 'm_add',
      entity: 'session',
      op: 'upsert',
      entityId: 'sess_to_del',
      payload: {
        id: 'sess_to_del',
        title: 'Canceled Drill',
        type: 'training',
        date: '2026-11-18',
        time: '10:00',
        location: 'Pitch 2',
        team: 'CDBS',
        attendance: {},
        results: [],
        baseVersion: 1,
        updatedAt: '2026-11-18T09:00:00.000Z',
      },
      updatedAt: '2026-11-18T09:00:00.000Z',
    },
  ]);

  db.applyMutations(squadId, [
    {
      clientMutationId: 'm_del',
      entity: 'session',
      op: 'delete',
      entityId: 'sess_to_del',
      updatedAt: '2026-11-18T10:00:00.000Z',
    },
  ]);

  // Stale offline device attempts to update the deleted session with an older timestamp
  db.applyMutations(squadId, [
    {
      clientMutationId: 'm_stale_upsert',
      entity: 'session',
      op: 'upsert',
      entityId: 'sess_to_del',
      payload: {
        id: 'sess_to_del',
        title: 'Stale Resurrect Attempt',
        type: 'training',
        date: '2026-11-18',
        time: '10:00',
        location: 'Pitch 2',
        team: 'CDBS',
        attendance: {},
        results: [],
        baseVersion: 2,
        updatedAt: '2026-11-18T09:30:00.000Z',
      },
      updatedAt: '2026-11-18T09:30:00.000Z',
    },
  ]);

  const snap = db.getSquadSnapshot(squadId)!;
  assert.equal(snap.sessions.length, 0);
  assert.ok(snap.tombstones.some((t) => t.entity === 'session' && t.entityId === 'sess_to_del'));

  const delta = db.getChangesSince(squadId, 1)!;
  assert.ok(delta.entries.some((e) => e.op === 'delete' && e.entityId === 'sess_to_del'));

  db.close();
});

test('SquadDatabase - migrateFromLegacyJson consolidates legacy shared_profiles.json and coach JSON files into unified SQLite', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'touchline-mig-'));
  const coachesDir = path.join(tmpDir, 'coaches');
  fs.mkdirSync(coachesDir, { recursive: true });

  fs.writeFileSync(
    path.join(tmpDir, 'shared_profiles.json'),
    JSON.stringify([
      {
        id: 'profile_cdbs_touchline',
        shareCode: 'TL-8492',
        name: 'CDBS Staff',
        club: 'CDBS',
        team: 'CDBS',
        version: 4,
        staff: [{ id: 's1', name: 'Joseph Macatangay', role: 'Lead Academy Coach', isOwner: true }],
        players: [
          {
            id: 'ply_1',
            name: 'Zsigmund',
            shirtNumber: 1,
            team: 'CDBS',
            position: 'GK',
            isInjured: false,
            isArchived: false,
            createdAt: '2026-10-01',
          },
        ],
        sessions: [],
        activities: [],
      },
    ])
  );

  fs.writeFileSync(
    path.join(coachesDir, 'coach_raj.json'),
    JSON.stringify({
      coachId: 'coach_raj',
      profile: {
        id: 'coach_raj',
        name: 'Raj Regaspi',
        role: 'Fitness & Conditioning Trainer',
        club: 'CDBS',
        activeTeam: 'CDBS',
        shareCode: 'TL-8492',
      },
      players: [
        {
          id: 'ply_2',
          name: 'Jonathan Soliman',
          shirtNumber: 2,
          team: 'CDBS',
          position: 'CB',
          isInjured: false,
          isArchived: false,
          createdAt: '2026-10-01',
        },
      ],
      sessions: [],
      activities: [],
      staff: [{ id: 's2', name: 'Raj Regaspi', role: 'Fitness & Conditioning Trainer' }],
    })
  );

  const db = new SquadDatabase(':memory:');
  db.migrateFromLegacyJson(tmpDir, createSeedDefaults());

  assert.equal(db.getSquadCount(), 1);
  const snap = db.getSquadSnapshot('profile_cdbs_touchline')!;
  assert.equal(snap.players.length, 2); // Merged both ply_1 & ply_2 into the unified squad!
  assert.equal(snap.profile.staff.length, 2);

  db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('SquadDatabase removeStaffMember removes non-owner staff, logs audit entry, and protects owners', () => {
  const db = new SquadDatabase(':memory:');
  const snap = db.createSquad({
    name: 'Test Squad',
    club: 'Touchline FC',
    team: 'U18',
    owner: {
      id: 'staff_owner',
      name: 'Owner Coach',
      role: 'Head Coach',
      isOwner: true,
    },
  });

  db.upsertStaffMember(snap.profile.id, {
    id: 'staff_assistant',
    name: 'Extra Coach',
    role: 'Assistant Coach',
    isOwner: false,
  });

  let current = db.getSquadSnapshot(snap.profile.id)!;
  assert.equal(current.profile.staff.length, 2);

  // Attempting to remove the squad owner must be rejected
  const ownerAttempt = db.removeStaffMember(snap.profile.id, 'staff_owner', {
    id: 'staff_assistant',
    name: 'Extra Coach',
    role: 'Assistant Coach',
  });
  assert.equal(ownerAttempt, null);

  // Removing a non-owner staff member succeeds and records an audit entry
  const afterRemove = db.removeStaffMember(snap.profile.id, 'staff_assistant', {
    id: 'staff_owner',
    name: 'Owner Coach',
    role: 'Head Coach',
  });
  assert.ok(afterRemove);
  assert.equal(afterRemove!.length, 1);
  assert.equal(afterRemove![0].id, 'staff_owner');

  current = db.getSquadSnapshot(snap.profile.id)!;
  assert.equal(current.profile.staff.length, 1);
  assert.ok(
    current.profile.activityFeed.some((a) =>
      a.action.includes('Removed Extra Coach (Assistant Coach) from coaching staff')
    )
  );

  db.close();
});

