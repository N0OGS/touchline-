import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Activity,
  Player,
  Session,
  STANDARD_POSITIONS,
} from '../../types/coach';
import {
  buildSessionComparisonLeaderboard,
  formatScoreOutput,
  getMeasuredSessionsForActivity,
} from '../../utils/coachMath';
import {
  Trophy,
  Calendar,
  ArrowLeftRight,
  TrendingUp,
  TrendingDown,
  Minus,
  CheckCircle2,
  Target,
  BarChart3,
  Plus,
  Edit2,
} from 'lucide-react';

interface LeaderboardsViewProps {
  sessions: Session[];
  activities: Activity[];
  players: Player[];
  activeTeam: string;
  lockedActivityId?: string;
  onLogSessionForDate: (prefillDate?: string, prefillActivityId?: string) => void;
  onEditPlayerResults?: (session: Session, player: Player, activity: Activity) => void;
}

function toVisualNumericValue(val: number, unit: Activity['unit']): number {
  if (unit === 'level-shuttle') {
    const lvl = Math.floor(val / 100);
    const sht = val % 100;
    return lvl + sht / 15;
  }
  return val;
}

export const LeaderboardsView: React.FC<LeaderboardsViewProps> = ({
  sessions,
  activities,
  players,
  activeTeam,
  lockedActivityId,
  onLogSessionForDate,
  onEditPlayerResults,
}) => {
  // Default to lockedActivityId or the first activity that actually has measured sessions
  const defaultActivityId = useMemo(() => {
    if (lockedActivityId) return lockedActivityId;
    const withData = activities.find(
      (a) => getMeasuredSessionsForActivity(sessions, a, activeTeam, activities).length > 0
    );
    return withData?.id || activities[0]?.id || '';
  }, [lockedActivityId, activities, sessions, activeTeam]);

  const [selectedActivityId, setSelectedActivityId] = useState<string>(defaultActivityId);
  const [specificDateInput, setSpecificDateInput] = useState<string>('');
  const [primarySessionId, setPrimarySessionId] = useState<string>('');
  const [compareSessionId, setCompareSessionId] = useState<string>('');
  const [positionFilter, setPositionFilter] = useState<string>('All Positions');

  const manualEmptyDateRef = useRef<boolean>(false);
  const prevMeasuredIdsRef = useRef<string[]>([]);
  const prevContextKeyRef = useRef<string>('');

  // Keep selectedActivityId synchronized with lockedActivityId or valid activities
  useEffect(() => {
    if (lockedActivityId) {
      setSelectedActivityId(lockedActivityId);
      return;
    }
    if (!activities.some((a) => a.id === selectedActivityId)) {
      setSelectedActivityId(defaultActivityId);
    }
  }, [lockedActivityId, activities, selectedActivityId, defaultActivityId]);

  const effectiveActivityId = lockedActivityId || selectedActivityId;

  const selectedActivity = useMemo(
    () => activities.find((a) => a.id === effectiveActivityId) || activities[0] || null,
    [activities, effectiveActivityId]
  );

  // All measured sessions for this activity + team, newest first
  const measuredSessions = useMemo(() => {
    if (!selectedActivity) return [];
    return getMeasuredSessionsForActivity(sessions, selectedActivity, activeTeam, activities);
  }, [sessions, selectedActivity, activeTeam, activities]);

  // Distinct recorded dates (newest first) for quick date chips
  const recordedDates = useMemo(() => {
    const seen = new Set<string>();
    const dates: string[] = [];
    for (const s of measuredSessions) {
      if (!seen.has(s.date)) {
        seen.add(s.date);
        dates.push(s.date);
      }
    }
    return dates;
  }, [measuredSessions]);

  // Sync primary & compare sessions cleanly without overriding user's manual empty-date selection
  useEffect(() => {
    const contextKey = `${selectedActivity?.id || ''}::${activeTeam}`;
    const contextChanged = prevContextKeyRef.current !== contextKey;
    const currentIds = measuredSessions.map((s) => s.id);
    const newlyAddedSession = measuredSessions.find(
      (s) => !prevMeasuredIdsRef.current.includes(s.id)
    );

    prevContextKeyRef.current = contextKey;
    prevMeasuredIdsRef.current = currentIds;

    if (measuredSessions.length === 0) {
      manualEmptyDateRef.current = false;
      setPrimarySessionId('');
      setCompareSessionId('');
      if (!specificDateInput) {
        setSpecificDateInput(new Date().toISOString().split('T')[0]);
      }
      return;
    }

    const pickDefaultCompare = (primary: typeof measuredSessions[number]) =>
      measuredSessions.find((s) => s.date !== primary.date) ||
      measuredSessions.find((s) => s.id !== primary.id);

    // 1. If activity/team switched, reset to latest vs previous
    if (contextChanged) {
      manualEmptyDateRef.current = false;
      const latest = measuredSessions[0];
      setPrimarySessionId(latest.id);
      setSpecificDateInput(latest.date);
      setCompareSessionId(pickDefaultCompare(latest)?.id || '');
      return;
    }

    // 2. If user just logged a brand-new session for this activity, auto-select it as Date A and pair with a prior different-date session as Date B
    if (newlyAddedSession && currentIds.length > 0) {
      manualEmptyDateRef.current = false;
      const previousSession =
        (primarySessionId && primarySessionId !== newlyAddedSession.id
          ? measuredSessions.find(
              (s) => s.id === primarySessionId && s.date !== newlyAddedSession.date
            )
          : undefined) || pickDefaultCompare(newlyAddedSession);
      setPrimarySessionId(newlyAddedSession.id);
      setSpecificDateInput(newlyAddedSession.date);
      setCompareSessionId(previousSession?.id || '');
      return;
    }

    // 3. Respect manual empty date choice so empty-date state stays visible
    if (manualEmptyDateRef.current) {
      return;
    }

    // 4. Keep existing selection valid or initialize
    const primaryExists = measuredSessions.some((s) => s.id === primarySessionId);
    if (!primaryExists) {
      const latest = measuredSessions[0];
      setPrimarySessionId(latest.id);
      setSpecificDateInput(latest.date);
      setCompareSessionId(pickDefaultCompare(latest)?.id || '');
      return;
    }

    if (
      compareSessionId &&
      (!measuredSessions.some((s) => s.id === compareSessionId) || compareSessionId === primarySessionId)
    ) {
      const currentPrimary = measuredSessions.find((s) => s.id === primarySessionId);
      const fallbackCompare = currentPrimary
        ? pickDefaultCompare(currentPrimary)
        : measuredSessions.find((s) => s.id !== primarySessionId);
      setCompareSessionId(fallbackCompare?.id || '');
    }
  }, [measuredSessions, selectedActivity?.id, activeTeam]);

  // Handle direct calendar date jump
  const handleSpecificDateChange = (nextDate: string) => {
    setSpecificDateInput(nextDate);
    if (!nextDate) {
      manualEmptyDateRef.current = true;
      setPrimarySessionId('');
      return;
    }

    const sessionsOnDate = measuredSessions.filter((s) => s.date === nextDate);
    if (sessionsOnDate.length > 0) {
      manualEmptyDateRef.current = false;
      const nextPrimary = sessionsOnDate[0];
      setPrimarySessionId(nextPrimary.id);
      if (!compareSessionId || compareSessionId === nextPrimary.id) {
        const nextCompare = measuredSessions.find((s) => s.id !== nextPrimary.id);
        setCompareSessionId(nextCompare?.id || '');
      }
    } else {
      manualEmptyDateRef.current = true;
      setPrimarySessionId('');
    }
  };

  const handlePrimarySessionSelect = (sessId: string) => {
    manualEmptyDateRef.current = !sessId;
    setPrimarySessionId(sessId);
    const match = measuredSessions.find((s) => s.id === sessId);
    if (match) {
      setSpecificDateInput(match.date);
    }
    if (sessId && (!compareSessionId || compareSessionId === sessId)) {
      const fallback = measuredSessions.find((s) => s.id !== sessId);
      setCompareSessionId(fallback?.id || '');
    }
  };

  const handleSwapDates = () => {
    if (!primarySessionId || !compareSessionId) return;
    manualEmptyDateRef.current = false;
    const prevPrimary = primarySessionId;
    const prevCompare = compareSessionId;
    const newPrimaryObj = measuredSessions.find((s) => s.id === prevCompare);
    setPrimarySessionId(prevCompare);
    setCompareSessionId(prevPrimary);
    if (newPrimaryObj) {
      setSpecificDateInput(newPrimaryObj.date);
    }
  };

  const primarySession = useMemo(
    () => measuredSessions.find((s) => s.id === primarySessionId) || null,
    [measuredSessions, primarySessionId]
  );

  const compareSession = useMemo(
    () => measuredSessions.find((s) => s.id === compareSessionId) || null,
    [measuredSessions, compareSessionId]
  );

  const summary = useMemo(
    () =>
      buildSessionComparisonLeaderboard(
        primarySession,
        compareSession,
        selectedActivity,
        players,
        positionFilter
      ),
    [primarySession, compareSession, selectedActivity, players, positionFilter]
  );

  // Chart calculations (side-by-side two-date grouped column chart)
  const chartData = useMemo(() => {
    if (!selectedActivity || summary.entries.length === 0) return null;

    const unit = selectedActivity.unit;
    const numericVals: number[] = [];

    for (const entry of summary.entries) {
      numericVals.push(toVisualNumericValue(entry.primaryValue, unit));
      if (entry.compareValue !== null) {
        numericVals.push(toVisualNumericValue(entry.compareValue, unit));
      }
    }

    if (summary.benchmarkTarget !== null) {
      numericVals.push(toVisualNumericValue(summary.benchmarkTarget, unit));
    }

    const rawMin = Math.min(...numericVals);
    const rawMax = Math.max(...numericVals);
    const span = rawMax - rawMin;

    // Pad axis cleanly so small differences between dates remain visually prominent
    const yMin =
      rawMin >= 0
        ? Math.max(0, span > 0 ? rawMin - Math.max(span * 0.35, rawMin * 0.08) : rawMin * 0.8)
        : rawMin - Math.max(span * 0.25, 1);
    const yMax =
      span > 0
        ? rawMax + Math.max(span * 0.25, rawMax * 0.05)
        : rawMax === 0
          ? 10
          : rawMax * 1.2;

    return {
      yMin,
      yMax,
      range: Math.max(yMax - yMin, 0.001),
    };
  }, [summary, selectedActivity]);

  if (!selectedActivity) {
    return (
      <div className="p-8 text-center bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-3xl">
        <Trophy className="w-8 h-8 text-neutral-400 mx-auto mb-2" />
        <p className="text-sm font-bold text-black dark:text-white">No testing activities available</p>
        <p className="text-xs text-neutral-500 mt-1">Create an activity first to track session leaderboards.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="leaderboards-view">
      {/* Control Panel: Activity + Date A + Date B + Position Filter */}
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-3xl p-4 sm:p-5 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-neutral-200 dark:border-neutral-800 pb-3">
          <div>
            <h3 className="text-base font-black uppercase tracking-tight text-black dark:text-white flex items-center gap-2">
              <Trophy className="w-4 h-4 text-neutral-500" />
              Session Leaderboards &amp; Date Comparison
            </h3>
            <p className="text-xs text-neutral-500 mt-0.5">
              Inspect logged results for a specific date and compare two session dates side by side.
            </p>
          </div>
          <span className="text-[11px] font-mono font-bold text-neutral-500 shrink-0">
            {measuredSessions.length} recorded {measuredSessions.length === 1 ? 'session' : 'sessions'}
          </span>
        </div>

        {/* Selectors Grid */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          {/* Activity Picker (hidden when embedded inside an Activity Dashboard) */}
          {!lockedActivityId && (
            <div className="md:col-span-4">
              <label
                htmlFor="leaderboard-activity-select"
                className="block text-[10px] font-black uppercase tracking-wider text-neutral-500 mb-1"
              >
                Testing Activity
              </label>
              <select
                id="leaderboard-activity-select"
                value={selectedActivity.id}
                onChange={(e) => setSelectedActivityId(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-bold text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
              >
                {activities.map((act) => {
                  const count = getMeasuredSessionsForActivity(sessions, act, activeTeam, activities).length;
                  return (
                    <option key={act.id} value={act.id}>
                      {act.name} ({count})
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          {/* Specific Date Jump + Date A Session Picker */}
          <div className={lockedActivityId ? 'md:col-span-6' : 'md:col-span-4'}>
            <label
              htmlFor="leaderboard-date-a-input"
              className="block text-[10px] font-black uppercase tracking-wider text-neutral-500 mb-1"
            >
              Date A · Primary Session
            </label>
            <div className="flex items-center gap-1.5">
              <div className="relative shrink-0">
                <input
                  id="leaderboard-date-a-input"
                  type="date"
                  aria-label="Pick specific session date"
                  value={specificDateInput}
                  onChange={(e) => handleSpecificDateChange(e.target.value)}
                  className="min-h-[44px] px-2.5 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-mono font-bold text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
                />
              </div>
              <select
                aria-label="Select Date A recorded session"
                value={primarySessionId}
                onChange={(e) => handlePrimarySessionSelect(e.target.value)}
                disabled={measuredSessions.length === 0}
                className="flex-1 min-w-0 min-h-[44px] px-2.5 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-bold text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white disabled:opacity-50"
              >
                {measuredSessions.length === 0 ? (
                  <option value="">No logged dates</option>
                ) : (
                  <>
                    {!primarySessionId && (
                      <option value="">No data on {specificDateInput}</option>
                    )}
                    {measuredSessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.date} · {s.title}
                      </option>
                    ))}
                  </>
                )}
              </select>
            </div>
          </div>

          {/* Swap + Date B Compare Session Picker */}
          <div className={lockedActivityId ? 'md:col-span-6' : 'md:col-span-4'}>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="leaderboard-date-b-select"
                className="block text-[10px] font-black uppercase tracking-wider text-neutral-500"
              >
                Date B · Compare Baseline
              </label>
              {primarySession && compareSession && (
                <button
                  type="button"
                  onClick={handleSwapDates}
                  className="text-[10px] font-black uppercase tracking-wider text-neutral-600 dark:text-neutral-300 hover:text-black dark:hover:text-white flex items-center gap-1 cursor-pointer"
                >
                  <ArrowLeftRight className="w-3 h-3" />
                  Swap
                </button>
              )}
            </div>
            <select
              id="leaderboard-date-b-select"
              value={compareSessionId}
              onChange={(e) => setCompareSessionId(e.target.value)}
              disabled={measuredSessions.length < 2 || !primarySession}
              className="w-full min-h-[44px] px-3 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-bold text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white disabled:opacity-50"
            >
              <option value="">No Baseline (Single Date)</option>
              {measuredSessions
                .filter((s) => s.id !== primarySessionId)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.date} · {s.title}
                  </option>
                ))}
            </select>
          </div>
        </div>

        {/* Recorded Date Quick Chips */}
        {recordedDates.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 shrink-0 mr-1 flex items-center gap-1">
              <Calendar className="w-3 h-3" />
              Logged Dates:
            </span>
            {recordedDates.map((d) => {
              const isSelectedPrimary = primarySession?.date === d;
              const isSelectedCompare = compareSession?.date === d;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => handleSpecificDateChange(d)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                    isSelectedPrimary
                      ? 'bg-black text-white dark:bg-white dark:text-black border-black dark:border-white'
                      : isSelectedCompare
                        ? 'bg-neutral-200 dark:bg-neutral-800 text-black dark:text-white border-neutral-400 dark:border-neutral-600'
                        : 'bg-neutral-50 dark:bg-neutral-950 text-neutral-600 dark:text-neutral-400 border-neutral-200 dark:border-neutral-800 hover:text-black dark:hover:text-white'
                  }`}
                >
                  {d}
                  {isSelectedPrimary ? ' (A)' : isSelectedCompare ? ' (B)' : ''}
                </button>
              );
            })}
          </div>
        )}

        {/* Position Filter Bar */}
        <div className="flex items-center gap-1 overflow-x-auto pt-1 border-t border-neutral-100 dark:border-neutral-800">
          {['All Positions', ...STANDARD_POSITIONS].map((pos) => (
            <button
              key={pos}
              type="button"
              onClick={() => setPositionFilter(pos)}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                positionFilter === pos
                  ? 'bg-black text-white dark:bg-white dark:text-black shadow-xs'
                  : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
              }`}
            >
              {pos}
            </button>
          ))}
        </div>
      </div>

      {/* Empty State when chosen specific date or activity has no logged data */}
      {!primarySession || summary.entries.length === 0 ? (
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-3xl p-8 sm:p-10 text-center space-y-3 shadow-sm">
          <BarChart3 className="w-8 h-8 text-neutral-400 mx-auto" />
          <div>
            <h4 className="text-sm font-black uppercase tracking-tight text-black dark:text-white">
              {primarySession
                ? `No ${positionFilter} results logged on ${primarySession.date}`
                : specificDateInput
                  ? `No logged results on ${specificDateInput}`
                  : `No recorded sessions for ${selectedActivity.name}`}
            </h4>
            <p className="text-xs text-neutral-500 mt-1 max-w-md mx-auto">
              {primarySession
                ? 'Switch the position filter to All Positions or select another recorded session date.'
                : `Pick one of the logged date chips above, or log a new ${selectedActivity.name} session for ${specificDateInput || 'today'}.`}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
            {positionFilter !== 'All Positions' && primarySession && (
              <button
                type="button"
                onClick={() => setPositionFilter('All Positions')}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 text-xs font-bold uppercase tracking-wider text-black dark:text-white cursor-pointer"
              >
                Show All Positions
              </button>
            )}
            <button
              type="button"
              onClick={() => onLogSessionForDate(specificDateInput || undefined, selectedActivity.id)}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-black dark:bg-white text-white dark:text-black text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer hover:opacity-90"
            >
              <Plus className="w-4 h-4" />
              Log Session{specificDateInput ? ` (${specificDateInput})` : ''}
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Summary KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-3.5 shadow-xs">
              <div className="text-[10px] font-black uppercase tracking-wider text-neutral-500">
                Date A Avg · {primarySession.date}
              </div>
              <div className="text-xl font-black font-mono tabular-nums text-black dark:text-white mt-1">
                {summary.primaryAverage?.formatted || '—'}
              </div>
              <div className="text-[11px] text-neutral-500 mt-0.5 truncate">
                {summary.entries.length} {summary.entries.length === 1 ? 'player' : 'players'} · {primarySession.title}
              </div>
            </div>

            <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-3.5 shadow-xs">
              <div className="text-[10px] font-black uppercase tracking-wider text-neutral-500">
                Date B Avg · {compareSession ? compareSession.date : 'No Baseline'}
              </div>
              <div className="text-xl font-black font-mono tabular-nums text-neutral-700 dark:text-neutral-300 mt-1">
                {summary.compareAverage?.formatted || '—'}
              </div>
              <div className="text-[11px] text-neutral-500 mt-0.5 truncate">
                {compareSession
                  ? `${summary.compareAverage?.measuredPlayerCount || 0} matched · ${compareSession.title}`
                  : 'Select Date B to compare'}
              </div>
            </div>

            <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-3.5 shadow-xs">
              <div className="text-[10px] font-black uppercase tracking-wider text-neutral-500">
                Two-Date Delta
              </div>
              <div className="flex items-center gap-1.5 mt-1">
                {summary.averageDirection === 'improved' && (
                  <TrendingUp className="w-4 h-4 text-black dark:text-white shrink-0" />
                )}
                {summary.averageDirection === 'declined' && (
                  <TrendingDown className="w-4 h-4 text-neutral-500 shrink-0" />
                )}
                {(summary.averageDirection === 'same' || summary.averageDirection === 'none') && (
                  <Minus className="w-4 h-4 text-neutral-400 shrink-0" />
                )}
                <span className="text-xl font-black font-mono tabular-nums text-black dark:text-white">
                  {summary.averageDeltaFormatted || '—'}
                </span>
              </div>
              <div className="text-[11px] text-neutral-500 mt-0.5">
                {summary.averageDirection === 'improved'
                  ? 'Improved vs Date B'
                  : summary.averageDirection === 'declined'
                    ? 'Behind Date B'
                    : summary.averageDirection === 'same'
                      ? 'Unchanged vs Date B'
                      : 'Single session view'}
              </div>
            </div>

            <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-3.5 shadow-xs">
              <div className="text-[10px] font-black uppercase tracking-wider text-neutral-500">
                #1 Session Leader
              </div>
              <div className="text-xl font-black font-mono tabular-nums text-black dark:text-white mt-1">
                {summary.leader?.formattedPrimary || '—'}
              </div>
              <div className="text-[11px] text-neutral-500 mt-0.5 truncate font-semibold">
                {summary.leader
                  ? `#${summary.leader.player.shirtNumber} ${summary.leader.player.name}`
                  : 'No leader'}
              </div>
            </div>
          </div>

          {/* Side-by-Side Date Comparison Progress Chart */}
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-3xl p-4 sm:p-5 shadow-sm space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-neutral-100 dark:border-neutral-800">
              <div>
                <h4 className="text-xs font-black uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                  <BarChart3 className="w-4 h-4 text-neutral-500" />
                  Side-by-Side Date Comparison Progress Chart
                </h4>
                <p className="text-[11px] text-neutral-500 mt-0.5">
                  {selectedActivity.winningRule === 'lower_is_better'
                    ? 'Lower value indicates faster / better performance.'
                    : 'Higher value indicates stronger performance.'}
                </p>
              </div>

              {/* Legend */}
              <div className="flex items-center gap-3 text-[11px] font-mono font-bold shrink-0">
                <span className="inline-flex items-center gap-1.5 text-black dark:text-white">
                  <span className="w-3 h-3 rounded-xs bg-black dark:bg-white inline-block" />
                  A: {primarySession.date}
                </span>
                {compareSession && (
                  <span className="inline-flex items-center gap-1.5 text-neutral-500">
                    <span className="w-3 h-3 rounded-xs bg-neutral-300 dark:bg-neutral-600 border border-neutral-400 dark:border-neutral-500 inline-block" />
                    B: {compareSession.date}
                  </span>
                )}
                {summary.benchmarkTarget !== null && (
                  <span className="inline-flex items-center gap-1.5 text-neutral-500">
                    <span className="w-3.5 border-t-2 border-dashed border-neutral-500 inline-block" />
                    Target
                  </span>
                )}
              </div>
            </div>

            {!compareSession && (
              <div className="px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-[11px] text-neutral-500">
                Showing single-date distribution for <strong className="text-black dark:text-white">{primarySession.date}</strong>. Log or select a second session in Date B to compare progress side by side.
              </div>
            )}

            {chartData && (
              <div className="space-y-1.5">
                {summary.entries.length > 4 && (
                  <div className="sm:hidden text-[10px] font-mono text-neutral-500 text-right">
                    Swipe chart horizontally →
                  </div>
                )}
                <div className="w-full overflow-x-auto pb-1" data-testid="comparison-chart-scroll">
                  {(() => {
                    const chartHeight = 260;
                    const topPad = 36;
                    const bottomPad = 54;
                    const plotHeight = chartHeight - topPad - bottomPad;
                    const colWidth = compareSession ? 104 : 72;
                    const leftPad = 20;
                    const rightPad = summary.benchmarkTarget !== null ? 84 : 24;
                    const svgWidth = Math.max(320, leftPad + rightPad + summary.entries.length * colWidth);

                    const getY = (rawScore: number) => {
                      const v = toVisualNumericValue(rawScore, selectedActivity.unit);
                      const ratio = (v - chartData.yMin) / chartData.range;
                      const clamped = Math.max(0.05, Math.min(1, ratio));
                      return topPad + plotHeight * (1 - clamped);
                    };

                    const benchmarkY =
                      summary.benchmarkTarget !== null ? getY(summary.benchmarkTarget) : null;

                    return (
                      <svg
                        width={svgWidth}
                        height={chartHeight}
                        viewBox={`0 0 ${svgWidth} ${chartHeight}`}
                        className="block mx-auto min-w-full"
                        role="img"
                        aria-label={`Side-by-side comparison chart for ${selectedActivity.name}`}
                      >
                      {/* Horizontal Grid Lines */}
                      {[0, 0.33, 0.66, 1].map((frac, idx) => {
                        const y = topPad + plotHeight * frac;
                        return (
                          <line
                            key={idx}
                            x1={leftPad}
                            y1={y}
                            x2={svgWidth - rightPad}
                            y2={y}
                            stroke="currentColor"
                            className="text-neutral-200 dark:text-neutral-800"
                            strokeWidth="1"
                            strokeDasharray={frac === 1 ? undefined : '3 3'}
                          />
                        );
                      })}

                      {/* Target Benchmark Dashed Line */}
                      {benchmarkY !== null && summary.benchmarkTarget !== null && (
                        <g>
                          <line
                            x1={leftPad}
                            y1={benchmarkY}
                            x2={svgWidth - rightPad}
                            y2={benchmarkY}
                            stroke="currentColor"
                            className="text-neutral-500 dark:text-neutral-400"
                            strokeWidth="1.5"
                            strokeDasharray="5 4"
                          />
                          <text
                            x={svgWidth - 6}
                            y={benchmarkY + 3}
                            textAnchor="end"
                            fill="currentColor"
                            className="text-neutral-500 dark:text-neutral-400 font-mono"
                            fontSize="9"
                            fontWeight="bold"
                          >
                            TGT {formatScoreOutput(summary.benchmarkTarget, selectedActivity.unit)}
                          </text>
                        </g>
                      )}

                      {/* Player Grouped Columns */}
                      {summary.entries.map((entry, idx) => {
                        const groupCenter = leftPad + idx * colWidth + colWidth / 2;
                        const baselineY = topPad + plotHeight;

                        const barWidth = compareSession ? 26 : 30;
                        const barGap = 8;
                        const primaryX = compareSession
                          ? groupCenter - barWidth - barGap / 2
                          : groupCenter - barWidth / 2;
                        const primaryY = getY(entry.primaryValue);
                        const primaryH = Math.max(6, baselineY - primaryY);

                        const hasCompare = compareSession && entry.compareValue !== null;
                        const compareX = groupCenter + barGap / 2;
                        const compareY = hasCompare ? getY(entry.compareValue!) : baselineY;
                        const compareH = hasCompare ? Math.max(6, baselineY - compareY) : 0;

                        const lastName = entry.player.name.split(' ').slice(-1)[0];

                        return (
                          <g key={entry.player.id}>
                            {/* Date A Primary Bar */}
                            <rect
                              x={primaryX}
                              y={primaryY}
                              width={barWidth}
                              height={primaryH}
                              rx="4"
                              fill="currentColor"
                              className="text-black dark:text-white"
                            />
                            <text
                              x={primaryX + barWidth / 2}
                              y={primaryY - 6}
                              textAnchor="middle"
                              fill="currentColor"
                              className="text-black dark:text-white font-mono"
                              fontSize="9.5"
                              fontWeight="bold"
                            >
                              {entry.formattedPrimary}
                            </text>

                            {/* Date B Compare Bar */}
                            {hasCompare && (
                              <>
                                <rect
                                  x={compareX}
                                  y={compareY}
                                  width={barWidth}
                                  height={compareH}
                                  rx="4"
                                  fill="currentColor"
                                  stroke="currentColor"
                                  strokeWidth="1"
                                  className="text-neutral-300 dark:text-neutral-600"
                                />
                                <text
                                  x={compareX + barWidth / 2}
                                  y={compareY - 6}
                                  textAnchor="middle"
                                  fill="currentColor"
                                  className="text-neutral-500 dark:text-neutral-400 font-mono"
                                  fontSize="9"
                                  fontWeight="bold"
                                >
                                  {entry.formattedCompare}
                                </text>
                              </>
                            )}

                            {/* Player Label */}
                            <text
                              x={groupCenter}
                              y={baselineY + 15}
                              textAnchor="middle"
                              fill="currentColor"
                              className="text-black dark:text-white font-sans"
                              fontSize="10"
                              fontWeight="bold"
                            >
                              #{entry.player.shirtNumber} {lastName}
                            </text>

                            {/* Delta Subtitle */}
                            {entry.formattedProgressDelta && (
                              <text
                                x={groupCenter}
                                y={baselineY + 29}
                                textAnchor="middle"
                                fill="currentColor"
                                className={
                                  entry.progressDirection === 'improved'
                                    ? 'text-black dark:text-white font-mono'
                                    : 'text-neutral-500 dark:text-neutral-400 font-mono'
                                }
                                fontSize="9"
                                fontWeight="bold"
                              >
                                {entry.progressDirection === 'improved' ? '↑ ' : entry.progressDirection === 'declined' ? '↓ ' : ''}
                                {entry.formattedProgressDelta}
                              </text>
                            )}
                          </g>
                        );
                      })}
                      </svg>
                    );
                  })()}
                </div>
              </div>
            )}
          </div>

          {/* Ranked Standings List */}
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-3xl overflow-hidden shadow-sm">
            <div className="px-4 sm:px-5 py-3.5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-black dark:text-white">
                Ranked Session Standings ({summary.entries.length})
              </span>
              <span className="text-[11px] font-mono text-neutral-500">
                {primarySession.date}{compareSession ? ` vs ${compareSession.date}` : ''}
              </span>
            </div>

            <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {summary.entries.map((entry) => (
                <div
                  key={entry.player.id}
                  data-testid={`leaderboard-row-${entry.player.id}`}
                  className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-neutral-50 dark:hover:bg-neutral-950/60 transition-colors"
                >
                  {/* Rank & Player Info */}
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center font-mono font-black text-xs shrink-0 tabular-nums ${
                        entry.rank === 1
                          ? 'bg-black text-white dark:bg-white dark:text-black'
                          : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
                      }`}
                    >
                      #{entry.rank}
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono font-black text-neutral-500 shrink-0">
                          #{entry.player.shirtNumber}
                        </span>
                        <span className="text-sm font-bold text-black dark:text-white truncate">
                          {entry.player.name}
                        </span>
                        {entry.player.isArchived && (
                          <span className="text-[10px] font-bold uppercase text-neutral-400 shrink-0">
                            (Archived)
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-xs text-neutral-500 mt-0.5">
                        <span className="font-bold text-neutral-700 dark:text-neutral-300">
                          {entry.player.position}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{entry.player.team}</span>
                        {entry.benchmarkHit !== null && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-neutral-700 dark:text-neutral-300">
                              {entry.benchmarkHit ? (
                                <CheckCircle2 className="w-3 h-3 text-black dark:text-white" />
                              ) : (
                                <Target className="w-3 h-3 text-neutral-400" />
                              )}
                              {entry.benchmarkHit ? 'Target Hit' : `Target ${entry.formattedBenchmarkDelta}`}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Date A vs Date B Values + Delta */}
                  <div className="flex items-center justify-between sm:justify-end gap-4 pl-11 sm:pl-0 shrink-0">
                    {compareSession && (
                      <div className="text-left sm:text-right">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                          Date B ({compareSession.date.slice(5)})
                        </div>
                        <div className="text-xs font-mono font-bold tabular-nums text-neutral-600 dark:text-neutral-400">
                          {entry.formattedCompare || '—'}
                        </div>
                      </div>
                    )}

                    <div className="text-left sm:text-right">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                        Date A ({primarySession.date.slice(5)})
                      </div>
                      <div className="text-sm font-mono font-black tabular-nums text-black dark:text-white">
                        {entry.formattedPrimary}
                      </div>
                    </div>

                    {compareSession && (
                      <div className="min-w-[84px] text-right">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                          Progress
                        </div>
                        {entry.formattedProgressDelta ? (
                          <div
                            className={`inline-flex items-center gap-1 text-xs font-mono font-black tabular-nums ${
                              entry.progressDirection === 'improved'
                                ? 'text-black dark:text-white'
                                : 'text-neutral-500 dark:text-neutral-400'
                            }`}
                          >
                            {entry.progressDirection === 'improved' && <TrendingUp className="w-3 h-3" />}
                            {entry.progressDirection === 'declined' && <TrendingDown className="w-3 h-3" />}
                            {entry.progressDirection === 'same' && <Minus className="w-3 h-3" />}
                            <span>{entry.formattedProgressDelta}</span>
                          </div>
                        ) : (
                          <span className="text-xs font-mono text-neutral-400">—</span>
                        )}
                      </div>
                    )}

                    {onEditPlayerResults && primarySession && selectedActivity && (
                      <button
                        type="button"
                        onClick={() => onEditPlayerResults(primarySession, entry.player, selectedActivity)}
                        aria-label={`Edit or delete ${entry.player.name} results on ${primarySession.date}`}
                        title="Edit or delete attempts"
                        className="min-h-[38px] min-w-[38px] px-2.5 py-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-black hover:text-white dark:hover:bg-white dark:hover:text-black text-neutral-700 dark:text-neutral-200 text-[11px] font-bold uppercase tracking-wider flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Edit</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
