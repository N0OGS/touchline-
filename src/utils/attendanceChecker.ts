import { AttendanceStatus, Player, Session } from '../types/coach';

export interface AttendanceDraft {
  presentIds: string[];
  injuredIds: string[];
  hasRecordedMarks: boolean;
}

export interface DayAttendanceSummary {
  total: number;
  presentCount: number;
  absentCount: number;
  injuredCount: number;
  unmarkedCount: number;
  ratePercent: number | null;
  isRecorded: boolean;
}

export interface PlayerOverallAttendance {
  attended: number;
  marked: number;
  ratePercent: number | null;
}

export function getAttendanceCheckerPlayers(players: Player[], activeTeam: string): Player[] {
  return players
    .filter((p) => {
      if (p.isArchived || p.deletedAt) return false;
      if (activeTeam && activeTeam !== 'All Teams' && p.team !== activeTeam) return false;
      return true;
    })
    .sort((a, b) => (a.shirtNumber || 0) - (b.shirtNumber || 0) || a.name.localeCompare(b.name));
}

export function findTargetAttendanceSession(
  daySessions: Session[],
  preferredSessionId?: string | null
): Session | null {
  const active = daySessions.filter((s) => !s.deletedAt);
  if (active.length === 0) return null;
  if (preferredSessionId) {
    const match = active.find((s) => s.id === preferredSessionId);
    if (match) return match;
  }
  return active[0];
}

export function buildAttendanceDraft(
  teamPlayers: Player[],
  session: Session | null
): AttendanceDraft {
  if (!session) {
    return {
      presentIds: [],
      injuredIds: [],
      hasRecordedMarks: false,
    };
  }

  const attendance = session.attendance || {};
  const playerIds = new Set(teamPlayers.map((p) => p.id));
  const presentIds: string[] = [];
  const injuredIds: string[] = [];
  let hasRecordedMarks = false;

  for (const [playerId, status] of Object.entries(attendance)) {
    if (!playerIds.has(playerId)) continue;
    if (status === 'Available' || status === 'Absent' || status === 'Injured') {
      hasRecordedMarks = true;
    }
    if (status === 'Available') {
      presentIds.push(playerId);
    } else if (status === 'Injured') {
      injuredIds.push(playerId);
    }
  }

  return {
    presentIds,
    injuredIds,
    hasRecordedMarks,
  };
}

export function summarizeDayAttendance(
  teamPlayers: Player[],
  session: Session | null
): DayAttendanceSummary {
  const total = teamPlayers.length;
  if (!session || total === 0) {
    return {
      total,
      presentCount: 0,
      absentCount: 0,
      injuredCount: 0,
      unmarkedCount: total,
      ratePercent: null,
      isRecorded: false,
    };
  }

  const attendance = session.attendance || {};
  let presentCount = 0;
  let absentCount = 0;
  let injuredCount = 0;
  let unmarkedCount = 0;

  for (const player of teamPlayers) {
    const st = attendance[player.id];
    if (st === 'Available') presentCount += 1;
    else if (st === 'Absent') absentCount += 1;
    else if (st === 'Injured') injuredCount += 1;
    else unmarkedCount += 1;
  }

  const marked = presentCount + absentCount + injuredCount;
  return {
    total,
    presentCount,
    absentCount,
    injuredCount,
    unmarkedCount,
    ratePercent: marked > 0 ? Math.round((presentCount / marked) * 100) : null,
    isRecorded: marked > 0,
  };
}

export function computePlayerOverallAttendanceMap(
  players: Player[],
  sessions: Session[]
): Record<string, PlayerOverallAttendance> {
  const map: Record<string, PlayerOverallAttendance> = {};
  for (const p of players) {
    map[p.id] = { attended: 0, marked: 0, ratePercent: null };
  }

  for (const session of sessions) {
    if (session.deletedAt) continue;
    const attendance = session.attendance || {};
    for (const [playerId, status] of Object.entries(attendance)) {
      if (!map[playerId]) continue;
      if (status !== 'Available' && status !== 'Absent' && status !== 'Injured') continue;
      map[playerId].marked += 1;
      if (status === 'Available') {
        map[playerId].attended += 1;
      }
    }
  }

  for (const entry of Object.values(map)) {
    entry.ratePercent =
      entry.marked > 0 ? Math.round((entry.attended / entry.marked) * 100) : null;
  }

  return map;
}

export function applyAttendanceCheckToSession(params: {
  existingSession: Session | null;
  date: string;
  team: string;
  teamPlayers: Player[];
  presentPlayerIds: Iterable<string>;
  coachName?: string;
  coachRole?: string;
  nowIso?: string;
}): Session {
  const {
    existingSession,
    date,
    team,
    teamPlayers,
    presentPlayerIds,
    coachName = 'Head Coach',
    coachRole = 'Lead Academy Coach',
    nowIso = new Date().toISOString(),
  } = params;

  const presentSet = new Set(presentPlayerIds);
  const nextAttendance: Record<string, AttendanceStatus> = {
    ...(existingSession?.attendance || {}),
  };
  const nextAttendanceUpdatedAt: Record<string, string> = {
    ...(existingSession?.attendanceUpdatedAt || {}),
  };

  for (const player of teamPlayers) {
    const prevStatus = existingSession?.attendance?.[player.id];
    const nextStatus: AttendanceStatus = presentSet.has(player.id)
      ? 'Available'
      : prevStatus === 'Injured'
        ? 'Injured'
        : 'Absent';
    nextAttendance[player.id] = nextStatus;
    nextAttendanceUpdatedAt[player.id] = nowIso;
  }

  if (existingSession) {
    return {
      ...existingSession,
      attendance: nextAttendance,
      attendanceUpdatedAt: nextAttendanceUpdatedAt,
      updatedAt: nowIso,
      baseVersion: (existingSession.baseVersion || 1) + 1,
    };
  }

  return {
    id: `sess_att_${date}_${Math.random().toString(36).substring(2, 7)}`,
    title: `Training Attendance · ${date}`,
    type: 'training',
    date,
    time: '18:00',
    location: 'Main Pitch',
    team,
    notes: 'Recorded via Home Attendance Checker',
    coachName,
    coachRole,
    attendance: nextAttendance,
    attendanceUpdatedAt: nextAttendanceUpdatedAt,
    results: [],
    baseVersion: 1,
    updatedAt: nowIso,
  };
}
