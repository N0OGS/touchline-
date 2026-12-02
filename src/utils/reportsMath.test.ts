import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDrillAcceptanceTargets,
  buildSquadOverviewCharts,
  completedShuttlesToLevelShuttle,
  computePlayerReportSummary,
  computeSquadReportSummary,
  levelShuttleToCompletedShuttles,
  prepareCanonicalExportData,
  resolveCanonicalActivities,
} from './reportsMath';
import { Activity, Player, Session } from '../types/coach';

const SAMPLE_PLAYERS: Player[] = [
  {
    id: 'p1',
    name: 'Nathan Ayon-Ayon',
    shirtNumber: 10,
    team: 'CDBS',
    position: 'CM',
    isInjured: false,
    isArchived: false,
    createdAt: '2026-09-01T00:00:00Z',
  },
  {
    id: 'p2',
    name: 'Eurwyn Tagum',
    shirtNumber: 7,
    team: 'CDBS',
    position: 'W',
    isInjured: false,
    isArchived: false,
    createdAt: '2026-09-01T00:00:00Z',
  },
  {
    id: 'p3',
    name: 'Archived Player',
    shirtNumber: 99,
    team: 'CDBS',
    position: 'ST',
    isInjured: false,
    isArchived: true,
    createdAt: '2026-09-01T00:00:00Z',
  },
];

const SAMPLE_ACTIVITIES: Activity[] = [
  {
    id: 'act_1794820974687_0f2a',
    name: '10m Sprint',
    category: 'Speed & Agility',
    unit: 'seconds',
    winningRule: 'lower_is_better',
    description: '10m acceleration sprint',
    benchmarks: {
      CDBS: {
        'All Positions': 1.8,
        CM: 1.82,
        W: 1.75,
      },
    },
  },
  {
    id: 'act_beep_test',
    name: '20m Beep Test',
    category: 'Endurance',
    unit: 'level-shuttle',
    winningRule: 'higher_is_better',
    description: 'Multi-stage fitness shuttle',
    benchmarks: {
      CDBS: {
        'All Positions': 905, // 9-5
      },
    },
  },
];

describe('reportsMath', () => {
  it('resolves legacy activity ID aliases like act_10m_sprint into canonical 10m Sprint activity', () => {
    const sessions: Session[] = [
      {
        id: 's1',
        title: 'Baseline Sprint',
        type: 'training',
        date: '2026-10-12',
        time: '16:00',
        location: 'Pitch 1',
        team: 'CDBS',
        attendance: {},
        results: [
          {
            id: 'r1',
            sessionId: 's1',
            activityId: 'act_10m_sprint',
            playerId: 'p1',
            result: 1.79,
            unit: 'seconds',
            timestamp: '2026-10-12T16:10:00Z',
          },
        ],
        baseVersion: 1,
        updatedAt: '2026-10-12T16:10:00Z',
      },
    ];

    const resolution = resolveCanonicalActivities(SAMPLE_ACTIVITIES, sessions);
    assert.equal(resolution.resolveActivityId('act_10m_sprint', 'seconds'), 'act_1794820974687_0f2a');

    const prepared = prepareCanonicalExportData(sessions, SAMPLE_ACTIVITIES);
    assert.equal(prepared.sessions[0].results[0].activityId, 'act_1794820974687_0f2a');
  });

  it('returns null attendance rate when zero attendance marks exist instead of fake fallback', () => {
    const emptySessions: Session[] = [
      {
        id: 's_empty',
        title: 'No Attendance Logged',
        type: 'training',
        date: '2026-10-15',
        time: '17:00',
        location: 'Pitch 1',
        team: 'CDBS',
        attendance: {},
        results: [],
        baseVersion: 1,
        updatedAt: '2026-10-15T17:00:00Z',
      },
    ];

    const summary = computeSquadReportSummary({
      players: SAMPLE_PLAYERS,
      sessions: emptySessions,
      activities: SAMPLE_ACTIVITIES,
      activeTeam: 'CDBS',
    });

    assert.equal(summary.activePlayersCount, 2); // excludes archived player
    assert.equal(summary.attendance.totalMarks, 0);
    assert.equal(summary.attendance.ratePercent, null);
    assert.equal(summary.totalTestsLogged, 0);
    assert.equal(summary.activityHighlights.length, 0);

    const playerSummary = computePlayerReportSummary({
      player: SAMPLE_PLAYERS[0],
      sessions: emptySessions,
      activities: SAMPLE_ACTIVITIES,
    });
    assert.equal(playerSummary.attendance.ratePercent, null);
    assert.equal(playerSummary.activityBreakdowns.length, 0);
  });

  it('computes squad report averages, leaders, benchmark hits, attendance, and match stats accurately', () => {
    const sessions: Session[] = [
      {
        id: 's1',
        title: 'Testing Day 1',
        type: 'training',
        date: '2026-10-12',
        time: '16:00',
        location: 'Pitch 1',
        team: 'CDBS',
        attendance: {
          p1: 'Available',
          p2: 'Available',
        },
        results: [
          {
            id: 'r1',
            sessionId: 's1',
            activityId: 'act_10m_sprint',
            playerId: 'p1',
            result: 1.85,
            unit: 'seconds',
            timestamp: '2026-10-12T16:10:00Z',
          },
          {
            id: 'r2',
            sessionId: 's1',
            activityId: 'act_10m_sprint',
            playerId: 'p2',
            result: 1.72,
            unit: 'seconds',
            timestamp: '2026-10-12T16:12:00Z',
          },
          {
            id: 'r3',
            sessionId: 's1',
            activityId: 'act_beep_test',
            playerId: 'p1',
            result: 907, // 9-7 hits >= 9-5
            unit: 'level-shuttle',
            timestamp: '2026-10-12T16:30:00Z',
          },
        ],
        baseVersion: 1,
        updatedAt: '2026-10-12T16:30:00Z',
      },
      {
        id: 'm1',
        title: 'League Match vs Metro FC',
        type: 'match',
        date: '2026-10-18',
        time: '10:00',
        location: 'Stadium',
        team: 'CDBS',
        attendance: {
          p1: 'Available',
          p2: 'Absent',
        },
        matchDetails: {
          opponent: 'Metro FC',
          isHome: true,
          touchlineScore: 3,
          opponentScore: 1,
          playerStats: {
            p1: {
              minutesPlayed: 90,
              goals: 1,
              assists: 2,
              yellowCards: 0,
              redCards: 0,
              rating: 8.5,
            },
          },
        },
        results: [
          // Latest improved sprint for p1
          {
            id: 'r4',
            sessionId: 'm1',
            activityId: 'act_1794820974687_0f2a',
            playerId: 'p1',
            result: 1.78, // beats CM benchmark 1.82
            unit: 'seconds',
            timestamp: '2026-10-18T12:00:00Z',
          },
        ],
        baseVersion: 1,
        updatedAt: '2026-10-18T12:00:00Z',
      },
    ];

    const summary = computeSquadReportSummary({
      players: SAMPLE_PLAYERS,
      sessions,
      activities: SAMPLE_ACTIVITIES,
      activeTeam: 'CDBS',
      sortKey: 'activity:act_1794820974687_0f2a',
    });

    assert.equal(summary.attendance.availableCount, 3);
    assert.equal(summary.attendance.totalMarks, 4);
    assert.equal(summary.attendance.ratePercent, 75);
    assert.equal(summary.matchRecord.wins, 1);
    assert.equal(summary.matchRecord.goalsFor, 3);
    assert.equal(summary.matchRecord.goalsAgainst, 1);
    assert.equal(summary.totalTestsLogged, 4);

    const sprintHighlight = summary.activityHighlights.find(
      (h) => h.activity.id === 'act_1794820974687_0f2a'
    );
    assert.ok(sprintHighlight);
    assert.equal(sprintHighlight.measuredPlayersCount, 2);
    assert.equal(sprintHighlight.leaderPlayer?.id, 'p2');
    assert.equal(sprintHighlight.leaderFormatted, '1.72s');
    assert.equal(sprintHighlight.squadAverageFormatted, '1.75s');
    assert.equal(sprintHighlight.benchmarkHitRate, 100);

    // Sorted by sprint leader -> p2 (1.72s) first, then p1 (1.78s)
    assert.equal(summary.playerRows[0].player.id, 'p2');
    assert.equal(summary.playerRows[1].player.id, 'p1');
    assert.equal(summary.playerRows[1].matchGoals, 1);
    assert.equal(summary.playerRows[1].matchAssists, 2);
    assert.equal(summary.playerRows[1].avgMatchRating, 8.5);
  });

  it('builds chronological player progression series with trend and benchmark deltas', () => {
    const sessions: Session[] = [
      {
        id: 's1',
        title: 'Week 1',
        type: 'training',
        date: '2026-10-12',
        time: '16:00',
        location: 'Pitch 1',
        team: 'CDBS',
        attendance: { p1: 'Available' },
        results: [
          {
            id: 'r1',
            sessionId: 's1',
            activityId: 'act_10m_sprint',
            playerId: 'p1',
            result: 1.88,
            unit: 'seconds',
            timestamp: '2026-10-12T16:10:00Z',
          },
          {
            id: 'r2',
            sessionId: 's1',
            activityId: 'act_10m_sprint',
            playerId: 'p1',
            result: 1.85,
            unit: 'seconds',
            timestamp: '2026-10-12T16:12:00Z',
          },
        ],
        baseVersion: 1,
        updatedAt: '2026-10-12T16:12:00Z',
      },
      {
        id: 's2',
        title: 'Week 3',
        type: 'training',
        date: '2026-10-26',
        time: '16:00',
        location: 'Pitch 1',
        team: 'CDBS',
        attendance: { p1: 'Available' },
        results: [
          {
            id: 'r3',
            sessionId: 's2',
            activityId: 'act_1794820974687_0f2a',
            playerId: 'p1',
            result: 1.79,
            unit: 'seconds',
            timestamp: '2026-10-26T16:10:00Z',
          },
        ],
        baseVersion: 1,
        updatedAt: '2026-10-26T16:10:00Z',
      },
    ];

    const report = computePlayerReportSummary({
      player: SAMPLE_PLAYERS[0],
      sessions,
      activities: SAMPLE_ACTIVITIES,
    });

    assert.equal(report.attendance.ratePercent, 100);
    assert.equal(report.totalTestsLogged, 3);
    assert.equal(report.activityBreakdowns.length, 1);

    const sprint = report.activityBreakdowns[0];
    assert.equal(sprint.history.length, 2);
    assert.equal(sprint.history[0].formattedValue, '1.85s');
    assert.equal(sprint.history[0].attemptsCount, 2);
    assert.equal(sprint.history[1].formattedValue, '1.79s');
    assert.equal(sprint.history[1].isPB, true);
    assert.equal(sprint.formattedBest, '1.79s');
    assert.equal(sprint.trendDirection, 'improved');
    assert.equal(sprint.trendFormatted, '-0.06s');
    assert.equal(sprint.benchmarkHit, true);
    assert.equal(sprint.formattedTarget, '1.82s');
  });

  it('builds Squad Overview charts with progression series and sorted player comparison bars', () => {
    const sessions: Session[] = [
      {
        id: 's1',
        title: 'Week 1',
        type: 'training',
        date: '2026-10-12',
        time: '16:00',
        location: 'Pitch 1',
        team: 'CDBS',
        attendance: { p1: 'Available', p2: 'Available' },
        results: [
          { id: 'r1', sessionId: 's1', activityId: 'act_1794820974687_0f2a', playerId: 'p1', result: 1.85, unit: 'seconds', timestamp: '' },
          { id: 'r2', sessionId: 's1', activityId: 'act_1794820974687_0f2a', playerId: 'p2', result: 1.72, unit: 'seconds', timestamp: '' },
        ],
        baseVersion: 1,
        updatedAt: '2026-10-12T16:10:00Z',
      },
      {
        id: 's2',
        title: 'Week 2',
        type: 'training',
        date: '2026-10-19',
        time: '16:00',
        location: 'Pitch 1',
        team: 'CDBS',
        attendance: { p1: 'Available', p2: 'Available' },
        results: [
          { id: 'r3', sessionId: 's2', activityId: 'act_1794820974687_0f2a', playerId: 'p1', result: 1.78, unit: 'seconds', timestamp: '' },
          { id: 'r4', sessionId: 's2', activityId: 'act_1794820974687_0f2a', playerId: 'p2', result: 1.7, unit: 'seconds', timestamp: '' },
        ],
        baseVersion: 1,
        updatedAt: '2026-10-19T16:10:00Z',
      },
    ];

    const summary = computeSquadReportSummary({
      players: SAMPLE_PLAYERS,
      sessions,
      activities: SAMPLE_ACTIVITIES,
      activeTeam: 'CDBS',
    });

    const charts = buildSquadOverviewCharts({
      summary,
      sessions,
      activeTeam: 'CDBS',
    });

    assert.equal(charts.length, 1);
    assert.equal(charts[0].activity.name, '10m Sprint');
    assert.equal(charts[0].progression.points.length, 2);
    assert.equal(charts[0].playerBars.length, 2);
    // Lower is better -> p2 (1.70s) ranks first in bars
    assert.equal(charts[0].playerBars[0].player.id, 'p2');
    assert.equal(charts[0].playerBars[0].formatted, '1.70s');
    assert.equal(charts[0].benchmarkTargetFormatted, '1.80s');
  });

  it('Activity Benchmarks in Squad Performance Report only display recorded activities listed in the Sessions section', () => {
    const listedActivities: Activity[] = [
      SAMPLE_ACTIVITIES[0], // 10m Sprint (listed in Sessions)
      {
        id: 'act_unrecorded',
        name: 'Vertical Jump',
        category: 'Strength',
        unit: 'cm',
        winningRule: 'higher_is_better',
        description: 'CMJ',
        benchmarks: {},
      },
    ];

    const sessionsWithDeletedOrUnlistedResults: Session[] = [
      {
        id: 's_mixed',
        title: 'Mixed Session',
        type: 'training',
        date: '2026-11-18',
        time: '17:00',
        location: 'Pitch 1',
        team: 'CDBS',
        attendance: { p1: 'Available', p2: 'Available' },
        results: [
          {
            id: 'r_listed',
            sessionId: 's_mixed',
            activityId: 'act_1794820974687_0f2a',
            playerId: 'p1',
            result: 1.76,
            unit: 'seconds',
            timestamp: '',
          },
          {
            id: 'r_deleted_beep',
            sessionId: 's_mixed',
            activityId: 'act_beep_test', // deleted / NOT listed in Sessions section
            playerId: 'p1',
            result: 903,
            unit: 'level-shuttle',
            timestamp: '',
          },
          {
            id: 'r_unlisted_custom',
            sessionId: 's_mixed',
            activityId: 'act_deleted_agility_505', // NOT listed in Sessions section
            playerId: 'p2',
            result: 2.31,
            unit: 'seconds',
            timestamp: '',
          },
        ],
        baseVersion: 1,
        updatedAt: '2026-11-18T17:00:00Z',
      },
    ];

    const summary = computeSquadReportSummary({
      players: SAMPLE_PLAYERS,
      sessions: sessionsWithDeletedOrUnlistedResults,
      activities: listedActivities,
      activeTeam: 'CDBS',
    });

    // Only "10m Sprint" (listed in Sessions AND has recorded results) should appear
    assert.equal(summary.activityHighlights.length, 1);
    assert.equal(summary.activityHighlights[0].activity.id, 'act_1794820974687_0f2a');
    assert.equal(summary.activityHighlights[0].activity.name, '10m Sprint');
    assert.equal(summary.tableActivities.length, 1);
    assert.equal(summary.totalTestsLogged, 1);

    const charts = buildSquadOverviewCharts({
      summary,
      sessions: sessionsWithDeletedOrUnlistedResults,
      activeTeam: 'CDBS',
    });
    assert.equal(charts.length, 1);
    assert.equal(charts[0].activity.name, '10m Sprint');
  });

  it('excludes placeholder/corrupted activities, soft-deleted activities, and orphaned timer/imp IDs from Activity Benchmarks and canonical export', () => {
    const pollutedActivities: Activity[] = [
      SAMPLE_ACTIVITIES[0], // 10m Sprint (valid & listed in Sessions)
      {
        id: 'act_deleted',
        name: 'Deleted Drill',
        category: 'Speed & Agility',
        unit: 'seconds',
        winningRule: 'lower_is_better',
        description: '',
        benchmarks: {},
        deletedAt: '2026-11-20T00:00:00Z',
      },
      {
        id: 'act_corrupt_1',
        name: 'Imp 1795443415476 Dv4c',
        category: 'Speed & Agility',
        unit: 'seconds',
        winningRule: 'lower_is_better',
        description: '',
        benchmarks: {},
      },
      {
        id: 'act_corrupt_2',
        name: 'Timed drill (activity unspecified)',
        category: 'Speed & Agility',
        unit: 'seconds',
        winningRule: 'lower_is_better',
        description: '',
        benchmarks: {},
      },
      {
        id: 'act_corrupt_3',
        name: 'Unknown Activity',
        category: 'Speed & Agility',
        unit: 'seconds',
        winningRule: 'lower_is_better',
        description: '',
        benchmarks: {},
      },
    ];

    const sessions: Session[] = [
      {
        id: 's_polluted',
        title: 'Mixed Session',
        type: 'training',
        date: '2026-11-20',
        time: '17:00',
        location: 'Pitch 1',
        team: 'CDBS',
        attendance: { p1: 'Available', p2: 'Available' },
        results: [
          { id: 'r_ok', sessionId: 's_polluted', activityId: 'act_1794820974687_0f2a', playerId: 'p1', result: 1.75, unit: 'seconds', timestamp: '' },
          { id: 'r_imp', sessionId: 's_polluted', activityId: 'act_imp_1795443415476_dv4c', playerId: 'p2', result: 1709, unit: 'level-shuttle', timestamp: '' },
          { id: 'r_def', sessionId: 's_polluted', activityId: 'act_default_timer', playerId: 'p2', result: 2.65, unit: 'seconds', timestamp: '' },
          { id: 'r_gen', sessionId: 's_polluted', activityId: 'act_general_stopwatch', playerId: 'p2', result: 3.12, unit: 'seconds', timestamp: '' },
          { id: 'r_del', sessionId: 's_polluted', activityId: 'act_deleted', playerId: 'p1', result: 4.10, unit: 'seconds', timestamp: '' },
          { id: 'r_c1', sessionId: 's_polluted', activityId: 'act_corrupt_1', playerId: 'p1', result: 5.5, unit: 'seconds', timestamp: '' },
        ],
        baseVersion: 1,
        updatedAt: '2026-11-20T17:00:00Z',
      },
    ];

    const summary = computeSquadReportSummary({
      players: SAMPLE_PLAYERS,
      sessions,
      activities: pollutedActivities,
      activeTeam: 'CDBS',
    });

    assert.equal(summary.activityHighlights.length, 1);
    assert.equal(summary.activityHighlights[0].activity.name, '10m Sprint');
    assert.equal(summary.totalTestsLogged, 1);

    const playerReport = computePlayerReportSummary({
      player: SAMPLE_PLAYERS[1], // p2 only has orphaned/timer results
      sessions,
      activities: pollutedActivities,
    });
    assert.equal(playerReport.activityBreakdowns.length, 0);

    const prepared = prepareCanonicalExportData(sessions, pollutedActivities);
    assert.equal(prepared.activities.length, 1);
    assert.equal(prepared.sessions[0].results.length, 1);
    assert.equal(prepared.sessions[0].results[0].id, 'r_ok');
  });

  it('limits squad average display to at most 2 numbers after the decimal point for repeating averages', () => {
    const jugglingActivity: Activity = {
      id: 'act_juggling',
      name: 'Juggling',
      category: 'Technical',
      unit: 'reps',
      winningRule: 'higher_is_better',
      description: 'Ball juggling reps',
      benchmarks: { CDBS: { 'All Positions': 0 } },
    };

    const elevenPlayers: Player[] = Array.from({ length: 11 }, (_, idx) => ({
      id: `jp_${idx + 1}`,
      name: `Player ${idx + 1}`,
      shirtNumber: idx + 1,
      team: 'CDBS',
      position: 'CM',
      isInjured: false,
      isArchived: false,
      createdAt: '2026-09-01T00:00:00Z',
    }));

    // Total = 58 + 10*13.6? Wait: integer reps summing to 194 -> 194 / 11 = 17.636363636363637
    const repCounts = [58, 20, 18, 16, 15, 14, 13, 12, 11, 10, 7]; // sum = 194
    const session: Session = {
      id: 's_juggle',
      title: 'Juggling Check',
      type: 'training',
      date: '2026-11-24',
      time: '17:00',
      location: 'Pitch 1',
      team: 'CDBS',
      attendance: Object.fromEntries(elevenPlayers.map((p) => [p.id, 'Available' as const])),
      results: elevenPlayers.map((p, idx) => ({
        id: `jr_${idx}`,
        sessionId: 's_juggle',
        activityId: 'act_juggling',
        playerId: p.id,
        result: repCounts[idx],
        unit: 'reps',
        timestamp: '2026-11-24T17:10:00Z',
      })),
      baseVersion: 1,
      updatedAt: '2026-11-24T17:10:00Z',
    };

    const summary = computeSquadReportSummary({
      players: elevenPlayers,
      sessions: [session],
      activities: [jugglingActivity],
      activeTeam: 'CDBS',
    });

    assert.equal(summary.activityHighlights.length, 1);
    assert.equal(summary.activityHighlights[0].squadAverage, 17.64);
    assert.equal(summary.activityHighlights[0].squadAverageFormatted, '17.64');
    assert.equal(summary.activityHighlights[0].leaderFormatted, '58');
  });

  it('computes Drill Acceptance Targets matching Curve 20m, 20m Beep Test, and Juggling cutoff rules', () => {
    assert.equal(levelShuttleToCompletedShuttles(1005), 88);
    assert.equal(levelShuttleToCompletedShuttles(909), 81);
    assert.equal(levelShuttleToCompletedShuttles(903), 75);
    assert.deepEqual(completedShuttlesToLevelShuttle(80), {
      encoded: 908,
      formatted: '9-8',
    });

    const curveAct: Activity = {
      id: 'act_curve',
      name: 'Curve 20m',
      category: 'Speed & Agility',
      unit: 'seconds',
      winningRule: 'lower_is_better',
      description: '',
      benchmarks: { CDBS: { 'All Positions': 5.8 } },
    };
    const beepAct: Activity = {
      id: 'act_beep',
      name: '20m Beep Test',
      category: 'Endurance',
      unit: 'level-shuttle',
      winningRule: 'higher_is_better',
      description: '',
      benchmarks: { CDBS: { 'All Positions': 905 } },
    };
    const juggleAct: Activity = {
      id: 'act_juggle',
      name: 'Juggling',
      category: 'Technical',
      unit: 'reps',
      winningRule: 'higher_is_better',
      description: '',
      benchmarks: { CDBS: { 'All Positions': 30 } },
    };

    const testPlayers: Player[] = [
      { id: 'p5', name: 'Calix Nuñez', shirtNumber: 5, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '' },
      { id: 'p99', name: 'Marco Limin', shirtNumber: 99, team: 'CDBS', position: 'ST', isInjured: false, isArchived: false, createdAt: '' },
      { id: 'p30', name: 'Johann Cordova', shirtNumber: 30, team: 'CDBS', position: 'CB', isInjured: false, isArchived: false, createdAt: '' },
      { id: 'p9', name: 'Nathan Ayon-Ayon', shirtNumber: 9, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '' },
      { id: 'p35', name: 'Matthew Fuentes', shirtNumber: 35, team: 'CDBS', position: 'W', isInjured: false, isArchived: false, createdAt: '' },
    ];

    const session: Session = {
      id: 's_targets',
      title: 'Acceptance Baseline',
      type: 'training',
      date: '2026-11-20',
      time: '17:00',
      location: 'Pitch 1',
      team: 'CDBS',
      attendance: {},
      results: [
        { id: 'c1', sessionId: 's_targets', activityId: 'act_curve', playerId: 'p5', result: 5.38, unit: 'seconds', timestamp: '' },
        { id: 'c2', sessionId: 's_targets', activityId: 'act_curve', playerId: 'p99', result: 5.97, unit: 'seconds', timestamp: '' },
        { id: 'c3', sessionId: 's_targets', activityId: 'act_curve', playerId: 'p30', result: 6.00, unit: 'seconds', timestamp: '' },
        { id: 'b1', sessionId: 's_targets', activityId: 'act_beep', playerId: 'p9', result: 1005, unit: 'level-shuttle', timestamp: '' },
        { id: 'b2', sessionId: 's_targets', activityId: 'act_beep', playerId: 'p5', result: 909, unit: 'level-shuttle', timestamp: '' },
        { id: 'b3', sessionId: 's_targets', activityId: 'act_beep', playerId: 'p35', result: 408, unit: 'level-shuttle', timestamp: '' },
        { id: 'j1', sessionId: 's_targets', activityId: 'act_juggle', playerId: 'p35', result: 58, unit: 'reps', timestamp: '' },
        { id: 'j2', sessionId: 's_targets', activityId: 'act_juggle', playerId: 'p5', result: 43, unit: 'reps', timestamp: '' },
        { id: 'j3', sessionId: 's_targets', activityId: 'act_juggle', playerId: 'p9', result: 15, unit: 'reps', timestamp: '' },
      ],
      baseVersion: 1,
      updatedAt: '2026-11-20T17:00:00Z',
    };

    const summary = computeSquadReportSummary({
      players: testPlayers,
      sessions: [session],
      activities: [curveAct, beepAct, juggleAct],
      activeTeam: 'CDBS',
    });

    const panels = buildDrillAcceptanceTargets({
      summary,
      defaultCutoffPercent: 90,
      cutoffPercentByActivity: { act_juggle: 70 },
    });

    assert.equal(panels.length, 3);

    const curvePanel = panels.find((p) => p.activity.id === 'act_curve')!;
    assert.equal(curvePanel.thresholdScaleValue, 5.97);
    assert.equal(curvePanel.thresholdRuleText, '90% cutoff · ≤ 5.97 s');
    assert.equal(curvePanel.meetingCount, 2);
    assert.equal(curvePanel.totalCount, 3);
    assert.deepEqual(
      curvePanel.bars.map((b) => [b.displayLabel, b.meetsCutoff]),
      [
        ['#5 Nuñez', true],
        ['#99 Limin', true],
        ['#30 Cordova', false],
      ]
    );

    const beepPanel = panels.find((p) => p.activity.id === 'act_beep')!;
    assert.equal(beepPanel.thresholdScaleValue, 80);
    assert.equal(beepPanel.thresholdRuleText, '90% cutoff · ≥ 80 shuttles (9-8)');
    assert.equal(beepPanel.meetingCount, 2);
    assert.equal(beepPanel.bars[0].formattedValue, '10-5');
    assert.equal(beepPanel.bars[0].scaleValue, 88);

    const jugglePanel = panels.find((p) => p.activity.id === 'act_juggle')!;
    assert.equal(jugglePanel.thresholdScaleValue, 41);
    assert.equal(jugglePanel.thresholdRuleText, '70% cutoff · ≥ 41 touches');
    assert.equal(jugglePanel.meetingCount, 2);
    assert.equal(jugglePanel.axisUnitLabel, 'Touches · higher is better');

    const benchPanels = buildDrillAcceptanceTargets({
      summary,
      mode: 'benchmark_target',
    });
    const benchCurve = benchPanels.find((p) => p.activity.id === 'act_curve')!;
    assert.equal(benchCurve.thresholdScaleValue, 5.8);
    assert.equal(benchCurve.meetingCount, 1);
  });
});


