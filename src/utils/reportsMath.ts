import {
  Activity,
  ActivityResult,
  ActivityUnit,
  Player,
  PositionFilter,
  Session,
  WinningRule,
} from '../types/coach';
import {
  buildTeamProgressionSeries,
  calculateBenchmarkDelta,
  evaluateProgressDelta,
  formatScoreOutput,
  formatShortDateLabel,
  formatYAxisTick,
  ProgressDirection,
  resolveBenchmark,
  resolveMatchingActivity,
  TeamProgressionSeries,
  toNumericChartScale,
} from './coachMath';
import { BEEP_TEST_LEVELS } from './beepTest';
import { isPlaceholderActivityName } from './csvSchema';

export type SquadSortKey = 'shirt' | 'name' | 'attendance' | 'tests' | `activity:${string}`;

export interface CanonicalActivityResolution {
  activities: Activity[];
  resolveActivityId: (rawActivityId: string, fallbackUnit?: ActivityUnit) => string | null;
  getActivityByCanonicalId: (canonicalId: string) => Activity | undefined;
}

export interface SquadAttendanceSummary {
  availableCount: number;
  absentCount: number;
  injuredCount: number;
  totalMarks: number;
  ratePercent: number | null;
  sessionsWithAttendance: number;
}

export interface SquadMatchRecordSummary {
  scheduledMatches: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
}

export interface ActivityHighlightSummary {
  activity: Activity;
  measuredPlayersCount: number;
  totalAttempts: number;
  squadAverage: number;
  squadAverageFormatted: string;
  leaderPlayer: Player | null;
  leaderValue: number | null;
  leaderFormatted: string | null;
  benchmarkTarget: number | null;
  benchmarkTargetFormatted: string | null;
  benchmarkHitCount: number;
  benchmarkEvaluatedCount: number;
  benchmarkHitRate: number | null;
}

export interface PlayerActivityBestCell {
  activityId: string;
  value: number;
  formatted: string;
  isHit: boolean | null;
  deltaFormatted: string | null;
  targetFormatted: string | null;
  attempts: number;
  latestDate: string;
}

export interface SquadPlayerReportRow {
  player: Player;
  attendanceRate: number | null;
  sessionsAttended: number;
  sessionsMarked: number;
  testsLogged: number;
  benchmarksHit: number;
  benchmarksEvaluated: number;
  bestByActivityId: Record<string, PlayerActivityBestCell>;
  matchAppearances: number;
  matchGoals: number;
  matchAssists: number;
  avgMatchRating: number | null;
}

export interface SquadReportSummary {
  activePlayersCount: number;
  injuredCount: number;
  sessionsCount: number;
  totalTestsLogged: number;
  attendance: SquadAttendanceSummary;
  matchRecord: SquadMatchRecordSummary;
  activityHighlights: ActivityHighlightSummary[];
  tableActivities: ActivityHighlightSummary[];
  playerRows: SquadPlayerReportRow[];
}

export interface PlayerSessionHistoryPoint {
  sessionId: string;
  sessionTitle: string;
  sessionType: Session['type'];
  date: string;
  shortDate: string;
  value: number;
  chartValue: number;
  formattedValue: string;
  attemptsCount: number;
  isPB: boolean;
  targetHit: boolean | null;
  deltaFormatted: string | null;
}

export interface PlayerActivityBreakdown {
  activity: Activity;
  totalAttempts: number;
  sessionsMeasured: number;
  bestValue: number;
  formattedBest: string;
  latestValue: number;
  formattedLatest: string;
  latestDate: string;
  trendFormatted: string | null;
  trendDirection: ProgressDirection;
  benchmarkTarget: number | null;
  formattedTarget: string | null;
  benchmarkHit: boolean | null;
  benchmarkDeltaFormatted: string | null;
  benchmarkChartValue: number | null;
  yMin: number;
  yMid: number;
  yMax: number;
  yTicks: [string, string, string];
  history: PlayerSessionHistoryPoint[];
}

export interface PlayerReportSummary {
  player: Player;
  attendance: {
    available: number;
    absent: number;
    injured: number;
    totalMarked: number;
    ratePercent: number | null;
  };
  matchStats: {
    appearances: number;
    minutes: number;
    goals: number;
    assists: number;
    yellowCards: number;
    redCards: number;
    avgRating: number | null;
  };
  totalTestsLogged: number;
  activitiesMeasuredCount: number;
  benchmarksHit: number;
  benchmarksEvaluated: number;
  activityBreakdowns: PlayerActivityBreakdown[];
}

function isBetterScore(candidate: number, currentBest: number, winningRule: WinningRule): boolean {
  return winningRule === 'lower_is_better' ? candidate < currentBest : candidate > currentBest;
}

function computeAverageForUnit(scores: number[], unit: ActivityUnit): number {
  if (scores.length === 0) return 0;
  if (unit === 'level-shuttle') {
    const scaleAvg =
      scores.reduce((acc, val) => acc + toNumericChartScale(val, 'level-shuttle'), 0) /
      scores.length;
    let lvl = Math.floor(Math.max(0, scaleAvg));
    let sht = Math.round((Math.max(0, scaleAvg) - lvl) * 15);
    if (sht >= 15) {
      lvl += 1;
      sht = 0;
    }
    return lvl * 100 + sht;
  }
  const mean = scores.reduce((acc, val) => acc + val, 0) / scores.length;
  return Number.isFinite(mean) ? Number(mean.toFixed(2)) : 0;
}

/**
 * Resolves exact activity IDs plus historical alias IDs (e.g. `act_10m_sprint` -> `10m Sprint` activity)
 * strictly against the activities listed in the Sessions section. Unlisted or deleted activities return `null`
 * so Activity Benchmarks only show recorded activities that exist in the Sessions section.
 */
export function resolveCanonicalActivities(
  activities: Activity[],
  _sessions: Session[]
): CanonicalActivityResolution {
  const activeActivities = activities.filter(
    (a) => !a.deletedAt && !isPlaceholderActivityName(a.name)
  );
  const byId = new Map<string, Activity>();

  for (const act of activeActivities) {
    byId.set(act.id, act);
  }

  const resolvedIdCache = new Map<string, string | null>();

  const resolveActivityId = (rawActivityId: string, _fallbackUnit: ActivityUnit = 'seconds'): string | null => {
    if (resolvedIdCache.has(rawActivityId)) {
      return resolvedIdCache.get(rawActivityId) ?? null;
    }

    if (byId.has(rawActivityId)) {
      resolvedIdCache.set(rawActivityId, rawActivityId);
      return rawActivityId;
    }

    const matched = resolveMatchingActivity(rawActivityId, activeActivities);
    if (matched) {
      resolvedIdCache.set(rawActivityId, matched.id);
      return matched.id;
    }

    resolvedIdCache.set(rawActivityId, null);
    return null;
  };

  return {
    activities: [...activeActivities],
    resolveActivityId,
    getActivityByCanonicalId: (canonicalId: string) => byId.get(canonicalId),
  };
}

/**
 * Produces canonicalized sessions & activities for CSV export so alias IDs export with readable names.
 */
export function prepareCanonicalExportData(
  sessions: Session[],
  activities: Activity[]
): { sessions: Session[]; activities: Activity[] } {
  const resolution = resolveCanonicalActivities(activities, sessions);
  const canonicalSessions = sessions
    .filter((s) => !s.deletedAt)
    .map((s) => ({
      ...s,
      results: (s.results || [])
        .map((r) => {
          const canonicalId = resolution.resolveActivityId(r.activityId, r.unit);
          if (!canonicalId) return null;
          return {
            ...r,
            activityId: canonicalId,
          };
        })
        .filter((r): r is ActivityResult => r !== null),
    }));
  return {
    sessions: canonicalSessions,
    activities: resolution.activities,
  };
}

function compareSessionsChronoAsc(a: Session, b: Session): number {
  const dateCmp = a.date.localeCompare(b.date);
  if (dateCmp !== 0) return dateCmp;
  return (a.time || '').localeCompare(b.time || '');
}

function filterActivePlayers(players: Player[], activeTeam: string): Player[] {
  return players.filter((p) => {
    if (p.isArchived || p.deletedAt) return false;
    if (activeTeam && activeTeam !== 'All Teams' && p.team !== activeTeam) return false;
    return true;
  });
}

function filterActiveSessions(sessions: Session[], activeTeam: string): Session[] {
  return sessions.filter((s) => {
    if (s.deletedAt) return false;
    if (activeTeam && activeTeam !== 'All Teams' && s.team !== activeTeam) return false;
    return true;
  });
}

function isValidResult(r: ActivityResult, session: Session): boolean {
  if (r.deletedAt || r.isInvalid) return false;
  if (typeof r.result !== 'number' || isNaN(r.result)) return false;
  if (session.attendance?.[r.playerId] === 'Absent') return false;
  return true;
}

export function computeSquadReportSummary(params: {
  players: Player[];
  sessions: Session[];
  activities: Activity[];
  activeTeam: string;
  positionFilter?: PositionFilter;
  sortKey?: SquadSortKey;
}): SquadReportSummary {
  const {
    players,
    sessions,
    activities,
    activeTeam,
    positionFilter = 'All Positions',
    sortKey = 'shirt',
  } = params;

  const teamPlayers = filterActivePlayers(players, activeTeam);
  const teamSessions = filterActiveSessions(sessions, activeTeam);
  const resolution = resolveCanonicalActivities(activities, teamSessions);

  const visiblePlayers =
    positionFilter === 'All Positions'
      ? teamPlayers
      : teamPlayers.filter((p) => p.position === positionFilter);
  const visiblePlayerIds = new Set(visiblePlayers.map((p) => p.id));
  const teamPlayerIds = new Set(teamPlayers.map((p) => p.id));

  // Attendance KPI (scoped to active team players when marks exist)
  let availableCount = 0;
  let absentCount = 0;
  let injuredAttendanceCount = 0;
  let sessionsWithAttendance = 0;

  const playerAttendanceMap = new Map<string, { attended: number; marked: number }>();

  for (const session of teamSessions) {
    const entries = Object.entries(session.attendance || {});
    let sessionHasMark = false;
    for (const [playerId, status] of entries) {
      if (teamPlayerIds.size > 0 && !teamPlayerIds.has(playerId)) continue;
      if (status !== 'Available' && status !== 'Absent' && status !== 'Injured') continue;

      sessionHasMark = true;
      if (status === 'Available') availableCount += 1;
      else if (status === 'Absent') absentCount += 1;
      else if (status === 'Injured') injuredAttendanceCount += 1;

      const cur = playerAttendanceMap.get(playerId) || { attended: 0, marked: 0 };
      cur.marked += 1;
      if (status === 'Available') cur.attended += 1;
      playerAttendanceMap.set(playerId, cur);
    }
    if (sessionHasMark) sessionsWithAttendance += 1;
  }

  const totalMarks = availableCount + absentCount + injuredAttendanceCount;
  const attendance: SquadAttendanceSummary = {
    availableCount,
    absentCount,
    injuredCount: injuredAttendanceCount,
    totalMarks,
    ratePercent: totalMarks > 0 ? Math.round((availableCount / totalMarks) * 100) : null,
    sessionsWithAttendance,
  };

  // Match Record KPI
  const matchSessions = teamSessions.filter((s) => s.type === 'match');
  let played = 0;
  let wins = 0;
  let draws = 0;
  let losses = 0;
  let goalsFor = 0;
  let goalsAgainst = 0;

  for (const match of matchSessions) {
    const tf = match.matchDetails?.touchlineScore;
    const opp = match.matchDetails?.opponentScore;
    if (typeof tf === 'number' && typeof opp === 'number' && !isNaN(tf) && !isNaN(opp)) {
      played += 1;
      goalsFor += tf;
      goalsAgainst += opp;
      if (tf > opp) wins += 1;
      else if (tf === opp) draws += 1;
      else losses += 1;
    }
  }

  const matchRecord: SquadMatchRecordSummary = {
    scheduledMatches: matchSessions.length,
    played,
    wins,
    draws,
    losses,
    goalsFor,
    goalsAgainst,
  };

  // Match stats per player
  const playerMatchMap = new Map<
    string,
    { appearances: number; goals: number; assists: number; ratings: number[] }
  >();
  for (const match of matchSessions) {
    const stats = match.matchDetails?.playerStats || {};
    for (const [playerId, st] of Object.entries(stats)) {
      const cur = playerMatchMap.get(playerId) || {
        appearances: 0,
        goals: 0,
        assists: 0,
        ratings: [],
      };
      if ((st.minutesPlayed || 0) > 0 || (st.rating || 0) > 0 || (st.goals || 0) > 0) {
        cur.appearances += 1;
      }
      cur.goals += st.goals || 0;
      cur.assists += st.assists || 0;
      if (typeof st.rating === 'number' && st.rating > 0) {
        cur.ratings.push(st.rating);
      }
      playerMatchMap.set(playerId, cur);
    }
  }

  // Group all valid results by player & canonical activity
  let totalTestsLogged = 0;
  const playerActivityAttempts = new Map<
    string,
    Map<string, Array<{ value: number; date: string }>>
  >();
  const activityAttemptCounts = new Map<string, number>();

  for (const session of teamSessions) {
    for (const res of session.results || []) {
      if (!isValidResult(res, session)) continue;
      if (!teamPlayerIds.has(res.playerId)) continue;

      const canonicalId = resolution.resolveActivityId(res.activityId, res.unit);
      if (!canonicalId) continue;
      totalTestsLogged += 1;
      activityAttemptCounts.set(canonicalId, (activityAttemptCounts.get(canonicalId) || 0) + 1);

      let pMap = playerActivityAttempts.get(res.playerId);
      if (!pMap) {
        pMap = new Map();
        playerActivityAttempts.set(res.playerId, pMap);
      }
      const list = pMap.get(canonicalId) || [];
      list.push({ value: res.result, date: session.date });
      pMap.set(canonicalId, list);
    }
  }

  // Build per-player best cells for visible players
  const bestCellsByPlayer = new Map<string, Record<string, PlayerActivityBestCell>>();

  for (const player of visiblePlayers) {
    const cells: Record<string, PlayerActivityBestCell> = {};
    const pMap = playerActivityAttempts.get(player.id);
    if (pMap) {
      for (const [canonicalId, entries] of pMap.entries()) {
        const act = resolution.getActivityByCanonicalId(canonicalId);
        if (!act || entries.length === 0) continue;

        let best = entries[0].value;
        let latestDate = entries[0].date;
        for (const item of entries) {
          if (isBetterScore(item.value, best, act.winningRule)) {
            best = item.value;
          }
          if (item.date > latestDate) latestDate = item.date;
        }

        const targetVal = resolveBenchmark(act, player.team, player.position);
        const bench = calculateBenchmarkDelta(best, targetVal, act.winningRule);

        cells[canonicalId] = {
          activityId: canonicalId,
          value: best,
          formatted: formatScoreOutput(best, act.unit),
          isHit: bench ? bench.isHit : null,
          deltaFormatted: bench ? bench.formattedDelta : null,
          targetFormatted:
            targetVal !== undefined && !isNaN(targetVal)
              ? formatScoreOutput(targetVal, act.unit)
              : null,
          attempts: entries.length,
          latestDate,
        };
      }
    }
    bestCellsByPlayer.set(player.id, cells);
  }

  // Build activity highlights (evaluated across visiblePlayers so position filter matches table)
  const activityHighlights: ActivityHighlightSummary[] = [];
  for (const act of resolution.activities) {
    const measuredEntries: Array<{ player: Player; cell: PlayerActivityBestCell }> = [];
    for (const player of visiblePlayers) {
      const cell = bestCellsByPlayer.get(player.id)?.[act.id];
      if (cell) measuredEntries.push({ player, cell });
    }

    if (measuredEntries.length === 0) continue;

    const scores = measuredEntries.map((m) => m.cell.value);
    const squadAverage = computeAverageForUnit(scores, act.unit);
    const squadAverageFormatted = formatScoreOutput(squadAverage, act.unit);

    const sortedLeaders = [...measuredEntries].sort((a, b) => {
      const cmp =
        act.winningRule === 'lower_is_better'
          ? a.cell.value - b.cell.value
          : b.cell.value - a.cell.value;
      if (Math.abs(cmp) > 1e-6) return cmp;
      return (a.player.shirtNumber || 0) - (b.player.shirtNumber || 0);
    });
    const leader = sortedLeaders[0];

    let benchmarkHitCount = 0;
    let benchmarkEvaluatedCount = 0;
    for (const m of measuredEntries) {
      if (m.cell.isHit !== null) {
        benchmarkEvaluatedCount += 1;
        if (m.cell.isHit) benchmarkHitCount += 1;
      }
    }

    const posKey = positionFilter === 'All Positions' ? 'All Positions' : positionFilter;
    const teamScope =
      activeTeam && activeTeam !== 'All Teams'
        ? activeTeam
        : visiblePlayers[0]?.team || Object.keys(act.benchmarks || {})[0] || '';
    const refBenchmark = resolveBenchmark(act, teamScope, posKey);

    activityHighlights.push({
      activity: act,
      measuredPlayersCount: measuredEntries.length,
      totalAttempts: measuredEntries.reduce((sum, m) => sum + m.cell.attempts, 0),
      squadAverage,
      squadAverageFormatted,
      leaderPlayer: leader?.player ?? null,
      leaderValue: leader?.cell.value ?? null,
      leaderFormatted: leader ? leader.cell.formatted : null,
      benchmarkTarget:
        refBenchmark !== undefined && !isNaN(refBenchmark) ? refBenchmark : null,
      benchmarkTargetFormatted:
        refBenchmark !== undefined && !isNaN(refBenchmark)
          ? formatScoreOutput(refBenchmark, act.unit)
          : null,
      benchmarkHitCount,
      benchmarkEvaluatedCount,
      benchmarkHitRate:
        benchmarkEvaluatedCount > 0
          ? Math.round((benchmarkHitCount / benchmarkEvaluatedCount) * 100)
          : null,
    });
  }

  activityHighlights.sort((a, b) => {
    const countCmp = b.measuredPlayersCount - a.measuredPlayersCount;
    if (countCmp !== 0) return countCmp;
    const attemptCmp = b.totalAttempts - a.totalAttempts;
    if (attemptCmp !== 0) return attemptCmp;
    return a.activity.name.localeCompare(b.activity.name);
  });

  const tableActivities = activityHighlights.slice(0, 3);

  // Build player rows
  const playerRows: SquadPlayerReportRow[] = visiblePlayers.map((player) => {
    const att = playerAttendanceMap.get(player.id) || { attended: 0, marked: 0 };
    const cells = bestCellsByPlayer.get(player.id) || {};
    const pMap = playerActivityAttempts.get(player.id);
    let testsLogged = 0;
    if (pMap) {
      for (const list of pMap.values()) testsLogged += list.length;
    }

    let benchmarksHit = 0;
    let benchmarksEvaluated = 0;
    for (const cell of Object.values(cells)) {
      if (cell.isHit !== null) {
        benchmarksEvaluated += 1;
        if (cell.isHit) benchmarksHit += 1;
      }
    }

    const match = playerMatchMap.get(player.id);
    const avgMatchRating =
      match && match.ratings.length > 0
        ? Number(
            (match.ratings.reduce((sum, r) => sum + r, 0) / match.ratings.length).toFixed(1)
          )
        : null;

    return {
      player,
      attendanceRate: att.marked > 0 ? Math.round((att.attended / att.marked) * 100) : null,
      sessionsAttended: att.attended,
      sessionsMarked: att.marked,
      testsLogged,
      benchmarksHit,
      benchmarksEvaluated,
      bestByActivityId: cells,
      matchAppearances: match?.appearances || 0,
      matchGoals: match?.goals || 0,
      matchAssists: match?.assists || 0,
      avgMatchRating,
    };
  });

  // Sort rows
  playerRows.sort((a, b) => {
    if (sortKey === 'name') {
      return a.player.name.localeCompare(b.player.name);
    }
    if (sortKey === 'attendance') {
      const aRate = a.attendanceRate ?? -1;
      const bRate = b.attendanceRate ?? -1;
      if (bRate !== aRate) return bRate - aRate;
    }
    if (sortKey === 'tests') {
      if (b.testsLogged !== a.testsLogged) return b.testsLogged - a.testsLogged;
    }
    if (sortKey.startsWith('activity:')) {
      const actId = sortKey.slice('activity:'.length);
      const act = resolution.getActivityByCanonicalId(actId);
      const aCell = a.bestByActivityId[actId];
      const bCell = b.bestByActivityId[actId];
      if (aCell && !bCell) return -1;
      if (!aCell && bCell) return 1;
      if (aCell && bCell && act) {
        const cmp =
          act.winningRule === 'lower_is_better'
            ? aCell.value - bCell.value
            : bCell.value - aCell.value;
        if (Math.abs(cmp) > 1e-6) return cmp;
      }
    }
    const shirtCmp = (a.player.shirtNumber || 0) - (b.player.shirtNumber || 0);
    if (shirtCmp !== 0) return shirtCmp;
    return a.player.name.localeCompare(b.player.name);
  });

  return {
    activePlayersCount: visiblePlayerIds.size,
    injuredCount: visiblePlayers.filter((p) => p.isInjured).length,
    sessionsCount: teamSessions.length,
    totalTestsLogged,
    attendance,
    matchRecord,
    activityHighlights,
    tableActivities,
    playerRows,
  };
}

export function computePlayerReportSummary(params: {
  player: Player;
  sessions: Session[];
  activities: Activity[];
}): PlayerReportSummary {
  const { player, sessions, activities } = params;
  const activeSessions = [...sessions]
    .filter((s) => !s.deletedAt)
    .sort(compareSessionsChronoAsc);
  const resolution = resolveCanonicalActivities(activities, activeSessions);

  // Attendance breakdown for player
  let available = 0;
  let absent = 0;
  let injured = 0;
  for (const session of activeSessions) {
    const status = session.attendance?.[player.id];
    if (status === 'Available') available += 1;
    else if (status === 'Absent') absent += 1;
    else if (status === 'Injured') injured += 1;
  }
  const totalMarked = available + absent + injured;

  // Match stats for player
  let appearances = 0;
  let minutes = 0;
  let goals = 0;
  let assists = 0;
  let yellowCards = 0;
  let redCards = 0;
  const ratings: number[] = [];

  for (const session of activeSessions) {
    if (session.type !== 'match') continue;
    const st = session.matchDetails?.playerStats?.[player.id];
    if (!st) continue;
    if ((st.minutesPlayed || 0) > 0 || (st.rating || 0) > 0 || (st.goals || 0) > 0) {
      appearances += 1;
    }
    minutes += st.minutesPlayed || 0;
    goals += st.goals || 0;
    assists += st.assists || 0;
    yellowCards += st.yellowCards || 0;
    redCards += st.redCards || 0;
    if (typeof st.rating === 'number' && st.rating > 0) {
      ratings.push(st.rating);
    }
  }

  // Per-activity history (chronological, best attempt per session)
  let totalTestsLogged = 0;
  const sessionActivityMap = new Map<
    string,
    Array<{
      session: Session;
      bestValue: number;
      attemptsCount: number;
    }>
  >();

  for (const session of activeSessions) {
    const perActivity = new Map<string, number[]>();
    for (const res of session.results || []) {
      if (res.playerId !== player.id) continue;
      if (!isValidResult(res, session)) continue;
      const canonicalId = resolution.resolveActivityId(res.activityId, res.unit);
      if (!canonicalId) continue;
      totalTestsLogged += 1;
      const list = perActivity.get(canonicalId) || [];
      list.push(res.result);
      perActivity.set(canonicalId, list);
    }

    for (const [canonicalId, attempts] of perActivity.entries()) {
      const act = resolution.getActivityByCanonicalId(canonicalId);
      if (!act || attempts.length === 0) continue;
      const bestValue =
        act.winningRule === 'lower_is_better' ? Math.min(...attempts) : Math.max(...attempts);
      const list = sessionActivityMap.get(canonicalId) || [];
      list.push({
        session,
        bestValue,
        attemptsCount: attempts.length,
      });
      sessionActivityMap.set(canonicalId, list);
    }
  }

  const activityBreakdowns: PlayerActivityBreakdown[] = [];
  let benchmarksHit = 0;
  let benchmarksEvaluated = 0;

  for (const act of resolution.activities) {
    const sessionEntries = sessionActivityMap.get(act.id);
    if (!sessionEntries || sessionEntries.length === 0) continue;

    const targetVal = resolveBenchmark(act, player.team, player.position);
    const benchmarkTarget =
      targetVal !== undefined && !isNaN(targetVal) ? targetVal : null;

    let runningBest: number | null = null;
    const history: PlayerSessionHistoryPoint[] = sessionEntries.map((entry) => {
      const isPB =
        runningBest === null ? true : isBetterScore(entry.bestValue, runningBest, act.winningRule);
      if (runningBest === null || isBetterScore(entry.bestValue, runningBest, act.winningRule)) {
        runningBest = entry.bestValue;
      }

      const benchEval = calculateBenchmarkDelta(
        entry.bestValue,
        benchmarkTarget ?? undefined,
        act.winningRule
      );

      return {
        sessionId: entry.session.id,
        sessionTitle: entry.session.title,
        sessionType: entry.session.type,
        date: entry.session.date,
        shortDate: formatShortDateLabel(entry.session.date),
        value: entry.bestValue,
        chartValue: toNumericChartScale(entry.bestValue, act.unit),
        formattedValue: formatScoreOutput(entry.bestValue, act.unit),
        attemptsCount: entry.attemptsCount,
        isPB,
        targetHit: benchEval ? benchEval.isHit : null,
        deltaFormatted: benchEval ? benchEval.formattedDelta : null,
      };
    });

    const overallBest = runningBest!;
    const latestPoint = history[history.length - 1];
    const earliestPoint = history[0];

    const bestBench = calculateBenchmarkDelta(
      overallBest,
      benchmarkTarget ?? undefined,
      act.winningRule
    );

    if (bestBench) {
      benchmarksEvaluated += 1;
      if (bestBench.isHit) benchmarksHit += 1;
    }

    const trend =
      history.length >= 2
        ? evaluateProgressDelta(
            latestPoint.value,
            earliestPoint.value,
            act.unit,
            act.winningRule
          )
        : { delta: null, formatted: null, direction: 'none' as ProgressDirection };

    const benchmarkChartValue =
      benchmarkTarget !== null ? toNumericChartScale(benchmarkTarget, act.unit) : null;

    const allScaleVals = history.map((h) => h.chartValue);
    if (benchmarkChartValue !== null) allScaleVals.push(benchmarkChartValue);

    const rawMin = Math.min(...allScaleVals);
    const rawMax = Math.max(...allScaleVals);
    const span = rawMax - rawMin;
    const pad = span > 0 ? Math.max(span * 0.25, 0.05) : Math.max(Math.abs(rawMin) * 0.1, 0.4);
    const yMin = rawMin >= 0 ? Math.max(0, rawMin - pad) : rawMin - pad;
    const yMax = rawMax + pad;
    const yMid = (yMin + yMax) / 2;

    activityBreakdowns.push({
      activity: act,
      totalAttempts: sessionEntries.reduce((sum, e) => sum + e.attemptsCount, 0),
      sessionsMeasured: history.length,
      bestValue: overallBest,
      formattedBest: formatScoreOutput(overallBest, act.unit),
      latestValue: latestPoint.value,
      formattedLatest: latestPoint.formattedValue,
      latestDate: latestPoint.date,
      trendFormatted: trend.formatted,
      trendDirection: trend.direction,
      benchmarkTarget,
      formattedTarget:
        benchmarkTarget !== null ? formatScoreOutput(benchmarkTarget, act.unit) : null,
      benchmarkHit: bestBench ? bestBench.isHit : null,
      benchmarkDeltaFormatted: bestBench ? bestBench.formattedDelta : null,
      benchmarkChartValue,
      yMin,
      yMid,
      yMax,
      yTicks: [
        formatYAxisTick(yMax, act.unit),
        formatYAxisTick(yMid, act.unit),
        formatYAxisTick(yMin, act.unit),
      ],
      history,
    });
  }

  return {
    player,
    attendance: {
      available,
      absent,
      injured,
      totalMarked,
      ratePercent: totalMarked > 0 ? Math.round((available / totalMarked) * 100) : null,
    },
    matchStats: {
      appearances,
      minutes,
      goals,
      assists,
      yellowCards,
      redCards,
      avgRating:
        ratings.length > 0
          ? Number((ratings.reduce((sum, r) => sum + r, 0) / ratings.length).toFixed(1))
          : null,
    },
    totalTestsLogged,
    activitiesMeasuredCount: activityBreakdowns.length,
    benchmarksHit,
    benchmarksEvaluated,
    activityBreakdowns,
  };
}

export interface SquadPlayerChartBar {
  player: Player;
  shortName: string;
  value: number;
  chartValue: number;
  formatted: string;
  isHit: boolean | null;
}

export interface SquadOverviewActivityChart {
  activity: Activity;
  progression: TeamProgressionSeries;
  playerBars: SquadPlayerChartBar[];
  barYMin: number;
  barYMid: number;
  barYMax: number;
  barYTicks: [string, string, string];
  benchmarkChartValue: number | null;
  benchmarkTargetFormatted: string | null;
}

/**
 * Builds printable vector chart datasets (Squad Average Progression + Ranked Player Bests)
 * for each measured activity in the Squad Overview report & PDF export.
 */
export function buildSquadOverviewCharts(params: {
  summary: SquadReportSummary;
  sessions: Session[];
  activeTeam: string;
  maxActivities?: number;
  maxBarsPerActivity?: number;
}): SquadOverviewActivityChart[] {
  const { summary, sessions, activeTeam, maxActivities = 6, maxBarsPerActivity = 10 } = params;
  const activeSessions = sessions.filter((s) => !s.deletedAt);

  return summary.activityHighlights.slice(0, maxActivities).map((highlight) => {
    const act = highlight.activity;
    const progression = buildTeamProgressionSeries(activeSessions, act, activeTeam);

    const measuredPlayers = summary.playerRows
      .filter((row) => Boolean(row.bestByActivityId[act.id]))
      .map((row) => {
        const cell = row.bestByActivityId[act.id];
        const parts = row.player.name.trim().split(/\s+/);
        const shortName = parts.length > 1 ? parts[parts.length - 1] : parts[0];
        return {
          player: row.player,
          shortName,
          value: cell.value,
          chartValue: toNumericChartScale(cell.value, act.unit),
          formatted: cell.formatted,
          isHit: cell.isHit,
        };
      })
      .sort((a, b) => {
        const cmp =
          act.winningRule === 'lower_is_better' ? a.value - b.value : b.value - a.value;
        if (Math.abs(cmp) > 1e-6) return cmp;
        return (a.player.shirtNumber || 0) - (b.player.shirtNumber || 0);
      })
      .slice(0, maxBarsPerActivity);

    const benchmarkChartValue =
      highlight.benchmarkTarget !== null
        ? toNumericChartScale(highlight.benchmarkTarget, act.unit)
        : null;

    const allVals = measuredPlayers.map((b) => b.chartValue);
    if (benchmarkChartValue !== null) allVals.push(benchmarkChartValue);

    const rawMin = allVals.length > 0 ? Math.min(...allVals) : 0;
    const rawMax = allVals.length > 0 ? Math.max(...allVals) : 10;
    const span = rawMax - rawMin;
    const pad = span > 0 ? Math.max(span * 0.25, 0.05) : Math.max(Math.abs(rawMin) * 0.15, 0.4);
    const barYMin = rawMin >= 0 ? Math.max(0, rawMin - pad) : rawMin - pad;
    const barYMax = rawMax + pad;
    const barYMid = (barYMin + barYMax) / 2;

    return {
      activity: act,
      progression,
      playerBars: measuredPlayers,
      barYMin,
      barYMid,
      barYMax,
      barYTicks: [
        formatYAxisTick(barYMax, act.unit),
        formatYAxisTick(barYMid, act.unit),
        formatYAxisTick(barYMin, act.unit),
      ],
      benchmarkChartValue,
      benchmarkTargetFormatted: highlight.benchmarkTargetFormatted,
    };
  });
}

export type AcceptanceTargetMode = 'cutoff_percent' | 'benchmark_target';

export interface DrillAcceptanceBarItem {
  player: Player;
  displayLabel: string;
  value: number;
  scaleValue: number;
  formattedValue: string;
  meetsCutoff: boolean;
  deltaToThresholdFormatted: string;
}

export interface DrillAcceptanceChartPanel {
  activity: Activity;
  mode: AcceptanceTargetMode;
  effectiveMode: AcceptanceTargetMode;
  cutoffPercent: number;
  thresholdScaleValue: number | null;
  thresholdRuleText: string;
  meetingCount: number;
  totalCount: number;
  passRatePercent: number;
  axisMax: number;
  axisTicks: number[];
  axisUnitLabel: string;
  bars: DrillAcceptanceBarItem[];
}

export function levelShuttleToCompletedShuttles(encoded: number): number {
  const safe = Math.max(100, encoded);
  const level = Math.floor(safe / 100);
  const shuttle = Math.max(0, Math.round(safe % 100));
  const spec = BEEP_TEST_LEVELS.find((l) => l.level === level);
  if (spec) {
    return spec.cumulativeShuttlesBefore + shuttle;
  }
  const last = BEEP_TEST_LEVELS[BEEP_TEST_LEVELS.length - 1];
  if (level > last.level) {
    return last.cumulativeShuttlesBefore + last.shuttles + (level - last.level - 1) * last.shuttles + shuttle;
  }
  return shuttle;
}

export function completedShuttlesToLevelShuttle(totalShuttles: number): {
  encoded: number;
  formatted: string;
} {
  const clamped = Math.max(1, Math.round(totalShuttles));
  for (const spec of BEEP_TEST_LEVELS) {
    const levelEnd = spec.cumulativeShuttlesBefore + spec.shuttles;
    if (clamped <= levelEnd) {
      const shuttle = Math.max(1, clamped - spec.cumulativeShuttlesBefore);
      return {
        encoded: spec.level * 100 + shuttle,
        formatted: `${spec.level}-${shuttle}`,
      };
    }
  }
  const last = BEEP_TEST_LEVELS[BEEP_TEST_LEVELS.length - 1];
  return {
    encoded: last.level * 100 + last.shuttles,
    formatted: `${last.level}-${last.shuttles}`,
  };
}

function formatCompactDecimal(val: number, maxDecimals: number = 2): string {
  const factor = Math.pow(10, maxDecimals);
  const rounded = Math.round((val + Number.EPSILON) * factor) / factor;
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(maxDecimals).replace(/\.?0+$/, '');
}

function formatAcceptanceBarValue(val: number, unit: ActivityUnit): string {
  if (unit === 'level-shuttle') {
    const lvl = Math.floor(val / 100);
    const sht = Math.round(val % 100);
    return `${lvl}-${sht}`;
  }
  if (unit === 'seconds') {
    return (Math.round(val * 100) / 100).toFixed(2);
  }
  if (unit === 'reps' || unit === 'count' || unit === 'points') {
    return String(Math.round(val));
  }
  return formatCompactDecimal(val, 2);
}

function computeNiceAxisTicks(maxVal: number, unit: ActivityUnit): {
  axisMax: number;
  axisTicks: number[];
} {
  const safeMax = Math.max(1, maxVal);

  if (unit === 'level-shuttle') {
    // Prefer 25-shuttle steps up to 100, or clean multiples of 25/50
    const step = safeMax <= 100 ? 25 : safeMax <= 200 ? 50 : 100;
    const axisMax = Math.max(step * 2, Math.ceil((safeMax * 1.08) / step) * step);
    const axisTicks: number[] = [];
    for (let v = 0; v <= axisMax; v += step) axisTicks.push(v);
    return { axisMax, axisTicks };
  }

  const targetMax = safeMax * 1.1;
  const candidateSteps = [0.2, 0.5, 1, 2, 2.5, 5, 10, 15, 20, 25, 30, 50, 100, 200];
  let bestStep = candidateSteps[candidateSteps.length - 1];
  for (const step of candidateSteps) {
    const tickCount = Math.ceil(targetMax / step);
    if (tickCount >= 3 && tickCount <= 5) {
      bestStep = step;
      break;
    }
  }
  const axisMax = Number((Math.ceil(targetMax / bestStep) * bestStep).toFixed(2));
  const axisTicks: number[] = [];
  for (let i = 0; i <= Math.round(axisMax / bestStep); i++) {
    axisTicks.push(Number((i * bestStep).toFixed(2)));
  }
  return { axisMax, axisTicks };
}

function getAcceptanceUnitNoun(activity: Activity): {
  singularOrShort: string;
  pluralNoun: string;
  axisLabelPrefix: string;
} {
  const lowerName = activity.name.toLowerCase();
  if (activity.unit === 'seconds') {
    return {
      singularOrShort: 's',
      pluralNoun: 's',
      axisLabelPrefix: 'Time (seconds)',
    };
  }
  if (activity.unit === 'minutes') {
    return {
      singularOrShort: 'min',
      pluralNoun: 'min',
      axisLabelPrefix: 'Time (minutes)',
    };
  }
  if (activity.unit === 'level-shuttle') {
    return {
      singularOrShort: 'shuttles',
      pluralNoun: 'shuttles',
      axisLabelPrefix: 'Completed shuttles',
    };
  }
  if ((activity.unit === 'reps' || activity.unit === 'count') && lowerName.includes('juggl')) {
    return {
      singularOrShort: 'touches',
      pluralNoun: 'touches',
      axisLabelPrefix: 'Touches',
    };
  }
  if (activity.unit === 'reps') {
    return {
      singularOrShort: 'reps',
      pluralNoun: 'reps',
      axisLabelPrefix: 'Repetitions',
    };
  }
  if (activity.unit === 'cm' || activity.unit === 'm' || activity.unit === '%') {
    return {
      singularOrShort: activity.unit,
      pluralNoun: activity.unit,
      axisLabelPrefix: `Result (${activity.unit})`,
    };
  }
  return {
    singularOrShort: activity.unit,
    pluralNoun: activity.unit,
    axisLabelPrefix: activity.unit,
  };
}

/**
 * Computes ranked horizontal Drill Acceptance Target panels for every measured activity
 * in the current Squad Report summary. Supports both leader-relative cutoff percentages
 * (e.g. 90% cutoff => <= leader/0.90 for lower_is_better, >= leader*0.90 for higher_is_better)
 * and configured activity Benchmark Targets.
 */
export function buildDrillAcceptanceTargets(params: {
  summary: SquadReportSummary;
  defaultCutoffPercent?: number;
  cutoffPercentByActivity?: Record<string, number>;
  mode?: AcceptanceTargetMode;
}): DrillAcceptanceChartPanel[] {
  const {
    summary,
    defaultCutoffPercent = 90,
    cutoffPercentByActivity = {},
    mode = 'cutoff_percent',
  } = params;

  const panels: DrillAcceptanceChartPanel[] = [];

  for (const highlight of summary.activityHighlights) {
    const act = highlight.activity;
    const rawEntries = summary.playerRows
      .filter((row) => Boolean(row.bestByActivityId[act.id]))
      .map((row) => {
        const cell = row.bestByActivityId[act.id];
        const parts = row.player.name.trim().split(/\s+/);
        const lastName = parts.length > 1 ? parts[parts.length - 1] : parts[0];
        const scaleValue =
          act.unit === 'level-shuttle'
            ? levelShuttleToCompletedShuttles(cell.value)
            : cell.value;

        return {
          player: row.player,
          displayLabel: `#${row.player.shirtNumber} ${lastName}`,
          value: cell.value,
          scaleValue,
          formattedValue: formatAcceptanceBarValue(cell.value, act.unit),
        };
      })
      .sort((a, b) => {
        const cmp =
          act.winningRule === 'lower_is_better'
            ? a.scaleValue - b.scaleValue
            : b.scaleValue - a.scaleValue;
        if (Math.abs(cmp) > 1e-6) return cmp;
        return (a.player.shirtNumber || 0) - (b.player.shirtNumber || 0);
      });

    if (rawEntries.length === 0) continue;

    const unitNoun = getAcceptanceUnitNoun(act);
    const requestedPct = cutoffPercentByActivity[act.id] ?? defaultCutoffPercent;
    const cutoffPercent = Math.max(10, Math.min(100, Math.round(requestedPct)));

    const hasValidBenchmark =
      highlight.benchmarkTarget !== null &&
      highlight.benchmarkTarget > 0 &&
      (act.unit !== 'level-shuttle' || highlight.benchmarkTarget >= 100);

    const effectiveMode: AcceptanceTargetMode =
      mode === 'benchmark_target' && hasValidBenchmark ? 'benchmark_target' : 'cutoff_percent';

    let thresholdScaleValue: number | null = null;
    let thresholdRuleText = '';

    const leaderScale = rawEntries[0].scaleValue;

    if (effectiveMode === 'benchmark_target' && highlight.benchmarkTarget !== null) {
      if (act.unit === 'level-shuttle') {
        const targetShuttles = levelShuttleToCompletedShuttles(highlight.benchmarkTarget);
        thresholdScaleValue = targetShuttles;
        thresholdRuleText = `Benchmark · ≥ ${targetShuttles} shuttles (${formatAcceptanceBarValue(
          highlight.benchmarkTarget,
          'level-shuttle'
        )})`;
      } else if (act.winningRule === 'lower_is_better') {
        thresholdScaleValue = Number(highlight.benchmarkTarget.toFixed(2));
        thresholdRuleText = `Benchmark · ≤ ${formatAcceptanceBarValue(
          thresholdScaleValue,
          act.unit
        )} ${unitNoun.singularOrShort}`;
      } else {
        thresholdScaleValue = Number(highlight.benchmarkTarget.toFixed(2));
        thresholdRuleText = `Benchmark · ≥ ${formatAcceptanceBarValue(
          thresholdScaleValue,
          act.unit
        )} ${unitNoun.pluralNoun}`;
      }
    } else if (act.unit === 'level-shuttle') {
      const targetShuttles = Math.max(
        1,
        Math.ceil(leaderScale * (cutoffPercent / 100) - 1e-9)
      );
      const ls = completedShuttlesToLevelShuttle(targetShuttles);
      thresholdScaleValue = targetShuttles;
      thresholdRuleText = `${cutoffPercent}% cutoff · ≥ ${targetShuttles} shuttles (${ls.formatted})`;
    } else if (act.winningRule === 'lower_is_better') {
      const rawThreshold = leaderScale / (cutoffPercent / 100);
      if (act.unit === 'reps' || act.unit === 'count' || act.unit === 'points') {
        thresholdScaleValue = Math.floor(rawThreshold + 1e-9);
      } else {
        thresholdScaleValue = Math.floor(rawThreshold * 100 + 1e-9) / 100;
      }
      thresholdRuleText = `${cutoffPercent}% cutoff · ≤ ${formatAcceptanceBarValue(
        thresholdScaleValue,
        act.unit
      )} ${unitNoun.singularOrShort}`;
    } else {
      const rawThreshold = leaderScale * (cutoffPercent / 100);
      if (act.unit === 'reps' || act.unit === 'count' || act.unit === 'points') {
        thresholdScaleValue = Math.ceil(rawThreshold - 1e-9);
      } else {
        thresholdScaleValue = Math.ceil(rawThreshold * 100 - 1e-9) / 100;
      }
      thresholdRuleText = `${cutoffPercent}% cutoff · ≥ ${formatAcceptanceBarValue(
        thresholdScaleValue,
        act.unit
      )} ${unitNoun.pluralNoun}`;
    }

    const bars: DrillAcceptanceBarItem[] = rawEntries.map((entry) => {
      let meetsCutoff = true;
      let deltaToThresholdFormatted = '';

      if (thresholdScaleValue !== null) {
        if (act.winningRule === 'lower_is_better') {
          meetsCutoff = entry.scaleValue <= thresholdScaleValue + 1e-9;
          const diff = thresholdScaleValue - entry.scaleValue;
          if (Math.abs(diff) < 1e-6) {
            deltaToThresholdFormatted = 'On threshold';
          } else if (diff > 0) {
            deltaToThresholdFormatted = `${formatCompactDecimal(diff, 2)} ${unitNoun.singularOrShort} faster`;
          } else {
            deltaToThresholdFormatted = `+${formatCompactDecimal(Math.abs(diff), 2)} ${unitNoun.singularOrShort} off cutoff`;
          }
        } else {
          meetsCutoff = entry.scaleValue >= thresholdScaleValue - 1e-9;
          const diff = entry.scaleValue - thresholdScaleValue;
          if (Math.abs(diff) < 1e-6) {
            deltaToThresholdFormatted = 'On threshold';
          } else if (diff > 0) {
            deltaToThresholdFormatted = `+${formatCompactDecimal(diff, 2)} ${unitNoun.pluralNoun} above`;
          } else {
            deltaToThresholdFormatted = `${formatCompactDecimal(Math.abs(diff), 2)} ${unitNoun.pluralNoun} below`;
          }
        }
      }

      return {
        ...entry,
        meetsCutoff,
        deltaToThresholdFormatted,
      };
    });

    const meetingCount = bars.filter((b) => b.meetsCutoff).length;
    const totalCount = bars.length;
    const passRatePercent = totalCount > 0 ? Math.round((meetingCount / totalCount) * 100) : 0;

    const maxPlotValue = Math.max(
      ...bars.map((b) => b.scaleValue),
      thresholdScaleValue ?? 0
    );
    const { axisMax, axisTicks } = computeNiceAxisTicks(maxPlotValue, act.unit);

    const ruleDir =
      act.winningRule === 'lower_is_better' ? 'lower is better' : 'higher is better';

    panels.push({
      activity: act,
      mode,
      effectiveMode,
      cutoffPercent,
      thresholdScaleValue,
      thresholdRuleText,
      meetingCount,
      totalCount,
      passRatePercent,
      axisMax,
      axisTicks,
      axisUnitLabel: `${unitNoun.axisLabelPrefix} · ${ruleDir}`,
      bars,
    });
  }

  return panels;
}
