import React, { useState, useEffect, useRef } from 'react';
import {
  Activity,
  Player,
  Session,
  ActivityResult,
} from '../../types/coach';
import {
  calculateBenchmarkDelta,
  resolveBenchmark,
  isPersonalBest,
  formatScoreOutput,
  computeFloatingTimerDockState,
  doesResultMatchActivity,
} from '../../utils/coachMath';
import {
  filterTimerSquadByAttendance,
  resolveEffectiveSessionAttendance,
  resolvePlayerByShirtInput,
} from '../../utils/liveTimerHelpers';
import { useScreenWakeLock } from '../../utils/wakeLock';
import {
  BEEP_TEST_LEVELS,
  BEEP_TEST_REFERENCE_URL,
  getBeepTestStateAtElapsed,
  getElapsedMsForLevelStart,
  playBeepTone,
} from '../../utils/beepTest';
import {
  Play,
  Pause,
  RotateCcw,
  CheckCircle,
  Flag,
  Undo2,
  Settings,
  Flame,
  User,
  Users,
  ChevronRight,
  Volume2,
  VolumeX,
  ExternalLink,
  Timer as TimerIcon,
  ArrowUp,
  Lock,
  Hash,
  Delete,
  Eye,
  EyeOff,
  Plus,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { sharedProfileService } from '../../services/sharedProfileService';
import {
  TimerSessionSetupModal,
  TimerSetupModalTab,
} from './TimerSessionSetupModal';

interface LiveTimerTabProps {
  sessions: Session[];
  activities: Activity[];
  players: Player[];
  activeTeam: string;
  selectedSessionId?: string;
  selectedActivityId?: string;
  onSelectSessionId?: (sessionId: string) => void;
  onSelectActivityId?: (activityId: string) => void;
  onSaveSessionResults: (sessionId: string, newResults: ActivityResult[]) => void;
  onSaveSession?: (session: Session) => void;
  onEnsureActivity?: (activity: Activity) => void;
}

const BUILTIN_BEEP_TEST_ACTIVITY: Activity = {
  id: 'act_beep_test',
  name: '20m Beep Test',
  category: 'Endurance',
  unit: 'level-shuttle',
  winningRule: 'higher_is_better',
  description:
    '20-meter progressive multi-stage shuttle run (Léger protocol) scored as level-shuttle (e.g. 9-3, 10-1). Ranked by level first, then shuttle.',
  benchmarks: {},
};

const isActivityBeepTest = (act?: Activity | null): boolean =>
  Boolean(
    act &&
      (act.unit === 'level-shuttle' ||
        act.id === 'act_beep_test' ||
        act.name.toLowerCase().includes('beep'))
  );

interface CapturedSplit {
  id: string;
  timeMs: number;
  formatted: string;
  assignedPlayerId?: string;
}

interface AttemptRecord {
  id: string;
  timeSeconds: number;
  formatted: string;
  timestamp: string;
  isPB?: boolean;
  targetHit?: boolean;
  isSaved?: boolean;
}

export const LiveTimerTab: React.FC<LiveTimerTabProps> = ({
  sessions,
  activities,
  players,
  activeTeam,
  selectedSessionId,
  selectedActivityId,
  onSelectSessionId,
  onSelectActivityId,
  onSaveSessionResults,
  onSaveSession,
  onEnsureActivity,
}) => {
  const findMatchingSessionId = (actId: string, team: string): string => {
    const act =
      activities.find((a) => a.id === actId) ||
      (actId === 'act_beep_test' ? BUILTIN_BEEP_TEST_ACTIVITY : undefined);
    const actNameLower = (act?.name || '').toLowerCase();
    const isBeep =
      act?.unit === 'level-shuttle' ||
      actId === 'act_beep_test' ||
      actNameLower.includes('beep');

    const otherActivityNames = activities
      .filter((a) => a.id !== actId)
      .map((a) => a.name.toLowerCase())
      .filter(Boolean);

    const teamSessions = sessions.filter(
      (s) => !team || team === 'All Teams' || s.team === team
    );
    const pool = teamSessions.length > 0 ? teamSessions : sessions;
    const sortedPool = [...pool].sort((a, b) =>
      b.date !== a.date
        ? b.date.localeCompare(a.date)
        : (b.updatedAt || '').localeCompare(a.updatedAt || '')
    );

    // 1. Prefer session explicitly titled for this activity
    const titleMatch = sortedPool.find((s) => {
      const titleLower = (s.title || '').toLowerCase();
      if (actNameLower && titleLower.includes(actNameLower)) return true;
      if (isBeep && titleLower.includes('beep')) return true;
      return false;
    });
    if (titleMatch) return titleMatch.id;

    // 2. Otherwise match a generic session that contains this activity's results,
    // excluding sessions explicitly titled after a different drill/activity
    const resultMatch = sortedPool.find((s) => {
      const titleLower = (s.title || '').toLowerCase();
      const belongsToOtherActivity = otherActivityNames.some((otherName) =>
        titleLower.includes(otherName)
      );
      if (belongsToOtherActivity) return false;
      const targetAct = activities.find((a) => a.id === actId);
      return (s.results || []).some(
        (r) =>
          (targetAct
            ? doesResultMatchActivity(r.activityId, targetAct, activities)
            : r.activityId === actId) && !r.isInvalid
      );
    });

    return resultMatch?.id || '';
  };

  const initialActivityId = selectedActivityId || activities[0]?.id || '';
  const initialActivityObj = activities.find((a) => a.id === initialActivityId) || activities[0];
  const [timerMode, setTimerMode] = useState<'stopwatch' | 'beep_test'>(() =>
    isActivityBeepTest(initialActivityObj) || selectedActivityId === 'act_beep_test'
      ? 'beep_test'
      : 'stopwatch'
  );
  const [targetActivityId, setTargetActivityId] = useState<string>(initialActivityId);
  const [targetSessionId, setTargetSessionId] = useState<string>(() => {
    if (selectedSessionId && sessions.some((s) => s.id === selectedSessionId)) {
      return selectedSessionId;
    }
    return findMatchingSessionId(initialActivityId, activeTeam || 'All Teams');
  });
  const [teamFilter, setTeamFilter] = useState<string>(activeTeam || 'All Teams');
  // Track excluded players only (empty by default -> ALL active squad members included without any 25-player cap)
  const [excludedPlayerIds, setExcludedPlayerIds] = useState<Set<string>>(() => new Set());
  const [isTimingActive, setIsTimingActive] = useState<boolean>(false);
  const [showSetupDrawer, setShowSetupDrawer] = useState<boolean>(false);
  const [setupModalOpen, setSetupModalOpen] = useState<boolean>(false);
  const [setupModalInitialTab, setSetupModalInitialTab] =
    useState<TimerSetupModalTab>('new_session');
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  // Timer engine state
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const timerRef = useRef<any>(null);
  const startTimeRef = useRef<number>(0);
  const accumulatedMsRef = useRef<number>(0);

  // Timing Mode: 'individual' (one player), 'grid' (all squad cards), or 'keypad' (shirt # rapid entry)
  const [timingMode, setTimingMode] = useState<'individual' | 'grid' | 'keypad'>('individual');
  const [activeIndividualPlayerId, setActiveIndividualPlayerId] = useState<string>('');
  const [availableOnlyFilter, setAvailableOnlyFilter] = useState<boolean>(true);
  const [shirtKeypadInput, setShirtKeypadInput] = useState<string>('');
  const [recentKeypadLogs, setRecentKeypadLogs] = useState<
    Array<{ id: string; playerId: string; playerName: string; shirtNumber: number; formatted: string }>
  >([]);

  // Pitch-side Mass Split / Lap pack queue
  const [splits, setSplits] = useState<CapturedSplit[]>([]);
  // Multi-attempt log per player in this session
  const [playerAttempts, setPlayerAttempts] = useState<Record<string, AttemptRecord[]>>({});
  // Player latest assigned times/levels in current heat
  const [playerResults, setPlayerResults] = useState<Record<string, { timeSeconds: number; isPB?: boolean; targetHit?: boolean; isInvalid?: boolean }>>({});
  // False start / undo log
  const [historyStack, setHistoryStack] = useState<Array<{ type: string; data: any }>>([]);

  // 20m Beep Test dedicated timer controls & audio engine
  const [beepAudioEnabled, setBeepAudioEnabled] = useState<boolean>(true);
  const [beepStartLevel, setBeepStartLevel] = useState<number>(1);
  const [beepPrepEnabled, setBeepPrepEnabled] = useState<boolean>(false);
  const [beepCountdown, setBeepCountdown] = useState<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const prevBeepMarkerRef = useRef<{ level: number; shuttle: number; isComplete: boolean } | null>(null);
  const countdownIntervalRef = useRef<any>(null);

  // Pocket-Proof Control Lock & Screen Wake Lock
  const [isControlsLocked, setIsControlsLocked] = useState<boolean>(false);
  const [unlockProgress, setUnlockProgress] = useState<number>(0);
  const [unlockHintVisible, setUnlockHintVisible] = useState<boolean>(false);
  const unlockHoldFrameRef = useRef<number | null>(null);
  const unlockStartAtRef = useRef<number | null>(null);
  const unlockHintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { isWakeLocked } = useScreenWakeLock(isRunning || beepCountdown !== null);

  // Floating docked timer state when coach scrolls down past the main timer card
  const timerCardRef = useRef<HTMLDivElement | null>(null);
  const skipGridPreloadForSessionRef = useRef<string | null>(null);
  const [floatingDock, setFloatingDock] = useState<{ isDocked: boolean; topPx: number }>({
    isDocked: false,
    topPx: 88,
  });

  const registeredBeepActivity = activities.find((a) => isActivityBeepTest(a));

  const startUnlockHold = () => {
    if (!isControlsLocked) return;
    if (unlockHoldFrameRef.current) cancelAnimationFrame(unlockHoldFrameRef.current);
    const startAt = performance.now();
    unlockStartAtRef.current = startAt;
    const holdDurationMs = 650;

    const tick = (now: number) => {
      const pct = Math.min(100, Math.round(((now - startAt) / holdDurationMs) * 100));
      setUnlockProgress(pct);
      if (pct >= 100) {
        unlockHoldFrameRef.current = null;
        unlockStartAtRef.current = null;
        setIsControlsLocked(false);
        setUnlockProgress(0);
        setUnlockHintVisible(false);
        return;
      }
      unlockHoldFrameRef.current = requestAnimationFrame(tick);
    };

    unlockHoldFrameRef.current = requestAnimationFrame(tick);
  };

  const cancelUnlockHold = () => {
    if (unlockHoldFrameRef.current) {
      cancelAnimationFrame(unlockHoldFrameRef.current);
      unlockHoldFrameRef.current = null;
    }
    if (
      isControlsLocked &&
      unlockStartAtRef.current !== null &&
      performance.now() - unlockStartAtRef.current < 650
    ) {
      setUnlockHintVisible(true);
      if (unlockHintTimerRef.current) clearTimeout(unlockHintTimerRef.current);
      unlockHintTimerRef.current = setTimeout(() => setUnlockHintVisible(false), 1800);
    }
    unlockStartAtRef.current = null;
    setUnlockProgress(0);
  };

  useEffect(() => {
    return () => {
      if (unlockHoldFrameRef.current) cancelAnimationFrame(unlockHoldFrameRef.current);
      if (unlockHintTimerRef.current) clearTimeout(unlockHintTimerRef.current);
    };
  }, []);

  const handleSelectTimerSection = (nextMode: 'stopwatch' | 'beep_test') => {
    if (isControlsLocked) return;
    setTimerMode(nextMode);
    if (nextMode === 'beep_test') {
      const beepId = registeredBeepActivity?.id || BUILTIN_BEEP_TEST_ACTIVITY.id;
      setTargetActivityId(beepId);
      onSelectActivityId?.(beepId);
      const matchedSess = findMatchingSessionId(beepId, teamFilter);
      setTargetSessionId(matchedSess);
      onSelectSessionId?.(matchedSess);
    } else {
      const firstStopwatchAct =
        activities.find((a) => !isActivityBeepTest(a)) || activities[0];
      const nextId = firstStopwatchAct?.id || '';
      setTargetActivityId(nextId);
      onSelectActivityId?.(nextId);
      const matchedSess = findMatchingSessionId(nextId, teamFilter);
      setTargetSessionId(matchedSess);
      onSelectSessionId?.(matchedSess);
    }
  };

  const handleSelectActivity = (nextActId: string) => {
    if (isControlsLocked) return;
    const chosen =
      activities.find((a) => a.id === nextActId) ||
      (nextActId === 'act_beep_test' ? BUILTIN_BEEP_TEST_ACTIVITY : undefined);
    setTimerMode(isActivityBeepTest(chosen) ? 'beep_test' : 'stopwatch');
    setTargetActivityId(nextActId);
    onSelectActivityId?.(nextActId);
    const matchedSessionId = findMatchingSessionId(nextActId, teamFilter);
    setTargetSessionId(matchedSessionId);
    onSelectSessionId?.(matchedSessionId);
  };

  const openSetupModal = (tab: TimerSetupModalTab) => {
    if (isControlsLocked) return;
    setSetupModalInitialTab(tab);
    setSetupModalOpen(true);
  };

  const handleModalCreateSession = (
    newSession: Session,
    selectedPlayerIds: Set<string>,
    chosenActivityId: string
  ) => {
    onSaveSession?.(newSession);

    if (chosenActivityId) {
      const chosenAct =
        activities.find((a) => a.id === chosenActivityId) ||
        (chosenActivityId === 'act_beep_test'
          ? BUILTIN_BEEP_TEST_ACTIVITY
          : undefined);
      setTimerMode(isActivityBeepTest(chosenAct) ? 'beep_test' : 'stopwatch');
      setTargetActivityId(chosenActivityId);
      onSelectActivityId?.(chosenActivityId);
    }

    if (
      newSession.team &&
      newSession.team !== 'All Teams' &&
      teamFilter !== 'All Teams' &&
      teamFilter !== newSession.team
    ) {
      setTeamFilter(newSession.team);
    }

    const nextExcluded = new Set<string>();
    players
      .filter(
        (p) =>
          !p.isArchived &&
          (newSession.team === 'All Teams' || p.team === newSession.team)
      )
      .forEach((p) => {
        if (!selectedPlayerIds.has(p.id)) {
          nextExcluded.add(p.id);
        }
      });
    setExcludedPlayerIds(nextExcluded);

    setTargetSessionId(newSession.id);
    onSelectSessionId?.(newSession.id);
    setSaveFeedback(`Created "${newSession.title}" — synced with Sessions tab`);
    setTimeout(() => setSaveFeedback(null), 4000);
  };

  const handleModalSelectExistingSession = (
    session: Session,
    selectedPlayerIds: Set<string>
  ) => {
    if (
      session.team &&
      session.team !== 'All Teams' &&
      teamFilter !== 'All Teams' &&
      teamFilter !== session.team
    ) {
      setTeamFilter(session.team);
    }
    if (selectedPlayerIds.size > 0) {
      const nextExcluded = new Set<string>();
      players
        .filter(
          (p) =>
            !p.isArchived &&
            (session.team === 'All Teams' || p.team === session.team)
        )
        .forEach((p) => {
          if (!selectedPlayerIds.has(p.id)) {
            nextExcluded.add(p.id);
          }
        });
      setExcludedPlayerIds(nextExcluded);
    }
    setTargetSessionId(session.id);
    onSelectSessionId?.(session.id);
    setSaveFeedback(`Opened "${session.title}" in timer`);
    setTimeout(() => setSaveFeedback(null), 3500);
  };

  const handleModalCreateActivity = (
    newActivity: Activity,
    keepModalOnNewSession: boolean
  ) => {
    onEnsureActivity?.(newActivity);
    setTimerMode(isActivityBeepTest(newActivity) ? 'beep_test' : 'stopwatch');
    setTargetActivityId(newActivity.id);
    onSelectActivityId?.(newActivity.id);

    if (!keepModalOnNewSession) {
      setSaveFeedback(`Created activity "${newActivity.name}" — synced with Sessions tab`);
      setTimeout(() => setSaveFeedback(null), 4000);
    }
  };

  // Sync props when user navigates from a session or switches active team
  useEffect(() => {
    if (selectedSessionId !== undefined && sessions.some((s) => s.id === selectedSessionId)) {
      setTargetSessionId(selectedSessionId);
    }
  }, [selectedSessionId, sessions]);

  useEffect(() => {
    if (selectedActivityId) {
      if (selectedActivityId === 'act_beep_test' || isActivityBeepTest(activities.find((a) => a.id === selectedActivityId))) {
        setTimerMode('beep_test');
        setTargetActivityId(selectedActivityId);
        return;
      }
      if (activities.some((a) => a.id === selectedActivityId)) {
        setTimerMode('stopwatch');
        setTargetActivityId(selectedActivityId);
        return;
      }
    }
    if (!targetActivityId && activities[0]?.id) {
      setTargetActivityId(activities[0].id);
    }
  }, [selectedActivityId, activities]);

  useEffect(() => {
    if (activeTeam) setTeamFilter(activeTeam);
  }, [activeTeam]);

  // Dynamic teams list
  const availableTeamOptions = Array.from(
    new Set([
      ...(activeTeam && activeTeam !== 'All Teams' ? [activeTeam] : []),
      ...players.map((p) => p.team),
      ...sessions.map((s) => s.team),
    ].filter(Boolean))
  );

  // Filter active squad & apply session attendance / injury filter
  const activeSquad = players.filter(
    (p) => !p.isArchived && (teamFilter === 'All Teams' || p.team === teamFilter)
  );

  // Selected Activity & Session references
  const currentActivity =
    timerMode === 'beep_test'
      ? registeredBeepActivity || BUILTIN_BEEP_TEST_ACTIVITY
      : activities.find((a) => a.id === targetActivityId) || activities[0];
  const currentSession = targetSessionId
    ? sessions.find((s) => s.id === targetSessionId) || null
    : null;
  const currentUnit = currentActivity?.unit || 'seconds';

  const todayLocalYmd = new Date().toISOString().split('T')[0];
  const effectiveAttendance = resolveEffectiveSessionAttendance(
    currentSession,
    sessions,
    teamFilter,
    todayLocalYmd
  );
  const attendanceFilterResult = filterTimerSquadByAttendance(
    activeSquad,
    effectiveAttendance.attendance,
    availableOnlyFilter
  );
  const timingSquad = attendanceFilterResult.visible;

  // Keep activeIndividualPlayerId synced when filtered squad updates
  useEffect(() => {
    if ((!activeIndividualPlayerId || !timingSquad.some((p) => p.id === activeIndividualPlayerId)) && timingSquad.length > 0) {
      setActiveIndividualPlayerId(timingSquad[0].id);
    }
  }, [teamFilter, timingSquad.length, availableOnlyFilter, currentSession?.id]);

  const isBeepTestMode = timerMode === 'beep_test' || isActivityBeepTest(currentActivity);

  const beepState = getBeepTestStateAtElapsed(elapsedMs);

  const ensureAudioContext = (): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new Ctx();
      }
      if (audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  };

  // Stop running timer when switching activities/modes so stopwatch and beep test never bleed into each other
  useEffect(() => {
    setIsRunning(false);
    setIsTimingActive(false);
    setBeepCountdown(null);
    if (timerRef.current) clearInterval(timerRef.current);
    if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
    const initialMs = isBeepTestMode ? getElapsedMsForLevelStart(beepStartLevel) : 0;
    accumulatedMsRef.current = initialMs;
    setElapsedMs(initialMs);
    setSplits([]);
    setHistoryStack([]);
    prevBeepMarkerRef.current = null;
  }, [currentActivity?.id, timerMode]);

  // Pre-load existing attempts from currentSession so coach sees each player's latest recorded score immediately!
  useEffect(() => {
    if (!currentSession || !currentActivity) {
      setPlayerAttempts({});
      setPlayerResults({});
      return;
    }
    const existing = (currentSession.results || []).filter(
      (r) => doesResultMatchActivity(r.activityId, currentActivity, activities) && !r.isInvalid
    );

    const attemptsMap: Record<string, AttemptRecord[]> = {};
    const latestMap: Record<string, { timeSeconds: number; isPB?: boolean; targetHit?: boolean; isInvalid?: boolean }> = {};

    for (const r of existing) {
      const list = attemptsMap[r.playerId] || [];
      list.push({
        id: r.id,
        timeSeconds: r.result,
        formatted: formatScoreOutput(r.result, currentActivity.unit),
        timestamp: r.timestamp,
        isPB: r.isPB,
        targetHit: r.targetHit,
        isSaved: true,
      });
      attemptsMap[r.playerId] = list;

      latestMap[r.playerId] = {
        timeSeconds: r.result,
        isPB: r.isPB,
        targetHit: r.targetHit,
        isInvalid: false,
      };
    }

    setPlayerAttempts(attemptsMap);
    if (skipGridPreloadForSessionRef.current === currentSession.id) {
      skipGridPreloadForSessionRef.current = null;
      setPlayerResults({});
    } else {
      setPlayerResults(latestMap);
    }
  }, [currentSession?.id, currentActivity?.id]);

  // High-precision stopwatch & beep test ticker
  useEffect(() => {
    if (isRunning) {
      startTimeRef.current = performance.now();
      timerRef.current = setInterval(() => {
        const now = performance.now();
        const delta = now - startTimeRef.current;
        const totalMs = accumulatedMsRef.current + delta;
        setElapsedMs(totalMs);

        if (isBeepTestMode) {
          const nextBeep = getBeepTestStateAtElapsed(totalMs);
          const prev = prevBeepMarkerRef.current;
          if (nextBeep.isComplete) {
            if (!prev?.isComplete && beepAudioEnabled) {
              playBeepTone('complete', audioCtxRef.current);
            }
            prevBeepMarkerRef.current = {
              level: nextBeep.level,
              shuttle: nextBeep.shuttle,
              isComplete: true,
            };
            accumulatedMsRef.current = totalMs;
            setIsRunning(false);
          } else if (prev) {
            if (nextBeep.level > prev.level) {
              if (beepAudioEnabled) playBeepTone('level_up', audioCtxRef.current);
              prevBeepMarkerRef.current = {
                level: nextBeep.level,
                shuttle: nextBeep.shuttle,
                isComplete: false,
              };
            } else if (nextBeep.shuttle !== prev.shuttle) {
              if (beepAudioEnabled) playBeepTone('shuttle', audioCtxRef.current);
              prevBeepMarkerRef.current = {
                level: nextBeep.level,
                shuttle: nextBeep.shuttle,
                isComplete: false,
              };
            }
          }
        }
      }, 33); // ~30 fps ticker
    } else {
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isRunning, isBeepTestMode, beepAudioEnabled]);

  useEffect(() => {
    return () => {
      if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
    };
  }, []);

  // Track whether the main timer card has scrolled behind the header so we dock a compact live bar
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const updateDockState = () => {
      const cardEl = timerCardRef.current;
      if (!cardEl) return;
      const cardRect = cardEl.getBoundingClientRect();
      if (cardRect.height === 0) return;
      const shellEl = cardEl.closest('[class*="min-h-"]');
      const headerEl =
        shellEl?.querySelector('header') || document.querySelector('header');
      const headerBottom = headerEl ? headerEl.getBoundingClientRect().bottom : 0;
      const frameEl = cardEl.closest('[class*="translateZ"]');
      const frameTop = frameEl ? frameEl.getBoundingClientRect().top : 0;

      const next = computeFloatingTimerDockState({
        cardBottom: cardRect.bottom,
        headerBottom,
        frameTop,
      });

      setFloatingDock((prev) =>
        prev.isDocked === next.isDocked && prev.topPx === next.topPx ? prev : next
      );
    };

    updateDockState();
    window.addEventListener('scroll', updateDockState, { passive: true, capture: true });
    window.addEventListener('resize', updateDockState, { passive: true });

    const rafId = window.requestAnimationFrame(updateDockState);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', updateDockState, { capture: true });
      window.removeEventListener('resize', updateDockState);
    };
  }, [isBeepTestMode, showSetupDrawer, timingMode, isRunning, isTimingActive]);

  // Format Milliseconds to MM:SS.SS
  const formatTime = (ms: number): string => {
    const totalSeconds = ms / 1000;
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = Math.floor(totalSeconds % 60);
    const hundredths = Math.floor((ms % 1000) / 10);

    const mStr = minutes < 10 ? `0${minutes}` : `${minutes}`;
    const sStr = seconds < 10 ? `0${seconds}` : `${seconds}`;
    const hStr = hundredths < 10 ? `0${hundredths}` : `${hundredths}`;

    return `${mStr}:${sStr}.${hStr}`;
  };

  // Timer Controls
  const beginBeepTestClock = () => {
    const startMs = getElapsedMsForLevelStart(beepStartLevel);
    if (elapsedMs < startMs) {
      accumulatedMsRef.current = startMs;
      setElapsedMs(startMs);
    } else {
      accumulatedMsRef.current = elapsedMs;
    }
    const initState = getBeepTestStateAtElapsed(accumulatedMsRef.current);
    prevBeepMarkerRef.current = {
      level: initState.level,
      shuttle: initState.shuttle,
      isComplete: initState.isComplete,
    };
    if (beepAudioEnabled) {
      playBeepTone('shuttle', audioCtxRef.current);
    }
    setIsTimingActive(true);
    setIsRunning(true);
  };

  const handleStart = () => {
    if (isBeepTestMode) {
      ensureAudioContext();
      if (beepPrepEnabled && beepCountdown === null) {
        setBeepCountdown(3);
        if (beepAudioEnabled) playBeepTone('countdown', audioCtxRef.current);
        let remaining = 3;
        if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
        countdownIntervalRef.current = setInterval(() => {
          remaining -= 1;
          if (remaining > 0) {
            setBeepCountdown(remaining);
            if (beepAudioEnabled) playBeepTone('countdown', audioCtxRef.current);
          } else {
            clearInterval(countdownIntervalRef.current);
            countdownIntervalRef.current = null;
            setBeepCountdown(null);
            beginBeepTestClock();
          }
        }, 1000);
        return;
      }
      beginBeepTestClock();
      return;
    }

    setIsTimingActive(true);
    setIsRunning(true);
  };

  const handlePauseResume = () => {
    if (isControlsLocked) return;
    if (beepCountdown !== null) {
      if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
      setBeepCountdown(null);
      return;
    }
    if (isRunning) {
      const now = performance.now();
      const total = accumulatedMsRef.current + (now - startTimeRef.current);
      accumulatedMsRef.current = total;
      setElapsedMs(total);
      setIsRunning(false);
    } else {
      if (isBeepTestMode) {
        ensureAudioContext();
        const curState = getBeepTestStateAtElapsed(accumulatedMsRef.current);
        prevBeepMarkerRef.current = {
          level: curState.level,
          shuttle: curState.shuttle,
          isComplete: curState.isComplete,
        };
      }
      setIsTimingActive(true);
      setIsRunning(true);
    }
  };

  // Restart: resets clock to zero (or selected Beep Test start level), preserves recorded attempts & grid
  const handleRestart = () => {
    if (isControlsLocked) return;
    setIsRunning(false);
    setIsTimingActive(false);
    setBeepCountdown(null);
    if (timerRef.current) clearInterval(timerRef.current);
    if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
    const resetMs = isBeepTestMode ? getElapsedMsForLevelStart(beepStartLevel) : 0;
    accumulatedMsRef.current = resetMs;
    setElapsedMs(resetMs);
    prevBeepMarkerRef.current = null;
  };

  const handleSelectBeepStartLevel = (lvl: number) => {
    if (isControlsLocked) return;
    const clamped = Math.max(1, Math.min(21, lvl));
    setBeepStartLevel(clamped);
    if (!isRunning && !isTimingActive) {
      const startMs = getElapsedMsForLevelStart(clamped);
      accumulatedMsRef.current = startMs;
      setElapsedMs(startMs);
    }
  };

  // Record an attempt for a specific player (supports stopwatch seconds OR 20m Beep Test Level-Shuttle)
  const recordAttemptForPlayer = (playerId: string, timeSec?: number) => {
    const currentMs = isRunning
      ? accumulatedMsRef.current + (performance.now() - startTimeRef.current)
      : elapsedMs;

    let recordedValue: number;
    if (timeSec !== undefined) {
      recordedValue = timeSec;
    } else if (isBeepTestMode) {
      if (!isRunning && !isTimingActive && currentMs <= 0) return;
      const liveBeep = getBeepTestStateAtElapsed(currentMs);
      recordedValue = liveBeep.encodedScore;
    } else {
      recordedValue = Number((currentMs / 1000).toFixed(2));
      if (recordedValue <= 0 && currentMs <= 0) return;
    }

    const player = players.find((p) => p.id === playerId);
    const winningRule = currentActivity?.winningRule || 'lower_is_better';

    // Evaluate PB against historical + session attempts
    const historicalResults = currentSession && currentActivity
      ? (currentSession.results || [])
          .filter(
            (r) =>
              doesResultMatchActivity(r.activityId, currentActivity, activities) &&
              r.playerId === playerId &&
              !r.isInvalid
          )
          .map((r) => r.result)
      : [];

    const prevAttempts = (playerAttempts[playerId] || []).map((a) => a.timeSeconds);
    const allPrev = [...historicalResults, ...prevAttempts];

    const isPB = isPersonalBest(recordedValue, allPrev, winningRule);
    const benchmarkVal =
      player && currentActivity
        ? resolveBenchmark(currentActivity, player.team, player.position)
        : undefined;

    const deltaInfo = calculateBenchmarkDelta(recordedValue, benchmarkVal, winningRule);

    const newAttempt: AttemptRecord = {
      id: `att_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      timeSeconds: recordedValue,
      formatted: formatScoreOutput(recordedValue, currentUnit),
      timestamp: new Date().toISOString(),
      isPB,
      targetHit: deltaInfo?.isHit || false,
      isSaved: false,
    };

    // Update attempts array for player
    setPlayerAttempts((prev) => ({
      ...prev,
      [playerId]: [...(prev[playerId] || []), newAttempt],
    }));

    // Update latest result for card display
    const resEntry = {
      timeSeconds: recordedValue,
      isPB,
      targetHit: deltaInfo?.isHit || false,
      isInvalid: false,
    };

    setPlayerResults((prev) => ({
      ...prev,
      [playerId]: resEntry,
    }));

    return { resEntry, attemptId: newAttempt.id };
  };

  // Finish: commits ONLY unsaved attempts to session (creates a quick session automatically if none exists)
  const handleFinishHeat = () => {
    if (isControlsLocked) return;
    setIsRunning(false);
    if (timerRef.current) clearInterval(timerRef.current);

    const nowIso = new Date().toISOString();
    const activeActId = currentActivity?.id || 'act_general_stopwatch';
    const activeActUnit = currentActivity?.unit || 'seconds';

    const newResults: ActivityResult[] = [];
    let targetSessId = currentSession?.id;

    // Collect only unsaved attempts
    const unsavedEntries: Array<{ playerId: string; att: AttemptRecord }> = [];
    for (const [playerId, attempts] of Object.entries(playerAttempts)) {
      attempts.forEach((att) => {
        if (!att.isSaved) {
          unsavedEntries.push({ playerId, att });
        }
      });
    }

    if (unsavedEntries.length > 0) {
      // Ensure 20m Beep Test activity is registered in Activities when saving beep test results
      if (isBeepTestMode && !registeredBeepActivity && onEnsureActivity) {
        onEnsureActivity(BUILTIN_BEEP_TEST_ACTIVITY);
      }

      // If no session exists yet (e.g. fresh coach profile), auto-create a Quick Timing Session
      if (!targetSessId && onSaveSession) {
        const quickId = `sess_live_${Date.now()}`;
        const today = new Date().toISOString().split('T')[0];
        const timeStr = new Date().toTimeString().slice(0, 5);
        const attendance: Record<string, 'Available'> = {};
        activeSquad.forEach((p) => {
          attendance[p.id] = 'Available';
        });

        const quickResults: ActivityResult[] = unsavedEntries.map(({ playerId, att }, idx) => ({
          id: `res_live_${Date.now()}_${playerId}_${idx}`,
          sessionId: quickId,
          activityId: activeActId,
          playerId,
          result: att.timeSeconds,
          unit: activeActUnit,
          timestamp: att.timestamp || nowIso,
          isPB: att.isPB,
          targetHit: att.targetHit,
          recordedByCoach: sharedProfileService.getState().activeStaff.name,
        }));

        const resolvedTeam =
          teamFilter && teamFilter !== 'All Teams'
            ? teamFilter
            : activeTeam && activeTeam !== 'All Teams'
            ? activeTeam
            : activeSquad[0]?.team || 'All Teams';

        const quickSession: Session = {
          id: quickId,
          title: `${currentActivity?.name || 'Live Timing'} Session`,
          type: 'training',
          date: today,
          time: timeStr,
          location: 'Training Pitch',
          team: resolvedTeam,
          notes: 'Auto-created from Live Pitch-side Timer',
          attendance,
          results: quickResults,
          baseVersion: 1,
          updatedAt: nowIso,
          coachName: sharedProfileService.getState().activeStaff.name,
          coachRole: sharedProfileService.getState().activeStaff.role,
        };

        skipGridPreloadForSessionRef.current = quickId;
        onSaveSession(quickSession);
        setTargetSessionId(quickId);
        onSelectSessionId?.(quickId);
        setSaveFeedback(`Created "${quickSession.title}" & saved ${quickResults.length} result(s)`);
        setTimeout(() => setSaveFeedback(null), 3500);
      } else if (targetSessId) {
        const existingIds = new Set((currentSession?.results || []).map((r) => r.id));
        unsavedEntries.forEach(({ playerId, att }, idx) => {
          const resultId = `res_live_${Date.now()}_${playerId}_${idx}`;
          if (!existingIds.has(resultId)) {
            newResults.push({
              id: resultId,
              sessionId: targetSessId!,
              activityId: activeActId,
              playerId,
              result: att.timeSeconds,
              unit: activeActUnit,
              timestamp: att.timestamp || nowIso,
              isPB: att.isPB,
              targetHit: att.targetHit,
              recordedByCoach: sharedProfileService.getState().activeStaff.name,
            });
          }
        });

        if (newResults.length > 0) {
          onSaveSessionResults(targetSessId, newResults);
          setSaveFeedback(`Saved ${newResults.length} new result(s) to ${currentSession?.title || 'session'}`);
          setTimeout(() => setSaveFeedback(null), 3500);
        }
      }

      // Mark attempts as saved so subsequent heats don't duplicate them
      setPlayerAttempts((prev) => {
        const next: Record<string, AttemptRecord[]> = {};
        for (const [pid, list] of Object.entries(prev)) {
          next[pid] = list.map((a) => ({ ...a, isSaved: true }));
        }
        return next;
      });
    }

    // Reset clock and live grid for the next heat/test (saved results remain persisted in session)
    setIsTimingActive(false);
    setBeepCountdown(null);
    if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
    const resetMs = isBeepTestMode ? getElapsedMsForLevelStart(beepStartLevel) : 0;
    accumulatedMsRef.current = resetMs;
    setElapsedMs(resetMs);
    prevBeepMarkerRef.current = null;
    setPlayerResults({});
    setSplits([]);
    setRecentKeypadLogs([]);
    setHistoryStack([]);
    setShirtKeypadInput('');
  };

  // Mass Finish: Rapid Tap Split / Lap
  const handleCaptureSplit = () => {
    if (!isRunning && elapsedMs === 0) return;

    const currentMs = isRunning
      ? accumulatedMsRef.current + (performance.now() - startTimeRef.current)
      : elapsedMs;
    const splitObj: CapturedSplit = {
      id: `split_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
      timeMs: currentMs,
      formatted: formatTime(currentMs),
    };

    setSplits((prev) => [splitObj, ...prev]);
    setHistoryStack((prev) => [...prev, { type: 'ADD_SPLIT', data: splitObj }]);
  };

  // Assign a captured split to a player card
  const handleAssignSplitToPlayer = (playerId: string, split: CapturedSplit) => {
    const timeSeconds = Number((split.timeMs / 1000).toFixed(2));
    const prevEntry = playerResults[playerId];
    const recorded = recordAttemptForPlayer(playerId, timeSeconds);

    // Mark split as assigned
    setSplits((prev) =>
      prev.map((s) => (s.id === split.id ? { ...s, assignedPlayerId: playerId } : s))
    );

    setHistoryStack((prev) => [
      ...prev,
      {
        type: 'ASSIGN_PLAYER',
        data: { playerId, splitId: split.id, prevEntry, attemptId: recorded?.attemptId },
      },
    ]);
  };

  // Direct Player Grid Tap to Log Split or Beep Test Level-Shuttle
  const handlePlayerGridTap = (playerId: string) => {
    if (!isRunning && !isTimingActive && elapsedMs === 0) return;
    if (isBeepTestMode && !isRunning && !isTimingActive && elapsedMs === getElapsedMsForLevelStart(beepStartLevel)) {
      return;
    }
    const prevEntry = playerResults[playerId];
    const recorded = recordAttemptForPlayer(playerId);
    if (!recorded) return;

    setHistoryStack((prev) => [
      ...prev,
      { type: 'GRID_RECORD', data: { playerId, prevEntry, attemptId: recorded.attemptId } },
    ]);
  };

  // Undo / Invalidate False Start
  const handleUndoOrInvalidate = () => {
    if (historyStack.length === 0) return;
    const lastAction = historyStack[historyStack.length - 1];
    setHistoryStack((prev) => prev.slice(0, prev.length - 1));

    if (lastAction.type === 'ADD_SPLIT') {
      setSplits((prev) => prev.filter((s) => s.id !== lastAction.data.id));
    } else if (lastAction.type === 'GRID_RECORD' || lastAction.type === 'ASSIGN_PLAYER') {
      const { playerId, prevEntry, splitId, attemptId } = lastAction.data;
      setPlayerResults((prev) => {
        const next = { ...prev };
        if (prevEntry) {
          next[playerId] = prevEntry;
        } else {
          delete next[playerId];
        }
        return next;
      });
      setPlayerAttempts((prev) => {
        const currentList = prev[playerId] || [];
        if (currentList.length === 0) return prev;
        const filtered = attemptId
          ? currentList.filter((a) => a.id !== attemptId)
          : currentList.slice(0, -1);
        return { ...prev, [playerId]: filtered };
      });
      if (splitId) {
        setSplits((prev) =>
          prev.map((s) => (s.id === splitId ? { ...s, assignedPlayerId: undefined } : s))
        );
      }
    }
  };

  // Toggle player selection in setup
  const togglePlayerSelect = (id: string) => {
    const next = new Set(excludedPlayerIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setExcludedPlayerIds(next);
  };

  // Select all / deselect all (NO 25-player cap — shows EVERY member of the squad!)
  const selectAllSquad = () => {
    setExcludedPlayerIds(new Set());
  };

  const clearSquadSelection = () => {
    setExcludedPlayerIds(new Set(activeSquad.map((p) => p.id)));
  };

  // All included timing squad members rendered in Squad Grid
  const gridPlayers = timingSquad.filter((p) => !excludedPlayerIds.has(p.id));

  // Shirt-Number Keypad Lookup & Recording
  const keypadLookup = resolvePlayerByShirtInput(shirtKeypadInput, timingSquad);
  const allSquadKeypadLookup = resolvePlayerByShirtInput(shirtKeypadInput, activeSquad);

  const isClockReadyToRecord = isBeepTestMode
    ? isRunning || isTimingActive || elapsedMs > getElapsedMsForLevelStart(beepStartLevel)
    : isRunning || elapsedMs > 0;

  const unassignedSplits = splits.filter((s) => !s.assignedPlayerId);

  const handleKeypadRecordPlayer = (player: Player) => {
    if (!isClockReadyToRecord && (isBeepTestMode || unassignedSplits.length === 0)) return;
    let formattedRecorded = '';
    if (!isBeepTestMode && unassignedSplits.length > 0) {
      const targetSplit = unassignedSplits[0];
      handleAssignSplitToPlayer(player.id, targetSplit);
      formattedRecorded = formatScoreOutput(
        Number((targetSplit.timeMs / 1000).toFixed(2)),
        currentUnit
      );
    } else {
      const prevEntry = playerResults[player.id];
      const recorded = recordAttemptForPlayer(player.id);
      if (!recorded) return;
      setHistoryStack((prev) => [
        ...prev,
        { type: 'GRID_RECORD', data: { playerId: player.id, prevEntry, attemptId: recorded.attemptId } },
      ]);
      formattedRecorded = formatScoreOutput(recorded.resEntry.timeSeconds, currentUnit);
    }

    setRecentKeypadLogs((prev) => [
      {
        id: `klog_${Date.now()}_${player.id}`,
        playerId: player.id,
        playerName: player.name,
        shirtNumber: player.shirtNumber,
        formatted: formattedRecorded,
      },
      ...prev,
    ].slice(0, 6));
    setShirtKeypadInput('');
  };

  // Keyboard shortcuts when # Keypad timing mode is active
  useEffect(() => {
    if (timingMode !== 'keypad') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        setShirtKeypadInput((prev) => (prev.length >= 3 ? prev : prev + e.key));
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        setShirtKeypadInput((prev) => prev.slice(0, -1));
      } else if (e.key === 'Escape') {
        setShirtKeypadInput('');
      } else if (e.key === 'Enter' && keypadLookup.exactMatch) {
        e.preventDefault();
        handleKeypadRecordPlayer(keypadLookup.exactMatch);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <div className="flex-1 flex flex-col p-3 sm:p-4 max-w-4xl mx-auto w-full pb-20 px-[max(env(safe-area-inset-left,0px),0.75rem)] select-none">
      {/* Pitch-side Header / Quick Settings Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 mb-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3 min-w-0 sm:flex-1">
          <h2
            data-testid="timer-active-badge"
            className="inline-flex items-center self-start px-3.5 py-2 sm:px-4 sm:py-2 rounded-xl bg-black text-white border border-black dark:border-neutral-700 font-black text-base sm:text-xl uppercase tracking-tight max-w-full shadow-xs leading-none"
          >
            <span className="truncate">
              {isBeepTestMode ? '20m Beep Test' : currentActivity?.name || 'Quick Stopwatch'}
            </span>
          </h2>
          <span className="text-xs sm:text-sm font-semibold text-neutral-500 dark:text-neutral-400 truncate">
            {currentSession?.title || `Auto-create ${currentActivity?.name || 'Live'} Session on Finish`}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={isControlsLocked}
            data-testid="open-session-setup-btn"
            onClick={() => openSetupModal('new_session')}
            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-black dark:bg-white text-white dark:text-black text-xs font-black uppercase tracking-wider hover:opacity-90 disabled:opacity-40 flex items-center gap-1 cursor-pointer shadow-xs shrink-0 transition-opacity"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Session</span>
          </button>

          <button
            type="button"
            data-testid="toggle-setup-drawer-btn"
            onClick={() => setShowSetupDrawer(!showSetupDrawer)}
            className="min-h-[36px] px-3 py-1.5 rounded-xl border border-neutral-300 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-xs font-bold uppercase tracking-wider text-neutral-700 dark:text-neutral-300 hover:text-black dark:hover:text-white flex items-center gap-1.5 cursor-pointer shadow-xs shrink-0"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>{showSetupDrawer ? 'Hide Setup' : 'Setup Activity'}</span>
          </button>
        </div>
      </div>

      {/* Dedicated Timer Section Switcher: Stopwatch / Splits vs 20m Beep Test (Always Visible) */}
      <div
        role="tablist"
        aria-label="Live Timer Section Switcher"
        className="grid grid-cols-2 gap-1.5 p-1 bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-2xl mb-2.5 select-none"
      >
        <button
          type="button"
          role="tab"
          aria-selected={timerMode === 'stopwatch'}
          disabled={isControlsLocked}
          data-testid="stopwatch-section-tab"
          onClick={() => handleSelectTimerSection('stopwatch')}
          className={`py-2 px-2 sm:px-3 rounded-xl text-[11px] sm:text-xs font-black uppercase tracking-wider transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap ${
            isControlsLocked ? 'opacity-50 cursor-not-allowed ' : 'cursor-pointer '
          }${
            timerMode === 'stopwatch'
              ? 'bg-black text-white dark:bg-white dark:text-black shadow-xs'
              : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
          }`}
        >
          <TimerIcon className="w-3.5 h-3.5 shrink-0" />
          <span>Stopwatch / Splits</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={timerMode === 'beep_test'}
          disabled={isControlsLocked}
          data-testid="beep-test-section-tab"
          onClick={() => handleSelectTimerSection('beep_test')}
          className={`py-2 px-2 sm:px-3 rounded-xl text-[11px] sm:text-xs font-black uppercase tracking-wider transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap ${
            isControlsLocked ? 'opacity-50 cursor-not-allowed ' : 'cursor-pointer '
          }${
            timerMode === 'beep_test'
              ? 'bg-black text-white dark:bg-white dark:text-black shadow-xs'
              : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
          }`}
        >
          <Volume2 className="w-3.5 h-3.5 shrink-0" />
          <span>20m Beep Test</span>
        </button>
      </div>

      {/* Inline Activity Quick-Picker Strip + Add Activity Shortcut */}
      <div
        className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-2.5 no-scrollbar"
        role="tablist"
        aria-label="Live Timer Activity Selector"
      >
        {[...activities]
          .sort((a, b) => {
            const aIsBeep = isActivityBeepTest(a);
            const bIsBeep = isActivityBeepTest(b);
            if (aIsBeep !== bIsBeep) return aIsBeep ? -1 : 1;
            return 0;
          })
          .map((act) => {
            const isSelected = act.id === currentActivity?.id;
            const isBeepAct = isActivityBeepTest(act);
            return (
              <button
                key={act.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                disabled={isControlsLocked}
                onClick={() => handleSelectActivity(act.id)}
                className={`px-3 py-1.5 rounded-xl text-[11px] font-black uppercase tracking-wider shrink-0 border transition-colors flex items-center gap-1.5 ${
                  isControlsLocked ? 'opacity-50 cursor-not-allowed ' : 'cursor-pointer '
                }${
                  isSelected
                    ? 'bg-black text-white dark:bg-white dark:text-black border-black dark:border-white shadow-xs'
                    : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 border-neutral-300 dark:border-neutral-800 hover:text-black dark:hover:text-white'
                }`}
              >
                {isBeepAct ? <Volume2 className="w-3 h-3" /> : <TimerIcon className="w-3 h-3" />}
                <span>{act.name}</span>
              </button>
            );
          })}

        <button
          type="button"
          disabled={isControlsLocked}
          data-testid="quick-add-activity-btn"
          onClick={() => openSetupModal('new_activity')}
          className="px-3 py-1.5 rounded-xl text-[11px] font-black uppercase tracking-wider shrink-0 border border-dashed border-neutral-400 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-950 text-black dark:text-white hover:border-black dark:hover:border-white disabled:opacity-40 cursor-pointer transition-colors flex items-center gap-1"
        >
          <Plus className="w-3 h-3" />
          <span>New Activity</span>
        </button>
      </div>

      {/* Save Confirmation Feedback */}
      {saveFeedback && (
        <div className="mb-3 px-3.5 py-2.5 rounded-xl bg-black text-white dark:bg-white dark:text-black text-xs font-bold flex items-center gap-2 shadow-sm">
          <CheckCircle className="w-4 h-4 shrink-0" />
          <span>{saveFeedback}</span>
        </div>
      )}

      {/* SETUP DRAWER (Collapses when timing starts or coach toggles) */}
      {showSetupDrawer && (
        <div className="bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-2xl p-4 mb-4 shadow-md space-y-4">
          <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 pb-2">
            <h3 className="text-xs font-black uppercase tracking-wider text-black dark:text-white">
              Pitch-side Session &amp; Player Setup
            </h3>
            <span className="text-[11px] text-neutral-500">
              {gridPlayers.length} / {activeSquad.length} players selected for squad grid
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[10px] font-bold uppercase text-neutral-500">
                  Scheduled Session
                </label>
                <button
                  type="button"
                  onClick={() => openSetupModal('new_session')}
                  className="text-[10px] font-black uppercase text-black dark:text-white hover:underline cursor-pointer flex items-center gap-0.5"
                >
                  <Plus className="w-3 h-3" /> New
                </button>
              </div>
              <select
                value={targetSessionId}
                onChange={(e) => {
                  setTargetSessionId(e.target.value);
                  onSelectSessionId?.(e.target.value);
                }}
                className="w-full px-2.5 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-bold text-black dark:text-white"
              >
                <option value="">
                  Auto-create {currentActivity?.name || 'Live'} Session on Finish
                </option>
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title} ({s.date})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[10px] font-bold uppercase text-neutral-500">
                  Activity / Drill
                </label>
                <button
                  type="button"
                  onClick={() => openSetupModal('new_activity')}
                  className="text-[10px] font-black uppercase text-black dark:text-white hover:underline cursor-pointer flex items-center gap-0.5"
                >
                  <Plus className="w-3 h-3" /> New
                </button>
              </div>
              <select
                value={isBeepTestMode ? BUILTIN_BEEP_TEST_ACTIVITY.id : targetActivityId}
                onChange={(e) => handleSelectActivity(e.target.value)}
                className="w-full px-2.5 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-bold text-black dark:text-white"
              >
                {activities.length === 0 && (
                  <option value="">General Stopwatch</option>
                )}
                {!registeredBeepActivity && (
                  <option value={BUILTIN_BEEP_TEST_ACTIVITY.id}>
                    20m Beep Test (level-shuttle)
                  </option>
                )}
                {activities.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.unit})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-neutral-500 mb-1">
                Team Filter
              </label>
              <select
                value={teamFilter}
                onChange={(e) => setTeamFilter(e.target.value)}
                className="w-full px-2.5 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-bold text-black dark:text-white"
              >
                <option value="All Teams">All Teams</option>
                {availableTeamOptions.map((teamName) => (
                  <option key={teamName} value={teamName}>
                    {teamName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Player Checkboxes */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[10px] font-bold uppercase text-neutral-500">
                Tap Players to include in squad timing grid:
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={selectAllSquad}
                  className="text-[10px] font-bold uppercase text-neutral-700 dark:text-neutral-300 hover:underline cursor-pointer"
                >
                  Select All ({activeSquad.length})
                </button>
                <button
                  type="button"
                  onClick={clearSquadSelection}
                  className="text-[10px] font-bold uppercase text-neutral-500 hover:underline cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1.5 bg-neutral-50 dark:bg-neutral-950 rounded-xl border border-neutral-200 dark:border-neutral-800">
              {activeSquad.map((p) => {
                const isSelected = !excludedPlayerIds.has(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => togglePlayerSelect(p.id)}
                    className={`px-2 py-1 rounded-lg text-xs font-bold border transition-colors flex items-center gap-1.5 cursor-pointer ${
                      isSelected
                        ? 'bg-black text-white dark:bg-white dark:text-black border-black dark:border-white'
                        : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 border-neutral-300 dark:border-neutral-800'
                    }`}
                  >
                    <span>#{p.shirtNumber}</span>
                    <span>{p.name}</span>
                    {p.isInjured && <span title="Medical Note">⚠️</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* BIG PITCH-SIDE HIGH CONTRAST DIGITAL DISPLAY (Dedicated 20m Beep Test vs Standard Stopwatch) */}
      <div ref={timerCardRef}>
      {isBeepTestMode ? (
        <div className="bg-black text-white border border-neutral-800 rounded-3xl p-5 mb-4 shadow-[0_12px_40px_rgba(0,0,0,0.6)] flex flex-col items-center justify-center text-center relative overflow-hidden">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(255,255,255,0.09),transparent_70%)] pointer-events-none" />

          {/* Beep Test Top Telemetry Row */}
          <div className="relative z-10 w-full flex flex-wrap items-center justify-between gap-2 mb-3 px-1">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-mono tracking-widest text-neutral-400 uppercase">
                20M BEEP TEST • LEVEL-SHUTTLE
              </span>
              {isWakeLocked && (
                <span
                  data-testid="wake-lock-badge"
                  className="px-1.5 py-0.5 rounded bg-white/15 border border-white/25 text-[9px] font-mono font-bold uppercase text-white"
                >
                  Screen Awake
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap justify-end">
              <button
                type="button"
                onClick={() => {
                  const ctx = ensureAudioContext();
                  if (ctx) {
                    setBeepAudioEnabled(true);
                    playBeepTone('test', ctx);
                  }
                }}
                className="px-2.5 py-1 rounded-lg bg-white text-black hover:bg-neutral-200 border border-white text-[10px] font-mono font-black uppercase flex items-center gap-1 cursor-pointer"
                title="Play a loud test beep to check speaker volume"
              >
                <Volume2 className="w-3.5 h-3.5" /> Test Beep
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !beepAudioEnabled;
                  setBeepAudioEnabled(next);
                  if (next) ensureAudioContext();
                }}
                aria-label={beepAudioEnabled ? 'Mute Beep Audio' : 'Enable Beep Audio'}
                className="px-2.5 py-1 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-[10px] font-mono font-bold uppercase text-neutral-200 flex items-center gap-1.5 cursor-pointer"
              >
                {beepAudioEnabled ? (
                  <>
                    <Volume2 className="w-3.5 h-3.5" /> Audio On (MAX)
                  </>
                ) : (
                  <>
                    <VolumeX className="w-3.5 h-3.5 text-neutral-500" /> Muted
                  </>
                )}
              </button>

              <a
                href={BEEP_TEST_REFERENCE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-[10px] font-mono font-bold uppercase text-neutral-300 flex items-center gap-1"
                title="Open 20m Beep Test Reference Video Timer"
              >
                <span>Ref Video</span>
                <ExternalLink className="w-3 h-3" />
              </a>

              {!isControlsLocked && (
                <button
                  type="button"
                  data-testid="pocket-lock-btn"
                  onClick={() => setIsControlsLocked(true)}
                  className="px-2.5 py-1 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-[10px] font-mono font-bold uppercase text-neutral-200 flex items-center gap-1 cursor-pointer"
                  title="Lock timer Pause, Reset, and Finish controls against accidental pocket or rain taps"
                >
                  <Lock className="w-3 h-3" /> Lock
                </button>
              )}
            </div>
          </div>

          {/* Primary Level-Shuttle Readout */}
          {beepCountdown !== null ? (
            <div className="relative z-10 my-3">
              <div className="text-xs font-mono uppercase tracking-widest text-neutral-400 mb-1">
                Get Ready — Starting Level {beepStartLevel}
              </div>
              <div className="font-mono font-black text-6xl sm:text-7xl tracking-tight text-white tabular-nums">
                {beepCountdown}
              </div>
            </div>
          ) : (
            <div className="relative z-10 w-full max-w-md space-y-3 my-1">
              <div className="flex items-baseline justify-center gap-4">
                <div className="text-center">
                  <span className="block text-[10px] font-mono uppercase tracking-widest text-neutral-400">
                    LEVEL
                  </span>
                  <span
                    data-testid="beep-current-level"
                    className="font-mono font-black text-5xl sm:text-6xl tracking-tight text-white tabular-nums"
                  >
                    {beepState.level}
                  </span>
                </div>

                <span className="font-mono font-black text-3xl sm:text-4xl text-neutral-600">-</span>

                <div className="text-center">
                  <span className="block text-[10px] font-mono uppercase tracking-widest text-neutral-400">
                    SHUTTLE
                  </span>
                  <span
                    data-testid="beep-current-shuttle"
                    className="font-mono font-black text-5xl sm:text-6xl tracking-tight text-white tabular-nums"
                  >
                    {beepState.shuttle}
                    <span className="text-xl sm:text-2xl text-neutral-500">
                      /{beepState.totalShuttlesInLevel}
                    </span>
                  </span>
                </div>
              </div>

              {/* 20m Shuttle Progress Bar */}
              <div className="w-full px-1">
                <div className="flex items-center justify-between text-[10px] font-mono text-neutral-400 mb-1">
                  <span>{beepState.speedKmh.toFixed(1)} km/h</span>
                  <span>
                    {beepState.isComplete
                      ? 'TEST COMPLETE'
                      : `NEXT BEEP IN ${(beepState.shuttleRemainingMs / 1000).toFixed(1)}s`}
                  </span>
                </div>
                <div className="w-full h-2.5 bg-neutral-900 border border-neutral-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-white transition-all duration-75"
                    style={{ width: `${Math.round(beepState.shuttleProgress * 100)}%` }}
                  />
                </div>
              </div>

              {/* Secondary Telemetry Grid */}
              <div className="grid grid-cols-3 gap-2 pt-1">
                <div className="bg-neutral-950 border border-neutral-800 rounded-xl py-2 px-2">
                  <span className="block text-[9px] font-mono uppercase text-neutral-500">
                    Score Code
                  </span>
                  <span
                    data-testid="beep-formatted-score"
                    className="font-mono font-black text-sm text-white"
                  >
                    {beepState.formattedLevelShuttle}
                  </span>
                </div>
                <div className="bg-neutral-950 border border-neutral-800 rounded-xl py-2 px-2">
                  <span className="block text-[9px] font-mono uppercase text-neutral-500">
                    Distance
                  </span>
                  <span className="font-mono font-black text-sm text-white tabular-nums">
                    {beepState.totalDistanceMeters}m
                  </span>
                </div>
                <div className="bg-neutral-950 border border-neutral-800 rounded-xl py-2 px-2">
                  <span className="block text-[9px] font-mono uppercase text-neutral-500">
                    Elapsed
                  </span>
                  <span className="font-mono font-black text-sm text-white tabular-nums">
                    {formatTime(elapsedMs)}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Pre-Start Level Selector & Prep Toggle (when idle) */}
          {!isRunning && !isTimingActive && beepCountdown === null && (
            <div className="relative z-10 flex flex-wrap items-center justify-center gap-2 mt-3 w-full">
              <label className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-neutral-900 border border-neutral-800 text-[11px] font-bold text-neutral-300">
                <span className="uppercase tracking-wider text-neutral-400">Start Level:</span>
                <select
                  aria-label="Beep Test Start Level"
                  value={beepStartLevel}
                  onChange={(e) => handleSelectBeepStartLevel(parseInt(e.target.value, 10))}
                  className="bg-black text-white font-mono font-black text-xs px-2 py-1 rounded-lg border border-neutral-700 cursor-pointer"
                >
                  {BEEP_TEST_LEVELS.map((lvl) => (
                    <option key={lvl.level} value={lvl.level}>
                      Lvl {lvl.level} ({lvl.speedKmh.toFixed(1)} km/h • {lvl.shuttles} sht)
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                onClick={() => setBeepPrepEnabled(!beepPrepEnabled)}
                className={`px-3 py-1.5 rounded-xl border text-[11px] font-bold uppercase tracking-wider cursor-pointer transition-colors ${
                  beepPrepEnabled
                    ? 'bg-white text-black border-white'
                    : 'bg-neutral-900 text-neutral-400 border-neutral-800 hover:text-white'
                }`}
              >
                {beepPrepEnabled ? '3s Prep: On' : '3s Prep: Off'}
              </button>
            </div>
          )}

          {/* Beep Test Control Bar */}
          <div className="relative z-10 flex flex-wrap items-center justify-center gap-2 mt-4 w-full">
            {isControlsLocked ? (
              <div className="w-full flex flex-col items-center gap-2 py-1">
                <button
                  type="button"
                  data-testid="pocket-unlock-btn"
                  onPointerDown={startUnlockHold}
                  onPointerUp={cancelUnlockHold}
                  onPointerLeave={cancelUnlockHold}
                  onPointerCancel={cancelUnlockHold}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
                      e.preventDefault();
                      setIsControlsLocked(false);
                    }
                  }}
                  className="relative overflow-hidden w-full max-w-xs py-3 px-5 rounded-2xl bg-neutral-900 border border-white/30 text-white font-black uppercase text-xs tracking-wider flex items-center justify-center gap-2 cursor-pointer select-none"
                >
                  <span
                    aria-hidden="true"
                    style={{ width: `${unlockProgress}%` }}
                    className="absolute inset-y-0 left-0 bg-white/25 transition-none pointer-events-none"
                  />
                  <Lock className="w-3.5 h-3.5 relative z-10" />
                  <span className="relative z-10">
                    {unlockHintVisible
                      ? 'Keep Holding 0.6s to Unlock'
                      : 'Controls Locked · Hold to Unlock'}
                  </span>
                </button>
                <span className="text-[10px] font-mono text-neutral-400">
                  Pause, Restart &amp; Finish shielded — player recording stays active
                </span>
              </div>
            ) : !isRunning && !isTimingActive && beepCountdown === null ? (
              <motion.button
                whileTap={{ scale: 0.95 }}
                whileHover={{ scale: 1.02 }}
                onClick={handleStart}
                className="flex-1 max-w-[240px] py-3.5 px-6 bg-white hover:bg-neutral-100 text-black font-black uppercase text-xs sm:text-sm tracking-wider rounded-2xl flex items-center justify-center gap-2 transition-all cursor-pointer shadow-[0_4px_20px_rgba(255,255,255,0.15)]"
              >
                <Play className="w-4 h-4 fill-current" /> START BEEP TEST
              </motion.button>
            ) : (
              <>
                <motion.button
                  whileTap={{ scale: 0.94 }}
                  onClick={handlePauseResume}
                  className={`py-2.5 px-5 font-black uppercase text-xs tracking-wider rounded-2xl flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    isRunning
                      ? 'bg-neutral-900 hover:bg-neutral-800 text-white border border-neutral-700'
                      : 'bg-white hover:bg-neutral-100 text-black shadow-lg'
                  }`}
                >
                  {beepCountdown !== null ? (
                    <>
                      <Pause className="w-4 h-4 fill-current" /> Cancel Prep
                    </>
                  ) : isRunning ? (
                    <>
                      <Pause className="w-4 h-4 fill-current" /> Pause
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-current" /> Resume
                    </>
                  )}
                </motion.button>

                <motion.button
                  whileTap={{ scale: 0.94 }}
                  data-testid="timer-restart-btn"
                  onClick={handleRestart}
                  className="py-2.5 px-4 bg-neutral-900/80 hover:bg-neutral-800 text-neutral-300 border border-neutral-700/80 font-bold uppercase text-xs tracking-wider rounded-2xl flex items-center justify-center gap-1.5 cursor-pointer"
                  title="Resets beep test to selected start level, preserves recorded player levels"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Restart
                </motion.button>

                <motion.button
                  whileTap={{ scale: 0.94 }}
                  onClick={handleUndoOrInvalidate}
                  disabled={historyStack.length === 0}
                  className="py-2.5 px-3 bg-neutral-900/80 hover:bg-neutral-800 disabled:opacity-40 text-neutral-300 border border-neutral-700/80 font-bold uppercase text-xs rounded-2xl flex items-center justify-center gap-1 cursor-pointer"
                  title="Undo last recorded player level"
                >
                  <Undo2 className="w-3.5 h-3.5" /> Undo
                </motion.button>

                <motion.button
                  whileTap={{ scale: 0.95 }}
                  onClick={handleFinishHeat}
                  className="py-2.5 px-5 bg-white hover:bg-neutral-100 text-black font-black uppercase text-xs tracking-wider rounded-2xl flex items-center justify-center gap-1.5 cursor-pointer ml-auto shadow-md"
                >
                  <CheckCircle className="w-4 h-4" /> Finish Test
                </motion.button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="bg-black text-white border border-neutral-800 rounded-3xl p-5 mb-4 shadow-[0_12px_40px_rgba(0,0,0,0.6)] flex flex-col items-center justify-center text-center relative overflow-hidden">
          {/* Subtle radial titanium highlight */}
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(255,255,255,0.08),transparent_70%)] pointer-events-none" />

          <div className="relative z-10 w-full flex flex-wrap items-center justify-between gap-2 mb-2 px-1">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-mono tracking-widest text-neutral-400 uppercase">
                PITCH-SIDE CHRONOMETER
              </span>
              {isWakeLocked && (
                <span
                  data-testid="wake-lock-badge"
                  className="px-1.5 py-0.5 rounded bg-white/15 border border-white/25 text-[9px] font-mono font-bold uppercase text-white"
                >
                  Screen Awake
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono font-bold text-neutral-300 uppercase">
                TARGET: {(currentActivity?.winningRule || 'lower_is_better') === 'lower_is_better' ? 'MIN TIME' : 'MAX'}
              </span>
              {!isControlsLocked && (
                <button
                  type="button"
                  data-testid="pocket-lock-btn"
                  onClick={() => setIsControlsLocked(true)}
                  className="px-2 py-1 rounded-lg bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-[10px] font-mono font-bold uppercase text-neutral-200 flex items-center gap-1 cursor-pointer"
                  title="Lock Pause, Reset, and Finish controls against accidental pocket taps"
                >
                  <Lock className="w-3 h-3" /> Lock
                </button>
              )}
            </div>
          </div>

          {/* Huge High-Contrast Stopwatch digits */}
          <div className="relative z-10 font-mono font-black text-5xl sm:text-7xl tracking-tight my-2 text-white tabular-nums drop-shadow-[0_2px_12px_rgba(255,255,255,0.15)] select-none">
            {formatTime(elapsedMs)}
          </div>

          {/* Live Timer Control Bar */}
          <div className="relative z-10 flex flex-wrap items-center justify-center gap-2 mt-3 w-full">
            {isControlsLocked ? (
              <div className="w-full flex flex-col items-center gap-2 py-1">
                <button
                  type="button"
                  data-testid="pocket-unlock-btn"
                  onPointerDown={startUnlockHold}
                  onPointerUp={cancelUnlockHold}
                  onPointerLeave={cancelUnlockHold}
                  onPointerCancel={cancelUnlockHold}
                  onKeyDown={(e) => {
                    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
                      e.preventDefault();
                      setIsControlsLocked(false);
                    }
                  }}
                  className="relative overflow-hidden w-full max-w-xs py-3 px-5 rounded-2xl bg-neutral-900 border border-white/30 text-white font-black uppercase text-xs tracking-wider flex items-center justify-center gap-2 cursor-pointer select-none"
                >
                  <span
                    aria-hidden="true"
                    style={{ width: `${unlockProgress}%` }}
                    className="absolute inset-y-0 left-0 bg-white/25 transition-none pointer-events-none"
                  />
                  <Lock className="w-3.5 h-3.5 relative z-10" />
                  <span className="relative z-10">
                    {unlockHintVisible
                      ? 'Keep Holding 0.6s to Unlock'
                      : 'Controls Locked · Hold to Unlock'}
                  </span>
                </button>
                <span className="text-[10px] font-mono text-neutral-400">
                  Pause, Restart &amp; Finish shielded — player recording stays active
                </span>
              </div>
            ) : !isRunning && elapsedMs === 0 ? (
              <motion.button
                whileTap={{ scale: 0.95 }}
                whileHover={{ scale: 1.02 }}
                onClick={handleStart}
                className="flex-1 max-w-[200px] py-3.5 px-6 bg-white hover:bg-neutral-100 text-black font-black uppercase text-xs sm:text-sm tracking-wider rounded-2xl flex items-center justify-center gap-2 transition-all cursor-pointer shadow-[0_4px_20px_rgba(255,255,255,0.15)]"
              >
                <Play className="w-4 h-4 fill-current" /> START HEAT
              </motion.button>
            ) : (
              <>
                <motion.button
                  whileTap={{ scale: 0.94 }}
                  onClick={handlePauseResume}
                  className={`py-2.5 px-5 font-black uppercase text-xs tracking-wider rounded-2xl flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    isRunning
                      ? 'bg-neutral-900 hover:bg-neutral-800 text-white border border-neutral-700'
                      : 'bg-white hover:bg-neutral-100 text-black shadow-lg'
                  }`}
                >
                  {isRunning ? (
                    <>
                      <Pause className="w-4 h-4 fill-current" /> Pause
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-current" /> Resume
                    </>
                  )}
                </motion.button>

                <motion.button
                  whileTap={{ scale: 0.94 }}
                  data-testid="timer-restart-btn"
                  onClick={handleRestart}
                  className="py-2.5 px-4 bg-neutral-900/80 hover:bg-neutral-800 text-neutral-300 border border-neutral-700/80 font-bold uppercase text-xs tracking-wider rounded-2xl flex items-center justify-center gap-1.5 cursor-pointer"
                  title="Resets clock, preserves recorded attempts"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Restart
                </motion.button>

                <motion.button
                  whileTap={{ scale: 0.94 }}
                  onClick={handleUndoOrInvalidate}
                  disabled={historyStack.length === 0}
                  className="py-2.5 px-3 bg-neutral-900/80 hover:bg-neutral-800 disabled:opacity-40 text-neutral-300 border border-neutral-700/80 font-bold uppercase text-xs rounded-2xl flex items-center justify-center gap-1 cursor-pointer"
                  title="Undo / Invalidate false start"
                >
                  <Undo2 className="w-3.5 h-3.5" /> Undo
                </motion.button>

                <motion.button
                  whileTap={{ scale: 0.95 }}
                  onClick={handleFinishHeat}
                  className="py-2.5 px-5 bg-white hover:bg-neutral-100 text-black font-black uppercase text-xs tracking-wider rounded-2xl flex items-center justify-center gap-1.5 cursor-pointer ml-auto shadow-md"
                >
                  <CheckCircle className="w-4 h-4" /> Finish Heat
                </motion.button>
              </>
            )}
          </div>
        </div>
      )}
      </div>

      {/* FLOATING DOCKED MINI-TIMER BAR (Stays visible below header while scrolling down) */}
      <AnimatePresence>
        {floatingDock.isDocked && (
          <motion.div
            data-testid="floating-live-timer"
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            transition={{ duration: 0.16 }}
            style={{ top: `${floatingDock.topPx}px` }}
            className="fixed inset-x-0 z-30 flex justify-center px-3 pointer-events-none select-none"
          >
            <div className="w-full max-w-4xl pointer-events-auto bg-black text-white border border-neutral-700/90 rounded-2xl px-3 py-2 shadow-[0_12px_32px_rgba(0,0,0,0.5)]">
              <div className="flex items-center justify-between gap-2">
                {/* Left: Live Clock / Beep Level Readout */}
                <div className="min-w-0 flex-1">
                  {isBeepTestMode ? (
                    <>
                      <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-neutral-400 truncate">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            isRunning ? 'bg-white animate-pulse' : 'bg-neutral-600'
                          }`}
                        />
                        <span className="font-bold text-neutral-300">20m Beep</span>
                        <span>• {beepState.speedKmh.toFixed(1)} km/h</span>
                        <span className="hidden xs:inline">
                          • {beepState.isComplete ? 'Done' : `Next ${(beepState.shuttleRemainingMs / 1000).toFixed(1)}s`}
                        </span>
                      </div>
                      <div className="flex items-baseline gap-1.5 sm:gap-2 mt-0.5 flex-nowrap overflow-hidden">
                        {beepCountdown !== null ? (
                          <span
                            data-testid="floating-beep-readout"
                            className="font-mono font-black text-base sm:text-xl text-white tabular-nums tracking-tight whitespace-nowrap"
                          >
                            PREP {beepCountdown}s
                          </span>
                        ) : (
                          <span
                            data-testid="floating-beep-readout"
                            className="font-mono font-black text-base sm:text-xl text-white tabular-nums tracking-tight whitespace-nowrap shrink-0"
                          >
                            <span className="hidden sm:inline">LVL </span>
                            <span className="sm:hidden">L</span>
                            {beepState.level}-{beepState.shuttle}
                            <span className="text-[11px] sm:text-xs text-neutral-400 font-bold">
                              /{beepState.totalShuttlesInLevel}
                            </span>
                          </span>
                        )}
                        <span className="text-[11px] sm:text-xs font-mono text-neutral-400 tabular-nums whitespace-nowrap">
                          {formatTime(elapsedMs)}
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider text-neutral-400 truncate">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            isRunning ? 'bg-white animate-pulse' : 'bg-neutral-600'
                          }`}
                        />
                        <span className="truncate font-bold text-neutral-300">
                          {currentActivity?.name || 'Stopwatch'}
                        </span>
                      </div>
                      <div
                        data-testid="floating-stopwatch-readout"
                        className="font-mono font-black text-xl sm:text-2xl text-white tabular-nums tracking-tight leading-tight mt-0.5 whitespace-nowrap"
                      >
                        {formatTime(elapsedMs)}
                      </div>
                    </>
                  )}
                </div>

                {/* Right: Compact Quick Controls */}
                <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                  {isBeepTestMode && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = !beepAudioEnabled;
                        setBeepAudioEnabled(next);
                        if (next) ensureAudioContext();
                      }}
                      aria-label={beepAudioEnabled ? 'Mute Floating Beep Audio' : 'Enable Floating Beep Audio'}
                      className="p-1.5 sm:p-2 rounded-xl bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-neutral-200 cursor-pointer"
                    >
                      {beepAudioEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5 text-neutral-500" />}
                    </button>
                  )}

                  {isControlsLocked ? (
                    <button
                      type="button"
                      data-testid="floating-pocket-unlock-btn"
                      onPointerDown={startUnlockHold}
                      onPointerUp={cancelUnlockHold}
                      onPointerLeave={cancelUnlockHold}
                      onPointerCancel={cancelUnlockHold}
                      onKeyDown={(e) => {
                        if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
                          e.preventDefault();
                          setIsControlsLocked(false);
                        }
                      }}
                      className="relative overflow-hidden px-3 py-1.5 min-h-[34px] rounded-xl bg-neutral-900 border border-white/30 text-white font-black uppercase text-[10.5px] tracking-wider flex items-center gap-1.5 cursor-pointer select-none"
                    >
                      <span
                        aria-hidden="true"
                        style={{ width: `${unlockProgress}%` }}
                        className="absolute inset-y-0 left-0 bg-white/25 pointer-events-none"
                      />
                      <Lock className="w-3 h-3 relative z-10" />
                      <span className="relative z-10">Hold to Unlock</span>
                    </button>
                  ) : (isBeepTestMode
                    ? !isRunning && !isTimingActive && beepCountdown === null
                    : !isRunning && elapsedMs === 0) ? (
                    <button
                      type="button"
                      onClick={handleStart}
                      className="px-3 py-1.5 min-h-[34px] rounded-xl bg-white hover:bg-neutral-200 text-black font-black uppercase text-[11px] tracking-wider flex items-center gap-1 cursor-pointer"
                    >
                      <Play className="w-3 h-3 fill-current" /> Start
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={handlePauseResume}
                        aria-label={isRunning ? 'Pause Timer' : 'Resume Timer'}
                        className={`px-2.5 py-1.5 min-h-[34px] rounded-xl font-black uppercase text-[11px] tracking-wider flex items-center gap-1 cursor-pointer ${
                          isRunning
                            ? 'bg-neutral-900 hover:bg-neutral-800 text-white border border-neutral-700'
                            : 'bg-white hover:bg-neutral-200 text-black'
                        }`}
                      >
                        {beepCountdown !== null ? (
                          <Pause className="w-3.5 h-3.5 fill-current" />
                        ) : isRunning ? (
                          <>
                            <Pause className="w-3 h-3 fill-current" />
                            <span className="hidden sm:inline">Pause</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3 h-3 fill-current" />
                            <span className="hidden sm:inline">Resume</span>
                          </>
                        )}
                      </button>

                      {!isBeepTestMode && (isRunning || isTimingActive) && (
                        <button
                          type="button"
                          onClick={handleCaptureSplit}
                          aria-label="Capture Split"
                          className="px-2.5 py-1.5 min-h-[34px] rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white border border-neutral-700 font-black uppercase text-[11px] tracking-wider flex items-center gap-1 cursor-pointer"
                        >
                          <Flag className="w-3 h-3 fill-current" />
                          <span>Split</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={handleFinishHeat}
                        className="px-2.5 sm:px-3 py-1.5 min-h-[34px] rounded-xl bg-white hover:bg-neutral-200 text-black font-black uppercase text-[11px] tracking-wider flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle className="w-3 h-3" />
                        <span>Finish</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setIsControlsLocked(true)}
                        aria-label="Lock Timer Controls"
                        title="Lock Pause & Finish controls"
                        className="p-2 rounded-xl bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-neutral-300 cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={() => timerCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                    aria-label="Scroll to full timer"
                    title="Jump back to full timer"
                    className="p-2 rounded-xl bg-neutral-900 hover:bg-neutral-800 border border-neutral-700 text-neutral-300 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Mini Beep Shuttle Progress Strip */}
              {isBeepTestMode && (
                <div className="w-full h-1 bg-neutral-800 rounded-full overflow-hidden mt-1.5">
                  <div
                    className="h-full bg-white transition-all duration-75"
                    style={{ width: `${Math.round(beepState.shuttleProgress * 100)}%` }}
                  />
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* UNASSIGNED MASS SPLITS PACK DRAWER */}
      {unassignedSplits.length > 0 && (
        <div className="bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800/80 rounded-2xl p-3 mb-4 shadow-sm">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-black uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5 text-neutral-500" />
              Captured Pack Finish Splits ({unassignedSplits.length} unassigned)
            </span>
            <span className="text-[10px] text-neutral-500">
              Tap a split, then tap a player card to assign
            </span>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {unassignedSplits.map((s, idx) => (
              <motion.div
                key={s.id}
                initial={{ scale: 0.85, opacity: 0, y: -4 }}
                animate={{ scale: 1, opacity: 1, y: 0 }}
                exit={{ scale: 0.85, opacity: 0 }}
                transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                className="px-3 py-1.5 bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-xl flex items-center gap-2 text-xs font-mono font-black shrink-0"
              >
                <span className="text-neutral-500">#{splits.length - idx}</span>
                <span className="text-black dark:text-white">{s.formatted}</span>
              </motion.div>
            ))}
          </div>
        </div>
      )}

      {/* ATTENDANCE AUTO-FILTER BAR (Connects Session Attendance + Injury Flags to Pitch-Side Roster) */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 px-1">
        <div className="flex items-center gap-2 text-[11px] text-neutral-600 dark:text-neutral-400">
          <span className="font-black uppercase tracking-wider text-black dark:text-white tabular-nums">
            {timingSquad.length} On Pitch
          </span>
          {attendanceFilterResult.skippedCount > 0 && availableOnlyFilter && (
            <span className="font-mono text-[10.5px] text-neutral-500">
              • {attendanceFilterResult.skippedCount} Injured/Absent hidden
            </span>
          )}
        </div>

        <button
          type="button"
          data-testid="attendance-filter-toggle"
          onClick={() => setAvailableOnlyFilter((prev) => !prev)}
          className={`min-h-[34px] px-3 py-1 rounded-xl border text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors ${
            availableOnlyFilter
              ? 'bg-black text-white dark:bg-white dark:text-black border-black dark:border-white'
              : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border-neutral-300 dark:border-neutral-800'
          }`}
        >
          {availableOnlyFilter ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          <span>
            {availableOnlyFilter
              ? attendanceFilterResult.skippedCount > 0
                ? `Available Only (${attendanceFilterResult.skippedCount} Skipped)`
                : 'Available Only'
              : `Showing All (${activeSquad.length})`}
          </span>
        </button>
      </div>

      {/* TIMING MODE SWITCHER (One-by-One vs Grid vs # Keypad) */}
      <div className="grid grid-cols-3 gap-1 p-1 bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-2xl mb-4 select-none">
        <button
          type="button"
          onClick={() => setTimingMode('individual')}
          className={`py-2 px-1.5 sm:px-3 rounded-xl text-[11px] sm:text-xs font-black uppercase tracking-wide transition-colors cursor-pointer flex items-center justify-center gap-1 sm:gap-1.5 ${
            timingMode === 'individual'
              ? 'bg-black text-white dark:bg-white dark:text-black shadow-xs'
              : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
          }`}
        >
          <User className="w-3.5 h-3.5 shrink-0 hidden min-[375px]:inline" />
          <span className="whitespace-nowrap">One-by-One</span>
        </button>
        <button
          type="button"
          onClick={() => setTimingMode('grid')}
          data-testid="squad-grid-mode-btn"
          className={`py-2 px-1.5 sm:px-3 rounded-xl text-[11px] sm:text-xs font-black uppercase tracking-wide transition-colors cursor-pointer flex items-center justify-center gap-1 sm:gap-1.5 ${
            timingMode === 'grid'
              ? 'bg-black text-white dark:bg-white dark:text-black shadow-xs'
              : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
          }`}
        >
          <Users className="w-3.5 h-3.5 shrink-0 hidden min-[375px]:inline" />
          <span className="whitespace-nowrap">Grid ({gridPlayers.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTimingMode('keypad')}
          data-testid="keypad-mode-btn"
          className={`py-2 px-1.5 sm:px-3 rounded-xl text-[11px] sm:text-xs font-black uppercase tracking-wide transition-colors cursor-pointer flex items-center justify-center gap-1 sm:gap-1.5 ${
            timingMode === 'keypad'
              ? 'bg-black text-white dark:bg-white dark:text-black shadow-xs'
              : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
          }`}
        >
          <Hash className="w-3.5 h-3.5 shrink-0" />
          <span className="whitespace-nowrap">Keypad</span>
        </button>
      </div>

      {/* VIEW C: SHIRT-NUMBER QUICK ENTRY KEYPAD */}
      {timingMode === 'keypad' && (
        <div
          data-testid="keypad-mode-panel"
          className="bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-3xl p-4 sm:p-5 shadow-sm mb-4 space-y-4"
        >
          {/* Top Readout & Matched Player Preview */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
            <div className="flex items-center gap-3">
              <div
                data-testid="keypad-shirt-display"
                className="min-w-[82px] h-14 px-3 rounded-2xl bg-black dark:bg-white text-white dark:text-black font-mono font-black text-2xl sm:text-3xl flex items-center justify-center tabular-nums shadow-xs"
              >
                #{shirtKeypadInput || '—'}
              </div>
              <div className="min-w-0">
                {keypadLookup.exactMatch ? (
                  <>
                    <div className="text-sm sm:text-base font-black uppercase text-black dark:text-white truncate">
                      {keypadLookup.exactMatch.name}
                    </div>
                    <div className="text-xs font-mono text-neutral-500 flex items-center gap-2">
                      <span>{keypadLookup.exactMatch.position}</span>
                      {playerResults[keypadLookup.exactMatch.id] && (
                        <span className="font-bold text-black dark:text-white">
                          Latest: {formatScoreOutput(playerResults[keypadLookup.exactMatch.id].timeSeconds, currentUnit)}
                        </span>
                      )}
                    </div>
                  </>
                ) : shirtKeypadInput ? (
                  allSquadKeypadLookup.exactMatch ? (
                    <div>
                      <div className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
                        #{allSquadKeypadLookup.exactMatch.shirtNumber} {allSquadKeypadLookup.exactMatch.name} is hidden (Injured/Absent)
                      </div>
                      <button
                        type="button"
                        onClick={() => setAvailableOnlyFilter(false)}
                        className="text-[11px] font-black uppercase underline cursor-pointer text-black dark:text-white mt-0.5"
                      >
                        Show All Players
                      </button>
                    </div>
                  ) : (
                    <div className="text-xs font-bold text-neutral-500">
                      No active player with shirt #{keypadLookup.normalizedQuery}
                    </div>
                  )
                ) : (
                  <div>
                    <div className="text-xs font-black uppercase tracking-wider text-black dark:text-white">
                      Enter Shirt Number
                    </div>
                    <div className="text-[11px] text-neutral-500">
                      {isBeepTestMode
                        ? `Tap digits to log Beep Level ${beepState.formattedLevelShuttle} rapidly`
                        : 'Tap digits to record current split or time'}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {keypadLookup.exactMatch && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                data-testid="keypad-record-btn"
                disabled={!isClockReadyToRecord && (isBeepTestMode || unassignedSplits.length === 0)}
                onClick={() => handleKeypadRecordPlayer(keypadLookup.exactMatch!)}
                className="min-h-[48px] px-5 py-3 rounded-2xl bg-black dark:bg-white text-white dark:text-black font-black uppercase text-xs tracking-wider flex items-center justify-center gap-2 cursor-pointer shadow-sm hover:opacity-90 disabled:opacity-40 shrink-0"
              >
                <Flag className="w-4 h-4 fill-current" />
                <span>
                  {isBeepTestMode
                    ? `Log ${beepState.formattedLevelShuttle}`
                    : unassignedSplits.length > 0
                      ? `Assign ${unassignedSplits[0].formatted}`
                      : `Record ${elapsedMs > 0 ? `${(elapsedMs / 1000).toFixed(2)}s` : 'Time'}`}
                </span>
              </motion.button>
            )}
          </div>

          {/* Prefix Candidate Quick-Pick Pills */}
          {keypadLookup.candidates.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {keypadLookup.candidates.map((cand) => (
                <button
                  key={cand.id}
                  type="button"
                  onClick={() => {
                    if (isClockReadyToRecord || (!isBeepTestMode && unassignedSplits.length > 0)) {
                      handleKeypadRecordPlayer(cand);
                    } else {
                      setShirtKeypadInput(String(cand.shirtNumber));
                    }
                  }}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900 hover:border-black dark:hover:border-white text-xs font-bold text-black dark:text-white flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <span className="font-mono font-black">#{cand.shirtNumber}</span>
                  <span className="truncate max-w-[140px]">{cand.name}</span>
                </button>
              ))}
            </div>
          )}

          {/* High-Contrast 3x4 Tactile Keypad */}
          <div className="grid grid-cols-3 gap-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
              <motion.button
                key={digit}
                type="button"
                whileTap={{ scale: 0.94 }}
                data-testid={`keypad-digit-${digit}`}
                onClick={() =>
                  setShirtKeypadInput((prev) => (prev.length >= 3 ? prev : prev + digit))
                }
                className="min-h-[54px] rounded-2xl bg-neutral-100 dark:bg-neutral-900 hover:bg-neutral-200 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 text-xl font-mono font-black text-black dark:text-white flex items-center justify-center cursor-pointer tabular-nums transition-colors"
              >
                {digit}
              </motion.button>
            ))}

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              data-testid="keypad-clear-btn"
              onClick={() => setShirtKeypadInput('')}
              className="min-h-[54px] rounded-2xl bg-neutral-200/80 dark:bg-neutral-800/80 hover:bg-neutral-300 dark:hover:bg-neutral-700 text-xs font-black uppercase tracking-wider text-neutral-700 dark:text-neutral-200 flex items-center justify-center cursor-pointer transition-colors"
            >
              Clear
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              data-testid="keypad-digit-0"
              onClick={() =>
                setShirtKeypadInput((prev) => (prev.length >= 3 ? prev : prev + '0'))
              }
              className="min-h-[54px] rounded-2xl bg-neutral-100 dark:bg-neutral-900 hover:bg-neutral-200 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-800 text-xl font-mono font-black text-black dark:text-white flex items-center justify-center cursor-pointer tabular-nums transition-colors"
            >
              0
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.94 }}
              data-testid="keypad-backspace-btn"
              aria-label="Backspace Shirt Number"
              onClick={() => setShirtKeypadInput((prev) => prev.slice(0, -1))}
              className="min-h-[54px] rounded-2xl bg-neutral-200/80 dark:bg-neutral-800/80 hover:bg-neutral-300 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 flex items-center justify-center cursor-pointer transition-colors"
            >
              <Delete className="w-5 h-5" />
            </motion.button>
          </div>

          {/* Recent Keypad Entries Strip */}
          {recentKeypadLogs.length > 0 && (
            <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800">
              <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 block mb-2">
                Recent Keypad Entries
              </span>
              <div className="flex flex-wrap gap-1.5">
                {recentKeypadLogs.map((entry) => (
                  <div
                    key={entry.id}
                    className="px-2.5 py-1 rounded-xl bg-black text-white dark:bg-white dark:text-black text-xs font-bold flex items-center gap-1.5"
                  >
                    <span className="font-mono font-black">#{entry.shirtNumber}</span>
                    <span>{entry.playerName}</span>
                    <span className="font-mono font-black opacity-80">{entry.formatted}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW A: INDIVIDUAL RUNNER MODE (Time players one at a time, keep latest time & attempts visible) */}
      {timingMode === 'individual' && (() => {
        const activeRunner = timingSquad.find((p) => p.id === activeIndividualPlayerId) || timingSquad[0];
        const attempts = activeRunner ? playerAttempts[activeRunner.id] || [] : [];
        const latestRes = activeRunner ? playerResults[activeRunner.id] : undefined;
        const target =
          activeRunner && currentActivity
            ? resolveBenchmark(currentActivity, activeRunner.team, activeRunner.position)
            : undefined;
        const currentIndex = timingSquad.findIndex((p) => p.id === activeIndividualPlayerId);

        const handleNextRunner = () => {
          if (timingSquad.length === 0) return;
          const nextIndex = (currentIndex + 1) % timingSquad.length;
          setActiveIndividualPlayerId(timingSquad[nextIndex].id);
        };

        return (
          <div className="space-y-4 mb-4">
            {/* Squad runner selector pill carousel */}
            <div className="bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-3 shadow-xs">
              <div className="flex items-center justify-between mb-2 px-1">
                <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500">
                  Select Active Runner ({timingSquad.length} On Pitch)
                </span>
                <span className="text-[10px] text-neutral-400 font-mono tabular-nums">
                  {Object.keys(playerAttempts).length} players timed
                </span>
              </div>
              <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                {timingSquad.length === 0 ? (
                  <div className="w-full py-3 px-2 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-neutral-500">
                    <span>
                      {activeSquad.length > 0 && availableOnlyFilter
                        ? 'All squad members are currently marked Injured/Absent in this session.'
                        : players.filter((p) => !p.isArchived).length > 0
                          ? `No active players in "${teamFilter}".`
                          : 'No squad players added yet. Add players in My Squad tab.'}
                    </span>
                    <div className="flex items-center gap-2">
                      {activeSquad.length > 0 && availableOnlyFilter && (
                        <button
                          type="button"
                          onClick={() => setAvailableOnlyFilter(false)}
                          className="px-3 py-1.5 bg-black dark:bg-white text-white dark:text-black rounded-xl text-[11px] font-bold uppercase tracking-wider cursor-pointer"
                        >
                          Show All Players
                        </button>
                      )}
                      {players.filter((p) => !p.isArchived).length > 0 && teamFilter !== 'All Teams' && (
                        <button
                          type="button"
                          onClick={() => setTeamFilter('All Teams')}
                          className="px-3 py-1.5 bg-black dark:bg-white text-white dark:text-black rounded-xl text-[11px] font-bold uppercase tracking-wider cursor-pointer"
                        >
                          Show All Teams
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  timingSquad.map((player) => {
                    const isCurrent = player.id === activeIndividualPlayerId;
                    const hasResult = playerResults[player.id];
                    return (
                      <motion.button
                        key={player.id}
                        whileTap={{ scale: 0.94 }}
                        onClick={() => setActiveIndividualPlayerId(player.id)}
                        className={`px-3 py-2 rounded-xl text-xs font-bold shrink-0 border transition-all cursor-pointer flex items-center gap-2 ${
                          isCurrent
                            ? 'bg-black text-white dark:bg-white dark:text-black border-black dark:border-white shadow-xs'
                            : 'bg-neutral-50 dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300'
                        }`}
                      >
                        <span className={`w-5 h-5 rounded flex items-center justify-center font-mono text-[10px] font-black ${
                          isCurrent ? 'bg-white text-black dark:bg-black dark:text-white' : 'bg-neutral-200 dark:bg-neutral-800'
                        }`}>
                          {player.shirtNumber}
                        </span>
                        <span>{player.name}</span>
                        {hasResult && (
                          <span className={`text-[10px] font-mono font-black px-1.5 py-0.5 rounded ${
                            isCurrent
                              ? 'bg-neutral-800 text-white dark:bg-neutral-200 dark:text-black'
                              : 'bg-neutral-200 dark:bg-neutral-800 text-black dark:text-white'
                          }`}>
                            {formatScoreOutput(hasResult.timeSeconds, currentUnit)}
                          </span>
                        )}
                      </motion.button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Active Runner Focus Card */}
            {activeRunner && (
              <div className="bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-3xl p-5 shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-200 dark:border-neutral-800 pb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-black dark:bg-white text-white dark:text-black flex items-center justify-center font-mono font-black text-xl shadow-xs">
                      #{activeRunner.shirtNumber}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-lg font-black uppercase text-black dark:text-white">
                          {activeRunner.name}
                        </h3>
                        <span className="px-2 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-[10px] font-black uppercase text-neutral-600 dark:text-neutral-400">
                          {activeRunner.position}
                        </span>
                        {activeRunner.isInjured && (
                          <span className="text-xs" title={activeRunner.medicalNote || 'Active injury flag'}>
                            ⚠️ Medical Flag
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-neutral-500 font-mono">
                        Target Benchmark: {target !== undefined ? formatScoreOutput(target, currentUnit) : 'Standard'}
                      </div>
                    </div>
                  </div>

                  {/* Latest recorded score badge (Stays visible after restart!) */}
                  <div className="text-right">
                    <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 block">
                      {isBeepTestMode ? 'Latest Recorded Level' : 'Latest Recorded Time'}
                    </span>
                    {latestRes ? (
                      <div className="flex items-center gap-2 justify-end">
                        <span className="text-2xl font-black font-mono text-black dark:text-white tabular-nums">
                          {formatScoreOutput(latestRes.timeSeconds, currentUnit)}
                        </span>
                        {latestRes.isPB && (
                          <span className="px-1.5 py-0.5 rounded font-black text-[9px] uppercase bg-black text-white dark:bg-white dark:text-black">
                            PB
                          </span>
                        )}
                        {latestRes.targetHit && (
                          <span className="px-1.5 py-0.5 rounded font-black text-[9px] uppercase bg-neutral-700 text-white dark:bg-neutral-300 dark:text-black">
                            HIT
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs font-bold text-neutral-400 uppercase">
                        {isBeepTestMode ? 'Not recorded yet' : 'Not timed yet'}
                      </span>
                    )}
                  </div>
                </div>

                {/* Primary Action: Record Attempt / Level for Runner */}
                <div className="flex flex-col sm:flex-row items-stretch gap-2.5">
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    onClick={() => {
                      const prevEntry = playerResults[activeRunner.id];
                      const recorded = recordAttemptForPlayer(activeRunner.id);
                      if (recorded) {
                        setHistoryStack((prev) => [
                          ...prev,
                          { type: 'GRID_RECORD', data: { playerId: activeRunner.id, prevEntry, attemptId: recorded.attemptId } },
                        ]);
                      }
                    }}
                    disabled={
                      isBeepTestMode
                        ? !isRunning && !isTimingActive && elapsedMs === getElapsedMsForLevelStart(beepStartLevel)
                        : !isRunning && elapsedMs === 0
                    }
                    className="flex-1 py-3 px-4 bg-black dark:bg-white text-white dark:text-black font-black uppercase text-xs tracking-wider rounded-2xl flex items-center justify-center gap-2 cursor-pointer shadow-sm hover:opacity-90 transition-opacity disabled:opacity-40"
                  >
                    <Flag className="w-4 h-4 fill-current" />
                    <span>
                      {isBeepTestMode
                        ? `Record Level ${beepState.formattedLevelShuttle} for ${activeRunner.name}`
                        : `Record Attempt for ${activeRunner.name} (${elapsedMs > 0 ? `${(elapsedMs / 1000).toFixed(2)}s` : 'Start Clock'})`}
                    </span>
                  </motion.button>

                  <motion.button
                    whileTap={{ scale: 0.95 }}
                    onClick={handleNextRunner}
                    className="py-3 px-4 bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 font-bold uppercase text-xs rounded-2xl flex items-center justify-center gap-1.5 cursor-pointer hover:bg-neutral-200 dark:hover:bg-neutral-800 transition-colors"
                  >
                    <span>Next Runner</span>
                    <ChevronRight className="w-4 h-4" />
                  </motion.button>
                </div>

                {/* Attempt History Log for this Runner in this session */}
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 block mb-2">
                    Attempts Recorded in Current Session ({attempts.length})
                  </span>
                  {attempts.length === 0 ? (
                    <div className="py-4 text-center text-xs text-neutral-400 bg-neutral-50 dark:bg-neutral-900/50 rounded-xl border border-neutral-200 dark:border-neutral-800/80">
                      {isBeepTestMode
                        ? 'No Beep Test levels recorded for this player yet. Press Start Beep Test above.'
                        : 'No attempts recorded for this player yet. Press Start Heat above to time.'}
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {attempts.map((att, i) => (
                        <div
                          key={i}
                          className="px-3 py-1.5 bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-xl flex items-center gap-2 text-xs font-mono font-bold"
                        >
                          <span className="text-neutral-500">#{i + 1}</span>
                          <span className="text-black dark:text-white font-black">{att.formatted}</span>
                          {att.isPB && (
                            <span className="px-1 py-0.2 rounded text-[8px] font-black bg-black text-white dark:bg-white dark:text-black">
                              PB
                            </span>
                          )}
                          {att.targetHit && (
                            <span className="px-1 py-0.2 rounded text-[8px] font-black bg-neutral-700 text-white dark:bg-neutral-300 dark:text-black">
                              HIT
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* VIEW B: FULL RESPONSIVE SQUAD GRID (All active squad members) */}
      {timingMode === 'grid' && (
      <div
        data-testid="live-squad-grid"
        className="bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800/80 rounded-3xl p-3 sm:p-4 shadow-sm mb-4"
      >
        <div className="flex items-center justify-between gap-2 mb-3 px-1">
          <span className="text-xs font-black uppercase tracking-wider text-black dark:text-white">
            {isBeepTestMode
              ? `Beep Test Squad Grid (Tap Player to Record Level ${beepState.formattedLevelShuttle})`
              : 'Pitch-side Squad Grid (Tap Card to Record)'}
          </span>
          <span className="text-[10px] font-semibold text-neutral-500 shrink-0">
            {Object.keys(playerResults).length} / {gridPlayers.length} recorded
          </span>
        </div>

        {gridPlayers.length === 0 ? (
          <div className="py-12 text-center text-xs text-neutral-500">
            No players selected. Use the setup drawer above to select players for timing.
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2 sm:gap-2.5">
            {gridPlayers.map((player) => {
              const res = playerResults[player.id];
              const benchmarkTarget = currentActivity
                ? resolveBenchmark(currentActivity, player.team, player.position)
                : undefined;

              return (
                <motion.button
                  key={player.id}
                  whileTap={{ scale: 0.94 }}
                  onClick={() => {
                    if (!isBeepTestMode && unassignedSplits.length > 0) {
                      handleAssignSplitToPlayer(player.id, unassignedSplits[0]);
                    } else {
                      handlePlayerGridTap(player.id);
                    }
                  }}
                  className={`min-h-[92px] p-3 rounded-2xl border flex flex-col justify-between text-left transition-all cursor-pointer relative overflow-hidden select-none ${
                    res
                      ? 'bg-black text-white dark:bg-white dark:text-black border-black dark:border-white shadow-md'
                      : 'bg-neutral-50 dark:bg-neutral-900/60 hover:bg-neutral-100 dark:hover:bg-neutral-900 border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100'
                  }`}
                >
                  {/* Top Bar: Shirt #, Position, Medical Flag */}
                  <div className="flex items-center justify-between w-full">
                    <span
                      className={`w-6 h-6 rounded-lg flex items-center justify-center font-mono font-black text-xs ${
                        res
                          ? 'bg-white text-black dark:bg-black dark:text-white'
                          : 'bg-neutral-200 dark:bg-neutral-800 text-black dark:text-white'
                      }`}
                    >
                      {player.shirtNumber}
                    </span>

                    <div className="flex items-center gap-1">
                      {player.isInjured && (
                        <span
                          className="text-xs"
                          title={player.medicalNote || 'Active injury flag'}
                        >
                          ⚠️
                        </span>
                      )}
                      <span
                        className={`text-[9px] font-black uppercase px-1 rounded ${
                          res
                            ? 'bg-neutral-800 text-neutral-300 dark:bg-neutral-200 dark:text-neutral-700'
                            : 'bg-neutral-200 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400'
                        }`}
                      >
                        {player.position}
                      </span>
                    </div>
                  </div>

                  {/* Player Name */}
                  <div className="my-1">
                    <div className="text-xs font-black truncate leading-tight">
                      {player.name}
                    </div>
                    {benchmarkTarget !== undefined && !res && (
                      <div className="text-[9px] text-neutral-500 font-mono">
                        Target: {formatScoreOutput(benchmarkTarget, currentUnit)}
                      </div>
                    )}
                  </div>

                  {/* Bottom: Recorded Result + LIVE BADGES */}
                  <div className="flex items-center justify-between w-full min-h-[22px]">
                    {res ? (
                      <>
                        <span className="font-mono font-black text-sm tabular-nums">
                          {formatScoreOutput(res.timeSeconds, currentUnit)}
                        </span>
                        <div className="flex items-center gap-1">
                          {res.isPB && (
                            <motion.span
                              initial={{ scale: 0.5, opacity: 0 }}
                              animate={{ scale: 1, opacity: 1 }}
                              transition={{ type: 'spring', stiffness: 500, damping: 25 }}
                              className="px-1.5 py-0.5 rounded font-black text-[9px] uppercase tracking-wider bg-white text-black dark:bg-black dark:text-white shadow-sm"
                            >
                              PB
                            </motion.span>
                          )}
                          {res.targetHit && (
                            <motion.span
                              initial={{ scale: 0.5, opacity: 0 }}
                              animate={{ scale: 1, opacity: 1 }}
                              transition={{ type: 'spring', stiffness: 500, damping: 25 }}
                              className="px-1.5 py-0.5 rounded font-black text-[9px] uppercase tracking-wider bg-neutral-700 text-white dark:bg-neutral-300 dark:text-black"
                            >
                              HIT
                            </motion.span>
                          )}
                        </div>
                      </>
                    ) : (
                      <span className="text-[10px] text-neutral-400 uppercase font-semibold">
                        Ready
                      </span>
                    )}
                  </div>
                </motion.button>
              );
            })}
          </div>
        )}
      </div>
      )}

      {/* LARGE FIXED BOTTOM MASS FINISH (SPLIT / LAP) BUTTON (Stopwatch heats only) */}
      {isTimingActive && !isBeepTestMode && (
        <motion.div
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 20, opacity: 0 }}
          className="fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom,0px))] inset-x-0 px-4 py-2 pointer-events-none flex justify-center z-40 select-none"
        >
          <motion.button
            whileTap={{ scale: 0.95 }}
            onClick={handleCaptureSplit}
            className="w-full max-w-md py-3.5 px-6 bg-white hover:bg-neutral-100 dark:bg-white text-black font-black uppercase text-sm sm:text-base tracking-widest rounded-2xl flex items-center justify-center gap-2.5 transition-all cursor-pointer pointer-events-auto shadow-[0_8px_30px_rgba(0,0,0,0.35)] border-2 border-black"
          >
            <Flag className="w-4 h-4 fill-black" />
            <span>SPLIT / LAP (PACK FINISH)</span>
          </motion.button>
        </motion.div>
      )}

      <TimerSessionSetupModal
        isOpen={setupModalOpen}
        initialTab={setupModalInitialTab}
        onClose={() => setSetupModalOpen(false)}
        activities={activities}
        sessions={sessions}
        players={players}
        activeTeam={teamFilter}
        availableTeams={availableTeamOptions}
        selectedActivityId={isBeepTestMode ? BUILTIN_BEEP_TEST_ACTIVITY.id : targetActivityId}
        selectedSessionId={targetSessionId}
        excludedPlayerIds={excludedPlayerIds}
        onCreateSession={handleModalCreateSession}
        onSelectExistingSession={handleModalSelectExistingSession}
        onCreateActivity={handleModalCreateActivity}
      />
    </div>
  );
};
