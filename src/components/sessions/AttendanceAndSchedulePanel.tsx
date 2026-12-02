import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Activity,
  AttendanceStatus,
  Player,
  Session,
} from '../../types/coach';
import { generateRepeatingSessions } from '../../utils/coachMath';
import {
  applyAttendanceCheckToSession,
  buildAttendanceDraft,
  computePlayerOverallAttendanceMap,
  findTargetAttendanceSession,
  getAttendanceCheckerPlayers,
  summarizeDayAttendance,
} from '../../utils/attendanceChecker';
import { SessionLoggingModal } from './SessionLoggingModal';
import { sharedProfileService } from '../../services/sharedProfileService';
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Plus,
  Repeat,
  Trophy,
  Users,
  XCircle,
} from 'lucide-react';

interface AttendanceAndSchedulePanelProps {
  mode: 'attendance' | 'schedule';
  sessions: Session[];
  players: Player[];
  activities: Activity[];
  activeTeam: string;
  availableTeams: string[];
  onSaveSession: (session: Session) => void;
  onSaveMultipleSessions?: (sessions: Session[]) => void;
  onOpenSessionActivities?: (session: Session) => void;
}

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const parts = isoDate.split('-').map((n) => parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => isNaN(n))) {
    return new Date().toISOString().split('T')[0];
  }
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  return dt.toISOString().split('T')[0];
}

export const AttendanceAndSchedulePanel: React.FC<AttendanceAndSchedulePanelProps> = ({
  mode,
  sessions,
  players,
  activities,
  activeTeam,
  availableTeams,
  onSaveSession,
  onSaveMultipleSessions,
  onOpenSessionActivities,
}) => {
  const todayIso = new Date().toISOString().split('T')[0];
  const [selectedDateString, setSelectedDateString] = useState<string>(todayIso);
  const [currentDate, setCurrentDate] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  // Schedule & RSVP Modals
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [showRepeatModal, setShowRepeatModal] = useState<Session | null>(null);
  const [repeatWeeksCount, setRepeatWeeksCount] = useState<number>(4);
  const [attendanceModalSessionId, setAttendanceModalSessionId] = useState<string | null>(null);
  const attendanceModalSession =
    sessions.find((s) => s.id === attendanceModalSessionId) || null;

  // Daily Attendance Checker state
  const [checkerSessionId, setCheckerSessionId] = useState<string | null>(null);
  const [draftPresentIds, setDraftPresentIds] = useState<Set<string>>(() => new Set());
  const [checkerDirty, setCheckerDirty] = useState<boolean>(false);
  const [attendanceSavedNotice, setAttendanceSavedNotice] = useState<string | null>(null);

  // Calendar math
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const firstDayOfMonth = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const monthNames = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];

  const handleSelectDate = (dateStr: string) => {
    setSelectedDateString(dateStr);
    const parts = dateStr.split('-').map((n) => parseInt(n, 10));
    if (parts.length === 3 && !parts.some((n) => isNaN(n))) {
      setCurrentDate(new Date(parts[0], parts[1] - 1, 1));
    }
  };

  const handlePrevMonth = () => setCurrentDate(new Date(year, month - 1, 1));
  const handleNextMonth = () => setCurrentDate(new Date(year, month + 1, 1));
  const handleToday = () => {
    const now = new Date();
    setCurrentDate(new Date(now.getFullYear(), now.getMonth(), 1));
    setSelectedDateString(now.toISOString().split('T')[0]);
  };

  // Filtered sessions by activeTeam
  const filteredSessions = useMemo(
    () =>
      sessions.filter((s) => {
        if (s.deletedAt) return false;
        if (activeTeam === 'All Teams' || !activeTeam) return true;
        return s.team === activeTeam;
      }),
    [sessions, activeTeam]
  );

  // Sessions on selected date
  const daySessions = useMemo(
    () =>
      filteredSessions
        .filter((s) => s.date === selectedDateString)
        .sort((a, b) => (a.time || '').localeCompare(b.time || '')),
    [filteredSessions, selectedDateString]
  );

  // Recent / upcoming session dates for 1-tap attendance date switching
  const quickSessionDates = useMemo(() => {
    const unique = Array.from(new Set(filteredSessions.map((s) => s.date)))
      .filter(Boolean)
      .sort((a, b) => b.localeCompare(a))
      .slice(0, 5);
    return unique;
  }, [filteredSessions]);

  // Attendance Checker derived state
  const checkerPlayers = useMemo(
    () => getAttendanceCheckerPlayers(players, activeTeam),
    [players, activeTeam]
  );

  const targetCheckerSession = useMemo(
    () => findTargetAttendanceSession(daySessions, checkerSessionId),
    [daySessions, checkerSessionId]
  );

  const targetCheckerSignature = useMemo(() => {
    if (!targetCheckerSession) return `none_${selectedDateString}_${activeTeam}`;
    const attEntries = Object.entries(targetCheckerSession.attendance || {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}:${v}`)
      .join('|');
    return `${targetCheckerSession.id}_${targetCheckerSession.updatedAt}_${attEntries}`;
  }, [targetCheckerSession, selectedDateString, activeTeam]);

  useEffect(() => {
    const draft = buildAttendanceDraft(checkerPlayers, targetCheckerSession);
    setDraftPresentIds(new Set(draft.presentIds));
    setCheckerDirty(false);
  }, [targetCheckerSignature, checkerPlayers]);

  const dayAttendanceSummary = useMemo(
    () => summarizeDayAttendance(checkerPlayers, targetCheckerSession),
    [checkerPlayers, targetCheckerSession]
  );

  const overallAttendanceByPlayer = useMemo(
    () => computePlayerOverallAttendanceMap(checkerPlayers, filteredSessions),
    [checkerPlayers, filteredSessions]
  );

  const toggleDraftPlayerPresent = (playerId: string) => {
    setDraftPresentIds((prev) => {
      const next = new Set(prev);
      if (next.has(playerId)) next.delete(playerId);
      else next.add(playerId);
      return next;
    });
    setCheckerDirty(true);
    setAttendanceSavedNotice(null);
  };

  const handleMarkAllPresent = () => {
    setDraftPresentIds(new Set(checkerPlayers.map((p) => p.id)));
    setCheckerDirty(true);
    setAttendanceSavedNotice(null);
  };

  const handleClearPresentDraft = () => {
    setDraftPresentIds(new Set());
    setCheckerDirty(true);
    setAttendanceSavedNotice(null);
  };

  const handleRecordDayAttendance = () => {
    if (checkerPlayers.length === 0) return;
    const activeStaff = sharedProfileService.getState().activeStaff;
    const fallbackTeam =
      activeTeam && activeTeam !== 'All Teams'
        ? activeTeam
        : targetCheckerSession?.team ||
          availableTeams.find((t) => t && t !== 'All Teams') ||
          checkerPlayers[0]?.team ||
          'CDBS';

    const saved = applyAttendanceCheckToSession({
      existingSession: targetCheckerSession,
      date: selectedDateString,
      team: fallbackTeam,
      teamPlayers: checkerPlayers,
      presentPlayerIds: draftPresentIds,
      coachName: activeStaff?.name || 'Head Coach',
      coachRole: activeStaff?.role || 'Lead Academy Coach',
    });

    onSaveSession(saved);
    setCheckerSessionId(saved.id);
    setCheckerDirty(false);

    const presentCount = draftPresentIds.size;
    setAttendanceSavedNotice(
      `Attendance recorded for ${selectedDateString}: ${presentCount}/${checkerPlayers.length} present.`
    );
    setTimeout(() => setAttendanceSavedNotice(null), 5000);
  };

  const handleExecuteRepeat = () => {
    if (!showRepeatModal) return;
    const existingKeys = new Set(sessions.map((s) => `${s.date}_${s.team}_${s.title}`));
    const generated = generateRepeatingSessions(showRepeatModal, repeatWeeksCount, existingKeys);
    if (generated.length > 0) {
      if (onSaveMultipleSessions) {
        onSaveMultipleSessions(generated);
      } else {
        generated.forEach((g) => onSaveSession(g));
      }
    }
    setShowRepeatModal(null);
  };

  const handleUpdatePlayerAttendance = (
    session: Session,
    playerId: string,
    status: AttendanceStatus
  ) => {
    const latestSession = sessions.find((s) => s.id === session.id) || session;
    const nowIso = new Date().toISOString();
    const updatedSession: Session = {
      ...latestSession,
      attendance: { ...(latestSession.attendance || {}), [playerId]: status },
      attendanceUpdatedAt: {
        ...(latestSession.attendanceUpdatedAt || {}),
        [playerId]: nowIso,
      },
      updatedAt: nowIso,
      baseVersion: (latestSession.baseVersion || 1) + 1,
    };
    onSaveSession(updatedSession);
  };

  const upcomingSessions = useMemo(
    () =>
      filteredSessions
        .filter((s) => s.date !== selectedDateString && s.date >= selectedDateString)
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(0, 3),
    [filteredSessions, selectedDateString]
  );

  return (
    <div className="space-y-4">
      {mode === 'attendance' && (
        <section
          aria-label="Session Attendance Checker"
          className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4"
        >
          {/* Date Selector & Quick Session Date Jump */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-neutral-200 dark:border-neutral-800 pb-3.5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm sm:text-base font-black uppercase tracking-tight text-black dark:text-white">
                  Attendance Checker
                </h3>
                <span className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
                  {selectedDateString}
                </span>
                <span className="text-xs text-neutral-400" aria-hidden="true">
                  ·
                </span>
                <span className="text-xs font-bold uppercase tracking-wider text-neutral-600 dark:text-neutral-300">
                  {activeTeam}
                </span>
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 tabular-nums">
                {checkerPlayers.length === 0
                  ? 'Add active players in My Squad to record daily attendance.'
                  : checkerDirty
                    ? `Tap players who are present · ${draftPresentIds.size} selected (${checkerPlayers.length - draftPresentIds.size} absent)`
                    : dayAttendanceSummary.isRecorded
                      ? `Recorded: ${dayAttendanceSummary.presentCount} present · ${dayAttendanceSummary.absentCount} absent${
                          dayAttendanceSummary.injuredCount > 0
                            ? ` · ${dayAttendanceSummary.injuredCount} injured`
                            : ''
                        } (${dayAttendanceSummary.ratePercent ?? 0}%)`
                      : `Tap player names present on ${selectedDateString}, then tap Record Attendance.`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center rounded-xl border border-neutral-300 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 overflow-hidden">
                <button
                  type="button"
                  onClick={() => handleSelectDate(shiftIsoDate(selectedDateString, -1))}
                  aria-label="Previous day"
                  className="min-h-[40px] min-w-[38px] flex items-center justify-center text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <input
                  type="date"
                  aria-label="Attendance date"
                  value={selectedDateString}
                  onChange={(e) => {
                    if (e.target.value) handleSelectDate(e.target.value);
                  }}
                  className="min-h-[40px] px-2 bg-transparent text-xs font-mono font-bold text-black dark:text-white focus:outline-none cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => handleSelectDate(shiftIsoDate(selectedDateString, 1))}
                  aria-label="Next day"
                  className="min-h-[40px] min-w-[38px] flex items-center justify-center text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={handleToday}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 border border-neutral-300 dark:border-neutral-700 text-xs font-bold uppercase tracking-wider text-black dark:text-white cursor-pointer whitespace-nowrap"
              >
                Today
              </button>
            </div>
          </div>

          {/* Target Session Info + Action Buttons */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {daySessions.length > 1 ? (
                <select
                  aria-label="Select session for attendance"
                  value={targetCheckerSession?.id || ''}
                  onChange={(e) => setCheckerSessionId(e.target.value || null)}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 text-xs font-bold text-black dark:text-white cursor-pointer"
                >
                  {daySessions.map((sess) => (
                    <option key={sess.id} value={sess.id}>
                      {sess.title} ({sess.time})
                    </option>
                  ))}
                </select>
              ) : targetCheckerSession ? (
                <div className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-300">
                  <span className="font-bold text-black dark:text-white">
                    {targetCheckerSession.title}
                  </span>
                  <span className="font-mono text-neutral-500">
                    {targetCheckerSession.time} · {targetCheckerSession.location}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAttendanceModalSessionId(targetCheckerSession.id)}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-[11px] font-bold uppercase tracking-wider text-black dark:text-white cursor-pointer whitespace-nowrap"
                  >
                    Mark Injured / RSVP
                  </button>
                </div>
              ) : (
                <span className="text-xs text-neutral-500 dark:text-neutral-400">
                  No scheduled session on {selectedDateString} — recording will auto-create one.
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleMarkAllPresent}
                disabled={checkerPlayers.length === 0}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 border border-neutral-300 dark:border-neutral-700 text-xs font-bold uppercase tracking-wider text-black dark:text-white disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                All Present
              </button>

              <button
                type="button"
                onClick={handleClearPresentDraft}
                disabled={checkerPlayers.length === 0 || draftPresentIds.size === 0}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 border border-neutral-300 dark:border-neutral-700 text-xs font-bold uppercase tracking-wider text-neutral-700 dark:text-neutral-300 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Clear
              </button>

              <button
                type="button"
                onClick={handleRecordDayAttendance}
                disabled={checkerPlayers.length === 0}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-black dark:bg-white text-white dark:text-black text-xs font-black uppercase tracking-wider hover:opacity-90 disabled:opacity-40 transition-opacity cursor-pointer shadow-xs flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                Record Attendance ({draftPresentIds.size}/{checkerPlayers.length})
              </button>
            </div>
          </div>

          {quickSessionDates.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar text-[11px]">
              <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 shrink-0 mr-1">
                Recent Sessions:
              </span>
              {quickSessionDates.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => handleSelectDate(d)}
                  className={`min-h-[32px] px-2.5 py-1 rounded-lg font-mono font-bold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    selectedDateString === d
                      ? 'bg-black text-white dark:bg-white dark:text-black border-black dark:border-white'
                      : 'bg-neutral-50 dark:bg-neutral-950 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-neutral-400'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          )}

          {attendanceSavedNotice && (
            <div className="p-3 rounded-xl bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 text-xs font-bold text-black dark:text-white flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{attendanceSavedNotice}</span>
            </div>
          )}

          {checkerPlayers.length === 0 ? (
            <div className="p-6 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-dashed border-neutral-300 dark:border-neutral-800 text-center text-xs text-neutral-500">
              No active players found for {activeTeam}.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
              {checkerPlayers.map((player) => {
                const isPresent = draftPresentIds.has(player.id);
                const recordedStatus = targetCheckerSession?.attendance?.[player.id];
                const overall = overallAttendanceByPlayer[player.id];
                const statusLabel = isPresent
                  ? 'Present'
                  : !checkerDirty && recordedStatus === 'Injured'
                    ? 'Injured'
                    : !checkerDirty && recordedStatus === 'Absent'
                      ? 'Absent'
                      : 'Not present';
                const overallText =
                  overall && overall.marked > 0
                    ? ` · ${overall.ratePercent}% (${overall.attended}/${overall.marked})`
                    : '';

                return (
                  <button
                    key={player.id}
                    type="button"
                    aria-pressed={isPresent}
                    onClick={() => toggleDraftPlayerPresent(player.id)}
                    className={`min-h-[58px] p-2.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-1.5 select-none active:scale-[0.98] ${
                      isPresent
                        ? 'bg-black text-white dark:bg-white dark:text-black border-black dark:border-white shadow-xs'
                        : 'bg-neutral-50 dark:bg-neutral-950 text-black dark:text-white border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5 w-full">
                      <span
                        className={`text-[11px] font-mono font-bold tabular-nums ${
                          isPresent
                            ? 'text-neutral-300 dark:text-neutral-700'
                            : 'text-neutral-500 dark:text-neutral-400'
                        }`}
                      >
                        #{player.shirtNumber}
                      </span>
                      <span
                        className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 ${
                          isPresent
                            ? 'bg-white text-black dark:bg-black dark:text-white border-white dark:border-black'
                            : 'border-neutral-300 dark:border-neutral-700'
                        }`}
                      >
                        {isPresent && <Check className="w-3 h-3 stroke-[3]" />}
                      </span>
                    </div>

                    <div className="w-full min-w-0">
                      <div className="text-xs font-bold leading-tight truncate">
                        {player.name}
                      </div>
                      <div
                        className={`text-[10px] font-medium tabular-nums truncate mt-0.5 ${
                          isPresent
                            ? 'text-neutral-300 dark:text-neutral-700'
                            : 'text-neutral-500 dark:text-neutral-400'
                        }`}
                      >
                        {statusLabel}
                        {overallText}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {mode === 'schedule' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-black uppercase tracking-wider text-black dark:text-white">
                Training &amp; Match Calendar
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Select a date to view sessions, update RSVPs, or schedule fixtures
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowAddModal(true);
              }}
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-black dark:bg-white text-white dark:text-black text-xs font-bold uppercase tracking-wider rounded-xl hover:opacity-90 transition-opacity cursor-pointer shadow-sm shrink-0 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" /> Schedule Session
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            {/* Calendar Viewport */}
            <div className="md:col-span-7 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2.5">
                  <h4 className="text-base sm:text-lg font-black uppercase tracking-tight text-black dark:text-white tabular-nums">
                    {monthNames[month]} {year}
                  </h4>
                  <button
                    type="button"
                    onClick={handleToday}
                    className="min-h-[34px] px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded-lg border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors cursor-pointer"
                  >
                    Today
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handlePrevMonth}
                    aria-label="Previous Month"
                    className="min-w-[40px] min-h-[40px] p-2 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 text-black dark:text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleNextMonth}
                    aria-label="Next Month"
                    className="min-w-[40px] min-h-[40px] p-2 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 text-black dark:text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1 text-center mb-2">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                  <span
                    key={d}
                    className="text-[10px] font-black uppercase tracking-wider text-neutral-400 dark:text-neutral-500 py-1"
                  >
                    {d}
                  </span>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1 flex-1">
                {Array.from({ length: firstDayOfMonth }).map((_, idx) => (
                  <div
                    key={`empty-${idx}`}
                    className="h-10 sm:h-12 rounded-lg bg-neutral-50/50 dark:bg-neutral-950/30"
                  />
                ))}

                {Array.from({ length: daysInMonth }).map((_, idx) => {
                  const dayNum = idx + 1;
                  const formattedDay = dayNum < 10 ? `0${dayNum}` : `${dayNum}`;
                  const formattedMonth = month + 1 < 10 ? `0${month + 1}` : `${month + 1}`;
                  const dateStr = `${year}-${formattedMonth}-${formattedDay}`;
                  const isSelected = selectedDateString === dateStr;
                  const isToday = dateStr === todayIso;
                  const dayEvents = filteredSessions.filter((s) => s.date === dateStr);
                  const hasMatch = dayEvents.some((s) => s.type === 'match');
                  const hasTraining = dayEvents.some((s) => s.type === 'training');

                  return (
                    <motion.button
                      key={dateStr}
                      type="button"
                      whileTap={{ scale: 0.92 }}
                      onClick={() => setSelectedDateString(dateStr)}
                      className={`min-h-[44px] h-11 sm:h-13 rounded-xl flex flex-col items-center justify-between p-1 transition-all cursor-pointer border tabular-nums ${
                        isSelected
                          ? 'bg-black text-white dark:bg-white dark:text-black border-black dark:border-white font-black ring-2 ring-neutral-400/70'
                          : isToday
                            ? 'bg-neutral-100 dark:bg-neutral-900 border-black/50 dark:border-white/50 text-black dark:text-white font-black'
                            : 'bg-neutral-50 dark:bg-neutral-950 hover:bg-neutral-100 dark:hover:bg-neutral-800 border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200'
                      }`}
                    >
                      <span className="text-xs sm:text-sm font-bold leading-none mt-0.5">
                        {dayNum}
                      </span>
                      <div className="flex items-center gap-1 mb-0.5">
                        {hasMatch && (
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              isSelected
                                ? 'bg-neutral-300 dark:bg-neutral-700'
                                : 'bg-black dark:bg-white'
                            }`}
                            title="Match Day"
                          />
                        )}
                        {hasTraining && (
                          <span
                            className={`w-1.5 h-1.5 rounded-sm ${
                              isSelected
                                ? 'bg-neutral-400 dark:bg-neutral-600'
                                : 'bg-neutral-500'
                            }`}
                            title="Training Session"
                          />
                        )}
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            </div>

            {/* Selected Day Agenda */}
            <div className="md:col-span-5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col justify-between min-h-[260px]">
              <div>
                <div className="flex items-center justify-between mb-3 border-b border-neutral-200 dark:border-neutral-800 pb-2">
                  <div className="flex items-center gap-2">
                    <CalendarIcon className="w-4 h-4 text-neutral-500" />
                    <h4 className="text-xs sm:text-sm font-black uppercase tracking-wider text-black dark:text-white">
                      Schedule for {selectedDateString}
                    </h4>
                  </div>
                  <span className="text-xs font-semibold text-neutral-500">
                    {daySessions.length} {daySessions.length === 1 ? 'event' : 'events'}
                  </span>
                </div>

                {daySessions.length === 0 ? (
                  <div className="flex-1 flex flex-col justify-between py-2">
                    <div className="flex flex-col items-center justify-center text-center py-5 px-3 bg-neutral-50 dark:bg-neutral-950/60 rounded-2xl border border-neutral-200/80 dark:border-neutral-800/80 mb-3">
                      <div className="w-10 h-10 rounded-2xl bg-neutral-200 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400 flex items-center justify-center mb-2">
                        <CalendarIcon className="w-5 h-5" />
                      </div>
                      <h5 className="text-xs font-black uppercase tracking-wider text-black dark:text-white mb-0.5">
                        No Schedule for This Date
                      </h5>
                      <p className="text-[11px] text-neutral-500 max-w-xs mb-3">
                        No training sessions or fixtures planned. Add activities below.
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setShowAddModal(true);
                          }}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-black dark:bg-white text-white dark:text-black text-[11px] font-bold uppercase tracking-wider hover:opacity-90 transition-opacity cursor-pointer shadow-xs"
                        >
                          + Schedule Session
                        </button>
                      </div>
                    </div>

                    {upcomingSessions.length > 0 && (
                      <div className="space-y-1.5">
                        <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 dark:text-neutral-500 block px-0.5">
                          Upcoming On Schedule
                        </span>
                        <div className="space-y-1.5">
                          {upcomingSessions.map((nextSession) => (
                            <button
                              key={nextSession.id}
                              type="button"
                              onClick={() => handleSelectDate(nextSession.date)}
                              className="w-full text-left p-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 flex items-center justify-between gap-2 hover:border-neutral-400 dark:hover:border-neutral-700 transition-colors cursor-pointer"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-xs font-mono font-bold text-neutral-500 shrink-0">
                                  {nextSession.date.slice(5)}
                                </span>
                                <span className="text-xs font-bold text-black dark:text-white truncate">
                                  {nextSession.title}
                                </span>
                              </div>
                              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 shrink-0">
                                {nextSession.time}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {daySessions.map((session) => {
                      const attendanceKeys = Object.keys(session.attendance || {});
                      const availableCount = attendanceKeys.filter(
                        (k) => session.attendance[k] === 'Available'
                      ).length;
                      const injuredCount = attendanceKeys.filter(
                        (k) => session.attendance[k] === 'Injured'
                      ).length;
                      const absentCount = attendanceKeys.filter(
                        (k) => session.attendance[k] === 'Absent'
                      ).length;

                      return (
                        <div
                          key={session.id}
                          className="p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 flex flex-col justify-between gap-3"
                        >
                          <div>
                            <div className="flex items-center gap-2 mb-1">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider ${
                                  session.type === 'match'
                                    ? 'bg-black text-white dark:bg-white dark:text-black'
                                    : 'bg-neutral-200 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200'
                                }`}
                              >
                                {session.type === 'match' ? 'Match' : 'Training'}
                              </span>
                              <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                                {session.team}
                              </span>
                            </div>

                            <h5 className="text-sm sm:text-base font-bold text-black dark:text-white">
                              {session.title}
                            </h5>

                            {session.type === 'match' && session.matchDetails && (
                              <div className="text-xs font-semibold text-neutral-600 dark:text-neutral-400 flex items-center gap-1.5 mt-0.5">
                                <Trophy className="w-3.5 h-3.5" /> vs{' '}
                                {session.matchDetails.opponent}
                                {session.matchDetails.touchlineScore !== undefined && (
                                  <span className="font-mono font-bold ml-1">
                                    ({session.matchDetails.touchlineScore} -{' '}
                                    {session.matchDetails.opponentScore})
                                  </span>
                                )}
                              </div>
                            )}

                            <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-500 dark:text-neutral-400 mt-2">
                              <span className="flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5" /> {session.time}
                              </span>
                              <span className="flex items-center gap-1">
                                <MapPin className="w-3.5 h-3.5" /> {session.location}
                              </span>
                              {session.coachName && (
                                <span className="font-medium text-neutral-600 dark:text-neutral-400">
                                  · {session.coachName}
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 mt-2.5 text-[11px] font-bold text-neutral-700 dark:text-neutral-300">
                              <span className="inline-flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3" />
                                {availableCount} Available
                              </span>
                              {injuredCount > 0 && (
                                <span className="inline-flex items-center gap-1">
                                  <AlertTriangle className="w-3 h-3" />
                                  {injuredCount} Injured
                                </span>
                              )}
                              {absentCount > 0 && (
                                <span className="inline-flex items-center gap-1">
                                  <XCircle className="w-3 h-3" />
                                  {absentCount} Absent
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                            <button
                              type="button"
                              onClick={() => setAttendanceModalSessionId(session.id)}
                              className="flex-1 min-h-[38px] px-3 py-1.5 bg-neutral-200 dark:bg-neutral-800 hover:bg-neutral-300 dark:hover:bg-neutral-700 text-black dark:text-white rounded-lg text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                            >
                              <Users className="w-3.5 h-3.5" /> RSVP
                            </button>

                            <button
                              type="button"
                              onClick={() => setShowRepeatModal(session)}
                              className="min-h-[38px] px-3 py-1.5 bg-white dark:bg-neutral-900 hover:bg-neutral-100 dark:hover:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-lg text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                              title="Repeat across upcoming weeks"
                            >
                              <Repeat className="w-3.5 h-3.5" /> Repeat
                            </button>

                            {onOpenSessionActivities && (
                              <button
                                type="button"
                                onClick={() => onOpenSessionActivities(session)}
                                className="min-h-[38px] px-3 py-1.5 bg-black dark:bg-white text-white dark:text-black rounded-lg text-xs font-bold uppercase tracking-wider cursor-pointer hover:opacity-90"
                              >
                                Drills
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Repeat Session Modal */}
      <AnimatePresence>
        {showRepeatModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowRepeatModal(null)}
              className="absolute inset-0 bg-black/70 backdrop-blur-xs"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 16 }}
              className="relative z-10 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-2xl p-6 max-w-md w-full shadow-2xl"
            >
              <h3 className="text-lg font-black uppercase tracking-tight text-black dark:text-white mb-2">
                Repeat Scheduled Session
              </h3>
              <p className="text-xs text-neutral-600 dark:text-neutral-400 mb-4">
                Repeats &quot;{showRepeatModal.title}&quot; on subsequent weeks without accidental duplication.
              </p>

              <div className="mb-4">
                <label className="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-1">
                  Number of Weeks to Repeat
                </label>
                <select
                  value={repeatWeeksCount}
                  onChange={(e) => setRepeatWeeksCount(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-sm font-semibold text-black dark:text-white"
                >
                  <option value={2}>2 additional weeks</option>
                  <option value={4}>4 additional weeks (1 month)</option>
                  <option value={8}>8 additional weeks (2 months)</option>
                  <option value={12}>12 additional weeks (Quarter)</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowRepeatModal(null)}
                  className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleExecuteRepeat}
                  className="min-h-[40px] px-4 py-2 bg-black dark:bg-white text-white dark:text-black rounded-xl text-xs font-bold uppercase tracking-wider hover:opacity-90 cursor-pointer shadow-sm"
                >
                  Generate Repeating Sessions
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* RSVP / Detailed Status Modal */}
      <AnimatePresence>
        {attendanceModalSession && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setAttendanceModalSessionId(null)}
              className="absolute inset-0 bg-black/70 backdrop-blur-xs"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 16 }}
              className="relative z-10 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-2xl p-6 max-w-lg w-full max-h-[85vh] flex flex-col shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 pb-3 mb-4">
                <div>
                  <h3 className="text-base font-black uppercase tracking-tight text-black dark:text-white">
                    Squad Availability &amp; RSVP
                  </h3>
                  <p className="text-xs text-neutral-500">
                    {attendanceModalSession.title} ({attendanceModalSession.date})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAttendanceModalSessionId(null)}
                  aria-label="Close RSVP modal"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center text-neutral-500 hover:text-black dark:hover:text-white font-bold text-sm cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-2 pr-1">
                {players
                  .filter(
                    (p) =>
                      !p.isArchived &&
                      (attendanceModalSession.team === 'All Teams' ||
                        p.team === attendanceModalSession.team)
                  )
                  .map((player) => {
                    const status = attendanceModalSession.attendance?.[player.id] || 'Available';
                    return (
                      <div
                        key={player.id}
                        className="p-3 bg-neutral-100 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-6 h-6 rounded bg-neutral-200 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 font-bold text-xs flex items-center justify-center shrink-0">
                            {player.shirtNumber}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-black dark:text-white truncate">
                                {player.name}
                              </span>
                              {player.isInjured && (
                                <AlertTriangle className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                              )}
                            </div>
                            <span className="text-[10px] text-neutral-500 font-medium">
                              {player.position}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {(['Available', 'Injured', 'Absent'] as AttendanceStatus[]).map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() =>
                                handleUpdatePlayerAttendance(attendanceModalSession, player.id, st)
                              }
                              className={`min-h-[34px] px-2.5 py-1 text-[10px] font-bold uppercase rounded-lg border transition-colors cursor-pointer ${
                                status === st
                                  ? 'bg-black text-white dark:bg-white dark:text-black border-black dark:border-white shadow-xs'
                                  : 'bg-transparent text-neutral-600 dark:text-neutral-400 border-neutral-300 dark:border-neutral-800 hover:border-neutral-400'
                              }`}
                            >
                              {st}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
              </div>

              <div className="pt-4 border-t border-neutral-200 dark:border-neutral-800 mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={() => setAttendanceModalSessionId(null)}
                  className="min-h-[40px] px-5 py-2 bg-black dark:bg-white text-white dark:text-black font-bold uppercase text-xs rounded-xl cursor-pointer shadow-sm"
                >
                  Done
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Schedule Session Modal */}
      <SessionLoggingModal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        activities={activities}
        players={players}
        activeTeam={activeTeam}
        prefillDate={selectedDateString}
        onSaveSession={(newSess) => {
          onSaveSession(newSess);
          setShowAddModal(false);
        }}
      />
    </div>
  );
};
