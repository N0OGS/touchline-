import { Activity, ActivityUnit, Session } from '../types/coach';
import {
  evaluateProgressDelta,
  formatScoreOutput,
  formatShortDateLabel,
  ProgressDirection,
  resolveMatchingActivity,
  toNumericChartScale,
} from './coachMath';
import { resolveCanonicalActivities } from './reportsMath';

export interface SparklinePoint {
  sessionId: string;
  sessionTitle: string;
  date: string;
  shortDate: string;
  value: number;
  scaleValue: number;
  formattedValue: string;
  xRatio: number;
  yRatio: number;
}

export interface PlayerMetricSparkline {
  activity: Activity;
  points: SparklinePoint[];
  sessionsCount: number;
  latestFormatted: string | null;
  latestDateShort: string | null;
  bestFormatted: string | null;
  deltaFormatted: string | null;
  direction: ProgressDirection;
}

function isValidResultEntry(res: Session['results'][number], session: Session): boolean {
  if (!res || res.deletedAt || res.isInvalid) return false;
  if (typeof res.result !== 'number' || Number.isNaN(res.result) || !Number.isFinite(res.result)) {
    return false;
  }
  if (session.deletedAt) return false;
  return true;
}

/**
 * Returns canonical activities from the Sessions section ordered with measured drills first,
 * so the Squad tab metric selector always surfaces real metrics with recorded data first.
 */
export function getAvailableSparklineMetrics(
  activities: Activity[],
  sessions: Session[]
): Activity[] {
  const resolution = resolveCanonicalActivities(activities, sessions);
  if (resolution.activities.length === 0) return [];

  const counts = new Map<string, number>();
  for (const session of sessions) {
    if (session.deletedAt) continue;
    for (const res of session.results || []) {
      if (!isValidResultEntry(res, session)) continue;
      const canonicalId = resolution.resolveActivityId(res.activityId, res.unit as ActivityUnit);
      if (!canonicalId) continue;
      counts.set(canonicalId, (counts.get(canonicalId) || 0) + 1);
    }
  }

  return [...resolution.activities].sort((a, b) => {
    const aHas = (counts.get(a.id) || 0) > 0 ? 1 : 0;
    const bHas = (counts.get(b.id) || 0) > 0 ? 1 : 0;
    if (aHas !== bHas) return bHas - aHas;
    return 0;
  });
}

/**
 * Computes a chronological last-N-sessions sparkline dataset for one player and one metric.
 * Aggregates multiple attempts within the same session using the activity's winningRule
 * (min for lower_is_better, max for higher_is_better) and computes normalized SVG coordinates.
 */
export function buildPlayerMetricSparkline(params: {
  playerId: string;
  activity: Activity;
  allActivities: Activity[];
  sessions: Session[];
  maxSessions?: number;
}): PlayerMetricSparkline {
  const { playerId, activity, allActivities, sessions, maxSessions = 5 } = params;
  const safeMax = Math.max(1, Math.floor(maxSessions));

  const resolution = resolveCanonicalActivities(
    allActivities.length > 0 ? allActivities : [activity],
    sessions
  );

  const sortedSessions = sessions
    .filter((s) => !s.deletedAt)
    .sort((a, b) => {
      const dateCmp = (a.date || '').localeCompare(b.date || '');
      if (dateCmp !== 0) return dateCmp;
      const timeCmp = (a.time || '').localeCompare(b.time || '');
      if (timeCmp !== 0) return timeCmp;
      return a.id.localeCompare(b.id);
    });

  const sessionBestEntries: Array<{
    session: Session;
    bestValue: number;
  }> = [];

  for (const session of sortedSessions) {
    const attempts: number[] = [];
    for (const res of session.results || []) {
      if (res.playerId !== playerId) continue;
      if (!isValidResultEntry(res, session)) continue;

      const resolvedId = resolution.resolveActivityId(res.activityId, res.unit as ActivityUnit);
      const matchesTarget =
        resolvedId === activity.id ||
        res.activityId === activity.id ||
        Boolean(resolveMatchingActivity(res.activityId, [activity]));

      if (!matchesTarget) continue;
      attempts.push(res.result);
    }

    if (attempts.length === 0) continue;

    const bestValue =
      activity.winningRule === 'lower_is_better'
        ? Math.min(...attempts)
        : Math.max(...attempts);

    sessionBestEntries.push({ session, bestValue });
  }

  const recentEntries = sessionBestEntries.slice(-safeMax);

  if (recentEntries.length === 0) {
    return {
      activity,
      points: [],
      sessionsCount: 0,
      latestFormatted: null,
      latestDateShort: null,
      bestFormatted: null,
      deltaFormatted: null,
      direction: 'none',
    };
  }

  const scaleValues = recentEntries.map((e) => toNumericChartScale(e.bestValue, activity.unit));
  const minScale = Math.min(...scaleValues);
  const maxScale = Math.max(...scaleValues);
  const scaleSpan = maxScale - minScale;

  const points: SparklinePoint[] = recentEntries.map((entry, idx) => {
    const scaleValue = scaleValues[idx];
    const xRatio =
      recentEntries.length === 1 ? 0.5 : idx / (recentEntries.length - 1);
    const yRatio =
      scaleSpan <= 1e-6 ? 0.5 : (scaleValue - minScale) / scaleSpan;

    return {
      sessionId: entry.session.id,
      sessionTitle: entry.session.title,
      date: entry.session.date,
      shortDate: formatShortDateLabel(entry.session.date),
      value: entry.bestValue,
      scaleValue,
      formattedValue: formatScoreOutput(entry.bestValue, activity.unit),
      xRatio,
      yRatio,
    };
  });

  const earliest = recentEntries[0];
  const latest = recentEntries[recentEntries.length - 1];
  const bestInWindow =
    activity.winningRule === 'lower_is_better'
      ? Math.min(...recentEntries.map((e) => e.bestValue))
      : Math.max(...recentEntries.map((e) => e.bestValue));

  const trend =
    recentEntries.length >= 2
      ? evaluateProgressDelta(
          latest.bestValue,
          earliest.bestValue,
          activity.unit,
          activity.winningRule
        )
      : { delta: null, formatted: null, direction: 'none' as ProgressDirection };

  return {
    activity,
    points,
    sessionsCount: points.length,
    latestFormatted: formatScoreOutput(latest.bestValue, activity.unit),
    latestDateShort: formatShortDateLabel(latest.session.date),
    bestFormatted: formatScoreOutput(bestInWindow, activity.unit),
    deltaFormatted: trend.formatted,
    direction: trend.direction,
  };
}
