import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Session,
  Activity,
  ActivityResult,
  Player,
  ActivityUnit,
  WinningRule,
} from '../../types/coach';
import {
  calculateBenchmarkDelta,
  resolveBenchmark,
  getLatestMeasuredSession,
  calculateSessionAverage,
  formatScoreOutput,
  getWinningRuleLabel,
  buildActivityTop5Preview,
  buildTeamProgressionSeries,
  doesResultMatchActivity,
  updateSessionResultValue,
  deleteSessionResultById,
  deleteActivityResultsData,
  parseScoreInput,
  inspectSessionDeletionImpact,
  SessionDeletionImpact,
  formatSessionColumnDate,
} from '../../utils/coachMath';
import { isPlaceholderActivityName } from '../../utils/csvSchema';
import { SessionLoggingModal } from './SessionLoggingModal';
import { LeaderboardsView } from './LeaderboardsView';
import { AttendanceAndSchedulePanel } from './AttendanceAndSchedulePanel';
import {
  Trophy,
  Dumbbell,
  Plus,
  BarChart3,
  Trash2,
  Edit2,
  Check,
  ChevronLeft,
  Calendar,
  Table,
  Search,
  AlertTriangle,
  ListChecks,
  CheckSquare,
  X,
} from 'lucide-react';

interface SessionsAndActivitiesTabProps {
  sessions: Session[];
  activities: Activity[];
  players: Player[];
  activeTeam: string;
  availableTeams?: string[];
  onTeamChange?: (team: string) => void;
  onSaveSession: (session: Session) => void;
  onSaveMultipleSessions?: (sessions: Session[]) => void;
  onSaveSessionsBatch?: (sessions: Session[]) => void;
  onSaveActivity: (activity: Activity) => void;
  onDeleteActivity?: (activityId: string) => void;
  onDeleteSession?: (sessionId: string) => void;
  onOpenLiveTimerForSession?: (session: Session, activityId?: string) => void;
}

type DeleteDataScope = 'all_sessions' | 'single_session' | 'delete_activity_and_data';

export const SessionsAndActivitiesTab: React.FC<SessionsAndActivitiesTabProps> = ({
  sessions,
  activities,
  players,
  activeTeam,
  availableTeams = [],
  onTeamChange,
  onSaveSession,
  onSaveMultipleSessions,
  onSaveSessionsBatch,
  onSaveActivity,
  onDeleteActivity,
  onDeleteSession,
}) => {
  // Primary Sessions Home Section Switcher: Drills & Activities | Attendance | Schedule
  const [homeSection, setHomeSection] = useState<'activities' | 'attendance' | 'schedule'>(
    'activities'
  );

  // Activity Edit Mode State (Long-press to enter edit mode)
  const [editingActivityId, setEditingActivityId] = useState<string | null>(null);
  const longPressTimerRef = useRef<any>(null);

  // Edit Activity Name & Unit Modal State
  const [showEditActivityModal, setShowEditActivityModal] = useState<Activity | null>(null);
  const [editActName, setEditActName] = useState<string>('');
  const [editActUnit, setEditActUnit] = useState<ActivityUnit>('seconds');

  // Activity Delete Confirmation Modal State
  const [activityToDelete, setActivityToDelete] = useState<Activity | null>(null);

  // Custom Activity Modal State
  const [showAddActivityModal, setShowAddActivityModal] = useState<boolean>(false);
  const [newActName, setNewActName] = useState('');
  const [newActCategory, setNewActCategory] = useState<Activity['category']>('Speed & Agility');
  const [newActUnit, setNewActUnit] = useState<ActivityUnit>('seconds');
  const [newActWinningRule, setNewActWinningRule] = useState<WinningRule>('lower_is_better');
  const [newActDescription, setNewActDescription] = useState('');
  const [newActBenchmarkAll, setNewActBenchmarkAll] = useState<number>(2.0);

  // 2-Step Session Logging Modal State
  const [sessionModalOpen, setSessionModalOpen] = useState<boolean>(false);
  const [sessionToEdit, setSessionToEdit] = useState<Session | null>(null);
  const [modalPrefillDate, setModalPrefillDate] = useState<string | undefined>(undefined);
  const [modalPrefillActivityId, setModalPrefillActivityId] = useState<string | undefined>(undefined);

  // Activity Dashboard View State (Entry point from charts or "All results & sessions")
  const [activeDashboardActivity, setActiveDashboardActivity] = useState<Activity | null>(null);
  const [dashboardTab, setDashboardTab] = useState<
    'chart' | 'weekly_matrix' | 'leaderboards' | 'results'
  >('chart');

  // Results Log & Inline Edit / Delete State
  const [resultsSearch, setResultsSearch] = useState<string>('');
  const [resultsSessionFilter, setResultsSessionFilter] = useState<string>('all');
  const [editingResultId, setEditingResultId] = useState<string | null>(null);
  const [editingResultValue, setEditingResultValue] = useState<string>('');
  const [editingResultNotes, setEditingResultNotes] = useState<string>('');
  const [confirmDeleteResult, setConfirmDeleteResult] = useState<{
    sessionId: string;
    result: ActivityResult;
    playerName: string;
    sessionDate: string;
  } | null>(null);

  // Weekly Matrix / Leaderboard Player Attempts Modal
  const [playerAttemptsTarget, setPlayerAttemptsTarget] = useState<{
    sessionId: string;
    playerId: string;
    activity: Activity;
  } | null>(null);
  const [modalAttemptDrafts, setModalAttemptDrafts] = useState<Record<string, string>>({});
  const [newModalAttemptVal, setNewModalAttemptVal] = useState<string>('');

  const activeActivities = useMemo(
    () => activities.filter((a) => !a.deletedAt && !isPlaceholderActivityName(a.name)),
    [activities]
  );

  // Delete Activity Data Section State
  const [deleteDataActivityId, setDeleteDataActivityId] = useState<string>(activeActivities[0]?.id || '');
  const [deleteDataScope, setDeleteDataScope] = useState<DeleteDataScope>('all_sessions');
  const [deleteDataSessionId, setDeleteDataSessionId] = useState<string>('');
  const [pendingDeleteDataConfirm, setPendingDeleteDataConfirm] = useState<{
    activity: Activity;
    scope: DeleteDataScope;
    sessionId?: string;
    sessionLabel?: string;
    removedCount: number;
    affectedSessionCount: number;
  } | null>(null);

  // Delete Session Confirmation State (from Weekly Results / Results tab)
  const [sessionToDeleteConfirm, setSessionToDeleteConfirm] = useState<{
    session: Session;
    activity: Activity;
    impact: SessionDeletionImpact;
  } | null>(null);

  // Weekly Results Matrix: Date column tap action menu state
  const [weeklyDateActionTarget, setWeeklyDateActionTarget] = useState<{
    session: Session;
    activity: Activity;
  } | null>(null);

  // Action feedback banner
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Mobile scroll tracking ref
  const dashboardContainerRef = useRef<HTMLDivElement>(null);
  const lastScrollYRef = useRef<number>(0);

  const showTimedStatus = (msg: string) => {
    setStatusMessage(msg);
    setTimeout(() => {
      setStatusMessage((prev) => (prev === msg ? null : prev));
    }, 4500);
  };

  const commitUpdatedSessions = (nextSessions: Session[], fallbackTargetSession?: Session) => {
    if (onSaveSessionsBatch) {
      onSaveSessionsBatch(nextSessions);
      return;
    }
    if (fallbackTargetSession) {
      const target = nextSessions.find((s) => s.id === fallbackTargetSession.id);
      if (target) onSaveSession(target);
      return;
    }
    nextSessions.forEach((nextS) => {
      const prevS = sessions.find((p) => p.id === nextS.id);
      if (prevS && prevS.updatedAt !== nextS.updatedAt) {
        onSaveSession(nextS);
      }
    });
  };

  // Requirement 6a: Android Back from "All results & sessions" returns to "Sessions & activities"
  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      if (activeDashboardActivity) {
        setActiveDashboardActivity(null);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [activeDashboardActivity]);

  // Open Activity Dashboard & push browser history state
  const handleOpenActivityDashboard = (act: Activity) => {
    setDashboardTab('chart');
    setActiveDashboardActivity(act);
    window.history.pushState({ touchlineView: 'activity_dashboard', activityId: act.id }, '');
  };

  // Close Activity Dashboard
  const handleCloseActivityDashboard = () => {
    setActiveDashboardActivity(null);
    // Ensure bottom nav is restored
    window.dispatchEvent(new CustomEvent('touchline_toggle_nav', { detail: { visible: true } }));
  };

  // Requirement 6b: Mobile scroll detection on Activity Dashboard
  // Hides bottom navigation when scrolling down past main heading, restores when scrolling up
  const handleDashboardScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const currentScrollY = e.currentTarget.scrollTop;
    const delta = currentScrollY - lastScrollYRef.current;

    if (currentScrollY > 60 && delta > 4) {
      // Scrolling down past heading -> hide bottom nav
      window.dispatchEvent(new CustomEvent('touchline_toggle_nav', { detail: { visible: false } }));
    } else if (delta < -4 || currentScrollY <= 20) {
      // Scrolling up or at top -> restore bottom nav
      window.dispatchEvent(new CustomEvent('touchline_toggle_nav', { detail: { visible: true } }));
    }

    lastScrollYRef.current = currentScrollY;
  };

  // Long-press detection helpers for Activity Cards
  const handleCardTouchStart = (actId: string) => {
    longPressTimerRef.current = setTimeout(() => {
      setEditingActivityId(actId);
    }, 500); // 500ms long-press threshold
  };

  const handleCardTouchEnd = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  // Open Edit Modal for Activity (Name & Measurement Unit)
  const handleStartEditActivity = (act: Activity) => {
    setShowEditActivityModal(act);
    setEditActName(act.name);
    setEditActUnit(act.unit);
  };

  // Commit Activity Renaming & Unit Change (Preserves ID, recorded sessions, and results!)
  const handleSaveActivityEdits = (e: React.FormEvent) => {
    e.preventDefault();
    if (!showEditActivityModal || !editActName.trim()) return;

    const updated: Activity = {
      ...showEditActivityModal,
      name: editActName.trim(),
      unit: editActUnit,
      // If unit changed to 'level-shuttle', ensure winning rule is higher_is_better
      winningRule: editActUnit === 'level-shuttle' ? 'higher_is_better' : showEditActivityModal.winningRule,
    };

    onSaveActivity(updated);
    if (activeDashboardActivity?.id === updated.id) {
      setActiveDashboardActivity(updated);
    }
    setShowEditActivityModal(null);
    setEditingActivityId(null);
  };

  // Delete Activity (triggers in-app confirmation modal - Requirement 5)
  const handleDeleteActivity = (act: Activity) => {
    setActivityToDelete(act);
  };

  const handleConfirmDeleteActivity = () => {
    if (activityToDelete && onDeleteActivity) {
      onDeleteActivity(activityToDelete.id);
      if (activeDashboardActivity?.id === activityToDelete.id) {
        setActiveDashboardActivity(null);
      }
      setEditingActivityId(null);
      setActivityToDelete(null);
    }
  };

  // Create Custom Activity
  const handleCreateActivity = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newActName.trim()) return;

    const teamKey = activeTeam === 'All Teams' ? 'CDBS' : activeTeam;

    const created: Activity = {
      id: `act_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: newActName.trim(),
      category: newActCategory,
      unit: newActUnit,
      winningRule: newActUnit === 'level-shuttle' ? 'higher_is_better' : newActWinningRule,
      description: newActDescription.trim(),
      benchmarks: {
        [teamKey]: {
          'All Positions': Number(newActBenchmarkAll),
        },
      },
    };

    onSaveActivity(created);
    setShowAddActivityModal(false);
    setNewActName('');
    setNewActDescription('');
  };

  // Keep selected delete-data activity valid when activities list updates
  useEffect(() => {
    if (activeActivities.length === 0) {
      if (deleteDataActivityId) setDeleteDataActivityId('');
      return;
    }
    if (!activeActivities.some((a) => a.id === deleteDataActivityId)) {
      setDeleteDataActivityId(activeActivities[0].id);
    }
  }, [activeActivities, deleteDataActivityId]);

  const selectedDeleteActivity = useMemo(
    () => activeActivities.find((a) => a.id === deleteDataActivityId) || activeActivities[0] || null,
    [activeActivities, deleteDataActivityId]
  );

  const sessionsForDeleteActivity = useMemo(() => {
    if (!selectedDeleteActivity) return [];
    return sessions
      .filter((s) => {
        if (s.deletedAt) return false;
        if (activeTeam !== 'All Teams' && s.team !== activeTeam) return false;
        return (s.results || []).some((r) =>
          doesResultMatchActivity(r.activityId, selectedDeleteActivity, activeActivities)
        );
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [sessions, selectedDeleteActivity, activeTeam, activeActivities]);

  useEffect(() => {
    if (sessionsForDeleteActivity.length === 0) {
      if (deleteDataSessionId) setDeleteDataSessionId('');
      if (deleteDataScope === 'single_session') setDeleteDataScope('all_sessions');
      return;
    }
    if (!sessionsForDeleteActivity.some((s) => s.id === deleteDataSessionId)) {
      setDeleteDataSessionId(sessionsForDeleteActivity[0].id);
    }
  }, [sessionsForDeleteActivity, deleteDataSessionId, deleteDataScope]);

  const deleteDataPreviewStats = useMemo(() => {
    if (!selectedDeleteActivity) return { removedCount: 0, affectedSessionCount: 0 };
    return deleteActivityResultsData(sessions, selectedDeleteActivity, activities, {
      sessionId: deleteDataScope === 'single_session' ? deleteDataSessionId || '__none__' : undefined,
      team: activeTeam,
    });
  }, [sessions, selectedDeleteActivity, activities, deleteDataScope, deleteDataSessionId, activeTeam]);

  const handleRequestDeleteDataConfirm = () => {
    if (!selectedDeleteActivity) return;
    const stats = deleteActivityResultsData(sessions, selectedDeleteActivity, activities, {
      sessionId: deleteDataScope === 'single_session' ? deleteDataSessionId : undefined,
      team: activeTeam,
    });
    const sessionObj =
      deleteDataScope === 'single_session'
        ? sessions.find((s) => s.id === deleteDataSessionId)
        : undefined;
    setPendingDeleteDataConfirm({
      activity: selectedDeleteActivity,
      scope: deleteDataScope,
      sessionId: deleteDataScope === 'single_session' ? deleteDataSessionId : undefined,
      sessionLabel: sessionObj ? `${sessionObj.date} · ${sessionObj.title}` : undefined,
      removedCount: stats.removedCount,
      affectedSessionCount: stats.affectedSessionCount,
    });
  };

  const handleExecuteDeleteData = () => {
    if (!pendingDeleteDataConfirm) return;
    const { activity, scope, sessionId } = pendingDeleteDataConfirm;

    const { updatedSessions, removedCount, affectedSessionCount } = deleteActivityResultsData(
      sessions,
      activity,
      activities,
      {
        sessionId: scope === 'single_session' ? sessionId : undefined,
        team: scope === 'delete_activity_and_data' ? undefined : activeTeam,
      }
    );

    if (removedCount > 0) {
      commitUpdatedSessions(updatedSessions);
    }

    if (scope === 'delete_activity_and_data' && onDeleteActivity) {
      onDeleteActivity(activity.id);
      if (activeDashboardActivity?.id === activity.id) {
        setActiveDashboardActivity(null);
      }
      showTimedStatus(
        `Deleted "${activity.name}" and cleared ${removedCount} recorded ${removedCount === 1 ? 'result' : 'results'}.`
      );
    } else {
      showTimedStatus(
        `Deleted ${removedCount} ${removedCount === 1 ? 'result' : 'results'} across ${affectedSessionCount} ${affectedSessionCount === 1 ? 'session' : 'sessions'} for "${activity.name}".`
      );
    }

    setPendingDeleteDataConfirm(null);
  };

  // Filtered squad players
  const currentSquad = players.filter(
    (p) => !p.isArchived && (activeTeam === 'All Teams' || p.team === activeTeam)
  );

  // Clean up activity long-press timer on unmount
  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    };
  }, []);

  // Open Player Attempts modal helper (from Weekly Matrix or Leaderboards)
  const openPlayerAttemptsModal = (session: Session, player: Player, activity: Activity) => {
    const attempts = (session.results || []).filter(
      (r) => r.playerId === player.id && doesResultMatchActivity(r.activityId, activity, activities)
    );
    const initialDrafts: Record<string, string> = {};
    attempts.forEach((a) => {
      initialDrafts[a.id] =
        activity.unit === 'level-shuttle'
          ? `${Math.floor(a.result / 100)}-${Math.round(a.result % 100)}`
          : String(a.result);
    });
    setModalAttemptDrafts(initialDrafts);
    setNewModalAttemptVal('');
    setPlayerAttemptsTarget({ sessionId: session.id, playerId: player.id, activity });
  };

  const handleBeginInlineResultEdit = (res: ActivityResult, act: Activity) => {
    setEditingResultId(res.id);
    setEditingResultValue(
      act.unit === 'level-shuttle'
        ? `${Math.floor(res.result / 100)}-${Math.round(res.result % 100)}`
        : String(res.result)
    );
    setEditingResultNotes(res.notes || '');
  };

  const handleSaveInlineResultEdit = (sessionId: string, resultId: string, act: Activity) => {
    const trimmed = editingResultValue.trim();
    if (!trimmed) return;
    if (act.unit === 'level-shuttle' && !/^\d+(\s*[-.]\s*\d+)?$/.test(trimmed)) return;
    if (act.unit !== 'level-shuttle' && isNaN(parseFloat(trimmed))) return;

    const targetSession = sessions.find((s) => s.id === sessionId);
    const updated = updateSessionResultValue(sessions, {
      sessionId,
      resultId,
      rawValue: trimmed,
      activity: act,
      players,
      notes: editingResultNotes.trim() || undefined,
    });
    commitUpdatedSessions(updated, targetSession);
    setEditingResultId(null);
    showTimedStatus(`Updated result to ${formatScoreOutput(parseScoreInput(trimmed, act.unit), act.unit)}.`);
  };

  const handleConfirmDeleteSingleResult = () => {
    if (!confirmDeleteResult) return;
    const targetSession = sessions.find((s) => s.id === confirmDeleteResult.sessionId);
    const updated = deleteSessionResultById(
      sessions,
      confirmDeleteResult.sessionId,
      confirmDeleteResult.result.id
    );
    commitUpdatedSessions(updated, targetSession);
    showTimedStatus(
      `Deleted result for ${confirmDeleteResult.playerName} (${confirmDeleteResult.sessionDate}).`
    );
    if (editingResultId === confirmDeleteResult.result.id) {
      setEditingResultId(null);
    }
    setConfirmDeleteResult(null);
  };

  const handleDeleteSessionById = (sessionId: string, label?: string) => {
    if (!onDeleteSession) return;
    onDeleteSession(sessionId);
    if (resultsSessionFilter === sessionId) {
      setResultsSessionFilter('all');
    }
    if (sessionToEdit?.id === sessionId) {
      setSessionToEdit(null);
      setSessionModalOpen(false);
    }
    setSessionToDeleteConfirm(null);
    showTimedStatus(`Deleted session${label ? ` "${label}"` : ''} and its recorded data.`);
  };

  const handleRequestDeleteSessionFromActivity = (session: Session, activity: Activity) => {
    const impact = inspectSessionDeletionImpact(session, activity, activities);
    setSessionToDeleteConfirm({ session, activity, impact });
  };

  // --------------------------------------------------------------------------
  // RENDER VIEW A: ACTIVITY DASHBOARD (When an activity is selected from chart or button)
  // --------------------------------------------------------------------------
  if (activeDashboardActivity) {
    const act = activeDashboardActivity;
    const latestSession = getLatestMeasuredSession(sessions, act, activeTeam);
    const latestAverage = latestSession ? calculateSessionAverage(latestSession, act) : null;

    // Filter sessions that have results for this activity
    const activitySessions = sessions
      .filter((s) => {
        if (activeTeam !== 'All Teams' && s.team !== activeTeam) return false;
        return (s.results || []).some((r) => doesResultMatchActivity(r.activityId, act, activities) && !r.isInvalid);
      })
      .sort((a, b) => a.date.localeCompare(b.date));

    return (
      <div
        ref={dashboardContainerRef}
        onScroll={handleDashboardScroll}
        className="flex-1 flex flex-col p-3 sm:p-5 max-w-5xl mx-auto w-full pb-20 select-none overflow-y-auto"
      >
        {/* PINNED ACTIVITY TITLE (Requirement 6b) */}
        <div className="sticky top-0 z-20 bg-white/95 dark:bg-black/95 apple-glass border-b border-neutral-200 dark:border-neutral-800 pb-3 pt-1.5 flex items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2.5">
            <motion.button
              whileTap={{ scale: 0.94 }}
              onClick={handleCloseActivityDashboard}
              aria-label="Back to Activities"
              className="w-10 h-10 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 flex items-center justify-center text-black dark:text-white cursor-pointer shrink-0"
              title="Return to Sessions & activities"
            >
              <ChevronLeft className="w-5 h-5" />
            </motion.button>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-black text-white dark:bg-white dark:text-black">
                  {act.category}
                </span>
                <span className="text-xs text-neutral-500 font-mono">
                  Unit: {act.unit}
                </span>
              </div>
              <h2 className="text-lg sm:text-xl font-black uppercase tracking-tight text-black dark:text-white">
                {act.name}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setSessionToEdit(null);
                setModalPrefillDate(undefined);
                setModalPrefillActivityId(act.id);
                setSessionModalOpen(true);
              }}
              className="px-3.5 py-1.5 bg-black dark:bg-white text-white dark:text-black text-xs font-black uppercase tracking-wider rounded-xl cursor-pointer hover:opacity-90 flex items-center gap-1.5 shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Results</span>
            </button>
          </div>
        </div>

        {statusMessage && (
          <div className="mt-3 p-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-xs font-semibold text-black dark:text-white flex items-center justify-between gap-2">
            <span>{statusMessage}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              aria-label="Dismiss notification"
              className="text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* View Switcher: Team Progression vs Weekly Results vs Leaderboards vs Results Log */}
        <div
          role="tablist"
          aria-label="Activity Dashboard Views"
          className="flex items-center gap-2 my-4 overflow-x-auto pb-1 no-scrollbar"
        >
          <button
            role="tab"
            aria-selected={dashboardTab === 'chart'}
            onClick={() => setDashboardTab('chart')}
            className={`px-3.5 py-2 rounded-full text-xs font-black uppercase tracking-wider transition-colors cursor-pointer flex items-center gap-1.5 shrink-0 ${
              dashboardTab === 'chart'
                ? 'bg-black text-white dark:bg-white dark:text-black shadow-xs'
                : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white border border-neutral-200 dark:border-neutral-800'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Team Progression</span>
          </button>
          <button
            role="tab"
            aria-selected={dashboardTab === 'weekly_matrix'}
            onClick={() => setDashboardTab('weekly_matrix')}
            className={`px-3.5 py-2 rounded-full text-xs font-black uppercase tracking-wider transition-colors cursor-pointer flex items-center gap-1.5 shrink-0 ${
              dashboardTab === 'weekly_matrix'
                ? 'bg-black text-white dark:bg-white dark:text-black shadow-xs'
                : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white border border-neutral-200 dark:border-neutral-800'
            }`}
          >
            <Table className="w-3.5 h-3.5" />
            <span>Weekly Results</span>
          </button>
          <button
            role="tab"
            aria-selected={dashboardTab === 'leaderboards'}
            onClick={() => setDashboardTab('leaderboards')}
            className={`px-3.5 py-2 rounded-full text-xs font-black uppercase tracking-wider transition-colors cursor-pointer flex items-center gap-1.5 shrink-0 ${
              dashboardTab === 'leaderboards'
                ? 'bg-black text-white dark:bg-white dark:text-black shadow-xs'
                : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white border border-neutral-200 dark:border-neutral-800'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" />
            <span>Leaderboards</span>
          </button>
          <button
            role="tab"
            aria-selected={dashboardTab === 'results'}
            onClick={() => setDashboardTab('results')}
            className={`px-3.5 py-2 rounded-full text-xs font-black uppercase tracking-wider transition-colors cursor-pointer flex items-center gap-1.5 shrink-0 ${
              dashboardTab === 'results'
                ? 'bg-black text-white dark:bg-white dark:text-black shadow-xs'
                : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white border border-neutral-200 dark:border-neutral-800'
            }`}
          >
            <ListChecks className="w-3.5 h-3.5" />
            <span>Results ({activitySessions.reduce((sum, s) => sum + (s.results || []).filter((r) => doesResultMatchActivity(r.activityId, act, activities) && !r.isInvalid).length, 0)})</span>
          </button>
        </div>

        {/* TAB 1: TEAM PROGRESSION LINE GRAPH */}
        {dashboardTab === 'chart' && (() => {
          const progression = buildTeamProgressionSeries(sessions, act, activeTeam);

          return (
            <div className="space-y-4">
              {/* "Session progress" heading + "AVG: [value]" badge */}
              <div className="flex items-center justify-between px-1">
                <h3 className="text-sm font-black uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                  <BarChart3 className="w-4 h-4 text-neutral-500" />
                  Session progress
                </h3>
                {latestAverage && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] text-neutral-500 uppercase font-bold hidden sm:inline">
                      Latest Session ({latestSession?.date})
                    </span>
                    <span className="px-3 py-1 rounded-full bg-black text-white dark:bg-white dark:text-black font-mono font-black text-xs tracking-wider shadow-sm">
                      AVG: {latestAverage.formatted}
                    </span>
                  </div>
                )}
              </div>

              {/* White chart background with Team Progression Line Graph */}
              <div className="bg-white rounded-3xl p-5 border border-neutral-200 shadow-md space-y-3">
                <div className="flex items-center justify-between text-xs text-neutral-500 font-mono pb-2 border-b border-neutral-100">
                  <span className="text-black font-bold uppercase tracking-wider text-[11px]">
                    Team Progression Line Graph
                  </span>
                  <span>
                    {progression.points.length} recorded {progression.points.length === 1 ? 'session' : 'sessions'} · {act.unit}
                  </span>
                </div>

                {progression.points.length === 0 ? (
                  <div className="py-16 text-center text-xs text-neutral-400">
                    No recorded sessions yet for {act.name}. Tap "+ Results" to log data.
                  </div>
                ) : (
                  <div className="w-full overflow-x-auto">
                    {(() => {
                      const svgWidth = Math.max(520, 90 + progression.points.length * 88);
                      const leftPad = 56;
                      const rightPad = 32;
                      const topY = 28;
                      const midY = 92;
                      const bottomY = 156;
                      const plotW = svgWidth - leftPad - rightPad;
                      const span = Math.max(progression.yMax - progression.yMin, 0.001);

                      const mapped = progression.points.map((pt, idx) => {
                        const x =
                          progression.points.length === 1
                            ? leftPad + 48
                            : leftPad + (idx / (progression.points.length - 1)) * plotW;
                        const norm = (pt.chartValue - progression.yMin) / span;
                        const y = bottomY - norm * (bottomY - topY);
                        return { ...pt, x, y };
                      });

                      const polylinePoints = mapped.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

                      return (
                        <svg
                          viewBox={`0 0 ${svgWidth} 195`}
                          className="w-full min-h-[190px] bg-white rounded-xl"
                          style={{ backgroundColor: '#ffffff' }}
                        >
                          {/* 3 Horizontal Grid Lines + Numeric Y-axis Labels */}
                          {[
                            { y: topY, label: progression.yTicks[0] },
                            { y: midY, label: progression.yTicks[1] },
                            { y: bottomY, label: progression.yTicks[2] },
                          ].map((tick, idx) => (
                            <g key={idx}>
                              <text
                                x={leftPad - 8}
                                y={tick.y + 4}
                                textAnchor="end"
                                fill="#64748b"
                                fontSize="10"
                                fontFamily="monospace"
                                fontWeight="bold"
                              >
                                {tick.label}
                              </text>
                              <line
                                x1={leftPad}
                                y1={tick.y}
                                x2={svgWidth - rightPad}
                                y2={tick.y}
                                stroke="#e2e8f0"
                                strokeWidth="1"
                              />
                            </g>
                          ))}

                          {/* Connecting Line */}
                          {mapped.length > 1 && (
                            <polyline
                              fill="none"
                              stroke="#2563eb"
                              strokeWidth="3.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              points={polylinePoints}
                            />
                          )}

                          {/* Data points & labels */}
                          {mapped.map((p, i) => (
                            <g key={p.sessionId || i}>
                              <circle
                                cx={p.x}
                                cy={p.y}
                                r="5.5"
                                fill="#1d4ed8"
                                stroke="#ffffff"
                                strokeWidth="2.5"
                              />
                              <text
                                x={p.x}
                                y={Math.max(16, p.y - 10)}
                                textAnchor="middle"
                                fill="#0f172a"
                                fontSize="10.5"
                                fontFamily="monospace"
                                fontWeight="bold"
                              >
                                {p.formatted}
                              </text>
                              <text
                                x={p.x}
                                y={180}
                                textAnchor="middle"
                                fill="#64748b"
                                fontSize="10"
                                fontFamily="sans-serif"
                                fontWeight="bold"
                              >
                                {p.shortDate}
                              </text>
                            </g>
                          ))}
                        </svg>
                      );
                    })()}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* TAB 2: REQUIREMENT 4 - WEEKLY RESULTS MATRIX */}
        {dashboardTab === 'weekly_matrix' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between px-1">
              <div>
                <h3 className="text-sm font-black uppercase tracking-wider text-black dark:text-white">
                  Weekly Results Matrix
                </h3>
                <span className="text-[10px] text-neutral-500">
                  Tap a session date to edit or delete that whole session. Tap a score cell to edit player attempts.
                </span>
              </div>
            </div>

            {/* Matrix Table with sticky left column & narrow date columns */}
            <div className="bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-2xl shadow-sm overflow-hidden">
              <div className="overflow-x-auto max-h-[70vh]">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-neutral-100 dark:bg-neutral-800 border-b border-neutral-300 dark:border-neutral-700">
                      {/* Sticky Player Name Column */}
                      <th className="sticky left-0 bg-neutral-100 dark:bg-neutral-800 z-10 p-2.5 min-w-[120px] font-black uppercase text-[10px] text-neutral-700 dark:text-neutral-300 border-r border-neutral-300 dark:border-neutral-700">
                        Player
                      </th>

                      {/* Date Columns (Separate columns for multiple sessions on same date) */}
                      {activitySessions.map((s) => {
                        const sameDateSessions = activitySessions.filter((x) => x.date === s.date);
                        const isMulti = sameDateSessions.length > 1;
                        const subIndex = sameDateSessions.findIndex((x) => x.id === s.id) + 1;
                        const shortDateLabel = formatSessionColumnDate(s.date);

                        return (
                          <th
                            key={s.id}
                            className="p-1.5 min-w-[96px] max-w-[124px] text-center font-mono text-[10px] font-black uppercase border-r border-neutral-200 dark:border-neutral-700 align-top"
                          >
                            <div className="flex items-start justify-between gap-1">
                              <button
                                type="button"
                                onClick={() => setWeeklyDateActionTarget({ session: s, activity: act })}
                                aria-label={`Session options for ${s.date} ${s.title}`}
                                title="Tap to edit session or delete whole session"
                                className="flex-1 min-w-0 px-1 py-0.5 rounded hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors cursor-pointer text-left group"
                              >
                                <div className="truncate group-hover:underline text-black dark:text-white">
                                  {shortDateLabel} {isMulti ? `#${subIndex}` : ''}
                                </div>
                                <div className="text-[8px] font-normal text-neutral-400 truncate">
                                  {s.title}
                                </div>
                              </button>

                              {onDeleteSession && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleRequestDeleteSessionFromActivity(s, act);
                                  }}
                                  aria-label={`Delete session ${s.date} ${s.title}`}
                                  title={`Delete session ${s.date} (${s.title})`}
                                  className="p-1 rounded-md text-neutral-400 hover:text-white hover:bg-black dark:hover:text-black dark:hover:bg-white transition-colors cursor-pointer shrink-0"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800 font-mono">
                    {currentSquad.map((player) => {
                      return (
                        <tr
                          key={player.id}
                          className="hover:bg-neutral-50 dark:hover:bg-neutral-950/60 transition-colors"
                        >
                          {/* Sticky Left Player Name */}
                          <td className="sticky left-0 bg-white dark:bg-neutral-900 z-10 p-2 border-r border-neutral-200 dark:border-neutral-800 font-sans font-bold flex items-center gap-1.5 truncate min-w-[120px]">
                            <span className="w-5 h-5 rounded bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-[10px] font-mono font-black shrink-0">
                              {player.shirtNumber}
                            </span>
                            <span className="truncate text-black dark:text-white text-xs">
                              {player.name}
                            </span>
                          </td>

                          {/* Each session best attempt */}
                          {activitySessions.map((s) => {
                            // Find all attempts for this player in this session
                            const playerAttempts = (s.results || [])
                              .filter((r) => doesResultMatchActivity(r.activityId, act, activities) && r.playerId === player.id && !r.isInvalid)
                              .map((r) => r.result);

                            let bestAttempt: number | null = null;
                            if (playerAttempts.length > 0) {
                              bestAttempt =
                                act.winningRule === 'lower_is_better'
                                  ? Math.min(...playerAttempts)
                                  : Math.max(...playerAttempts);
                            }

                            const isAbsent = s.attendance?.[player.id] === 'Absent';

                            return (
                              <td
                                key={s.id}
                                className="p-1.5 text-center border-r border-neutral-200 dark:border-neutral-800 text-[11px] tabular-nums"
                              >
                                {isAbsent ? (
                                  <span className="text-neutral-400 text-[9px] font-sans">
                                    ABS
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => openPlayerAttemptsModal(s, player, act)}
                                    title={`Edit or log ${player.name} attempts on ${s.date}`}
                                    className="w-full min-h-[32px] px-1.5 py-1 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                                  >
                                    {bestAttempt !== null ? (
                                      <span className="font-bold text-black dark:text-white">
                                        {formatScoreOutput(bestAttempt, act.unit)}
                                      </span>
                                    ) : (
                                      <span className="text-neutral-300 dark:text-neutral-700">
                                        —
                                      </span>
                                    )}
                                  </button>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: EMBEDDED ACTIVITY LEADERBOARDS */}
        {dashboardTab === 'leaderboards' && (
          <LeaderboardsView
            sessions={sessions}
            activities={activities}
            players={players}
            activeTeam={activeTeam}
            lockedActivityId={act.id}
            onLogSessionForDate={(prefillDate, prefillActivityId) => {
              setSessionToEdit(null);
              setModalPrefillDate(prefillDate);
              setModalPrefillActivityId(prefillActivityId || act.id);
              setSessionModalOpen(true);
            }}
            onEditPlayerResults={(session, player, activity) =>
              openPlayerAttemptsModal(session, player, activity)
            }
          />
        )}

        {/* TAB 4: RESULTS LOG (EDIT & DELETE RESULTS) */}
        {dashboardTab === 'results' && (() => {
          const allActivityRows = [...activitySessions]
            .sort((a, b) => b.date.localeCompare(a.date))
            .flatMap((s) => {
              if (resultsSessionFilter !== 'all' && s.id !== resultsSessionFilter) return [];
              return (s.results || [])
                .filter((r) => doesResultMatchActivity(r.activityId, act, activities) && !r.isInvalid)
                .map((r) => {
                  const player = players.find((p) => p.id === r.playerId);
                  return { session: s, result: r, player };
                })
                .filter((item) => {
                  if (!resultsSearch.trim()) return true;
                  const q = resultsSearch.trim().toLowerCase();
                  const pName = (item.player?.name || '').toLowerCase();
                  const shirtStr = String(item.player?.shirtNumber || '');
                  return pName.includes(q) || shirtStr === q || item.session.date.includes(q);
                });
            });

          return (
            <div className="space-y-4" data-testid="activity-results-log">
              <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-black uppercase tracking-wider text-black dark:text-white">
                      Recorded Results ({allActivityRows.length})
                    </h3>
                    <p className="text-[11px] text-neutral-500">
                      Edit individual attempt values or remove incorrect scores.
                    </p>
                  </div>

                  {allActivityRows.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                      {resultsSessionFilter !== 'all' && onDeleteSession && (() => {
                        const selectedSess = sessions.find((s) => s.id === resultsSessionFilter);
                        if (!selectedSess) return null;
                        return (
                          <button
                            type="button"
                            onClick={() => handleRequestDeleteSessionFromActivity(selectedSess, act)}
                            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-black dark:bg-white text-white dark:text-black hover:opacity-90 text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-opacity"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete Session</span>
                          </button>
                        );
                      })()}
                      <button
                        type="button"
                        onClick={() => {
                          const stats = deleteActivityResultsData(sessions, act, activities, {
                            sessionId: resultsSessionFilter !== 'all' ? resultsSessionFilter : undefined,
                            team: activeTeam,
                          });
                          const sessObj =
                            resultsSessionFilter !== 'all'
                              ? sessions.find((s) => s.id === resultsSessionFilter)
                              : undefined;
                          setPendingDeleteDataConfirm({
                            activity: act,
                            scope: resultsSessionFilter !== 'all' ? 'single_session' : 'all_sessions',
                            sessionId: resultsSessionFilter !== 'all' ? resultsSessionFilter : undefined,
                            sessionLabel: sessObj ? `${sessObj.date} · ${sessObj.title}` : undefined,
                            removedCount: stats.removedCount,
                            affectedSessionCount: stats.affectedSessionCount,
                          });
                        }}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-neutral-300 dark:border-neutral-700 hover:bg-black hover:text-white dark:hover:bg-white dark:hover:text-black text-xs font-bold uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{resultsSessionFilter !== 'all' ? 'Clear Session Results' : 'Clear All Results'}</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={resultsSearch}
                      onChange={(e) => setResultsSearch(e.target.value)}
                      placeholder="Filter by player, #shirt, or date..."
                      aria-label="Filter recorded results"
                      className="w-full min-h-[40px] pl-8 pr-3 py-1.5 bg-neutral-100 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl text-xs font-medium text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
                    />
                  </div>

                  <select
                    value={resultsSessionFilter}
                    onChange={(e) => setResultsSessionFilter(e.target.value)}
                    aria-label="Filter results by session date"
                    className="w-full min-h-[40px] px-3 py-1.5 bg-neutral-100 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl text-xs font-bold text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
                  >
                    <option value="all">All Dates ({activitySessions.length} sessions)</option>
                    {[...activitySessions].reverse().map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.date} · {s.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {allActivityRows.length === 0 ? (
                <div className="p-8 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-center text-xs text-neutral-500">
                  No recorded results match this filter.
                </div>
              ) : (
                <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl divide-y divide-neutral-200 dark:divide-neutral-800 overflow-hidden">
                  {allActivityRows.map(({ session: s, result: r, player }) => {
                    const isRowEditing = editingResultId === r.id;
                    const playerName = player?.name || 'Unknown Player';
                    const targetVal = resolveBenchmark(
                      act,
                      player?.team || s.team,
                      player?.position || 'All Positions'
                    );
                    const deltaEval = calculateBenchmarkDelta(r.result, targetVal, act.winningRule);

                    return (
                      <div
                        key={r.id}
                        data-testid={`result-row-${r.id}`}
                        className="p-3.5 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-7 h-7 rounded-lg bg-neutral-100 dark:bg-neutral-800 font-mono font-black text-xs flex items-center justify-center shrink-0 text-black dark:text-white">
                            #{player?.shirtNumber || '?'}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs sm:text-sm font-bold text-black dark:text-white truncate">
                              {playerName}
                            </div>
                            <div className="text-[11px] text-neutral-500 font-mono truncate">
                              {s.date} · {s.title}
                              {deltaEval ? ` · ${deltaEval.isHit ? 'Target Hit' : deltaEval.formattedDelta}` : ''}
                            </div>
                          </div>
                        </div>

                        {isRowEditing ? (
                          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                            <input
                              type={act.unit === 'level-shuttle' ? 'text' : 'number'}
                              step="any"
                              value={editingResultValue}
                              onChange={(e) => setEditingResultValue(e.target.value)}
                              aria-label={`Edit score for ${playerName}`}
                              placeholder={act.unit === 'level-shuttle' ? 'e.g. 9-3' : 'Score'}
                              className="w-24 min-h-[40px] px-2.5 py-1.5 bg-neutral-100 dark:bg-neutral-950 border border-black dark:border-white rounded-xl text-xs font-mono font-black text-black dark:text-white"
                            />
                            <input
                              type="text"
                              value={editingResultNotes}
                              onChange={(e) => setEditingResultNotes(e.target.value)}
                              placeholder="Note (optional)"
                              aria-label="Result note"
                              className="w-32 min-h-[40px] px-2.5 py-1.5 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs text-black dark:text-white"
                            />
                            <button
                              type="button"
                              onClick={() => handleSaveInlineResultEdit(s.id, r.id, act)}
                              className="min-h-[40px] px-3 py-1.5 bg-black dark:bg-white text-white dark:text-black rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingResultId(null)}
                              className="min-h-[40px] px-2.5 py-1.5 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 rounded-xl text-xs font-bold uppercase cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between sm:justify-end gap-2.5 pl-10 sm:pl-0 shrink-0">
                            <span className="text-sm sm:text-base font-mono font-black tabular-nums text-black dark:text-white">
                              {formatScoreOutput(r.result, act.unit)}
                            </span>

                            <button
                              type="button"
                              onClick={() => handleBeginInlineResultEdit(r, act)}
                              aria-label={`Edit result for ${playerName} on ${s.date}`}
                              className="min-h-[40px] px-2.5 py-1.5 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-black dark:text-white rounded-xl text-xs font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                              <span>Edit</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDeleteResult({
                                  sessionId: s.id,
                                  result: r,
                                  playerName,
                                  sessionDate: s.date,
                                })
                              }
                              aria-label={`Delete result for ${playerName} on ${s.date}`}
                              className="min-h-[40px] px-2.5 py-1.5 bg-neutral-100 dark:bg-neutral-800 hover:bg-black hover:text-white dark:hover:bg-white dark:hover:text-black text-neutral-700 dark:text-neutral-300 rounded-xl text-xs font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Delete</span>
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}

        {/* 2-Step Session Logging Modal */}
        <SessionLoggingModal
          isOpen={sessionModalOpen}
          onClose={() => {
            setSessionModalOpen(false);
            setModalPrefillDate(undefined);
            setModalPrefillActivityId(undefined);
          }}
          sessionToEdit={sessionToEdit}
          prefillDate={modalPrefillDate}
          prefillActivityId={modalPrefillActivityId}
          activities={activities}
          players={players}
          activeTeam={activeTeam}
          onSaveSession={onSaveSession}
          onDeleteSession={
            onDeleteSession
              ? (sessionId) => {
                  const target = sessions.find((x) => x.id === sessionId);
                  handleDeleteSessionById(
                    sessionId,
                    target ? `${target.title} (${target.date})` : undefined
                  );
                }
              : undefined
          }
        />

        {/* Player Attempts Edit/Delete Modal (accessible from Weekly Matrix & Leaderboards) */}
        <AnimatePresence>
          {playerAttemptsTarget && (() => {
            const targetSess = sessions.find((s) => s.id === playerAttemptsTarget.sessionId);
            const targetPlayer = players.find((p) => p.id === playerAttemptsTarget.playerId);
            const targetAct = playerAttemptsTarget.activity;
            if (!targetSess || !targetPlayer) return null;

            const attempts = (targetSess.results || []).filter(
              (r) =>
                r.playerId === targetPlayer.id &&
                doesResultMatchActivity(r.activityId, targetAct, activities)
            );

            return (
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setPlayerAttemptsTarget(null)}
                  className="absolute inset-0 bg-black/75 backdrop-blur-xs"
                />
                <motion.div
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className="relative z-10 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-3xl p-5 max-w-md w-full shadow-2xl space-y-4"
                >
                  <div className="flex items-start justify-between gap-2 border-b border-neutral-200 dark:border-neutral-800 pb-3">
                    <div>
                      <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 block">
                        {targetAct.name} · {targetSess.date}
                      </span>
                      <h3 className="text-base font-black uppercase text-black dark:text-white">
                        #{targetPlayer.shirtNumber} {targetPlayer.name}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPlayerAttemptsTarget(null)}
                      aria-label="Close attempts editor"
                      className="min-h-[36px] min-w-[36px] rounded-xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-black dark:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {attempts.length === 0 ? (
                    <p className="text-xs text-neutral-500 py-2">
                      No attempts logged for this session yet. Add an attempt below.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                      {attempts.map((att, idx) => (
                        <div
                          key={att.id}
                          className="flex items-center gap-2 p-2.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl"
                        >
                          <span className="text-[10px] font-mono font-bold text-neutral-500 w-10 shrink-0">
                            Try #{idx + 1}
                          </span>
                          <input
                            type={targetAct.unit === 'level-shuttle' ? 'text' : 'number'}
                            step="any"
                            value={modalAttemptDrafts[att.id] ?? String(att.result)}
                            onChange={(e) =>
                              setModalAttemptDrafts((prev) => ({ ...prev, [att.id]: e.target.value }))
                            }
                            aria-label={`Attempt ${idx + 1} value`}
                            className="flex-1 min-w-0 min-h-[38px] px-2.5 py-1 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-mono font-bold text-black dark:text-white"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const draft = (modalAttemptDrafts[att.id] ?? '').trim();
                              if (!draft) return;
                              if (
                                targetAct.unit === 'level-shuttle' &&
                                !/^\d+(\s*[-.]\s*\d+)?$/.test(draft)
                              ) {
                                return;
                              }
                              if (targetAct.unit !== 'level-shuttle' && isNaN(parseFloat(draft))) {
                                return;
                              }
                              const next = updateSessionResultValue(sessions, {
                                sessionId: targetSess.id,
                                resultId: att.id,
                                rawValue: draft,
                                activity: targetAct,
                                players,
                              });
                              commitUpdatedSessions(next, targetSess);
                              showTimedStatus(`Saved ${targetPlayer.name} attempt #${idx + 1}.`);
                            }}
                            className="min-h-[38px] px-2.5 py-1 bg-black dark:bg-white text-white dark:text-black rounded-lg text-[11px] font-black uppercase cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const next = deleteSessionResultById(sessions, targetSess.id, att.id);
                              commitUpdatedSessions(next, targetSess);
                              showTimedStatus(`Deleted ${targetPlayer.name} attempt #${idx + 1}.`);
                            }}
                            aria-label={`Delete attempt ${idx + 1}`}
                            className="min-h-[38px] px-2.5 py-1 bg-neutral-200 dark:bg-neutral-800 hover:bg-black hover:text-white dark:hover:bg-white dark:hover:text-black text-black dark:text-white rounded-lg text-[11px] font-bold uppercase cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Add quick attempt */}
                  <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 flex items-center gap-2">
                    <input
                      type={targetAct.unit === 'level-shuttle' ? 'text' : 'number'}
                      step="any"
                      value={newModalAttemptVal}
                      onChange={(e) => setNewModalAttemptVal(e.target.value)}
                      placeholder={
                        targetAct.unit === 'level-shuttle' ? 'Add score (e.g. 9-5)' : `Add (${targetAct.unit})`
                      }
                      aria-label="Add new attempt score"
                      className="flex-1 min-h-[40px] px-3 py-1.5 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-mono font-bold text-black dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const raw = newModalAttemptVal.trim();
                        if (!raw) return;
                        if (targetAct.unit === 'level-shuttle' && !/^\d+(\s*[-.]\s*\d+)?$/.test(raw)) {
                          return;
                        }
                        if (targetAct.unit !== 'level-shuttle' && isNaN(parseFloat(raw))) return;
                        const val = parseScoreInput(raw, targetAct.unit);
                        const nowIso = new Date().toISOString();
                        const newRes: ActivityResult = {
                          id: `res_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                          sessionId: targetSess.id,
                          activityId: targetAct.id,
                          playerId: targetPlayer.id,
                          result: val,
                          unit: targetAct.unit,
                          timestamp: nowIso,
                          updatedAt: nowIso,
                        };
                        const nextSess: Session = {
                          ...targetSess,
                          results: [...(targetSess.results || []), newRes],
                          baseVersion: (targetSess.baseVersion || 1) + 1,
                          updatedAt: nowIso,
                        };
                        onSaveSession(nextSess);
                        setModalAttemptDrafts((prev) => ({ ...prev, [newRes.id]: raw }));
                        setNewModalAttemptVal('');
                        showTimedStatus(`Added attempt for ${targetPlayer.name}.`);
                      }}
                      className="min-h-[40px] px-3.5 py-1.5 bg-black dark:bg-white text-white dark:text-black rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  </div>
                </motion.div>
              </div>
            );
          })()}
        </AnimatePresence>

        {/* Single Result Delete Confirmation Modal */}
        <AnimatePresence>
          {confirmDeleteResult && (
            <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-black dark:text-white shrink-0">
                    <Trash2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black uppercase text-black dark:text-white">
                      Delete Result
                    </h3>
                    <span className="text-[10px] text-neutral-500 uppercase tracking-wider font-bold">
                      {confirmDeleteResult.sessionDate}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  Delete <strong className="text-black dark:text-white">{formatScoreOutput(confirmDeleteResult.result.result, act.unit)}</strong> for{' '}
                  <strong className="text-black dark:text-white">{confirmDeleteResult.playerName}</strong>?
                </p>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteResult(null)}
                    className="min-h-[40px] px-4 py-2 text-xs font-bold uppercase text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDeleteSingleResult}
                    className="min-h-[40px] px-5 py-2 bg-black dark:bg-white text-white dark:text-black font-black uppercase text-xs rounded-xl hover:opacity-90 cursor-pointer flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Delete Activity Data Confirmation Modal */}
        <AnimatePresence>
          {pendingDeleteDataConfirm && (
            <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-black dark:text-white shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black uppercase text-black dark:text-white">
                      Confirm Data Deletion
                    </h3>
                    <span className="text-[10px] text-neutral-500 uppercase tracking-wider font-bold">
                      {pendingDeleteDataConfirm.activity.name}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  {pendingDeleteDataConfirm.scope === 'delete_activity_and_data'
                    ? `Delete "${pendingDeleteDataConfirm.activity.name}" and permanently remove ${pendingDeleteDataConfirm.removedCount} recorded result(s) across ${pendingDeleteDataConfirm.affectedSessionCount} session(s)?`
                    : pendingDeleteDataConfirm.scope === 'single_session'
                      ? `Remove ${pendingDeleteDataConfirm.removedCount} recorded result(s) for "${pendingDeleteDataConfirm.activity.name}" in ${pendingDeleteDataConfirm.sessionLabel}?`
                      : `Remove all ${pendingDeleteDataConfirm.removedCount} recorded result(s) across ${pendingDeleteDataConfirm.affectedSessionCount} session(s) for "${pendingDeleteDataConfirm.activity.name}"? The drill setup will be kept.`}
                </p>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                  <button
                    type="button"
                    onClick={() => setPendingDeleteDataConfirm(null)}
                    className="min-h-[40px] px-4 py-2 text-xs font-bold uppercase text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleExecuteDeleteData}
                    className="min-h-[40px] px-5 py-2 bg-black dark:bg-white text-white dark:text-black font-black uppercase text-xs rounded-xl hover:opacity-90 cursor-pointer flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Confirm Delete
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Weekly Results Date Column Tap Options Modal */}
        <AnimatePresence>
          {weeklyDateActionTarget && (() => {
            const impact = inspectSessionDeletionImpact(
              weeklyDateActionTarget.session,
              weeklyDateActionTarget.activity,
              activities
            );
            return (
              <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
                <motion.div
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.95 }}
                  className="bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-2xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-black dark:text-white shrink-0">
                        <Calendar className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-black uppercase text-black dark:text-white truncate">
                          {weeklyDateActionTarget.session.title}
                        </h3>
                        <span className="text-[11px] font-mono text-neutral-500 font-bold block">
                          {weeklyDateActionTarget.session.date} · {weeklyDateActionTarget.session.team}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setWeeklyDateActionTarget(null)}
                      aria-label="Close session options"
                      className="w-8 h-8 rounded-full bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 flex items-center justify-center text-neutral-600 dark:text-neutral-300 cursor-pointer shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                    <strong className="text-black dark:text-white">
                      {impact.targetActivityResultsCount}
                    </strong>{' '}
                    recorded {impact.targetActivityResultsCount === 1 ? 'result' : 'results'} in{' '}
                    {weeklyDateActionTarget.activity.name}.
                    {impact.otherActivityResultsCount > 0 && (
                      <span className="block mt-1 text-[11px] text-neutral-500">
                        Also includes {impact.otherActivityResultsCount} result(s) from other drills.
                      </span>
                    )}
                  </p>

                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        const targetSession = weeklyDateActionTarget.session;
                        setWeeklyDateActionTarget(null);
                        setSessionToEdit(targetSession);
                        setSessionModalOpen(true);
                      }}
                      className="w-full min-h-[44px] px-4 py-2.5 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-black dark:text-white font-black uppercase text-xs tracking-wider rounded-xl flex items-center justify-center gap-2 cursor-pointer transition-colors"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      <span>Edit Session &amp; Results</span>
                    </button>

                    {onDeleteSession && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = weeklyDateActionTarget;
                          setWeeklyDateActionTarget(null);
                          handleRequestDeleteSessionFromActivity(target.session, target.activity);
                        }}
                        className="w-full min-h-[44px] px-4 py-2.5 bg-black dark:bg-white text-white dark:text-black font-black uppercase text-xs tracking-wider rounded-xl hover:opacity-90 flex items-center justify-center gap-2 cursor-pointer transition-opacity"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Whole Session</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setWeeklyDateActionTarget(null)}
                      className="w-full min-h-[40px] px-4 py-2 text-xs font-bold uppercase tracking-wider text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </motion.div>
              </div>
            );
          })()}
        </AnimatePresence>

        {/* Delete Session Confirmation Modal (Weekly Results / Results Tab) */}
        <AnimatePresence>
          {sessionToDeleteConfirm && onDeleteSession && (
            <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-black dark:text-white shrink-0">
                    <Trash2 className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black uppercase text-black dark:text-white">
                      Delete Session Data
                    </h3>
                    <span className="text-[10px] text-neutral-500 uppercase tracking-wider font-bold">
                      {sessionToDeleteConfirm.session.date} · {sessionToDeleteConfirm.session.title}
                    </span>
                  </div>
                </div>

                <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  Permanently remove session{' '}
                  <strong className="text-black dark:text-white">
                    {sessionToDeleteConfirm.session.title}
                  </strong>{' '}
                  ({sessionToDeleteConfirm.session.date}) and its{' '}
                  <strong className="text-black dark:text-white">
                    {sessionToDeleteConfirm.impact.totalResultsCount}
                  </strong>{' '}
                  recorded {sessionToDeleteConfirm.impact.totalResultsCount === 1 ? 'result' : 'results'}?
                  {sessionToDeleteConfirm.impact.otherActivityResultsCount > 0 && (
                    <span className="block mt-1.5 text-[11px] text-neutral-500">
                      This session also contains{' '}
                      {sessionToDeleteConfirm.impact.otherActivityResultsCount} result(s) for other drills. You can clear only {sessionToDeleteConfirm.activity.name} or delete the entire session.
                    </span>
                  )}
                </p>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                  <button
                    type="button"
                    onClick={() => setSessionToDeleteConfirm(null)}
                    className="min-h-[40px] px-4 py-2 text-xs font-bold uppercase text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                  {sessionToDeleteConfirm.impact.otherActivityResultsCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const { updatedSessions, removedCount } = deleteActivityResultsData(
                          sessions,
                          sessionToDeleteConfirm.activity,
                          activities,
                          { sessionId: sessionToDeleteConfirm.session.id }
                        );
                        if (removedCount > 0) {
                          commitUpdatedSessions(updatedSessions, sessionToDeleteConfirm.session);
                        }
                        showTimedStatus(
                          `Cleared ${removedCount} ${sessionToDeleteConfirm.activity.name} result(s) from "${sessionToDeleteConfirm.session.title}".`
                        );
                        setSessionToDeleteConfirm(null);
                      }}
                      className="min-h-[40px] px-3.5 py-2 bg-neutral-200 dark:bg-neutral-800 text-black dark:text-white font-black uppercase text-xs rounded-xl hover:bg-neutral-300 dark:hover:bg-neutral-700 cursor-pointer"
                    >
                      Clear {sessionToDeleteConfirm.activity.name} Only
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      handleDeleteSessionById(
                        sessionToDeleteConfirm.session.id,
                        `${sessionToDeleteConfirm.session.title} (${sessionToDeleteConfirm.session.date})`
                      )
                    }
                    className="min-h-[40px] px-5 py-2 bg-black dark:bg-white text-white dark:text-black font-black uppercase text-xs rounded-xl hover:opacity-90 cursor-pointer flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>
                      {sessionToDeleteConfirm.impact.otherActivityResultsCount > 0
                        ? 'Delete Entire Session'
                        : 'Confirm Delete'}
                    </span>
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  // --------------------------------------------------------------------------
  // RENDER VIEW B: MAIN SESSIONS HOME (Activities & Benchmarks | Attendance | Schedule)
  // --------------------------------------------------------------------------
  return (
    <div className="flex-1 flex flex-col p-3 sm:p-5 max-w-5xl mx-auto w-full pb-20 select-none">
      {/* Team Switcher (New Home Top Control) */}
      {availableTeams.length > 0 && onTeamChange && (
        <div className="flex items-center gap-2 overflow-x-auto pb-2 mb-3 no-scrollbar">
          <button
            type="button"
            onClick={() => onTeamChange('All Teams')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-colors shrink-0 cursor-pointer whitespace-nowrap ${
              activeTeam === 'All Teams'
                ? 'bg-black text-white dark:bg-white dark:text-black'
                : 'bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
            }`}
          >
            All Teams
          </button>
          {availableTeams
            .filter((team) => team && team !== 'All Teams')
            .map((team) => (
              <button
                key={team}
                type="button"
                onClick={() => onTeamChange(team)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold uppercase tracking-wider transition-colors shrink-0 cursor-pointer whitespace-nowrap ${
                  activeTeam === team
                    ? 'bg-black text-white dark:bg-white dark:text-black'
                    : 'bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
                }`}
              >
                {team}
              </button>
            ))}
        </div>
      )}

      {/* Header & Section Switcher */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-5 border-b border-neutral-200 dark:border-neutral-800 pb-3.5">
        <div>
          <h2 className="text-lg sm:text-xl font-black uppercase tracking-tight text-black dark:text-white flex items-center gap-2">
            {homeSection === 'attendance' ? (
              <CheckSquare className="w-5 h-5 text-neutral-500" />
            ) : homeSection === 'schedule' ? (
              <Calendar className="w-5 h-5 text-neutral-500" />
            ) : (
              <Dumbbell className="w-5 h-5 text-neutral-500" />
            )}
            <span>
              {homeSection === 'attendance'
                ? 'Sessions · Attendance'
                : homeSection === 'schedule'
                  ? 'Sessions · Schedule'
                  : 'Sessions & Activities'}
            </span>
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
            {homeSection === 'attendance'
              ? 'Tap players present for today or any session date and record squad attendance'
              : homeSection === 'schedule'
                ? 'Plan upcoming training sessions, fixtures, and weekly recurring blocks'
                : 'Track drills, manage recorded results, and inspect squad progression'}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between md:justify-end gap-2 shrink-0">
          {/* Segmented Mode Switcher: Activities | Attendance | Schedule */}
          <div
            role="tablist"
            aria-label="Sessions Workspace Views"
            className="inline-flex bg-neutral-100 dark:bg-neutral-900 p-1 rounded-xl border border-neutral-200 dark:border-neutral-800"
          >
            <button
              type="button"
              role="tab"
              aria-selected={homeSection === 'activities'}
              onClick={() => setHomeSection('activities')}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                homeSection === 'activities'
                  ? 'bg-black dark:bg-white text-white dark:text-black shadow-xs'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
              }`}
            >
              <Dumbbell className="w-3.5 h-3.5 shrink-0" />
              <span>Activities</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={homeSection === 'attendance'}
              onClick={() => setHomeSection('attendance')}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                homeSection === 'attendance'
                  ? 'bg-black dark:bg-white text-white dark:text-black shadow-xs'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5 shrink-0" />
              <span>Attendance</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={homeSection === 'schedule'}
              onClick={() => setHomeSection('schedule')}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1.5 ${
                homeSection === 'schedule'
                  ? 'bg-black dark:bg-white text-white dark:text-black shadow-xs'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
              }`}
            >
              <Calendar className="w-3.5 h-3.5 shrink-0" />
              <span>Schedule</span>
            </button>
          </div>

          {homeSection === 'activities' && (
            <button
              type="button"
              onClick={() => setShowAddActivityModal(true)}
              className="min-h-[40px] px-3.5 py-1.5 bg-black dark:bg-white text-white dark:text-black text-xs font-bold uppercase tracking-wider rounded-xl hover:opacity-90 transition-opacity cursor-pointer flex items-center gap-1 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" /> New Activity
            </button>
          )}
        </div>
      </div>

      {statusMessage && (
        <div className="mb-4 p-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-xs font-semibold text-black dark:text-white flex items-center justify-between gap-2">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            aria-label="Dismiss notification"
            className="text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {homeSection !== 'activities' ? (
        <AttendanceAndSchedulePanel
          mode={homeSection}
          sessions={sessions}
          players={players}
          activities={activities}
          activeTeam={activeTeam}
          availableTeams={availableTeams}
          onSaveSession={onSaveSession}
          onSaveMultipleSessions={onSaveMultipleSessions}
          onOpenSessionActivities={() => setHomeSection('activities')}
        />
      ) : (
        <>
      {/* ACTIVITIES CARDS */}
      <div className="space-y-6">
        <div className="space-y-4">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-black uppercase tracking-wider text-black dark:text-white">
              Testing Drills &amp; Benchmark Activities ({activeActivities.length})
            </span>
            {activeActivities.length > 0 && (
              <span className="text-[10px] text-neutral-500">
                Long-press card to edit or delete
              </span>
            )}
          </div>

          {activeActivities.length === 0 ? (
            <div
              data-testid="empty-activities-state"
              className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-3xl p-8 sm:p-12 text-center space-y-3 shadow-sm"
            >
              <Dumbbell className="w-8 h-8 text-neutral-400 mx-auto" />
              <div>
                <h3 className="text-sm font-black uppercase tracking-wider text-black dark:text-white">
                  No Activities Added Yet
                </h3>
                <p className="text-xs text-neutral-500 mt-1 max-w-md mx-auto">
                  Manually input your own testing drills, benchmarks, and scoring units to begin tracking squad results.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddActivityModal(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-black dark:bg-white text-white dark:text-black text-xs font-black uppercase tracking-wider rounded-xl hover:opacity-90 transition-opacity cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Create Activity
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              {activeActivities.map((act) => {
                const isEditing = editingActivityId === act.id;
                const latestSession = getLatestMeasuredSession(sessions, act, activeTeam);
                const latestAvg = latestSession ? calculateSessionAverage(latestSession, act) : null;
                const preview = buildActivityTop5Preview(sessions, act, players, activeTeam, 5);

                return (
                  <div
                    key={act.id}
                    data-testid={`activity-card-${act.id}`}
                    onTouchStart={() => handleCardTouchStart(act.id)}
                    onTouchEnd={handleCardTouchEnd}
                    onMouseDown={() => handleCardTouchStart(act.id)}
                    onMouseUp={handleCardTouchEnd}
                    className={`bg-white dark:bg-neutral-900 border rounded-3xl p-4 sm:p-5 shadow-sm transition-all relative overflow-hidden select-none flex flex-col ${
                      isEditing
                        ? 'border-black dark:border-white ring-2 ring-black dark:ring-white'
                        : 'border-neutral-200 dark:border-neutral-800'
                    }`}
                  >
                    {/* Card Header (Matches reference: Activity Name + + Results on top-right, unit · rule subtitle) */}
                    <div className="flex items-start justify-between gap-2 mb-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="text-lg font-black tracking-tight text-black dark:text-white leading-tight truncate">
                            {act.name}
                          </h3>
                          {!isEditing && (
                            <button
                              type="button"
                              onClick={() => setEditingActivityId(act.id)}
                              className="text-neutral-400 hover:text-black dark:hover:text-white p-1 cursor-pointer shrink-0"
                              aria-label={`Edit ${act.name}`}
                              title="Long press or tap to edit activity"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 mt-0.5">
                          <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
                            {getWinningRuleLabel(act.winningRule, act.unit)}
                          </span>
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
                            {act.category}
                          </span>
                        </div>
                      </div>

                      {isEditing ? (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleStartEditActivity(act)}
                            className="px-2.5 py-1 bg-black text-white dark:bg-white dark:text-black rounded-lg text-xs font-black uppercase tracking-wider cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingActivityId(null)}
                            className="px-2.5 py-1 bg-neutral-200 dark:bg-neutral-800 text-black dark:text-white rounded-lg text-xs font-black uppercase tracking-wider cursor-pointer"
                          >
                            Done
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setSessionToEdit(null);
                            setModalPrefillDate(undefined);
                            setModalPrefillActivityId(act.id);
                            setSessionModalOpen(true);
                          }}
                          className="px-2.5 py-1.5 text-xs font-black tracking-tight text-black dark:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl cursor-pointer transition-colors shrink-0 flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Results</span>
                        </button>
                      )}
                    </div>

                    {/* White Rounded Chart Preview Box (Clickable entry point to Activity Dashboard) */}
                    <button
                      type="button"
                      onClick={() => handleOpenActivityDashboard(act)}
                      aria-label={`Open ${act.name} dashboard`}
                      className="w-full text-left bg-white rounded-2xl p-2.5 sm:p-3 border border-neutral-200 cursor-pointer hover:border-black transition-colors mb-3 group block"
                      style={{ backgroundColor: '#ffffff' }}
                    >
                      {preview.sessions.length === 0 ? (
                        <div className="h-[118px] flex flex-col items-center justify-center text-center px-3">
                          <span className="text-xs font-bold text-neutral-500">
                            No results recorded yet
                          </span>
                          <span className="text-[10px] text-neutral-400 mt-0.5">
                            Tap + Results or log via Live Timer ({act.unit})
                          </span>
                        </div>
                      ) : (
                        (() => {
                          const svgW = 360;
                          const svgH = 148;
                          const leftPad = 48;
                          const rightPad = 24;
                          const topY = 20;
                          const midY = 66;
                          const bottomY = 112;
                          const plotW = svgW - leftPad - rightPad;
                          const span = Math.max(preview.yMax - preview.yMin, 0.001);

                          const xForSessionIndex = (sIdx: number) => {
                            if (preview.sessions.length === 1) {
                              return leftPad + 16;
                            }
                            return leftPad + 12 + (sIdx / (preview.sessions.length - 1)) * (plotW - 24);
                          };

                          const yForChartVal = (val: number) => {
                            const norm = (val - preview.yMin) / span;
                            return bottomY - norm * (bottomY - topY);
                          };

                          return (
                            <svg
                              viewBox={`0 0 ${svgW} ${svgH}`}
                              className="w-full h-[142px] block"
                              aria-label={`${act.name} top 5 preview chart`}
                            >
                              {/* 3 horizontal grid lines + Y-axis parameter values */}
                              {[
                                { y: topY, label: preview.yTicks[0] },
                                { y: midY, label: preview.yTicks[1] },
                                { y: bottomY, label: preview.yTicks[2] },
                              ].map((tick, idx) => (
                                <g key={idx}>
                                  <text
                                    x={leftPad - 8}
                                    y={tick.y + 3.5}
                                    textAnchor="end"
                                    fill="#6b7280"
                                    fontSize="10.5"
                                    fontFamily="sans-serif"
                                  >
                                    {tick.label}
                                  </text>
                                  <line
                                    x1={leftPad}
                                    y1={tick.y}
                                    x2={svgW - rightPad + 8}
                                    y2={tick.y}
                                    stroke="#e5e7eb"
                                    strokeWidth="1"
                                  />
                                </g>
                              ))}

                              {/* X-axis MM/DD date labels */}
                              {preview.sessions.map((s, sIdx) => (
                                <text
                                  key={s.id}
                                  x={xForSessionIndex(sIdx)}
                                  y={136}
                                  textAnchor="middle"
                                  fill="#6b7280"
                                  fontSize="10.5"
                                  fontFamily="sans-serif"
                                >
                                  {s.shortDate}
                                </text>
                              ))}

                              {/* Performer lines (if multi-session) + dots */}
                              {preview.performers.map((perf) => {
                                const pts = perf.points.map((pt) => ({
                                  x: xForSessionIndex(pt.sessionIndex),
                                  y: yForChartVal(pt.chartValue),
                                  key: pt.sessionId,
                                }));
                                return (
                                  <g key={perf.player.id}>
                                    {pts.length > 1 && (
                                      <polyline
                                        fill="none"
                                        stroke={perf.colorHex}
                                        strokeWidth="2"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        points={pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                                      />
                                    )}
                                    {pts.map((p) => (
                                      <circle
                                        key={p.key}
                                        cx={p.x}
                                        cy={p.y}
                                        r="4.5"
                                        fill={perf.colorHex}
                                      />
                                    ))}
                                  </g>
                                );
                              })}
                            </svg>
                          );
                        })()
                      )}
                    </button>

                    {/* Top 5 Performers Ranked List Directly on Card */}
                    {preview.performers.length > 0 && (
                      <div
                        data-testid={`activity-top5-${act.id}`}
                        className="divide-y divide-neutral-100 dark:divide-neutral-800/80 mb-3"
                      >
                        {preview.performers.map((entry) => (
                          <div
                            key={entry.player.id}
                            className="flex items-center justify-between gap-3 py-2 text-xs sm:text-[13px]"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: entry.colorHex }}
                              />
                              <span className="text-neutral-800 dark:text-neutral-200 font-medium truncate">
                                {entry.rank}. {entry.player.name}
                              </span>
                            </div>
                            <span className="font-mono font-black text-black dark:text-white tabular-nums shrink-0">
                              {entry.formattedWithUnit}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Card Footer */}
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800 mt-auto">
                      {isEditing ? (
                        <button
                          onClick={() => handleDeleteActivity(act)}
                          className="w-full py-2 px-3 bg-neutral-900 text-white dark:bg-white dark:text-black font-black uppercase text-xs rounded-xl flex items-center justify-center gap-2 cursor-pointer hover:opacity-90"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Delete Activity</span>
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleOpenActivityDashboard(act)}
                            className="text-xs font-black uppercase tracking-wider text-black dark:text-white hover:underline cursor-pointer"
                          >
                            All results &amp; sessions →
                          </button>
                          <span className="text-[11px] font-mono font-bold text-neutral-500">
                            {latestAvg
                              ? `AVG: ${latestAvg.formatted}`
                              : `${preview.sessions.length} ${preview.sessions.length === 1 ? 'session' : 'sessions'}`}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* DELETE DATA SECTION FOR ACTIVITIES */}
        {activeActivities.length > 0 && selectedDeleteActivity && (
          <section
            data-testid="delete-activity-data-section"
            className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-3xl p-4 sm:p-5 space-y-4 shadow-sm"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-neutral-200 dark:border-neutral-800 pb-3">
              <div>
                <h3 className="text-sm font-black uppercase tracking-wider text-black dark:text-white flex items-center gap-2">
                  <Trash2 className="w-4 h-4 text-neutral-500" />
                  Delete Activity Data
                </h3>
                <p className="text-xs text-neutral-500 mt-0.5">
                  Clear recorded scores for an activity across all dates, remove a single session's data, or delete an activity and all its history.
                </p>
              </div>
              <span className="text-[11px] font-mono font-bold text-neutral-500 shrink-0">
                {deleteDataPreviewStats.removedCount}{' '}
                {deleteDataPreviewStats.removedCount === 1 ? 'result' : 'results'} in scope
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="delete-data-activity-select"
                  className="block text-[10px] font-black uppercase tracking-wider text-neutral-500 mb-1"
                >
                  Activity
                </label>
                <select
                  id="delete-data-activity-select"
                  value={selectedDeleteActivity.id}
                  onChange={(e) => setDeleteDataActivityId(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-bold text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
                >
                  {activeActivities.map((act) => {
                    const stats = deleteActivityResultsData(sessions, act, activeActivities, { team: activeTeam });
                    return (
                      <option key={act.id} value={act.id}>
                        {act.name} ({stats.removedCount} results)
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label
                  htmlFor="delete-data-scope-select"
                  className="block text-[10px] font-black uppercase tracking-wider text-neutral-500 mb-1"
                >
                  Deletion Scope
                </label>
                <select
                  id="delete-data-scope-select"
                  value={deleteDataScope}
                  onChange={(e) => setDeleteDataScope(e.target.value as DeleteDataScope)}
                  className="w-full min-h-[42px] px-3 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-bold text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
                >
                  <option value="all_sessions">Clear All Recorded Results (Keep Drill)</option>
                  <option value="single_session" disabled={sessionsForDeleteActivity.length === 0}>
                    Clear Results for One Session / Date
                  </option>
                  <option value="delete_activity_and_data">Delete Activity &amp; All Data</option>
                </select>
              </div>

              <div>
                {deleteDataScope === 'single_session' ? (
                  <>
                    <label
                      htmlFor="delete-data-session-select"
                      className="block text-[10px] font-black uppercase tracking-wider text-neutral-500 mb-1"
                    >
                      Session / Date
                    </label>
                    <select
                      id="delete-data-session-select"
                      value={deleteDataSessionId}
                      onChange={(e) => setDeleteDataSessionId(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-bold text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
                    >
                      {sessionsForDeleteActivity.length === 0 ? (
                        <option value="">No sessions with data</option>
                      ) : (
                        sessionsForDeleteActivity.map((s) => {
                          const count = (s.results || []).filter((r) =>
                            doesResultMatchActivity(r.activityId, selectedDeleteActivity, activities)
                          ).length;
                          return (
                            <option key={s.id} value={s.id}>
                              {s.date} · {s.title} ({count})
                            </option>
                          );
                        })
                      )}
                    </select>
                  </>
                ) : (
                  <div className="h-full flex flex-col justify-end">
                    <div className="min-h-[42px] px-3 py-2 rounded-xl bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 flex items-center text-[11px] text-neutral-600 dark:text-neutral-400">
                      <Calendar className="w-3.5 h-3.5 mr-2 shrink-0 text-neutral-400" />
                      <span>
                        {deleteDataPreviewStats.affectedSessionCount}{' '}
                        {deleteDataPreviewStats.affectedSessionCount === 1 ? 'session' : 'sessions'} affected
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-neutral-100 dark:border-neutral-800">
              <p className="text-[11px] text-neutral-500">
                {deleteDataScope !== 'delete_activity_and_data' && deleteDataPreviewStats.removedCount === 0
                  ? `No recorded results found for ${selectedDeleteActivity.name} in this scope.`
                  : deleteDataScope === 'delete_activity_and_data'
                    ? `Permanently removes "${selectedDeleteActivity.name}" and ${deleteDataPreviewStats.removedCount} recorded result(s).`
                    : `Will permanently clear ${deleteDataPreviewStats.removedCount} recorded result(s) while keeping "${selectedDeleteActivity.name}".`}
              </p>

              <button
                type="button"
                disabled={
                  deleteDataScope !== 'delete_activity_and_data' &&
                  deleteDataPreviewStats.removedCount === 0
                }
                onClick={handleRequestDeleteDataConfirm}
                className="min-h-[42px] px-4 py-2 bg-black dark:bg-white text-white dark:text-black rounded-xl text-xs font-black uppercase tracking-wider hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-1.5 shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>
                  {deleteDataScope === 'delete_activity_and_data'
                    ? 'Delete Activity & Data'
                    : 'Delete Selected Data'}
                </span>
              </button>
            </div>
          </section>
        )}
      </div>
        </>
      )}

      {/* 2-Step Session Logging Modal (Requirement 2) */}
      <SessionLoggingModal
        isOpen={sessionModalOpen}
        onClose={() => {
          setSessionModalOpen(false);
          setModalPrefillDate(undefined);
          setModalPrefillActivityId(undefined);
        }}
        sessionToEdit={sessionToEdit}
        prefillDate={modalPrefillDate}
        prefillActivityId={modalPrefillActivityId}
        activities={activeActivities}
        players={players}
        activeTeam={activeTeam}
        onSaveSession={onSaveSession}
        onDeleteSession={
          onDeleteSession
            ? (sessionId) => {
                const target = sessions.find((x) => x.id === sessionId);
                handleDeleteSessionById(
                  sessionId,
                  target ? `${target.title} (${target.date})` : undefined
                );
              }
            : undefined
        }
      />

      {/* Edit Activity Modal (Requirement 5c: change name and measurement unit, preserving ID & results) */}
      <AnimatePresence>
        {showEditActivityModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowEditActivityModal(null)}
              className="absolute inset-0 bg-black/70 backdrop-blur-xs"
            />
            <motion.form
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              onSubmit={handleSaveActivityEdits}
              className="relative z-10 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4"
            >
              <h3 className="text-lg font-black uppercase tracking-tight text-black dark:text-white">
                Edit Activity
              </h3>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-1">
                  Activity Name
                </label>
                <input
                  type="text"
                  value={editActName}
                  onChange={(e) => setEditActName(e.target.value)}
                  required
                  className="w-full px-3 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-bold text-black dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-1">
                  Measurement Unit
                </label>
                <select
                  value={editActUnit}
                  onChange={(e) => setEditActUnit(e.target.value as ActivityUnit)}
                  className="w-full px-3 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-bold text-black dark:text-white"
                >
                  <option value="seconds">Seconds (s)</option>
                  <option value="minutes">Minutes (min)</option>
                  <option value="level-shuttle">Level–Shuttle (Beep Test)</option>
                  <option value="cm">Centimeters (cm)</option>
                  <option value="m">Meters (m)</option>
                  <option value="reps">Reps</option>
                  <option value="count">Count (Juggles)</option>
                  <option value="points">Points</option>
                  <option value="%">Percent (%)</option>
                  <option value="rating_10">Rating 1-10</option>
                </select>
                <span className="text-[10px] text-neutral-500 block mt-1">
                  Renaming an activity preserves all linked player attempts and history.
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEditActivityModal(null)}
                  className="px-4 py-2 text-xs font-bold uppercase text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-black dark:bg-white text-white dark:text-black font-bold uppercase text-xs rounded-xl hover:opacity-90 cursor-pointer shadow-sm"
                >
                  Save Changes
                </button>
              </div>
            </motion.form>
          </div>
        )}
      </AnimatePresence>

      {/* Add Custom Activity Modal */}
      <AnimatePresence>
        {showAddActivityModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowAddActivityModal(false)}
              className="absolute inset-0 bg-black/70 backdrop-blur-xs"
            />
            <motion.form
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              onSubmit={handleCreateActivity}
              className="relative z-10 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4"
            >
              <h3 className="text-lg font-black uppercase tracking-tight text-black dark:text-white">
                Create Custom Activity
              </h3>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-1">
                  Activity Name
                </label>
                <input
                  type="text"
                  value={newActName}
                  onChange={(e) => setNewActName(e.target.value)}
                  placeholder="e.g. 5-10-5 Pro Agility Shuttle"
                  required
                  className="w-full px-3 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-bold text-black dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-1">
                    Category
                  </label>
                  <select
                    value={newActCategory}
                    onChange={(e) => setNewActCategory(e.target.value as any)}
                    className="w-full px-3 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-bold text-black dark:text-white"
                  >
                    <option value="Speed & Agility">Speed & Agility</option>
                    <option value="Endurance">Endurance</option>
                    <option value="Strength">Strength</option>
                    <option value="Technical">Technical</option>
                    <option value="Subjective">Subjective</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-1">
                    Measurement Unit
                  </label>
                  <select
                    value={newActUnit}
                    onChange={(e) => {
                      const nextUnit = e.target.value as ActivityUnit;
                      setNewActUnit(nextUnit);
                      if (nextUnit === 'seconds' || nextUnit === 'minutes') {
                        setNewActWinningRule('lower_is_better');
                      } else {
                        setNewActWinningRule('higher_is_better');
                      }
                    }}
                    className="w-full px-3 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-bold text-black dark:text-white"
                  >
                    <option value="seconds">Seconds (s)</option>
                    <option value="minutes">Minutes (min)</option>
                    <option value="level-shuttle">Level–Shuttle (Beep Test)</option>
                    <option value="cm">Centimeters (cm)</option>
                    <option value="m">Meters (m)</option>
                    <option value="reps">Reps</option>
                    <option value="count">Count only</option>
                    <option value="points">Points</option>
                    <option value="%">Percent (%)</option>
                    <option value="rating_10">Rating 1-10</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-1">
                    Scoring Rule
                  </label>
                  <select
                    value={newActUnit === 'level-shuttle' ? 'higher_is_better' : newActWinningRule}
                    onChange={(e) => setNewActWinningRule(e.target.value as WinningRule)}
                    disabled={newActUnit === 'level-shuttle'}
                    className="w-full px-3 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-bold text-black dark:text-white disabled:opacity-60"
                  >
                    <option value="lower_is_better">Lower is Better (Time)</option>
                    <option value="higher_is_better">Higher is Better (Score)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-1">
                    Baseline Target
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={newActBenchmarkAll}
                    onChange={(e) => setNewActBenchmarkAll(parseFloat(e.target.value) || 0)}
                    className="w-full px-3 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-mono font-bold text-black dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-1">
                  Description & Protocol
                </label>
                <textarea
                  value={newActDescription}
                  onChange={(e) => setNewActDescription(e.target.value)}
                  placeholder="Testing procedure, setup cone distances..."
                  rows={2}
                  className="w-full px-3 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-medium text-black dark:text-white"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddActivityModal(false)}
                  className="px-4 py-2 text-xs font-bold uppercase text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-black dark:bg-white text-white dark:text-black font-bold uppercase text-xs rounded-xl hover:opacity-90 cursor-pointer shadow-sm"
                >
                  Create Activity
                </button>
              </div>
            </motion.form>
          </div>
        )}

        {/* Activity Deletion Confirmation Modal (Requirement 5) */}
        {activityToDelete && (
          <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-black dark:text-white shrink-0">
                  <Trash2 className="w-5 h-5 text-neutral-800 dark:text-neutral-200" />
                </div>
                <div>
                  <h3 className="text-sm font-black uppercase text-black dark:text-white">
                    Delete Activity
                  </h3>
                  <span className="text-[10px] text-neutral-500 uppercase tracking-wider font-bold">
                    Confirmation Required
                  </span>
                </div>
              </div>

              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                Are you sure you want to delete <strong className="text-black dark:text-white">"{activityToDelete.name}"</strong>? This will remove this testing activity from your drills list.
              </p>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                <button
                  type="button"
                  onClick={() => setActivityToDelete(null)}
                  className="px-4 py-2 text-xs font-bold uppercase text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteActivity}
                  className="px-5 py-2 bg-black dark:bg-white text-white dark:text-black font-black uppercase text-xs rounded-xl hover:opacity-90 cursor-pointer shadow-sm flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {/* Delete Activity Data Confirmation Modal (Main View) */}
        {pendingDeleteDataConfirm && (
          <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-black dark:text-white shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black uppercase text-black dark:text-white">
                    Confirm Data Deletion
                  </h3>
                  <span className="text-[10px] text-neutral-500 uppercase tracking-wider font-bold">
                    {pendingDeleteDataConfirm.activity.name}
                  </span>
                </div>
              </div>

              <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                {pendingDeleteDataConfirm.scope === 'delete_activity_and_data'
                  ? `Delete "${pendingDeleteDataConfirm.activity.name}" and permanently remove ${pendingDeleteDataConfirm.removedCount} recorded result(s) across ${pendingDeleteDataConfirm.affectedSessionCount} session(s)?`
                  : pendingDeleteDataConfirm.scope === 'single_session'
                    ? `Remove ${pendingDeleteDataConfirm.removedCount} recorded result(s) for "${pendingDeleteDataConfirm.activity.name}" in ${pendingDeleteDataConfirm.sessionLabel}?`
                    : `Remove all ${pendingDeleteDataConfirm.removedCount} recorded result(s) across ${pendingDeleteDataConfirm.affectedSessionCount} session(s) for "${pendingDeleteDataConfirm.activity.name}"? The drill setup will be kept.`}
              </p>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                <button
                  type="button"
                  onClick={() => setPendingDeleteDataConfirm(null)}
                  className="min-h-[40px] px-4 py-2 text-xs font-bold uppercase text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleExecuteDeleteData}
                  className="min-h-[40px] px-5 py-2 bg-black dark:bg-white text-white dark:text-black font-black uppercase text-xs rounded-xl hover:opacity-90 cursor-pointer flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Confirm Delete</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
