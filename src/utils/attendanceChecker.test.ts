import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAttendanceCheckToSession,
  buildAttendanceDraft,
  computePlayerOverallAttendanceMap,
  findTargetAttendanceSession,
  getAttendanceCheckerPlayers,
  summarizeDayAttendance,
} from './attendanceChecker';
import { Player, Session } from '../types/coach';

const PLAYERS: Player[] = [
  {
    id: 'p1',
    name: 'Zsigmund',
    shirtNumber: 1,
    team: 'CDBS',
    position: 'GK',
    isInjured: false,
    isArchived: false,
    createdAt: '2026-10-01',
  },
  {
    id: 'p2',
    name: 'Calix Nunez',
    shirtNumber: 5,
    team: 'CDBS',
    position: 'CM',
    isInjured: false,
    isArchived: false,
    createdAt: '2026-10-01',
  },
  {
    id: 'p3',
    name: 'Nathan Ayon',
    shirtNumber: 9,
    team: 'CDBS',
    position: 'ST',
    isInjured: true,
    isArchived: false,
    createdAt: '2026-10-01',
  },
  {
    id: 'p4',
    name: 'Archived Player',
    shirtNumber: 99,
    team: 'CDBS',
    position: 'CB',
    isInjured: false,
    isArchived: true,
    createdAt: '2026-10-01',
  },
  {
    id: 'p5',
    name: 'Other Squad',
    shirtNumber: 10,
    team: 'U16',
    position: 'CM',
    isInjured: false,
    isArchived: false,
    createdAt: '2026-10-01',
  },
];

test('getAttendanceCheckerPlayers filters out archived and other-team players sorted by shirt', () => {
  const cdbs = getAttendanceCheckerPlayers(PLAYERS, 'CDBS');
  assert.deepEqual(
    cdbs.map((p) => p.id),
    ['p1', 'p2', 'p3']
  );

  const all = getAttendanceCheckerPlayers(PLAYERS, 'All Teams');
  assert.deepEqual(
    all.map((p) => p.id),
    ['p1', 'p2', 'p3', 'p5']
  );
});

test('applyAttendanceCheckToSession creates a new session and marks present vs absent', () => {
  const teamPlayers = getAttendanceCheckerPlayers(PLAYERS, 'CDBS');
  const created = applyAttendanceCheckToSession({
    existingSession: null,
    date: '2026-11-24',
    team: 'CDBS',
    teamPlayers,
    presentPlayerIds: ['p1', 'p3'],
    coachName: 'Joseph Macatangay',
    coachRole: 'Lead Academy Coach',
    nowIso: '2026-11-24T10:00:00.000Z',
  });

  assert.equal(created.date, '2026-11-24');
  assert.equal(created.team, 'CDBS');
  assert.equal(created.type, 'training');
  assert.equal(created.attendance.p1, 'Available');
  assert.equal(created.attendance.p2, 'Absent');
  assert.equal(created.attendance.p3, 'Available');
  assert.equal(created.attendanceUpdatedAt?.p1, '2026-11-24T10:00:00.000Z');

  const summary = summarizeDayAttendance(teamPlayers, created);
  assert.equal(summary.presentCount, 2);
  assert.equal(summary.absentCount, 1);
  assert.equal(summary.ratePercent, 67);
  assert.equal(summary.isRecorded, true);
});

test('applyAttendanceCheckToSession preserves existing Injured status unless tapped present', () => {
  const teamPlayers = getAttendanceCheckerPlayers(PLAYERS, 'CDBS');
  const existing: Session = {
    id: 'sess_1',
    title: 'Tuesday Training',
    type: 'training',
    date: '2026-11-24',
    time: '18:00',
    location: 'Main Pitch',
    team: 'CDBS',
    attendance: {
      p1: 'Absent',
      p2: 'Available',
      p3: 'Injured',
    },
    results: [],
    baseVersion: 2,
    updatedAt: '2026-11-24T09:00:00.000Z',
  };

  const draft = buildAttendanceDraft(teamPlayers, existing);
  assert.deepEqual(draft.presentIds, ['p2']);
  assert.deepEqual(draft.injuredIds, ['p3']);
  assert.equal(draft.hasRecordedMarks, true);

  const updated = applyAttendanceCheckToSession({
    existingSession: existing,
    date: '2026-11-24',
    team: 'CDBS',
    teamPlayers,
    presentPlayerIds: ['p1'],
    nowIso: '2026-11-24T18:05:00.000Z',
  });

  assert.equal(updated.id, 'sess_1');
  assert.equal(updated.baseVersion, 3);
  assert.equal(updated.attendance.p1, 'Available');
  assert.equal(updated.attendance.p2, 'Absent');
  assert.equal(updated.attendance.p3, 'Injured');
});

test('computePlayerOverallAttendanceMap aggregates marks across active sessions only', () => {
  const sessions: Session[] = [
    {
      id: 's1',
      title: 'S1',
      type: 'training',
      date: '2026-11-20',
      time: '18:00',
      location: 'Pitch',
      team: 'CDBS',
      attendance: { p1: 'Available', p2: 'Absent' },
      results: [],
      baseVersion: 1,
      updatedAt: '2026-11-20T18:00:00Z',
    },
    {
      id: 's2',
      title: 'S2',
      type: 'training',
      date: '2026-11-22',
      time: '18:00',
      location: 'Pitch',
      team: 'CDBS',
      attendance: { p1: 'Available', p2: 'Available' },
      results: [],
      baseVersion: 1,
      updatedAt: '2026-11-22T18:00:00Z',
    },
    {
      id: 's3_deleted',
      title: 'S3',
      type: 'training',
      date: '2026-11-23',
      time: '18:00',
      location: 'Pitch',
      team: 'CDBS',
      attendance: { p1: 'Absent', p2: 'Absent' },
      results: [],
      baseVersion: 1,
      updatedAt: '2026-11-23T18:00:00Z',
      deletedAt: '2026-11-23T19:00:00Z',
    },
  ];

  const stats = computePlayerOverallAttendanceMap(PLAYERS, sessions);
  assert.deepEqual(stats.p1, { attended: 2, marked: 2, ratePercent: 100 });
  assert.deepEqual(stats.p2, { attended: 1, marked: 2, ratePercent: 50 });
  assert.deepEqual(stats.p3, { attended: 0, marked: 0, ratePercent: null });
  assert.equal(findTargetAttendanceSession(sessions, 's2')?.id, 's2');
});
