import test from 'node:test';
import assert from 'node:assert/strict';
import { Activity, Session } from '../types/coach';
import {
  buildPlayerMetricSparkline,
  getAvailableSparklineMetrics,
} from './squadSparkline';

const sprintActivity: Activity = {
  id: 'act_curve_20m',
  name: 'Curve 20m',
  category: 'Speed & Agility',
  unit: 'seconds',
  winningRule: 'lower_is_better',
  description: '20m curved sprint',
  benchmarks: {},
};

const beepActivity: Activity = {
  id: 'act_beep_test',
  name: '20m Beep Test',
  category: 'Endurance',
  unit: 'level-shuttle',
  winningRule: 'higher_is_better',
  description: 'Multi-stage fitness test',
  benchmarks: {},
};

const unusedActivity: Activity = {
  id: 'act_unused',
  name: 'Vertical Jump',
  category: 'Strength',
  unit: 'cm',
  winningRule: 'higher_is_better',
  description: 'Countermovement jump',
  benchmarks: {},
};

function makeSession(
  id: string,
  date: string,
  results: Array<{ activityId: string; playerId: string; result: number; unit: Activity['unit'] }>
): Session {
  return {
    id,
    title: `Session ${date}`,
    type: 'training',
    date,
    time: '18:00',
    location: 'Main Pitch',
    team: 'CDBS',
    attendance: {},
    results: results.map((r, idx) => ({
      id: `${id}_r_${idx}`,
      sessionId: id,
      activityId: r.activityId,
      playerId: r.playerId,
      result: r.result,
      unit: r.unit,
      timestamp: `${date}T18:30:00Z`,
    })),
    baseVersion: 1,
    updatedAt: `${date}T19:00:00Z`,
  };
}

test('buildPlayerMetricSparkline - limits to last 5 sessions chronologically, picks best per session, and evaluates lower_is_better trend', () => {
  // 6 sessions out of order; oldest (2026-10-01) must be dropped so only last 5 remain
  const sessions: Session[] = [
    makeSession('s4', '2026-11-10', [
      { activityId: 'act_curve_20m', playerId: 'p1', result: 5.82, unit: 'seconds' },
    ]),
    makeSession('s1', '2026-10-01', [
      { activityId: 'act_curve_20m', playerId: 'p1', result: 6.50, unit: 'seconds' },
    ]),
    makeSession('s2', '2026-11-01', [
      { activityId: 'act_curve_20m', playerId: 'p1', result: 6.10, unit: 'seconds' },
      { activityId: 'act_curve_20m', playerId: 'p1', result: 6.30, unit: 'seconds' },
    ]),
    makeSession('s6', '2026-11-20', [
      { activityId: 'act_curve_20m', playerId: 'p1', result: 5.38, unit: 'seconds' },
      { activityId: 'act_curve_20m', playerId: 'p1', result: 5.55, unit: 'seconds' },
    ]),
    makeSession('s3', '2026-11-05', [
      { activityId: 'act_curve_20m', playerId: 'p1', result: 5.95, unit: 'seconds' },
    ]),
    makeSession('s5', '2026-11-15', [
      { activityId: 'act_curve_20m', playerId: 'p1', result: 5.64, unit: 'seconds' },
    ]),
  ];

  const spark = buildPlayerMetricSparkline({
    playerId: 'p1',
    activity: sprintActivity,
    allActivities: [sprintActivity, beepActivity],
    sessions,
    maxSessions: 5,
  });

  assert.equal(spark.sessionsCount, 5);
  assert.deepEqual(
    spark.points.map((p) => p.date),
    ['2026-11-01', '2026-11-05', '2026-11-10', '2026-11-15', '2026-11-20']
  );
  // Best attempt selected on multi-attempt sessions (6.10 on Nov 1, 5.38 on Nov 20)
  assert.deepEqual(
    spark.points.map((p) => p.value),
    [6.1, 5.95, 5.82, 5.64, 5.38]
  );
  assert.equal(spark.latestFormatted, '5.38s');
  assert.equal(spark.bestFormatted, '5.38s');
  assert.equal(spark.direction, 'improved');
  assert.equal(spark.deltaFormatted, '-0.72s');
  assert.equal(spark.points[0].xRatio, 0);
  assert.equal(spark.points[4].xRatio, 1);
  assert.equal(spark.points[0].yRatio, 1); // 6.10 is max numeric value
  assert.equal(spark.points[4].yRatio, 0); // 5.38 is min numeric value
});

test('buildPlayerMetricSparkline - supports level-shuttle beep test progression and empty/single-session states', () => {
  const sessions: Session[] = [
    makeSession('b1', '2026-11-04', [
      { activityId: '20m Beep Test', playerId: 'p2', result: 805, unit: 'level-shuttle' },
    ]),
    makeSession('b2', '2026-11-17', [
      { activityId: 'act_beep_test', playerId: 'p2', result: 1005, unit: 'level-shuttle' },
    ]),
  ];

  const spark = buildPlayerMetricSparkline({
    playerId: 'p2',
    activity: beepActivity,
    allActivities: [sprintActivity, beepActivity],
    sessions,
  });

  assert.equal(spark.sessionsCount, 2);
  assert.equal(spark.latestFormatted, '10-5');
  assert.equal(spark.direction, 'improved');
  assert.equal(spark.deltaFormatted, '+2 lvl');

  const emptySpark = buildPlayerMetricSparkline({
    playerId: 'p_missing',
    activity: beepActivity,
    allActivities: [sprintActivity, beepActivity],
    sessions,
  });
  assert.equal(emptySpark.sessionsCount, 0);
  assert.equal(emptySpark.latestFormatted, null);
  assert.equal(emptySpark.direction, 'none');
});

test('getAvailableSparklineMetrics - prioritizes measured activities first', () => {
  const sessions: Session[] = [
    makeSession('s1', '2026-11-20', [
      { activityId: 'act_beep_test', playerId: 'p1', result: 902, unit: 'level-shuttle' },
    ]),
  ];

  const ordered = getAvailableSparklineMetrics([unusedActivity, beepActivity], sessions);
  assert.equal(ordered[0].id, 'act_beep_test');
  assert.equal(ordered[1].id, 'act_unused');
});
