import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBenchmarkDelta,
  resolveBenchmark,
  isPersonalBest,
  generateRepeatingSessions,
  getNextBackoffDelay,
  exportToMachineReadableCsv,
  parseAndImportCsv,
  parseScoreInput,
  formatScoreOutput,
  calculateSessionAverage,
  getLatestMeasuredSession,
  getMeasuredSessionsForActivity,
  evaluateProgressDelta,
  buildSessionComparisonLeaderboard,
  formatScoreWithUnitLabel,
  getWinningRuleLabel,
  buildActivityTop5Preview,
  buildTeamProgressionSeries,
  TOP_PERFORMER_COLORS,
  computeFloatingTimerDockState,
  doesResultMatchActivity,
  resolveMatchingActivity,
  matchPlayerByWords,
  normalizeImportDate,
  matchActivityByWords,
  updateSessionResultValue,
  deleteSessionResultById,
  deleteActivityResultsData,
  inspectSessionDeletionImpact,
  deleteEntireSessionById,
  formatSessionColumnDate,
  normalizeImportUnit,
  repairCorruptedBeepTestSessions,
} from './coachMath';
import { Activity, Player, Session } from '../types/coach';

test('calculateBenchmarkDelta - lower is better (Sprint 10m)', () => {
  // Target: 1.75s, Result: 1.68s -> Hit! Delta: -0.07s
  const res = calculateBenchmarkDelta(1.68, 1.75, 'lower_is_better');
  assert.ok(res !== null);
  assert.equal(res.target, 1.75);
  assert.equal(res.delta, -0.07);
  assert.equal(res.isHit, true);
  assert.equal(res.formattedDelta, '-0.07');

  // Slower than benchmark: 1.82s vs 1.75s
  const slowRes = calculateBenchmarkDelta(1.82, 1.75, 'lower_is_better');
  assert.ok(slowRes !== null);
  assert.equal(slowRes.isHit, false);
  assert.equal(slowRes.delta, 0.07);
  assert.equal(slowRes.formattedDelta, '+0.07');
});

test('calculateBenchmarkDelta - higher is better (Vertical Jump)', () => {
  // Target: 45cm, Result: 50cm -> Hit! Delta: +5.00cm
  const res = calculateBenchmarkDelta(50, 45, 'higher_is_better');
  assert.ok(res !== null);
  assert.equal(res.target, 45);
  assert.equal(res.delta, 5);
  assert.equal(res.isHit, true);
  assert.equal(res.formattedDelta, '+5.00');

  // Below target: 40cm vs 45cm
  const lowRes = calculateBenchmarkDelta(40, 45, 'higher_is_better');
  assert.ok(lowRes !== null);
  assert.equal(lowRes.isHit, false);
  assert.equal(lowRes.delta, -5);
  assert.equal(lowRes.formattedDelta, '-5.00');
});

test('resolveBenchmark - priority of position over All Positions', () => {
  const activity: Activity = {
    id: 'act-1',
    name: '10m Sprint',
    category: 'Speed & Agility',
    unit: 'seconds',
    winningRule: 'lower_is_better',
    description: 'Sprint test',
    benchmarks: {
      'U16 Boys': {
        'All Positions': 1.80,
        'W': 1.72,
        'GK': 1.88,
      },
    },
  };

  // Specific position exists
  assert.equal(resolveBenchmark(activity, 'U16 Boys', 'W'), 1.72);
  assert.equal(resolveBenchmark(activity, 'U16 Boys', 'GK'), 1.88);
  // Falls back to All Positions for CB
  assert.equal(resolveBenchmark(activity, 'U16 Boys', 'CB'), 1.80);
});

test('isPersonalBest - checks lower is better and higher is better', () => {
  // Lower is better
  assert.equal(isPersonalBest(1.65, [1.70, 1.75, 1.80], 'lower_is_better'), true);
  assert.equal(isPersonalBest(1.72, [1.70, 1.75, 1.80], 'lower_is_better'), false);
  assert.equal(isPersonalBest(1.70, [], 'lower_is_better'), true);

  // Higher is better
  assert.equal(isPersonalBest(55, [50, 52, 48], 'higher_is_better'), true);
  assert.equal(isPersonalBest(49, [50, 52, 48], 'higher_is_better'), false);
});

test('getNextBackoffDelay - matches 1s, 3s, 7s requirement', () => {
  assert.equal(getNextBackoffDelay(1), 1000);
  assert.equal(getNextBackoffDelay(2), 3000);
  assert.equal(getNextBackoffDelay(3), 7000);
  assert.equal(getNextBackoffDelay(4), 15000);
});

test('generateRepeatingSessions - generates 3 weekly sessions without duplication', () => {
  const baseSession: Session = {
    id: 'sess-base',
    title: 'Tactical Pressing & Speed',
    type: 'training',
    date: '2026-11-10',
    time: '18:00',
    location: 'Pitch 1',
    team: 'U16 Boys',
    attendance: {},
    results: [],
    baseVersion: 1,
    updatedAt: new Date().toISOString(),
  };

  const existing = new Set<string>();
  existing.add('2026-11-10_U16 Boys_Tactical Pressing & Speed');

  const generated = generateRepeatingSessions(baseSession, 3, existing);
  assert.equal(generated.length, 3);
  assert.equal(generated[0].date, '2026-11-17');
  assert.equal(generated[1].date, '2026-11-24');
  assert.equal(generated[2].date, '2026-12-01');

  // If one of the dates already exists, it does not duplicate
  const existingWithCollision = new Set<string>();
  existingWithCollision.add('2026-11-24_U16 Boys_Tactical Pressing & Speed');
  const generatedWithCol = generateRepeatingSessions(baseSession, 3, existingWithCollision);
  assert.equal(generatedWithCol.length, 2);
});

test('exportToMachineReadableCsv - exact standardized header and formatting', () => {
  const player: Player = {
    id: 'p-1',
    name: 'Marcus Rashford',
    shirtNumber: 10,
    team: 'U16 Boys',
    position: 'W',
    isInjured: false,
    isArchived: false,
    createdAt: '2026-11-01',
  };

  const activity: Activity = {
    id: 'act-1',
    name: '10m Sprint',
    category: 'Speed & Agility',
    unit: 'seconds',
    winningRule: 'lower_is_better',
    description: '10m acceleration',
    benchmarks: {
      'U16 Boys': {
        W: 1.72,
      },
    },
  };

  const session: Session = {
    id: 'sess-1',
    title: 'Speed & Agility Assessment',
    type: 'training',
    date: '2026-11-05',
    time: '10:00',
    location: 'Training Ground Pitch A',
    team: 'U16 Boys',
    notes: 'Sunny, dry pitch',
    attendance: { 'p-1': 'Available' },
    results: [
      {
        id: 'r-1',
        sessionId: 'sess-1',
        activityId: 'act-1',
        playerId: 'p-1',
        result: 1.68,
        unit: 'seconds',
        timestamp: '2026-11-05T10:15:00Z',
      },
    ],
    baseVersion: 1,
    updatedAt: '2026-11-05T10:30:00Z',
  };

  const csv = exportToMachineReadableCsv([session], [player], [activity]);
  const lines = csv.split('\n');

  assert.equal(
    lines[0],
    'Player_ID,Name,Team,Position,Date,Session_Type,Activity,Result,Unit,Target_Benchmark,Benchmark_Delta,Session_Notes'
  );
  assert.equal(
    lines[1],
    'p-1,"Marcus Rashford","U16 Boys",W,2026-11-05,Training,"10m Sprint",1.68,seconds,1.72,-0.04,"Sunny, dry pitch"'
  );
});

test('parseAndImportCsv - parses flat CSV, creates new players, sessions and results', () => {
  const sampleCsv = `Player_ID,Name,Team,Position,Date,Session_Type,Activity,Result,Unit,Target_Benchmark,Benchmark_Delta,Session_Notes
"p-101","Kylian Mbappe","U16 Boys",ST,2026-11-02,Training,"10m Sprint",1.64,seconds,1.73,-0.09,"Pre-season sprint check"
"p-102","Eduardo Camavinga","U16 Boys",CM,2026-11-02,Training,"10m Sprint",1.76,seconds,1.80,-0.04,"Pre-season sprint check"
"","Warren Zaire-Emery","U16 Boys",CM,2026-11-03,Match,"Tactical Rating",8.5,rating_10,8.0,+0.50,"Derby fixture"`;

  const importResult = parseAndImportCsv(sampleCsv, [], [], []);
  assert.equal(importResult.success, true);
  assert.equal(importResult.playersImported, 3);
  assert.equal(importResult.sessionsImported, 2);
  assert.equal(importResult.resultsImported, 3);

  // Check players created
  const mbappe = importResult.updatedPlayers.find((p) => p.name === 'Kylian Mbappe');
  assert.ok(mbappe);
  assert.equal(mbappe?.position, 'ST');
  assert.equal(mbappe?.team, 'U16 Boys');

  // Check auto-generated player ID for blank ID
  const warren = importResult.updatedPlayers.find((p) => p.name === 'Warren Zaire-Emery');
  assert.ok(warren);
  assert.ok(warren?.id.startsWith('ply_imp_'));

  // Check sessions created
  assert.equal(importResult.updatedSessions.length, 2);
  const sprintSession = importResult.updatedSessions.find((s) => s.date === '2026-11-02');
  assert.ok(sprintSession);
  assert.equal(sprintSession?.results.length, 2);
});

test('Beep Test level-shuttle - parses 9-3 and ranks by level first then shuttle', () => {
  const score1 = parseScoreInput('9-3', 'level-shuttle');
  const score2 = parseScoreInput('9-8', 'level-shuttle');
  const score3 = parseScoreInput('10-1', 'level-shuttle');

  assert.equal(score1, 903);
  assert.equal(score2, 908);
  assert.equal(score3, 1001);

  // 10-1 > 9-8 > 9-3
  assert.ok(score3 > score2);
  assert.ok(score2 > score1);

  // Format back to string
  assert.equal(formatScoreOutput(903, 'level-shuttle'), '9-3');
  assert.equal(formatScoreOutput(1001, 'level-shuttle'), '10-1');
});

test('calculateSessionAverage - calculates mean of each measured player best attempt and excludes absences', () => {

  const testActivity: Activity = {
    id: 'act-sprint',
    name: '10m Sprint',
    category: 'Speed & Agility',
    unit: 'seconds',
    winningRule: 'lower_is_better',
    description: 'Sprint',
    benchmarks: {},
  };

  const testSession: Session = {
    id: 's-1',
    title: 'Testing Session',
    type: 'training',
    date: '2026-11-04',
    time: '18:00',
    location: 'Pitch',
    team: 'U16 Academy',
    attendance: {
      'p-1': 'Available',
      'p-2': 'Available',
      'p-3': 'Absent', // Absent player should be excluded
      'p-4': 'Available', // Has 0 score
    },
    results: [
      // Player 1: multiple attempts (1.85s, 1.75s) -> best is 1.75s
      { id: 'r1', sessionId: 's-1', activityId: 'act-sprint', playerId: 'p-1', result: 1.85, unit: 'seconds', timestamp: '' },
      { id: 'r2', sessionId: 's-1', activityId: 'act-sprint', playerId: 'p-1', result: 1.75, unit: 'seconds', timestamp: '' },
      // Player 2: single attempt (1.80s)
      { id: 'r3', sessionId: 's-1', activityId: 'act-sprint', playerId: 'p-2', result: 1.80, unit: 'seconds', timestamp: '' },
      // Player 3: result recorded before absence marked -> must be excluded!
      { id: 'r4', sessionId: 's-1', activityId: 'act-sprint', playerId: 'p-3', result: 1.65, unit: 'seconds', timestamp: '' },
    ],
    baseVersion: 1,
    updatedAt: '',
  };

  const avgResult = calculateSessionAverage(testSession, testActivity);
  assert.ok(avgResult !== null);
  // Player 1 best = 1.75, Player 2 best = 1.80 -> (1.75 + 1.80) / 2 = 1.775
  assert.equal(avgResult?.measuredPlayerCount, 2);
  assert.equal(avgResult?.average, 1.775);
  assert.equal(avgResult?.formatted, '1.78s');

  // getLatestMeasuredSession finds session
  const latest = getLatestMeasuredSession([testSession], 'act-sprint', 'U16 Academy');
  assert.equal(latest?.id, 's-1');
});

test('getMeasuredSessionsForActivity - filters team, excludes absent-only/invalid, sorts newest-first', () => {
  const sessions: Session[] = [
    {
      id: 's-old',
      title: 'Week 1 Sprint',
      type: 'training',
      date: '2026-10-20',
      time: '17:00',
      location: 'Pitch 1',
      team: 'CDBS',
      attendance: { 'p-1': 'Available' },
      results: [{ id: 'r1', sessionId: 's-old', activityId: 'act_10m', playerId: 'p-1', result: 1.82, unit: 'seconds', timestamp: '' }],
      baseVersion: 1,
      updatedAt: '',
    },
    {
      id: 's-invalid-only',
      title: 'False Starts',
      type: 'training',
      date: '2026-10-25',
      time: '17:00',
      location: 'Pitch 1',
      team: 'CDBS',
      attendance: { 'p-1': 'Absent' },
      results: [
        { id: 'r2', sessionId: 's-invalid-only', activityId: 'act_10m', playerId: 'p-1', result: 1.50, unit: 'seconds', timestamp: '', isInvalid: false },
      ],
      baseVersion: 1,
      updatedAt: '',
    },
    {
      id: 's-new',
      title: 'Week 2 Sprint',
      type: 'training',
      date: '2026-11-04',
      time: '18:00',
      location: 'Pitch 1',
      team: 'CDBS',
      attendance: { 'p-1': 'Available' },
      results: [{ id: 'r3', sessionId: 's-new', activityId: 'act_10m', playerId: 'p-1', result: 1.74, unit: 'seconds', timestamp: '' }],
      baseVersion: 1,
      updatedAt: '',
    },
    {
      id: 's-other-team',
      title: 'First Team Sprint',
      type: 'training',
      date: '2026-11-08',
      time: '18:00',
      location: 'Pitch 2',
      team: 'First Team',
      attendance: { 'p-99': 'Available' },
      results: [{ id: 'r4', sessionId: 's-other-team', activityId: 'act_10m', playerId: 'p-99', result: 1.66, unit: 'seconds', timestamp: '' }],
      baseVersion: 1,
      updatedAt: '',
    },
  ];

  const cdbsSessions = getMeasuredSessionsForActivity(sessions, 'act_10m', 'CDBS');
  assert.equal(cdbsSessions.length, 2);
  assert.equal(cdbsSessions[0].id, 's-new');
  assert.equal(cdbsSessions[1].id, 's-old');

  const allTeamSessions = getMeasuredSessionsForActivity(sessions, 'act_10m', 'All Teams');
  assert.equal(allTeamSessions.length, 3);
  assert.equal(allTeamSessions[0].id, 's-other-team');
});

test('buildSessionComparisonLeaderboard - lower_is_better sprint ranking, ties, and two-date delta', () => {
  const activity: Activity = {
    id: 'act_10m',
    name: '10m Sprint',
    category: 'Speed & Agility',
    unit: 'seconds',
    winningRule: 'lower_is_better',
    description: 'Sprint',
    benchmarks: {
      CDBS: {
        'All Positions': 1.80,
        W: 1.72,
      },
    },
  };

  const players: Player[] = [
    { id: 'p1', name: 'Player A', shirtNumber: 7, team: 'CDBS', position: 'W', isInjured: false, isArchived: false, createdAt: '' },
    { id: 'p2', name: 'Player B', shirtNumber: 9, team: 'CDBS', position: 'ST', isInjured: false, isArchived: false, createdAt: '' },
    { id: 'p3', name: 'Player C', shirtNumber: 4, team: 'CDBS', position: 'CB', isInjured: false, isArchived: false, createdAt: '' },
    { id: 'p4', name: 'Player D', shirtNumber: 11, team: 'CDBS', position: 'W', isInjured: false, isArchived: true, createdAt: '' }, // Archived player with historical data
  ];

  const compareSession: Session = {
    id: 'sess-prev',
    title: 'Baseline Sprint',
    type: 'training',
    date: '2026-10-28',
    time: '17:00',
    location: 'Pitch 1',
    team: 'CDBS',
    attendance: { p1: 'Available', p2: 'Available', p3: 'Available', p4: 'Available' },
    results: [
      { id: 'c1', sessionId: 'sess-prev', activityId: 'act_10m', playerId: 'p1', result: 1.78, unit: 'seconds', timestamp: '' },
      { id: 'c2', sessionId: 'sess-prev', activityId: 'act_10m', playerId: 'p2', result: 1.74, unit: 'seconds', timestamp: '' },
      { id: 'c3', sessionId: 'sess-prev', activityId: 'act_10m', playerId: 'p3', result: 1.84, unit: 'seconds', timestamp: '' },
    ],
    baseVersion: 1,
    updatedAt: '',
  };

  const primarySession: Session = {
    id: 'sess-curr',
    title: 'Follow-up Sprint',
    type: 'training',
    date: '2026-11-04',
    time: '17:00',
    location: 'Pitch 1',
    team: 'CDBS',
    attendance: { p1: 'Available', p2: 'Available', p3: 'Absent', p4: 'Available' },
    results: [
      // p1 took two attempts: 1.75s and 1.69s -> best is 1.69s (improved from 1.78s -> -0.09s)
      { id: 'n1', sessionId: 'sess-curr', activityId: 'act_10m', playerId: 'p1', result: 1.75, unit: 'seconds', timestamp: '' },
      { id: 'n2', sessionId: 'sess-curr', activityId: 'act_10m', playerId: 'p1', result: 1.69, unit: 'seconds', timestamp: '' },
      // p2 slowed: 1.76s (from 1.74s -> +0.02s)
      { id: 'n3', sessionId: 'sess-curr', activityId: 'act_10m', playerId: 'p2', result: 1.76, unit: 'seconds', timestamp: '' },
      // p3 marked Absent -> excluded
      { id: 'n4', sessionId: 'sess-curr', activityId: 'act_10m', playerId: 'p3', result: 1.60, unit: 'seconds', timestamp: '' },
      // p4 ties p2 at 1.76s with no baseline
      { id: 'n5', sessionId: 'sess-curr', activityId: 'act_10m', playerId: 'p4', result: 1.76, unit: 'seconds', timestamp: '' },
    ],
    baseVersion: 1,
    updatedAt: '',
  };

  const summary = buildSessionComparisonLeaderboard(primarySession, compareSession, activity, players);
  assert.equal(summary.entries.length, 3);
  assert.equal(summary.leader?.player.id, 'p1');

  // Rank 1: Player A (1.69s, improved by -0.09s, hits W target 1.72s)
  assert.equal(summary.entries[0].rank, 1);
  assert.equal(summary.entries[0].primaryValue, 1.69);
  assert.equal(summary.entries[0].formattedPrimary, '1.69s');
  assert.equal(summary.entries[0].formattedCompare, '1.78s');
  assert.equal(summary.entries[0].formattedProgressDelta, '-0.09s');
  assert.equal(summary.entries[0].progressDirection, 'improved');
  assert.equal(summary.entries[0].benchmarkHit, true);

  // Rank 2 (tied): Player B (#9) and Player D (#11) both at 1.76s
  assert.equal(summary.entries[1].rank, 2);
  assert.equal(summary.entries[1].player.id, 'p2');
  assert.equal(summary.entries[1].progressDirection, 'declined');
  assert.equal(summary.entries[1].formattedProgressDelta, '+0.02s');
  assert.equal(summary.entries[2].rank, 2);
  assert.equal(summary.entries[2].player.id, 'p4');
  assert.equal(summary.entries[2].compareValue, null);
  assert.equal(summary.entries[2].progressDirection, 'none');

  // Position filter: W only -> Player A and Player D
  const wingersOnly = buildSessionComparisonLeaderboard(primarySession, compareSession, activity, players, 'W');
  assert.equal(wingersOnly.entries.length, 2);
  assert.equal(wingersOnly.benchmarkTarget, 1.72);
});

test('buildSessionComparisonLeaderboard - level-shuttle Beep Test ranking and progress delta', () => {
  const beepActivity: Activity = {
    id: 'act_beep',
    name: 'Beep Test',
    category: 'Endurance',
    unit: 'level-shuttle',
    winningRule: 'higher_is_better',
    description: 'Beep',
    benchmarks: { CDBS: { 'All Positions': 905 } },
  };

  const players: Player[] = [
    { id: 'p1', name: 'Midfielder', shirtNumber: 8, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '' },
    { id: 'p2', name: 'Keeper', shirtNumber: 1, team: 'CDBS', position: 'GK', isInjured: false, isArchived: false, createdAt: '' },
  ];

  const prev: Session = {
    id: 's1',
    title: 'Prev Beep',
    type: 'training',
    date: '2026-10-15',
    time: '17:00',
    location: 'Pitch',
    team: 'CDBS',
    attendance: { p1: 'Available', p2: 'Available' },
    results: [
      { id: 'r1', sessionId: 's1', activityId: 'act_beep', playerId: 'p1', result: 905, unit: 'level-shuttle', timestamp: '' },
      { id: 'r2', sessionId: 's1', activityId: 'act_beep', playerId: 'p2', result: 804, unit: 'level-shuttle', timestamp: '' },
    ],
    baseVersion: 1,
    updatedAt: '',
  };

  const curr: Session = {
    id: 's2',
    title: 'Curr Beep',
    type: 'training',
    date: '2026-11-01',
    time: '17:00',
    location: 'Pitch',
    team: 'CDBS',
    attendance: { p1: 'Available', p2: 'Available' },
    results: [
      { id: 'r3', sessionId: 's2', activityId: 'act_beep', playerId: 'p1', result: 1002, unit: 'level-shuttle', timestamp: '' },
      { id: 'r4', sessionId: 's2', activityId: 'act_beep', playerId: 'p2', result: 806, unit: 'level-shuttle', timestamp: '' },
    ],
    baseVersion: 1,
    updatedAt: '',
  };

  const summary = buildSessionComparisonLeaderboard(curr, prev, beepActivity, players);
  assert.equal(summary.entries.length, 2);
  assert.equal(summary.entries[0].player.id, 'p1');
  assert.equal(summary.entries[0].formattedPrimary, '10-2');
  assert.equal(summary.entries[0].formattedCompare, '9-5');
  assert.equal(summary.entries[0].formattedProgressDelta, '+1 lvl');
  assert.equal(summary.entries[0].progressDirection, 'improved');
  assert.equal(summary.entries[1].formattedProgressDelta, '+2 sht');
  assert.equal(summary.entries[1].progressDirection, 'improved');

  // Empty fallback
  const empty = buildSessionComparisonLeaderboard(null, null, beepActivity, players);
  assert.equal(empty.entries.length, 0);
  assert.equal(empty.leader, null);
  assert.equal(evaluateProgressDelta(10, null, 'cm', 'higher_is_better').direction, 'none');
});

test('formatScoreWithUnitLabel and getWinningRuleLabel display explicit parameter units', () => {
  assert.equal(formatScoreWithUnitLabel(5.76, 'seconds'), '5.76 seconds');
  assert.equal(formatScoreWithUnitLabel(903, 'level-shuttle'), '9-3 level-shuttle');
  assert.equal(formatScoreWithUnitLabel(46, 'cm'), '46.0 cm');
  assert.equal(formatScoreWithUnitLabel(12, 'reps'), '12 reps');
  assert.equal(getWinningRuleLabel('lower_is_better', 'seconds'), 'seconds · Lower is better');
  assert.equal(getWinningRuleLabel('higher_is_better', 'level-shuttle'), 'level-shuttle · Higher is better');
});

test('buildActivityTop5Preview returns Top 5 ranked performers, MM/DD dates, and unit ticks', () => {
  const act: Activity = {
    id: 'act_curve_20m',
    name: 'Curve 20m',
    category: 'Speed & Agility',
    unit: 'seconds',
    winningRule: 'lower_is_better',
    description: '20m curved sprint',
    benchmarks: {},
  };

  const players: Player[] = [
    { id: 'p1', name: 'Xavi Serrano', shirtNumber: 67, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '' },
    { id: 'p2', name: 'Eurwyn Tagum', shirtNumber: 10, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '' },
    { id: 'p3', name: 'Johann Cordova', shirtNumber: 31, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '' },
    { id: 'p4', name: 'Kian Cordova', shirtNumber: 30, team: 'CDBS', position: 'CB', isInjured: false, isArchived: false, createdAt: '' },
    { id: 'p5', name: 'Rowan Limin', shirtNumber: 99, team: 'CDBS', position: 'CB', isInjured: false, isArchived: false, createdAt: '' },
    { id: 'p6', name: 'Noah Non', shirtNumber: 11, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '' },
  ];

  const sess1: Session = {
    id: 's1',
    title: 'Nov 04 Session',
    type: 'training',
    date: '2026-11-04',
    time: '17:00',
    location: 'Pitch 1',
    team: 'CDBS',
    attendance: { p1: 'Available', p2: 'Available', p3: 'Available', p4: 'Available', p5: 'Available', p6: 'Available' },
    results: [
      { id: 'r1', sessionId: 's1', activityId: 'act_curve_20m', playerId: 'p1', result: 5.76, unit: 'seconds', timestamp: '' },
      { id: 'r2', sessionId: 's1', activityId: 'act_curve_20m', playerId: 'p2', result: 5.84, unit: 'seconds', timestamp: '' },
      { id: 'r3', sessionId: 's1', activityId: 'act_curve_20m', playerId: 'p3', result: 5.97, unit: 'seconds', timestamp: '' },
      { id: 'r4', sessionId: 's1', activityId: 'act_curve_20m', playerId: 'p4', result: 6.00, unit: 'seconds', timestamp: '' },
      { id: 'r5', sessionId: 's1', activityId: 'act_curve_20m', playerId: 'p5', result: 6.02, unit: 'seconds', timestamp: '' },
      { id: 'r6', sessionId: 's1', activityId: 'act_curve_20m', playerId: 'p6', result: 6.18, unit: 'seconds', timestamp: '' },
    ],
    baseVersion: 1,
    updatedAt: '',
  };

  const preview = buildActivityTop5Preview([sess1], act, players, 'CDBS');
  assert.equal(preview.sessions.length, 1);
  assert.equal(preview.sessions[0].shortDate, '11/04');
  assert.equal(preview.performers.length, 5);
  assert.equal(preview.performers[0].rank, 1);
  assert.equal(preview.performers[0].player.name, 'Xavi Serrano');
  assert.equal(preview.performers[0].formattedWithUnit, '5.76 seconds');
  assert.equal(preview.performers[0].colorHex, TOP_PERFORMER_COLORS[0]);
  assert.equal(preview.performers[4].player.name, 'Rowan Limin');
  assert.equal(preview.performers[4].formattedWithUnit, '6.02 seconds');
  assert.ok(preview.yMin < 5.76 && preview.yMax > 6.02);

  // Team progression series across two sessions
  const sess2: Session = {
    ...sess1,
    id: 's2',
    date: '2026-11-11',
    results: [
      { id: 'r7', sessionId: 's2', activityId: 'act_curve_20m', playerId: 'p1', result: 5.70, unit: 'seconds', timestamp: '' },
      { id: 'r8', sessionId: 's2', activityId: 'act_curve_20m', playerId: 'p2', result: 5.80, unit: 'seconds', timestamp: '' },
    ],
  };

  const progression = buildTeamProgressionSeries([sess2, sess1], act, 'CDBS');
  assert.equal(progression.points.length, 2);
  assert.equal(progression.points[0].shortDate, '11/04');
  assert.equal(progression.points[1].shortDate, '11/11');
  assert.ok(progression.yMin < progression.yMax);

  // Empty state when no sessions exist
  const emptyPreview = buildActivityTop5Preview([], act, players, 'CDBS');
  assert.equal(emptyPreview.sessions.length, 0);
  assert.equal(emptyPreview.performers.length, 0);
});

test('buildActivityTop5Preview formats level-shuttle ticks and Top 5 entries cleanly', () => {
  const beepAct: Activity = {
    id: 'act_beep_test',
    name: '20m Beep Test',
    category: 'Endurance',
    unit: 'level-shuttle',
    winningRule: 'higher_is_better',
    description: '20m beep test',
    benchmarks: {},
  };

  const players: Player[] = [
    { id: 'p1', name: 'Eurwyn Tagum', shirtNumber: 10, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '' },
    { id: 'p2', name: 'Xavi Serrano', shirtNumber: 67, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '' },
  ];

  const sess: Session = {
    id: 's_beep_1',
    title: 'Beep Baseline',
    type: 'training',
    date: '2026-11-11',
    time: '17:00',
    location: 'Pitch 1',
    team: 'CDBS',
    attendance: { p1: 'Available', p2: 'Available' },
    results: [
      { id: 'b1', sessionId: 's_beep_1', activityId: 'act_beep_test', playerId: 'p1', result: 1002, unit: 'level-shuttle', timestamp: '' },
      { id: 'b2', sessionId: 's_beep_1', activityId: 'act_beep_test', playerId: 'p2', result: 907, unit: 'level-shuttle', timestamp: '' },
    ],
    baseVersion: 1,
    updatedAt: '',
  };

  const preview = buildActivityTop5Preview([sess], beepAct, players, 'CDBS');
  assert.equal(preview.performers[0].formattedWithUnit, '10-2 level-shuttle');
  assert.equal(preview.performers[1].formattedWithUnit, '9-7 level-shuttle');
  for (const tick of preview.yTicks) {
    assert.match(tick, /^\d+-\d+$/);
  }

  // Averaging across level boundary (e.g., 10-2 and 8-9 -> ~9-5, never 9-45 or 8-85)
  const mixedSess: Session = {
    ...sess,
    id: 's_beep_mixed',
    results: [
      { id: 'b1', sessionId: 's_beep_mixed', activityId: 'act_beep_test', playerId: 'p1', result: 1002, unit: 'level-shuttle', timestamp: '' },
      { id: 'b2', sessionId: 's_beep_mixed', activityId: 'act_beep_test', playerId: 'p2', result: 809, unit: 'level-shuttle', timestamp: '' },
    ],
  };
  const avgBeep = calculateSessionAverage(mixedSess, beepAct);
  assert.ok(avgBeep !== null);
  assert.equal(avgBeep?.formatted, '9-6');
  const progBeep = buildTeamProgressionSeries([mixedSess], beepAct, 'CDBS');
  assert.equal(progBeep.points[0].formatted, '9-6');
  assert.ok(progBeep.points[0].chartValue >= 9 && progBeep.points[0].chartValue < 10);
});

test('computeFloatingTimerDockState docks only after timer card scrolls past header', () => {
  // Card still clearly visible below 88px header
  const visible = computeFloatingTimerDockState({
    cardBottom: 420,
    headerBottom: 88,
  });
  assert.equal(visible.isDocked, false);
  assert.equal(visible.topPx, 96);

  // Card bottom scrolled up into header zone -> dock floating bar cleanly below header
  const docked = computeFloatingTimerDockState({
    cardBottom: 110,
    headerBottom: 88,
  });
  assert.equal(docked.isDocked, true);
  assert.equal(docked.topPx, 96);

  // Simulator frame offset subtraction
  const framed = computeFloatingTimerDockState({
    cardBottom: 120,
    headerBottom: 140,
    frameTop: 40,
  });
  assert.equal(framed.isDocked, true);
  assert.equal(framed.topPx, 108);
});

test('doesResultMatchActivity & resolveMatchingActivity match act_10m_sprint results to custom 10m Sprint activity', () => {
  const customSprint: Activity = {
    id: 'act_1794820974687_0f2a',
    name: '10m Sprint',
    category: 'Speed & Agility',
    unit: 'seconds',
    winningRule: 'lower_is_better',
    description: '10-meter sprint',
    benchmarks: { CDBS: { 'All Positions': 1.85 } },
  };
  const curveAct: Activity = {
    id: 'act_curve_20m',
    name: 'Curve 20m',
    category: 'Speed & Agility',
    unit: 'seconds',
    winningRule: 'lower_is_better',
    description: 'Curve 20m',
    benchmarks: {},
  };

  assert.equal(doesResultMatchActivity('act_10m_sprint', customSprint), true);
  assert.equal(doesResultMatchActivity('act_10m_sprint', curveAct), false);
  assert.equal(resolveMatchingActivity('act_10m_sprint', [curveAct, customSprint])?.id, customSprint.id);

  const players: Player[] = [
    { id: 'p1', name: 'Xavi Serrano', shirtNumber: 67, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '' },
  ];
  const session: Session = {
    id: 'sess_alias',
    title: 'Nov Sprint Session',
    type: 'training',
    date: '2026-11-12',
    time: '17:00',
    location: 'Pitch 1',
    team: 'CDBS',
    attendance: { p1: 'Available' },
    results: [
      { id: 'r_alias', sessionId: 'sess_alias', activityId: 'act_10m_sprint', playerId: 'p1', result: 1.72, unit: 'seconds', timestamp: '' },
    ],
    baseVersion: 1,
    updatedAt: '',
  };

  assert.equal(getMeasuredSessionsForActivity([session], customSprint, 'CDBS').length, 1);
  assert.equal(calculateSessionAverage(session, customSprint)?.formatted, '1.72s');
  const preview = buildActivityTop5Preview([session], customSprint, players, 'CDBS');
  assert.equal(preview.performers.length, 1);
  assert.equal(preview.performers[0].formattedWithUnit, '1.72 seconds');
  const prog = buildTeamProgressionSeries([session], customSprint, 'CDBS');
  assert.equal(prog.points.length, 1);
  const csv = exportToMachineReadableCsv([session], players, [curveAct, customSprint]);
  assert.ok(csv.includes('"10m Sprint",1.72,seconds,1.85,-0.13'));
});

test('CSV word matching matches player names (diacritics/reordered), dates, activities, and overwrites existing data', () => {
  const players: Player[] = [
    { id: 'p_calix', name: 'Calix Nuñez', shirtNumber: 12, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '' },
    { id: 'p_soliman', name: 'Jonathan Soliman', shirtNumber: 8, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '' },
    { id: 'p_johann', name: 'Johann Cordova', shirtNumber: 31, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '' },
    { id: 'p_kian', name: 'Kian Cordova', shirtNumber: 30, team: 'CDBS', position: 'CB', isInjured: false, isArchived: false, createdAt: '' },
  ];

  const activities: Activity[] = [
    {
      id: 'act_10m',
      name: '10m Sprint',
      category: 'Speed & Agility',
      unit: 'seconds',
      winningRule: 'lower_is_better',
      description: '10m Sprint',
      benchmarks: { CDBS: { 'All Positions': 1.8 } },
    },
    {
      id: 'act_beep',
      name: '20m Beep Test',
      category: 'Endurance',
      unit: 'level-shuttle',
      winningRule: 'higher_is_better',
      description: '20m Beep Test',
      benchmarks: { CDBS: { 'All Positions': 905 } },
    },
  ];

  // Ensure surname collision guard works
  assert.equal(matchPlayerByWords('Calix Nunez', 'CDBS', players)?.id, 'p_calix');
  assert.equal(matchPlayerByWords('Soliman, Jonathan', undefined, players)?.id, 'p_soliman');
  assert.equal(matchPlayerByWords('Alex Cordova', 'CDBS', players), undefined);
  assert.equal(normalizeImportDate('11/12/2026'), '2026-11-12');
  assert.equal(normalizeImportDate('2026/11/5'), '2026-11-05');
  assert.equal(matchActivityByWords('Sprint 10m', activities)?.id, 'act_10m');
  assert.equal(matchActivityByWords('20m Sprint', activities), undefined); // 20m != 10m distance guard

  const existingSession: Session = {
    id: 'sess_existing',
    title: 'Nov 12 Field Testing',
    type: 'training',
    date: '2026-11-12',
    time: '17:00',
    location: 'Pitch 1',
    team: 'CDBS',
    attendance: { p_calix: 'Available', p_soliman: 'Available' },
    results: [
      { id: 'r_old_calix', sessionId: 'sess_existing', activityId: 'act_10m', playerId: 'p_calix', result: 1.92, unit: 'seconds', timestamp: '' },
      { id: 'r_old_soliman_beep', sessionId: 'sess_existing', activityId: 'act_beep', playerId: 'p_soliman', result: 902, unit: 'level-shuttle', timestamp: '' },
    ],
    baseVersion: 1,
    updatedAt: '2026-11-12T17:00:00Z',
  };

  const csv = `Name,Date,Activity,Result
"Calix Nunez",11/12/2026,"Sprint 10m",1.74
"Calix Nunez",2026-11-12,"10m Sprint",1.71
"Soliman, Jonathan",11/12/2026,"Beep Test",9-8`;

  const res = parseAndImportCsv(csv, players, [existingSession], activities, { defaultTeam: 'CDBS' });
  assert.equal(res.success, true);
  assert.equal(res.playersImported, 0);
  assert.equal(res.sessionsImported, 0);
  assert.equal(res.resultsOverwritten, 2);
  assert.equal(res.resultsImported, 3);
  assert.equal(res.updatedSessions.length, 1);

  const updatedSess = res.updatedSessions[0];
  // Old Calix 1.92s and Soliman 9-2 overwritten; two new Calix CSV attempts retained + Soliman 9-8
  const calixResults = updatedSess.results.filter((r) => r.playerId === 'p_calix' && r.activityId === 'act_10m');
  assert.equal(calixResults.length, 2);
  assert.deepEqual(calixResults.map((r) => r.result), [1.74, 1.71]);
  assert.equal(calixResults[1].targetHit, true);

  const solimanBeep = updatedSess.results.filter((r) => r.playerId === 'p_soliman' && r.activityId === 'act_beep');
  assert.equal(solimanBeep.length, 1);
  assert.equal(solimanBeep[0].result, 908);
});

test('updateSessionResultValue, deleteSessionResultById, and deleteActivityResultsData mutate sessions cleanly', () => {
  const players: Player[] = [
    { id: 'p1', name: 'Player One', shirtNumber: 10, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '' },
  ];
  const actSprint: Activity = {
    id: 'act_10m',
    name: '10m Sprint',
    category: 'Speed & Agility',
    unit: 'seconds',
    winningRule: 'lower_is_better',
    description: 'Sprint',
    benchmarks: { CDBS: { 'All Positions': 1.8 } },
  };
  const actJuggles: Activity = {
    id: 'act_juggles',
    name: 'Juggles',
    category: 'Technical',
    unit: 'count',
    winningRule: 'higher_is_better',
    description: 'Juggles',
    benchmarks: {},
  };

  const sessions: Session[] = [
    {
      id: 's1',
      title: 'Session 1',
      type: 'training',
      date: '2026-11-01',
      time: '17:00',
      location: 'Pitch 1',
      team: 'CDBS',
      attendance: { p1: 'Available' },
      results: [
        { id: 'r1', sessionId: 's1', activityId: 'act_10m', playerId: 'p1', result: 1.9, unit: 'seconds', timestamp: '' },
        { id: 'r2', sessionId: 's1', activityId: 'act_juggles', playerId: 'p1', result: 45, unit: 'count', timestamp: '' },
      ],
      baseVersion: 1,
      updatedAt: '2026-11-01T17:00:00Z',
    },
    {
      id: 's2',
      title: 'Session 2',
      type: 'training',
      date: '2026-11-08',
      time: '17:00',
      location: 'Pitch 1',
      team: 'CDBS',
      attendance: { p1: 'Available' },
      results: [
        { id: 'r3', sessionId: 's2', activityId: 'act_10m_sprint', playerId: 'p1', result: 1.75, unit: 'seconds', timestamp: '' },
      ],
      baseVersion: 2,
      updatedAt: '2026-11-08T17:00:00Z',
    },
  ];

  // Edit r1
  const edited = updateSessionResultValue(sessions, {
    sessionId: 's1',
    resultId: 'r1',
    rawValue: '1.76',
    activity: actSprint,
    players,
    nowIso: '2026-11-24T10:00:00Z',
  });
  assert.equal(edited[0].results[0].result, 1.76);
  assert.equal(edited[0].results[0].targetHit, true);
  assert.equal(edited[0].baseVersion, 2);

  // Delete r2
  const afterSingleDel = deleteSessionResultById(edited, 's1', 'r2', '2026-11-24T10:01:00Z');
  assert.equal(afterSingleDel[0].results.length, 1);
  assert.equal(afterSingleDel[0].baseVersion, 3);

  // Clear sprint data across all sessions (both act_10m and alias act_10m_sprint)
  const cleared = deleteActivityResultsData(afterSingleDel, actSprint, [actSprint, actJuggles], {
    nowIso: '2026-11-24T10:02:00Z',
  });
  assert.equal(cleared.removedCount, 2);
  assert.equal(cleared.affectedSessionCount, 2);
  assert.equal(cleared.updatedSessions[0].results.length, 0);
  assert.equal(cleared.updatedSessions[1].results.length, 0);
});

test('inspectSessionDeletionImpact and deleteEntireSessionById distinguish single-drill vs multi-drill sessions cleanly', () => {
  const actSprint: Activity = {
    id: 'act_10m',
    name: '10m Sprint',
    category: 'Speed & Agility',
    unit: 'seconds',
    winningRule: 'lower_is_better',
    description: '10m',
    benchmarks: {},
  };
  const actJuggles: Activity = {
    id: 'act_juggles',
    name: 'Juggles',
    category: 'Technical',
    unit: 'count',
    winningRule: 'higher_is_better',
    description: 'Juggles',
    benchmarks: {},
  };

  const sessions: Session[] = [
    {
      id: 'sess_mixed',
      title: 'Mixed Session',
      type: 'training',
      date: '2026-11-12',
      time: '17:00',
      location: 'Pitch 1',
      team: 'CDBS',
      attendance: { p1: 'Available' },
      results: [
        { id: 'r1', sessionId: 'sess_mixed', activityId: 'act_10m', playerId: 'p1', result: 1.82, unit: 'seconds', timestamp: '' },
        { id: 'r2', sessionId: 'sess_mixed', activityId: 'act_juggles', playerId: 'p1', result: 35, unit: 'count', timestamp: '' },
      ],
      baseVersion: 1,
      updatedAt: '',
    },
    {
      id: 'sess_accidental',
      title: 'Accidental Session',
      type: 'training',
      date: '2026-11-15',
      time: '17:00',
      location: 'Pitch 1',
      team: 'CDBS',
      attendance: { p1: 'Available' },
      results: [
        { id: 'r3', sessionId: 'sess_accidental', activityId: 'act_10m', playerId: 'p1', result: 1.99, unit: 'seconds', timestamp: '' },
      ],
      baseVersion: 1,
      updatedAt: '',
    },
  ];

  const mixedImpact = inspectSessionDeletionImpact(sessions[0], actSprint, [actSprint, actJuggles]);
  assert.equal(mixedImpact.totalResultsCount, 2);
  assert.equal(mixedImpact.targetActivityResultsCount, 1);
  assert.equal(mixedImpact.otherActivityResultsCount, 1);

  const accidentalImpact = inspectSessionDeletionImpact(sessions[1], actSprint, [actSprint, actJuggles]);
  assert.equal(accidentalImpact.totalResultsCount, 1);
  assert.equal(accidentalImpact.targetActivityResultsCount, 1);
  assert.equal(accidentalImpact.otherActivityResultsCount, 0);

  const afterDelete = deleteEntireSessionById(sessions, 'sess_accidental');
  assert.equal(afterDelete.length, 1);
  assert.equal(afterDelete[0].id, 'sess_mixed');
});

test('formatSessionColumnDate formats ISO and slash dates cleanly without /2026 truncation', () => {
  assert.equal(formatSessionColumnDate('2026-11-04'), '11-04');
  assert.equal(formatSessionColumnDate('2026-11-11'), '11-11');
  assert.equal(formatSessionColumnDate('10/28/2026'), '10/28');
  assert.equal(formatSessionColumnDate('9/4/2026'), '09/04');
  assert.equal(formatSessionColumnDate(''), 'No Date');
});

test('Beep Test CSV roundtrip, score translation, unit inference, and double-encoded repair', () => {
  assert.equal(parseScoreInput('903', 'level-shuttle'), 903);
  assert.equal(parseScoreInput('710', 'level-shuttle'), 710);
  assert.equal(parseScoreInput('1005', 'level-shuttle'), 1005);
  assert.equal(parseScoreInput('90300', 'level-shuttle'), 903);
  assert.equal(parseScoreInput('903-0', 'level-shuttle'), 903);
  assert.equal(parseScoreInput('7.10', 'level-shuttle'), 710);
  assert.equal(parseScoreInput('Level 10-2', 'level-shuttle'), 1002);
  assert.equal(parseScoreInput('9', 'level-shuttle'), 900);

  assert.equal(normalizeImportUnit('level_shuttle', 'Beep Test', '9-3'), 'level-shuttle');
  assert.equal(normalizeImportUnit('', '20m Beep Test', '9-3'), 'level-shuttle');
  assert.equal(normalizeImportUnit('sec', '20m Sprint', '3.45s'), 'seconds');

  const csv = `Name,Team,Date,Activity,Result,Unit,Target_Benchmark
Zsigmund,CDBS,2026-06-11,20m Beep Test,903,level-shuttle,9-5
Jonathan Soliman,CDBS,2026-11-17,20m Beep Test,802,,
Eurwyn Tagum,CDBS,2026-11-17,Beep Test,7.10,beep,
Noah Non,CDBS,2026-11-17,20m Beep Test,40500,level-shuttle,
Nathan Ayon-Ayon,CDBS,2026-11-17,20m Beep Test,1005-0,level-shuttle,
Gabriel Grajo,CDBS,2026-11-17,Curve 20m,6.28s,s,6.20s`;

  const res = parseAndImportCsv(csv, [], [], []);
  assert.equal(res.success, true);
  assert.equal(res.resultsImported, 6);

  const beepAct = res.updatedActivities.find((a) => a.name.toLowerCase().includes('beep'));
  assert.ok(beepAct);
  assert.equal(beepAct?.unit, 'level-shuttle');
  assert.equal(beepAct?.benchmarks?.CDBS?.['All Positions'], 905);

  const junSess = res.updatedSessions.find((s) => s.date === '2026-06-11');
  assert.ok(junSess);
  assert.equal(junSess?.results[0].result, 903);
  assert.equal(formatScoreOutput(junSess!.results[0].result, 'level-shuttle'), '9-3');

  const novSess = res.updatedSessions.find((s) => s.date === '2026-11-17');
  assert.ok(novSess);
  const novBeepVals = novSess!.results
    .filter((r) => r.unit === 'level-shuttle')
    .map((r) => formatScoreOutput(r.result, 'level-shuttle'));
  assert.deepEqual(novBeepVals, ['8-2', '7-10', '4-5', '10-5']);

  const novCurve = novSess!.results.find((r) => r.unit === 'seconds');
  assert.equal(novCurve?.result, 6.28);

  // Also test repairCorruptedBeepTestSessions on previously corrupted stored sessions
  const corruptedSessions: Session[] = [
    {
      id: 'sess_corrupt',
      title: 'Jersey #9',
      type: 'training',
      date: '2026-06-11',
      time: '17:00',
      location: 'Pitch',
      team: 'CDBS',
      attendance: {},
      results: [
        { id: 'rc1', sessionId: 'sess_corrupt', activityId: 'act_beep', playerId: 'p1', result: 90300, unit: 'level-shuttle', timestamp: '' },
        { id: 'rc2', sessionId: 'sess_corrupt', activityId: 'act_beep', playerId: 'p2', result: 71000, unit: 'level-shuttle', timestamp: '' },
        { id: 'rc3', sessionId: 'sess_corrupt', activityId: 'act_beep', playerId: 'p3', result: 903, unit: 'level-shuttle', timestamp: '' },
      ],
      baseVersion: 1,
      updatedAt: '',
    },
  ];
  const repaired = repairCorruptedBeepTestSessions(corruptedSessions, [
    { id: 'act_beep', name: '20m Beep Test', category: 'Endurance', unit: 'level-shuttle', winningRule: 'higher_is_better', description: '', benchmarks: {} },
  ]);
  assert.equal(repaired.changed, true);
  assert.equal(repaired.sessions[0].results[0].result, 903);
  assert.equal(repaired.sessions[0].results[1].result, 710);
  assert.equal(repaired.sessions[0].results[2].result, 903);

  // Verify CSV export outputs "9-1" and "9-5" (number-number, not 901 / 905) and roundtrips cleanly
  const beepExportAct: Activity = {
    id: 'act_beep_exp',
    name: '20m Beep Test',
    category: 'Endurance',
    unit: 'level-shuttle',
    winningRule: 'higher_is_better',
    description: 'Beep test',
    benchmarks: { CDBS: { 'All Positions': 905 } },
  };
  const beepExportPlayer: Player = {
    id: 'ply_exp_1',
    name: 'Zsigmund Laguidao',
    shirtNumber: 1,
    team: 'CDBS',
    position: 'GK',
    isInjured: false,
    isArchived: false,
    createdAt: '',
  };
  const beepExportSession: Session = {
    id: 'sess_exp_1',
    title: 'Beep Session',
    type: 'training',
    date: '2026-11-17',
    time: '17:00',
    location: 'Pitch',
    team: 'CDBS',
    attendance: { ply_exp_1: 'Available' },
    results: [
      { id: 'rexp1', sessionId: 'sess_exp_1', activityId: 'act_beep_exp', playerId: 'ply_exp_1', result: 901, unit: 'level-shuttle', timestamp: '' },
    ],
    baseVersion: 1,
    updatedAt: '',
  };
  const exportedBeepCsv = exportToMachineReadableCsv([beepExportSession], [beepExportPlayer], [beepExportAct]);
  assert.ok(exportedBeepCsv.includes(',9-1,level-shuttle,9-5,'));
  assert.ok(!exportedBeepCsv.includes(',901,'));
  const reimported = parseAndImportCsv(exportedBeepCsv, [beepExportPlayer], [], [beepExportAct]);
  assert.equal(reimported.success, true);
  assert.equal(reimported.updatedSessions[0].results[0].result, 901);
  assert.equal(formatScoreOutput(reimported.updatedSessions[0].results[0].result, 'level-shuttle'), '9-1');
});

test('formatScoreOutput and calculateSessionAverage limit numeric decimals to max 2 places', () => {
  assert.equal(formatScoreOutput(17.636363636363637, 'reps'), '17.64');
  assert.equal(formatScoreOutput(58, 'reps'), '58');
  assert.equal(formatScoreOutput(17.5, 'reps'), '17.5');
  assert.equal(formatScoreOutput(46.6666, 'cm'), '46.67cm');
  assert.equal(formatScoreOutput(66.6666, '%'), '66.67%');
  assert.equal(formatScoreOutput(12.3456, 'm'), '12.35m');

  const jugglingAct: Activity = {
    id: 'act_juggle_test',
    name: 'Juggling',
    category: 'Technical',
    unit: 'reps',
    winningRule: 'higher_is_better',
    description: '',
    benchmarks: {},
  };
  const sess: Session = {
    id: 's_juggle_avg',
    title: 'Juggling',
    type: 'training',
    date: '2026-11-24',
    time: '17:00',
    location: 'Pitch',
    team: 'CDBS',
    attendance: { p1: 'Available', p2: 'Available', p3: 'Available' },
    results: [
      { id: 'r1', sessionId: 's_juggle_avg', activityId: 'act_juggle_test', playerId: 'p1', result: 58, unit: 'reps', timestamp: '' },
      { id: 'r2', sessionId: 's_juggle_avg', activityId: 'act_juggle_test', playerId: 'p2', result: 10, unit: 'reps', timestamp: '' },
      { id: 'r3', sessionId: 's_juggle_avg', activityId: 'act_juggle_test', playerId: 'p3', result: 11, unit: 'reps', timestamp: '' },
    ],
    baseVersion: 1,
    updatedAt: '',
  };
  // (58 + 10 + 11) / 3 = 26.3333333333 -> '26.33'
  const avg = calculateSessionAverage(sess, jugglingAct);
  assert.equal(avg?.formatted, '26.33');
});
