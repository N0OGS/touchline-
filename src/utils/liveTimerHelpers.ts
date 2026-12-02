import {
  Activity,
  ActivityUnit,
  AttendanceStatus,
  Player,
  Session,
  WinningRule,
} from '../types/coach';

export interface AttendanceFilterResult {
  visible: Player[];
  skippedPlayers: Player[];
  skippedCount: number;
  hasMarkedAttendance: boolean;
}

const UNAVAILABLE_STATUSES = new Set<AttendanceStatus>(['Absent', 'Injured']);

/**
 * Resolves the session whose attendance should filter Live Timer players.
 * 1. Uses currentSession if it already has marked attendance entries.
 * 2. Otherwise falls back to today's session (or most recent team session) that has marked attendance.
 */
export function resolveEffectiveSessionAttendance(
  currentSession: Session | null,
  sessions: Session[],
  teamFilter: string,
  todayYmd: string
): {
  attendance: Record<string, AttendanceStatus> | undefined;
  sourceSession: Session | null;
} {
  if (currentSession && Object.keys(currentSession.attendance || {}).length > 0) {
    return {
      attendance: currentSession.attendance,
      sourceSession: currentSession,
    };
  }

  const teamSessions = sessions.filter(
    (s) =>
      (!teamFilter || teamFilter === 'All Teams' || s.team === teamFilter) &&
      Object.keys(s.attendance || {}).length > 0
  );
  const pool =
    teamSessions.length > 0
      ? teamSessions
      : sessions.filter((s) => Object.keys(s.attendance || {}).length > 0);

  if (pool.length === 0) {
    return {
      attendance: currentSession?.attendance,
      sourceSession: currentSession,
    };
  }

  const sorted = [...pool].sort((a, b) =>
    b.date !== a.date
      ? b.date.localeCompare(a.date)
      : (b.updatedAt || '').localeCompare(a.updatedAt || '')
  );

  const todayMatch = sorted.find((s) => s.date === todayYmd);
  const picked = todayMatch || sorted[0];

  return {
    attendance: picked.attendance,
    sourceSession: picked,
  };
}

/**
 * Filters a squad for pitch-side timing based on the active session's attendance
 * and each player's injury flag.
 * - Explicit 'Available' attendance keeps the player visible.
 * - Explicit 'Absent' or 'Injured' hides the player when availableOnly is true.
 * - Players with no attendance entry are hidden only when player.isInjured is true.
 */
export function filterTimerSquadByAttendance(
  players: Player[],
  attendance: Record<string, AttendanceStatus> | undefined,
  availableOnly: boolean
): AttendanceFilterResult {
  const attendanceMap = attendance || {};
  const hasMarkedAttendance = Object.keys(attendanceMap).length > 0;

  if (!availableOnly) {
    return {
      visible: players,
      skippedPlayers: [],
      skippedCount: 0,
      hasMarkedAttendance,
    };
  }

  const visible: Player[] = [];
  const skippedPlayers: Player[] = [];

  for (const player of players) {
    const status = attendanceMap[player.id];
    const isMarkedUnavailable = status ? UNAVAILABLE_STATUSES.has(status) : false;
    const isExplicitlyAvailable = status === 'Available';

    if (isMarkedUnavailable || (!isExplicitlyAvailable && player.isInjured)) {
      skippedPlayers.push(player);
    } else {
      visible.push(player);
    }
  }

  return {
    visible,
    skippedPlayers,
    skippedCount: skippedPlayers.length,
    hasMarkedAttendance,
  };
}

export interface ShirtLookupResult {
  normalizedQuery: string;
  exactMatch: Player | null;
  candidates: Player[];
}

/**
 * Resolves a shirt-number keypad string against the timing squad.
 * Prefers exact shirtNumber match, and also returns prefix-matching candidates
 * sorted ascending by shirtNumber for rapid pitch-side selection.
 */
export function resolvePlayerByShirtInput(
  rawQuery: string,
  squad: Player[]
): ShirtLookupResult {
  const normalizedQuery = rawQuery.replace(/\D/g, '').replace(/^0+(?=\d)/, '');

  if (!normalizedQuery) {
    return {
      normalizedQuery: '',
      exactMatch: null,
      candidates: [],
    };
  }

  const sorted = [...squad].sort((a, b) => a.shirtNumber - b.shirtNumber);
  const exactMatch =
    sorted.find((p) => String(p.shirtNumber) === normalizedQuery) || null;
  const candidates = sorted
    .filter((p) => String(p.shirtNumber).startsWith(normalizedQuery))
    .slice(0, 6);

  return {
    normalizedQuery,
    exactMatch,
    candidates,
  };
}

/**
 * Removes unsaved live timing attempts from an in-progress heat/test
 * when pressing Restart so the player grid resets cleanly without
 * discarding previously saved session results.
 */
export function pruneUnsavedAttempts<T extends { isSaved?: boolean }>(
  attemptsByPlayer: Record<string, T[]>
): Record<string, T[]> {
  const next: Record<string, T[]> = {};
  for (const [playerId, list] of Object.entries(attemptsByPlayer)) {
    const savedOnly = list.filter((att) => Boolean(att.isSaved));
    if (savedOnly.length > 0) {
      next[playerId] = savedOnly;
    }
  }
  return next;
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/**
 * Formats an ISO YYYY-MM-DD date string as "26 Nov" without timezone drift.
 */
export function formatShortSessionDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec((isoDate || '').trim());
  if (!match) return isoDate || '';
  const monthIdx = parseInt(match[2], 10) - 1;
  const day = parseInt(match[3], 10);
  const monthLabel = SHORT_MONTHS[monthIdx];
  if (!monthLabel || Number.isNaN(day)) return isoDate;
  return `${day} ${monthLabel}`;
}

/**
 * Formats an ISO YYYY-MM-DD date string as "26 Nov 2026".
 */
export function formatDisplaySessionDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec((isoDate || '').trim());
  if (!match) return isoDate || '';
  const short = formatShortSessionDate(isoDate);
  return `${short} ${match[1]}`;
}

/**
 * Builds the default Timer session title (e.g. "20m Sprint · 26 Nov").
 */
export function buildDefaultTimerSessionTitle(
  activityName: string,
  isoDate: string
): string {
  const cleanAct = activityName.trim() || 'Quick Stopwatch';
  const shortDate = formatShortSessionDate(isoDate);
  return shortDate ? `${cleanAct} · ${shortDate}` : cleanAct;
}

export interface CreateTimerSessionInput {
  id?: string;
  title: string;
  date: string;
  time?: string;
  location?: string;
  team: string;
  activityName?: string;
  notes?: string;
  allTeamPlayers: Player[];
  selectedPlayerIds: Set<string>;
  coachName: string;
  coachRole: string;
  nowIso?: string;
}

/**
 * Creates a fully-formed Session object from the Live Timer setup modal
 * so it appears immediately in Sessions (Activities, Attendance & Schedule).
 */
export function buildTimerCreatedSession(input: CreateTimerSessionInput): Session {
  const nowIso = input.nowIso || new Date().toISOString();
  const cleanDate = (input.date || '').trim() || nowIso.split('T')[0];
  const cleanTitle =
    input.title.trim() ||
    buildDefaultTimerSessionTitle(input.activityName || 'Live Training', cleanDate);
  const cleanTeam =
    input.team && input.team !== 'All Teams'
      ? input.team
      : input.allTeamPlayers[0]?.team || 'All Teams';

  const attendance: Record<string, AttendanceStatus> = {};
  for (const player of input.allTeamPlayers) {
    if (input.selectedPlayerIds.has(player.id)) {
      attendance[player.id] = 'Available';
    } else if (player.isInjured) {
      attendance[player.id] = 'Injured';
    } else {
      attendance[player.id] = 'Absent';
    }
  }

  return {
    id: input.id || `sess_timer_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    title: cleanTitle,
    type: 'training',
    date: cleanDate,
    time: input.time || nowIso.slice(11, 16) || '16:00',
    location: (input.location || '').trim() || 'Training Pitch',
    team: cleanTeam,
    notes: (input.notes || '').trim() || undefined,
    attendance,
    results: [],
    baseVersion: 1,
    updatedAt: nowIso,
    coachName: input.coachName,
    coachRole: input.coachRole,
  };
}

export interface CreateTimerActivityInput {
  id?: string;
  name: string;
  category: Activity['category'];
  unit: ActivityUnit;
  winningRule: WinningRule;
  description?: string;
  team?: string;
  baselineBenchmark?: number;
}

/**
 * Builds a valid Activity object from the Live Timer modal so it registers cleanly
 * in the Sessions & Activities tab as well as the Timer quick-picker.
 */
export function buildTimerCreatedActivity(input: CreateTimerActivityInput): Activity {
  const cleanName = input.name.trim();
  const resolvedWinningRule: WinningRule =
    input.unit === 'level-shuttle' ? 'higher_is_better' : input.winningRule;
  const teamKey =
    input.team && input.team !== 'All Teams' ? input.team : 'CDBS';
  const benchmarks: Activity['benchmarks'] =
    typeof input.baselineBenchmark === 'number' &&
    !Number.isNaN(input.baselineBenchmark) &&
    input.baselineBenchmark > 0
      ? {
          [teamKey]: {
            'All Positions': input.baselineBenchmark,
          },
        }
      : {};

  return {
    id: input.id || `act_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    name: cleanName,
    category: input.category,
    unit: input.unit,
    winningRule: resolvedWinningRule,
    description: (input.description || '').trim(),
    benchmarks,
  };
}


