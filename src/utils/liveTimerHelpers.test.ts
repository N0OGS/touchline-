import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Player, Session } from '../types/coach';
import {
  buildDefaultTimerSessionTitle,
  buildTimerCreatedActivity,
  buildTimerCreatedSession,
  filterTimerSquadByAttendance,
  formatDisplaySessionDate,
  formatShortSessionDate,
  pruneUnsavedAttempts,
  resolveEffectiveSessionAttendance,
  resolvePlayerByShirtInput,
} from './liveTimerHelpers';
import { shouldAcquireWakeLock } from './wakeLock';

const MOCK_SQUAD: Player[] = [
  {
    id: 'p1',
    name: 'Jonathan Soliman',
    shirtNumber: 2,
    team: 'CDBS',
    position: 'CB',
    isInjured: false,
    isArchived: false,
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'p2',
    name: 'Eurwyn Tagum',
    shirtNumber: 10,
    team: 'CDBS',
    position: 'CM',
    isInjured: false,
    isArchived: false,
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'p3',
    name: 'Liam Escano',
    shirtNumber: 1,
    team: 'CDBS',
    position: 'GK',
    isInjured: true,
    isArchived: false,
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'p4',
    name: 'Boaz Marzan',
    shirtNumber: 14,
    team: 'CDBS',
    position: 'ST',
    isInjured: false,
    isArchived: false,
    createdAt: '2026-01-01T00:00:00Z',
  },
];

describe('Live Timer Attendance Filter', () => {
  it('hides absent and injured players when availableOnly is enabled', () => {
    const res = filterTimerSquadByAttendance(
      MOCK_SQUAD,
      {
        p1: 'Available',
        p2: 'Absent',
        p4: 'Available',
      },
      true
    );

    assert.equal(res.hasMarkedAttendance, true);
    assert.deepEqual(
      res.visible.map((p) => p.id),
      ['p1', 'p4']
    );
    assert.deepEqual(
      res.skippedPlayers.map((p) => p.id),
      ['p2', 'p3']
    );
    assert.equal(res.skippedCount, 2);
  });

  it('keeps an injured-flagged player visible if coach explicitly marks them Available in session attendance', () => {
    const res = filterTimerSquadByAttendance(
      MOCK_SQUAD,
      {
        p3: 'Available',
      },
      true
    );

    assert.equal(res.visible.some((p) => p.id === 'p3'), true);
  });

  it('returns entire squad when availableOnly is disabled', () => {
    const res = filterTimerSquadByAttendance(
      MOCK_SQUAD,
      {
        p2: 'Absent',
      },
      false
    );

    assert.equal(res.visible.length, 4);
    assert.equal(res.skippedCount, 0);
  });

  it('resolves attendance from today team session when currentSession is unset', () => {
    const olderSess: Session = {
      id: 'old',
      title: 'Monday Session',
      type: 'training',
      date: '2026-11-16',
      time: '16:00',
      location: 'Pitch 1',
      team: 'CDBS',
      attendance: { p1: 'Absent' },
      results: [],
      baseVersion: 1,
      updatedAt: '2026-11-16T16:00:00Z',
    };
    const todaySess: Session = {
      id: 'today',
      title: 'Wednesday Session',
      type: 'training',
      date: '2026-11-18',
      time: '16:00',
      location: 'Pitch 1',
      team: 'CDBS',
      attendance: { p2: 'Injured', p3: 'Available' },
      results: [],
      baseVersion: 1,
      updatedAt: '2026-11-18T16:00:00Z',
    };

    const resolved = resolveEffectiveSessionAttendance(
      null,
      [olderSess, todaySess],
      'CDBS',
      '2026-11-18'
    );
    assert.equal(resolved.sourceSession?.id, 'today');
    assert.deepEqual(resolved.attendance, { p2: 'Injured', p3: 'Available' });
  });
});

describe('Shirt-Number Quick Entry Lookup', () => {
  it('returns exact shirt match plus ascending prefix candidates', () => {
    const lookup = resolvePlayerByShirtInput('1', MOCK_SQUAD);
    assert.equal(lookup.normalizedQuery, '1');
    assert.equal(lookup.exactMatch?.id, 'p3');
    assert.deepEqual(
      lookup.candidates.map((c) => c.shirtNumber),
      [1, 10, 14]
    );

    const exact10 = resolvePlayerByShirtInput('010', MOCK_SQUAD);
    assert.equal(exact10.normalizedQuery, '10');
    assert.equal(exact10.exactMatch?.id, 'p2');
  });

  it('returns null match and empty candidates when input is empty or non-numeric', () => {
    const empty = resolvePlayerByShirtInput('abc', MOCK_SQUAD);
    assert.equal(empty.normalizedQuery, '');
    assert.equal(empty.exactMatch, null);
    assert.equal(empty.candidates.length, 0);
  });
});

describe('Screen Wake Lock Predicate', () => {
  it('requests wake lock only while timing or countdown is active on a visible document', () => {
    assert.equal(
      shouldAcquireWakeLock({
        isRunning: true,
        isPrepCountdownActive: false,
        documentHidden: false,
      }),
      true
    );
    assert.equal(
      shouldAcquireWakeLock({
        isRunning: false,
        isPrepCountdownActive: true,
        documentHidden: false,
      }),
      true
    );
    assert.equal(
      shouldAcquireWakeLock({
        isRunning: false,
        isPrepCountdownActive: false,
        documentHidden: false,
      }),
      false
    );
    assert.equal(
      shouldAcquireWakeLock({
        isRunning: true,
        isPrepCountdownActive: false,
        documentHidden: true,
      }),
      false
    );
  });
});

describe('Live Timer Restart Grid Reset', () => {
  it('clears unsaved live attempts while preserving already saved session attempts', () => {
    const pruned = pruneUnsavedAttempts({
      p1: [
        { id: 'att_saved', timeSeconds: 4.92, isSaved: true },
        { id: 'att_unsaved', timeSeconds: 5.4, isSaved: false },
      ],
      p2: [{ id: 'att_unsaved_only', timeSeconds: 5.15, isSaved: false }],
    });

    assert.equal(pruned.p1?.length, 1);
    assert.equal(pruned.p1[0].id, 'att_saved');
    assert.equal(pruned.p2, undefined);
  });
});

describe('Live Timer Session & Activity Creation Helpers', () => {
  it('formats short/display dates and builds default session titles', () => {
    assert.equal(formatShortSessionDate('2026-11-26'), '26 Nov');
    assert.equal(formatDisplaySessionDate('2026-11-26'), '26 Nov 2026');
    assert.equal(
      buildDefaultTimerSessionTitle('20m Sprint', '2026-11-26'),
      '20m Sprint · 26 Nov'
    );
  });

  it('builds a synced Session with Available/Absent/Injured attendance from modal selection', () => {
    const session = buildTimerCreatedSession({
      id: 'sess_custom_1',
      title: '  Curve 20m · 26 Nov ',
      date: '2026-11-26',
      team: 'CDBS',
      activityName: 'Curve 20m',
      notes: 'Focus on tight turn acceleration',
      allTeamPlayers: MOCK_SQUAD,
      selectedPlayerIds: new Set(['p1', 'p2']),
      coachName: 'Coach Alex',
      coachRole: 'Head Coach',
      nowIso: '2026-11-26T09:00:00Z',
    });

    assert.equal(session.id, 'sess_custom_1');
    assert.equal(session.title, 'Curve 20m · 26 Nov');
    assert.equal(session.team, 'CDBS');
    assert.equal(session.date, '2026-11-26');
    assert.equal(session.notes, 'Focus on tight turn acceleration');
    assert.equal(session.attendance.p1, 'Available');
    assert.equal(session.attendance.p2, 'Available');
    assert.equal(session.attendance.p3, 'Injured');
    assert.equal(session.attendance.p4, 'Absent');
    assert.equal(session.results.length, 0);
  });

  it('builds a valid Activity and forces higher_is_better for level-shuttle unit', () => {
    const beepAct = buildTimerCreatedActivity({
      id: 'act_beep_custom',
      name: '  Yo-Yo Endurance  ',
      category: 'Endurance',
      unit: 'level-shuttle',
      winningRule: 'lower_is_better',
      description: 'Shuttle progression',
      team: 'CDBS',
      baselineBenchmark: 905,
    });

    assert.equal(beepAct.name, 'Yo-Yo Endurance');
    assert.equal(beepAct.winningRule, 'higher_is_better');
    assert.equal(beepAct.benchmarks.CDBS?.['All Positions'], 905);

    const sprintAct = buildTimerCreatedActivity({
      name: '30m Flying Sprint',
      category: 'Speed & Agility',
      unit: 'seconds',
      winningRule: 'lower_is_better',
      team: 'All Teams',
    });

    assert.equal(sprintAct.name, '30m Flying Sprint');
    assert.equal(sprintAct.winningRule, 'lower_is_better');
    assert.deepEqual(sprintAct.benchmarks, {});
  });
});


