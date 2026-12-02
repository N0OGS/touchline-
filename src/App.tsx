/**
 * Touchline Coach - Main Mobile Application Entry
 * Strict Black, White, and Grayscale design system
 */

import React, { useState, useEffect, useRef } from 'react';
import { storageService, DEFAULT_COACH_PROFILE, SAMPLE_PLAYERS } from './services/storage';
import { syncService, SyncStatus } from './services/syncService';
import { Player, Session, Activity, CoachProfile, ActivityResult, StaffMember, TacticalPlay } from './types/coach';
import { TouchlineLogo } from './components/common/TouchlineLogo';
import { LaunchSplash } from './components/common/LaunchSplash';
import { shouldShowLaunchSplash } from './utils/launchSplash';
import { applyBulkArchiveStatus } from './utils/squadSelection';
import { sanitizeImportPayloadBeforeSave } from './utils/csvSchema';
import {
  FatalError,
  FatalErrorInfo,
  SquadBoundary,
  SessionsBoundary,
  LiveTimerBoundary,
  ReportsBoundary,
  TacticsBoundary,
  ChatBoundary,
} from './components/common/ErrorBoundaries';

// Tab Components
import { SquadTab } from './components/squad/SquadTab';
import { SessionsAndActivitiesTab } from './components/sessions/SessionsAndActivitiesTab';
import { LiveTimerTab } from './components/timer/LiveTimerTab';
import { ReportsTab } from './components/reports/ReportsTab';
import { TacticsBoardTab } from './components/tactics/TacticsBoardTab';
import { ChatTab } from './components/chat/ChatTab';

// Drawer & Onboarding
import { ProfileDrawer, DeviceFrameMode } from './components/profile/ProfileDrawer';
import { SharedProfileModal } from './components/profile/SharedProfileModal';
import { OnboardingWizard } from './components/onboarding/OnboardingWizard';
import { DownloadAppModal } from './components/common/DownloadAppModal';
import { usePWAInstall } from './hooks/usePWAInstall';
import { sharedProfileService, SharedProfileState } from './services/sharedProfileService';
import { normalizeShareCode } from './utils/shareCode';
import {
  AuthClientState,
  getAuthState,
  initAuthListener,
  signInWithGoogle,
  subscribeAuth,
} from './lib/authClient';
import {
  hydrateMissingLocalStorageFromOfflineStore,
  mirrorAllLocalKeysToIndexedDb,
} from './services/offlineStore';

// Icons
import {
  Users,
  Dumbbell,
  Timer,
  FileSpreadsheet,
  MessageSquare,
  Compass,
  Cloud,
  CheckCircle2,
  RefreshCw,
  User,
  WifiOff,
  Smartphone,
  Download,
  LogIn,
  X,
} from 'lucide-react';
import { motion, AnimatePresence, MotionConfig } from 'motion/react';

export type ActiveTab = 'sessions' | 'squad' | 'tactics' | 'timer' | 'reports' | 'chat';

export default function App() {
  // Global Application State
  const [theme, setThemeState] = useState<'dark' | 'light'>('dark');
  const [deviceFrameMode, setDeviceFrameMode] = useState<DeviceFrameMode>('none');
  const [activeTab, setActiveTab] = useState<ActiveTab>('sessions');
  const [showProfileDrawer, setShowProfileDrawer] = useState<boolean>(false);
  const [showSharedProfileModal, setShowSharedProfileModal] = useState<boolean>(false);
  const [pendingJoinCode, setPendingJoinCode] = useState<string | null>(null);
  const [sharedProfileState, setSharedProfileState] = useState<SharedProfileState>(
    sharedProfileService.getState()
  );
  const [showOnboarding, setShowOnboarding] = useState<boolean>(false);
  const [onboardingSeedProfile, setOnboardingSeedProfile] = useState<CoachProfile>(() =>
    storageService.getCoachProfile()
  );
  const [onboardingInstanceKey, setOnboardingInstanceKey] = useState<number>(0);
  const [showDownloadModal, setShowDownloadModal] = useState<boolean>(false);
  const [fatalError, setFatalError] = useState<FatalErrorInfo | null>(null);
  const [showLaunchSplash, setShowLaunchSplash] = useState<boolean>(() => {
    try {
      return shouldShowLaunchSplash({
        search: window.location.search,
      });
    } catch {
      return true;
    }
  });

  // Native PWA and Installation state
  const pwaState = usePWAInstall();

  // Core Data Stores
  const [coachProfile, setCoachProfile] = useState<CoachProfile>(storageService.getCoachProfile());
  const [players, setPlayers] = useState<Player[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [tacticalPlays, setTacticalPlays] = useState<TacticalPlay[]>([]);

  // Ref mirrors prevent stale closures from overwriting concurrent co-coach updates
  const playersRef = useRef<Player[]>([]);
  const sessionsRef = useRef<Session[]>([]);
  const activitiesRef = useRef<Activity[]>([]);
  playersRef.current = players;
  sessionsRef.current = sessions;
  activitiesRef.current = activities;

  // Sync Outbox State & Auth State
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(syncService.getStatus());
  const [authState, setAuthState] = useState<AuthClientState>(() => getAuthState());
  const [authBannerDismissed, setAuthBannerDismissed] = useState<boolean>(false);

  // Active Team Filter (initialized from saved filter or coach's active team)
  const [activeTeam, setActiveTeam] = useState<string>(
    () => storageService.getActiveTeamFilter() || storageService.getCoachProfile().activeTeam || 'All Teams'
  );

  // Timer cross-navigation context
  const [timerTargetSessionId, setTimerTargetSessionId] = useState<string | undefined>(undefined);
  const [timerTargetActivityId, setTimerTargetActivityId] = useState<string | undefined>(undefined);

  // Bottom navigation visibility (auto-hides on mobile activity dashboard scroll down, restores on scroll up)
  const [isBottomNavVisible, setIsBottomNavVisible] = useState<boolean>(true);

  // Initialize on mount
  useEffect(() => {
    // Theme setup
    const savedTheme = storageService.getTheme();
    setThemeState(savedTheme);
    storageService.setTheme(savedTheme);

    // Frame setup
    const savedFrame = storageService.getDeviceFrameMode();
    setDeviceFrameMode(savedFrame);

    // Check autostart & join_code query params
    const urlParams = new URLSearchParams(window.location.search);
    const autostart = urlParams.get('autostart') === '1';
    const joinCode = urlParams.get('join_code');
    if (joinCode) {
      const normalized = normalizeShareCode(joinCode);
      setPendingJoinCode(normalized);
      setShowSharedProfileModal(true);
    }

    // Onboarding check - suppress onboarding if joining a squad via QR code or link
    const isOnboarded = storageService.isOnboardingCompleted();
    if (!isOnboarded && !autostart && !joinCode) {
      setShowOnboarding(true);
    }

    // Ensure one-time clean session & activities start while retaining players and staff
    storageService.ensureCleanSessionStart();
    storageService.ensureCleanActivitiesStart();

    // Load data
    const initialPlayers = storageService.getPlayers();
    const initialSessions = storageService.getSessions();
    const initialActivities = storageService.getActivities();
    const initialPlays = storageService.getTacticalPlays();
    playersRef.current = initialPlayers;
    sessionsRef.current = initialSessions;
    activitiesRef.current = initialActivities;
    setPlayers(initialPlayers);
    setSessions(initialSessions);
    setActivities(initialActivities);
    setTacticalPlays(initialPlays);
    const initialCoach = storageService.getCoachProfile();
    setCoachProfile(initialCoach);
    const savedTeamFilter = storageService.getActiveTeamFilter();
    if (savedTeamFilter) {
      setActiveTeam(savedTeamFilter);
    } else if (initialCoach.activeTeam) {
      setActiveTeam(initialCoach.activeTeam);
    }


    // Ensure active coach exists in unified Cloud DB if onboarded (never overwrites existing shared squad)
    const coachId = initialCoach.id;
    let isMounted = true;

    initAuthListener();
    const unsubscribeAuth = subscribeAuth((nextAuth) => {
      if (isMounted) setAuthState(nextAuth);
    });

    (async () => {
      try {
        const recoveredMain = await hydrateMissingLocalStorageFromOfflineStore();
        const recoveredQueue = await syncService.hydrateFromOfflineStore();
        if (isMounted && (recoveredMain || recoveredQueue)) {
          sharedProfileService.hydrateFromOfflineStore();
          const nextPlayers = storageService.getPlayers();
          const nextSessions = storageService.getSessions();
          const nextActivities = storageService.getActivities();
          const nextCoach = storageService.getCoachProfile();
          const nextTeam =
            storageService.getActiveTeamFilter() || nextCoach.activeTeam || 'All Teams';
          playersRef.current = nextPlayers;
          sessionsRef.current = nextSessions;
          activitiesRef.current = nextActivities;
          setPlayers(nextPlayers);
          setSessions(nextSessions);
          setActivities(nextActivities);
          setTacticalPlays(storageService.getTacticalPlays());
          setCoachProfile(nextCoach);
          setActiveTeam(nextTeam);
        }
        await mirrorAllLocalKeysToIndexedDb();
      } catch {}

      if (coachId && (isOnboarded || autostart) && !joinCode) {
        sharedProfileService.pullAndReconcile().catch(() => {});
      }
    })();

    // Subscribe to outbox sync status
    const unsubscribeSync = syncService.subscribe((status) => {
      setSyncStatus(status);
    });

    // Subscribe to shared profile state
    const unsubscribeSharedProfile = sharedProfileService.subscribe((spState) => {
      setSharedProfileState(spState);
    });

    // Listen to real-time remote updates from co-coaches and trainers!
    const unsubscribeRemoteData = sharedProfileService.onRemoteData(
      ({ players: remPlayers, sessions: remSessions, activities: remActivities }) => {
        if (remPlayers) {
          storageService.savePlayers(remPlayers, true);
          playersRef.current = remPlayers;
          setPlayers(remPlayers);
        }
        if (remSessions) {
          storageService.saveSessions(remSessions, true);
          sessionsRef.current = remSessions;
          setSessions(remSessions);
        }
        if (remActivities) {
          storageService.saveActivities(remActivities, true);
          const normActivities = storageService.getActivities();
          activitiesRef.current = normActivities;
          setActivities(normActivities);
        }
        const refreshedCoach = storageService.getCoachProfile();
        setCoachProfile(refreshedCoach);
        const savedFilter = storageService.getActiveTeamFilter();
        if (savedFilter) {
          setActiveTeam(savedFilter);
        } else if (refreshedCoach.activeTeam) {
          setActiveTeam(refreshedCoach.activeTeam);
        }
      }
    );

    return () => {
      isMounted = false;
      unsubscribeAuth();
      unsubscribeSync();
      unsubscribeSharedProfile();
      unsubscribeRemoteData();
    };
  }, []);

  // Listen to navigation toggle event (scroll down hides, scroll up restores)
  useEffect(() => {
    const handleToggleNav = (e: any) => {
      if (typeof e.detail?.visible === 'boolean') {
        setIsBottomNavVisible(e.detail.visible);
      }
    };
    window.addEventListener('touchline_toggle_nav', handleToggleNav);
    return () => {
      window.removeEventListener('touchline_toggle_nav', handleToggleNav);
    };
  }, []);

  // Compute available teams
  const availableTeams = Array.from(
    new Set([coachProfile.activeTeam, ...players.map((p) => p.team), ...sessions.map((s) => s.team)].filter(Boolean))
  );

  // Theme Toggle Handler
  const handleToggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setThemeState(next);
    storageService.setTheme(next);
  };

  // Device Frame Mode Handler (iPhone 14 Pro Max / Android / None)
  const handleSetDeviceFrameMode = (mode: DeviceFrameMode) => {
    setDeviceFrameMode(mode);
    storageService.setDeviceFrameMode(mode);
  };

  // Onboarding Complete Handler - Initializes custom squad & staff without sample data
  const handleOnboardingComplete = (
    profile: CoachProfile,
    newPlayers: Player[],
    staffList?: StaffMember[]
  ) => {
    // Ensure consistent shareCode across coach profile and shared profile
    const shareCode = profile.shareCode || `TL-${Math.floor(1000 + Math.random() * 9000)}`;
    profile.shareCode = shareCode;

    storageService.saveCoachProfile(profile, false);
    setCoachProfile(profile);

    // Save custom squad players & clean sessions locally while pushing authoritative snapshot below
    storageService.savePlayers(newPlayers, true);
    setPlayers(newPlayers);

    storageService.saveSessions([], true);
    setSessions([]);

    // Initialize shared profile with new coach and staff
    sharedProfileService.initProfileForCoach(profile, newPlayers, staffList);

    // Save strictly to online database specifically for this coach profile
    storageService.syncCoachDatabaseOnline(profile, newPlayers, staffList).then((res) => {
      if (res.success) {
        syncService.clearQueue();
      }
    });

    if (profile.activeTeam) {
      setActiveTeam(profile.activeTeam);
      storageService.setActiveTeamFilter(profile.activeTeam);
    }

    storageService.setOnboardingCompleted(true);
    setShowOnboarding(false);
  };

  const handleSkipOnboarding = () => {
    if (players.length === 0) {
      storageService.savePlayers(SAMPLE_PLAYERS);
      setPlayers(SAMPLE_PLAYERS);
    }
    storageService.setOnboardingCompleted(true);
    setShowOnboarding(false);
  };

  // Data Mutations (use ref snapshots + per-field timestamps for conflict-free multi-coach sync)
  const handleSavePlayer = (player: Player) => {
    const nowIso = new Date().toISOString();
    const stamped: Player = { ...player, updatedAt: nowIso };
    const current = playersRef.current;
    const exists = current.some((p) => p.id === stamped.id);
    const updated = exists ? current.map((p) => (p.id === stamped.id ? stamped : p)) : [...current, stamped];
    playersRef.current = updated;
    setPlayers(updated);
    storageService.savePlayers(updated);
  };

  const handleArchivePlayerToggle = (playerId: string, shouldArchive: boolean) => {
    const nowIso = new Date().toISOString();
    const coachName = sharedProfileService.getState().activeStaff?.name;
    const current = playersRef.current;
    const updated = applyBulkArchiveStatus(current, [playerId], shouldArchive, nowIso, coachName);
    if (updated === current) return;
    playersRef.current = updated;
    setPlayers(updated);
    storageService.savePlayers(updated);
  };

  const handleBulkArchivePlayers = (playerIds: string[], shouldArchive: boolean) => {
    const nowIso = new Date().toISOString();
    const coachName = sharedProfileService.getState().activeStaff?.name;
    const current = playersRef.current;
    const updated = applyBulkArchiveStatus(current, playerIds, shouldArchive, nowIso, coachName);
    if (updated === current) return;
    playersRef.current = updated;
    setPlayers(updated);
    storageService.savePlayers(updated);
  };

  const handleSaveSession = (session: Session) => {
    const nowIso = new Date().toISOString();
    const current = sessionsRef.current;
    const existing = current.find((s) => s.id === session.id);

    const mergedAttendance: Record<string, Session['attendance'][string]> = {
      ...(existing?.attendance || {}),
    };
    const nextAttendanceUpdatedAt: Record<string, string> = {
      ...(existing?.attendanceUpdatedAt || {}),
    };

    for (const [playerId, status] of Object.entries(session.attendance || {})) {
      const incomingTsStr = session.attendanceUpdatedAt?.[playerId];
      const existingTsStr = existing?.attendanceUpdatedAt?.[playerId];
      const incomingTs = incomingTsStr ? Date.parse(incomingTsStr) || 0 : 0;
      const existingTs = existingTsStr ? Date.parse(existingTsStr) || 0 : 0;

      if (!existing || existing.attendance?.[playerId] === undefined) {
        mergedAttendance[playerId] = status;
        nextAttendanceUpdatedAt[playerId] = incomingTsStr || nowIso;
      } else if (existingTs > incomingTs) {
        // Keep newer remote/live attendance if incoming copy carried a stale timestamp
        mergedAttendance[playerId] = existing.attendance[playerId];
        nextAttendanceUpdatedAt[playerId] = existingTsStr!;
      } else if (existing.attendance[playerId] !== status || incomingTs > existingTs) {
        mergedAttendance[playerId] = status;
        nextAttendanceUpdatedAt[playerId] = incomingTsStr || nowIso;
      }
    }

    const stampedSession: Session = {
      ...session,
      attendance: mergedAttendance,
      attendanceUpdatedAt: nextAttendanceUpdatedAt,
      results: (session.results || []).map((r) => (r.updatedAt ? r : { ...r, updatedAt: nowIso })),
      updatedAt: nowIso,
    };

    const updated = existing
      ? current.map((s) => (s.id === stampedSession.id ? stampedSession : s))
      : [stampedSession, ...current];
    sessionsRef.current = updated;
    setSessions(updated);
    storageService.saveSessions(updated);
  };

  const handleSaveMultipleSessions = (newSessions: Session[]) => {
    const nowIso = new Date().toISOString();
    const stampedNew = newSessions.map((s) => ({ ...s, updatedAt: s.updatedAt || nowIso }));
    const updated = [...stampedNew, ...sessionsRef.current];
    sessionsRef.current = updated;
    setSessions(updated);
    storageService.saveSessions(updated);
  };

  const handleSaveSessionsBatch = (nextSessions: Session[]) => {
    sessionsRef.current = nextSessions;
    setSessions(nextSessions);
    storageService.saveSessions(nextSessions);
  };

  const handleDeleteSession = (sessionId: string) => {
    const updated = sessionsRef.current.filter((s) => s.id !== sessionId);
    sessionsRef.current = updated;
    setSessions(updated);
    storageService.saveSessions(updated);
  };

  const handleSaveActivity = (activity: Activity) => {
    const nowIso = new Date().toISOString();
    const stamped: Activity = { ...activity, updatedAt: nowIso };
    const current = activitiesRef.current;
    const exists = current.some((a) => a.id === stamped.id);
    const updated = exists ? current.map((a) => (a.id === stamped.id ? stamped : a)) : [...current, stamped];
    activitiesRef.current = updated;
    setActivities(updated);
    storageService.saveActivities(updated);
  };

  const handleDeleteActivity = (activityId: string) => {
    const updated = activitiesRef.current.filter((a) => a.id !== activityId);
    activitiesRef.current = updated;
    setActivities(updated);
    storageService.saveActivities(updated);
  };

  const handleSaveLiveResults = (sessionId: string, newResults: ActivityResult[]) => {
    const session = sessionsRef.current.find((s) => s.id === sessionId);
    if (!session) return;

    const nowIso = new Date().toISOString();
    const stampedResults = newResults.map((r) => ({ ...r, updatedAt: r.updatedAt || nowIso }));

    const updatedSession: Session = {
      ...session,
      results: [...(session.results || []), ...stampedResults],
      updatedAt: nowIso,
      baseVersion: session.baseVersion + 1,
    };

    handleSaveSession(updatedSession);
  };

  const handleOpenLiveTimerForSession = (session: Session, activityId?: string) => {
    setTimerTargetSessionId(session.id);
    if (activityId) setTimerTargetActivityId(activityId);
    setActiveTab('timer');
  };

  const handleResetData = () => {
    storageService.loadSampleData();
    setPlayers(storageService.getPlayers());
    setSessions(storageService.getSessions());
    setActivities(storageService.getActivities());
    setCoachProfile(storageService.getCoachProfile());
    setShowProfileDrawer(false);
  };

  const handleRestoreBackup = (jsonStr: string): boolean => {
    const success = storageService.restoreFullBackupJson(jsonStr);
    if (success) {
      setPlayers(storageService.getPlayers());
      setSessions(storageService.getSessions());
      setActivities(storageService.getActivities());
      setCoachProfile(storageService.getCoachProfile());
    }
    return success;
  };

  const handleImportCsvData = (imported: {
    players: Player[];
    sessions: Session[];
    activities: Activity[];
  }) => {
    const sanitized = sanitizeImportPayloadBeforeSave(imported);

    playersRef.current = sanitized.players;
    setPlayers(sanitized.players);
    storageService.savePlayers(sanitized.players);

    sessionsRef.current = sanitized.sessions;
    setSessions(sanitized.sessions);
    storageService.saveSessions(sanitized.sessions);

    activitiesRef.current = sanitized.activities;
    setActivities(sanitized.activities);
    storageService.saveActivities(sanitized.activities);
  };

  // If irrecoverable fatal error occurred
  if (fatalError) {
    return (
      <FatalError
        error={fatalError}
        onReset={() => {
          storageService.purgeAllData();
          window.location.reload();
        }}
        onRetry={() => setFatalError(null)}
      />
    );
  }

  const handleSaveTacticalPlays = (nextPlays: TacticalPlay[]) => {
    setTacticalPlays(nextPlays);
    storageService.saveTacticalPlays(nextPlays);
  };

  const handleSharePlayToChat = (play: TacticalPlay) => {
    const keyCues = play.tokens
      .filter((t) => Math.hypot(t.targetX - t.x, t.targetY - t.y) > 4)
      .slice(0, 4)
      .map((t) => `#${t.shirtNumber} ${t.label}: ${t.instruction}`)
      .join(' | ');
    const summary = `[Tactics · ${play.format} ${play.formation} (${play.phase.replace('_', ' ')})] ${play.name} — ${play.objective}${keyCues ? ` (${keyCues})` : ''}`;
    void sharedProfileService.sendChatMessage(summary, 'session');
  };

  // Navigation items config (Sessions is Home; Tactics & Chat tabs included)
  const NAV_ITEMS = [
    { id: 'sessions', label: 'Sessions', icon: Dumbbell },
    { id: 'squad', label: 'My squad', icon: Users },
    { id: 'tactics', label: 'Tactics', icon: Compass },
    { id: 'timer', label: 'Timer', icon: Timer },
    { id: 'reports', label: 'Reports', icon: FileSpreadsheet },
    { id: 'chat', label: 'Chat', icon: MessageSquare },
  ] as const;

  // Dismiss launch animation overlay cleanly once sequence finishes or is skipped
  const handleFinishLaunchSplash = () => {
    setShowLaunchSplash(false);
  };

  // Application Shell Content
  const appContent = (
    <div className="relative min-h-[100dvh] flex flex-col bg-[#f5f5f7] dark:bg-[#000000] print:bg-white text-neutral-900 dark:text-neutral-50 print:text-black print:min-h-0 print:block selection:bg-neutral-800 selection:text-white transition-colors">
      {/* SOLID OPAQUE TOP HEADER WITH SAFE-AREA SUPPORT & COMPACT VISUAL PROFILE */}
      <header className="print:hidden sticky top-0 z-30 bg-white/95 dark:bg-black/95 apple-glass border-b border-black/[0.07] dark:border-white/[0.09] px-3 sm:px-4 pt-[max(calc(env(safe-area-inset-top,0px)+0.45rem),0.5rem)] pb-2 flex items-center justify-between gap-2 transition-colors">
        {/* Brand Asset: Approved C & Football Logo */}
        <motion.div
          whileTap={{ scale: 0.96 }}
          className="flex items-center gap-2 cursor-pointer select-none min-w-0 shrink"
          onClick={() => setActiveTab('sessions')}
        >
          <TouchlineLogo size={30} showText subtitle={activeTeam} />
        </motion.div>

        {/* Pitch-side Cloud Sync Status & Settings Button */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Offline Outbox & Live WebSocket Status Pill */}
          <motion.button
            whileTap={{ scale: 0.94 }}
            onClick={async () => {
              if (syncStatus.isOnline && authState.isAuthReady && !authState.user) {
                await signInWithGoogle();
                return;
              }
              await sharedProfileService.pullAndReconcile();
              syncService.triggerSync();
            }}
            title={
              !syncStatus.isOnline
                ? 'Offline Pitch-side Mode (Changes saved locally)'
                : authState.isAuthReady && !authState.user
                ? 'Sign in with Google to sync to Cloud Squad'
                : syncStatus.queuedCount > 0
                ? `${syncStatus.queuedCount} items waiting in outbox queue. Tap to flush.`
                : syncStatus.wsConnected
                ? `Cloud Live Sync (Seq #${syncStatus.serverSeq})`
                : `Cloud Squad Synced (Seq #${syncStatus.serverSeq})`
            }
            className="h-9 flex items-center gap-1.5 px-2 sm:px-3 rounded-full text-[11px] font-mono font-medium tracking-tight bg-black/[0.04] dark:bg-white/[0.06] hover:bg-black/[0.08] dark:hover:bg-white/[0.11] border border-black/[0.07] dark:border-white/[0.1] cursor-pointer transition-colors"
          >
            {syncStatus.isSyncing ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-neutral-600 dark:text-neutral-400" />
                <span className="hidden sm:inline font-sans text-[11px]">Syncing</span>
              </>
            ) : !syncStatus.isOnline ? (
              <>
                <WifiOff className="w-3.5 h-3.5 text-neutral-500" />
                <span className="hidden sm:inline font-sans text-[11px]">Offline</span>
              </>
            ) : authState.isAuthReady && !authState.user ? (
              <>
                <LogIn className="w-3.5 h-3.5 text-neutral-700 dark:text-neutral-300 shrink-0" />
                <span className="font-sans text-[11px] font-bold tabular-nums whitespace-nowrap">
                  {syncStatus.queuedCount > 0 ? (
                    <>
                      <span className="hidden sm:inline">{syncStatus.queuedCount} Local · Sign In</span>
                      <span className="sm:hidden">{syncStatus.queuedCount} Local</span>
                    </>
                  ) : (
                    'Sign In'
                  )}
                </span>
              </>
            ) : syncStatus.queuedCount > 0 ? (
              <>
                <Cloud className="w-3.5 h-3.5 text-neutral-600 dark:text-neutral-400" />
                <span className="tabular-nums">{syncStatus.queuedCount} Queued</span>
              </>
            ) : syncStatus.wsConnected ? (
              <>
                <span className="w-2 h-2 rounded-full bg-neutral-900 dark:bg-white animate-pulse" />
                <span className="hidden sm:inline font-sans text-[11px] font-bold">Live</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-neutral-700 dark:text-neutral-300" />
                <span className="hidden sm:inline font-sans text-[11px]">Synced</span>
              </>
            )}
          </motion.button>

          {/* Shared Profile & Coaching Staff Indicator */}
          <motion.button
            whileTap={{ scale: 0.94 }}
            onClick={() => setShowSharedProfileModal(true)}
            title="Shared Coaching Staff & Live WebSocket Presence"
            aria-label="Open Shared Profile and Coaching Staff"
            className="h-9 flex items-center gap-1.5 px-2.5 sm:px-3 rounded-full text-[11px] font-bold tracking-tight bg-black/[0.04] dark:bg-white/[0.06] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] border border-black/[0.07] dark:border-white/[0.1] text-black dark:text-white cursor-pointer transition-colors"
          >
            <Users className="w-3.5 h-3.5 text-neutral-600 dark:text-neutral-300" />
            <span className="hidden sm:inline font-sans tabular-nums">
              Staff ({sharedProfileState.profile?.staff?.length || 3})
            </span>
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                sharedProfileState.wsConnected
                  ? 'bg-neutral-900 dark:bg-white'
                  : 'bg-neutral-400'
              }`}
            />
          </motion.button>

          {/* Download & Install on Phone Action */}
          <motion.button
            whileTap={{ scale: 0.94 }}
            onClick={() => setShowDownloadModal(true)}
            title="Download Touchline Coach to Android Phone or Generate APK"
            aria-label="Download App onto Phone"
            className="h-9 flex items-center gap-1.5 px-2.5 sm:px-3 rounded-full text-[11px] font-bold tracking-tight bg-black/[0.04] dark:bg-white/[0.06] hover:bg-black/[0.08] dark:hover:bg-white/[0.12] border border-black/[0.07] dark:border-white/[0.1] text-black dark:text-white cursor-pointer transition-colors"
          >
            <Smartphone className="w-3.5 h-3.5 text-neutral-600 dark:text-neutral-300" />
            <span className="hidden sm:inline font-sans">Install App</span>
          </motion.button>

          {/* Profile & Settings Trigger Icon */}
          <motion.button
            whileTap={{ scale: 0.92 }}
            onClick={() => setShowProfileDrawer(true)}
            aria-label="Open Settings and Profile"
            className="w-9 h-9 rounded-full bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/[0.09] dark:hover:bg-white/[0.14] border border-black/[0.08] dark:border-white/[0.12] flex items-center justify-center transition-colors cursor-pointer text-black dark:text-white"
          >
            <User className="w-4 h-4" />
          </motion.button>
        </div>
      </header>

      {/* NON-BLOCKING CLOUD SIGN-IN STRIP (Offline edits remain saved locally) */}
      {authState.isAuthReady &&
        !authState.user &&
        syncStatus.isOnline &&
        !authBannerDismissed &&
        !showLaunchSplash && (
          <div className="print:hidden px-4 py-2 bg-neutral-100 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 text-xs flex items-center justify-between gap-2 z-20">
            <span className="text-neutral-700 dark:text-neutral-300 truncate">
              {syncStatus.queuedCount > 0
                ? `${syncStatus.queuedCount} local edit${syncStatus.queuedCount === 1 ? '' : 's'} queued on device. Sign in to sync to Cloud.`
                : 'Working on device storage. Sign in with Google to enable Cloud Squad sync.'}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                disabled={authState.isSigningIn}
                className="px-2.5 py-1 rounded-lg bg-black text-white dark:bg-white dark:text-black font-bold text-[11px] uppercase tracking-wider cursor-pointer disabled:opacity-50 flex items-center gap-1 whitespace-nowrap"
              >
                <LogIn className="w-3 h-3 shrink-0" />
                <span className="hidden sm:inline">
                  {authState.isSigningIn ? 'Signing In...' : 'Sign in to Cloud Sync'}
                </span>
                <span className="sm:hidden">
                  {authState.isSigningIn ? 'Signing In...' : 'Sign in'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setAuthBannerDismissed(true)}
                aria-label="Dismiss Cloud Sign-In Banner"
                className="p-1 rounded-lg text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

      {/* REMOTE SYNC LIVE NOTIFICATION BANNER */}
      <AnimatePresence>
        {sharedProfileState.recentToast && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.2 }}
            className="print:hidden px-4 py-2 bg-black dark:bg-white text-white dark:text-black border-b border-neutral-800 dark:border-neutral-200 text-xs font-bold flex items-center justify-between shadow-lg z-20"
          >
            <div className="flex items-center gap-2 truncate">
              <span className="w-2 h-2 rounded-full bg-white dark:bg-black animate-ping" />
              <span className="truncate">
                <span className="underline decoration-neutral-400">
                  {sharedProfileState.recentToast.authorName} ({sharedProfileState.recentToast.authorRole})
                </span>{' '}
                synced: {sharedProfileState.recentToast.message}
              </span>
            </div>
            <button
              onClick={() => setShowSharedProfileModal(true)}
              className="ml-2 text-[10px] uppercase font-mono px-2 py-0.5 rounded-full border border-white/20 dark:border-black/20 hover:bg-white/10 dark:hover:bg-black/10 cursor-pointer shrink-0"
            >
              View Staff
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* MAIN VIEWPORT WITH FLUID ANIMATE PRESENCE TRANSITIONS */}
      <main className="flex-1 flex flex-col relative overflow-y-auto overflow-x-hidden pb-[calc(4.25rem+env(safe-area-inset-bottom,0px))] print:overflow-visible print:pb-0 print:block">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14 }}
            className="flex-1 flex flex-col print:block"
          >
            {activeTab === 'sessions' && (
              <SessionsBoundary>
                <SessionsAndActivitiesTab
                  sessions={sessions}
                  activities={activities}
                  players={players}
                  activeTeam={activeTeam}
                  availableTeams={availableTeams}
                  onTeamChange={setActiveTeam}
                  onSaveSession={handleSaveSession}
                  onSaveMultipleSessions={handleSaveMultipleSessions}
                  onSaveSessionsBatch={handleSaveSessionsBatch}
                  onDeleteSession={handleDeleteSession}
                  onSaveActivity={handleSaveActivity}
                  onDeleteActivity={handleDeleteActivity}
                  onOpenLiveTimerForSession={handleOpenLiveTimerForSession}
                />
              </SessionsBoundary>
            )}

            {activeTab === 'squad' && (
              <SquadBoundary>
                <SquadTab
                  players={players}
                  sessions={sessions}
                  activities={activities}
                  activeTeam={activeTeam}
                  availableTeams={availableTeams}
                  onSavePlayer={handleSavePlayer}
                  onArchiveToggle={handleArchivePlayerToggle}
                  onBulkArchiveToggle={handleBulkArchivePlayers}
                />
              </SquadBoundary>
            )}

            {activeTab === 'tactics' && (
              <TacticsBoundary>
                <TacticsBoardTab
                  players={players}
                  sessions={sessions}
                  activities={activities}
                  activeTeam={activeTeam}
                  availableTeams={availableTeams}
                  onTeamChange={setActiveTeam}
                  savedPlays={tacticalPlays}
                  onSavePlays={handleSaveTacticalPlays}
                  onSharePlayToChat={handleSharePlayToChat}
                />
              </TacticsBoundary>
            )}

            {activeTab === 'timer' && (
              <LiveTimerBoundary>
                <LiveTimerTab
                  sessions={sessions}
                  activities={activities}
                  players={players}
                  activeTeam={activeTeam}
                  selectedSessionId={timerTargetSessionId}
                  selectedActivityId={timerTargetActivityId}
                  onSelectSessionId={setTimerTargetSessionId}
                  onSelectActivityId={setTimerTargetActivityId}
                  onSaveSessionResults={handleSaveLiveResults}
                  onSaveSession={handleSaveSession}
                  onEnsureActivity={handleSaveActivity}
                />
              </LiveTimerBoundary>
            )}

            {activeTab === 'reports' && (
              <ReportsBoundary>
                <ReportsTab
                  sessions={sessions}
                  players={players}
                  activities={activities}
                  coachProfile={coachProfile}
                  activeTeam={activeTeam}
                  onRestoreBackup={handleRestoreBackup}
                  onImportCsvData={handleImportCsvData}
                />
              </ReportsBoundary>
            )}

            {activeTab === 'chat' && (
              <ChatBoundary>
                <ChatTab onOpenSharedProfile={() => setShowSharedProfileModal(true)} />
              </ChatBoundary>
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* APPLE DOCK-STYLE FLOATING BOTTOM NAVIGATION (Hides on mobile scroll down past heading, restores on scroll up) */}
      <nav
        aria-label="Bottom Navigation"
        className={`fixed bottom-0 inset-x-0 z-30 apple-glass bg-white/92 dark:bg-[#050505]/92 border-t border-black/[0.08] dark:border-white/[0.1] px-3 pt-1 pb-[max(env(safe-area-inset-bottom,0px),0.45rem)] flex items-center justify-around print:hidden select-none transition-transform duration-300 ${
          isBottomNavVisible ? 'translate-y-0' : 'translate-y-full pointer-events-none'
        }`}
      >
        <div className="w-full max-w-lg mx-auto flex items-center justify-around">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <motion.button
                key={item.id}
                whileTap={{ scale: 0.90 }}
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col items-center justify-center py-1.5 px-2 sm:px-3 rounded-2xl transition-colors cursor-pointer min-w-[48px] min-h-[44px] ${
                  isActive
                    ? 'text-black dark:text-white font-semibold'
                    : 'text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-300 font-normal'
                }`}
              >
                {isActive && (
                  <motion.div
                    layoutId="apple-nav-pill"
                    transition={{ type: 'spring', stiffness: 450, damping: 35 }}
                    className="absolute inset-0 bg-black/[0.07] dark:bg-white/[0.12] border border-black/[0.06] dark:border-white/[0.08] rounded-2xl -z-10"
                  />
                )}
                <Icon
                  strokeWidth={isActive ? 2.35 : 1.75}
                  className={`w-[18px] h-[18px] mb-1 transition-transform ${isActive ? 'scale-105' : ''}`}
                />
                <span className="text-[10.5px] font-medium tracking-tight">{item.label}</span>
              </motion.button>
            );
          })}
        </div>
      </nav>

      {/* PROFILE & SETTINGS RIGHT-HAND SLIDE-OVER DRAWER */}
      <ProfileDrawer
        isOpen={showProfileDrawer}
        onClose={() => setShowProfileDrawer(false)}
        coachProfile={coachProfile}
        onSaveProfile={(prof) => {
          setCoachProfile(prof);
          storageService.saveCoachProfile(prof);
          sharedProfileService.syncActiveStaffFromCoachProfile(prof);
        }}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        deviceFrameMode={deviceFrameMode}
        onSetDeviceFrameMode={handleSetDeviceFrameMode}
        syncStatus={syncStatus}
        onTriggerSync={() => syncService.triggerSync()}
        onReopenOnboarding={() => {
          setOnboardingSeedProfile(coachProfile);
          setOnboardingInstanceKey((k) => k + 1);
          setShowOnboarding(true);
        }}
        onCreateNewProfile={() => {
          setOnboardingSeedProfile({
            ...DEFAULT_COACH_PROFILE,
            id: `coach_cdbs_${Date.now()}`,
            shareCode: `TL-${Math.floor(1000 + Math.random() * 9000)}`,
          });
          setOnboardingInstanceKey((k) => k + 1);
          setShowOnboarding(true);
        }}
        onResetData={handleResetData}
        onOpenDownloadModal={() => setShowDownloadModal(true)}
        onOpenSharedProfile={() => setShowSharedProfileModal(true)}
        onSwitchCoachDatabase={(coachId) => {
          setPlayers(storageService.getPlayers());
          setSessions(storageService.getSessions());
          setActivities(storageService.getActivities());
          const prof = storageService.getCoachProfile();
          setCoachProfile(prof);
          if (prof.activeTeam) {
            setActiveTeam(prof.activeTeam);
          }
        }}
        onDeleteCoachDatabase={(deletedCoachId) => {
          setPlayers(storageService.getPlayers());
          setSessions(storageService.getSessions());
          setActivities(storageService.getActivities());
          const prof = storageService.getCoachProfile();
          setCoachProfile(prof);
          if (prof.activeTeam) {
            setActiveTeam(prof.activeTeam);
          }
        }}
        onReplayLaunchIntro={() => setShowLaunchSplash(true)}
      />


      {/* SHARED COACHING STAFF & PROFILE MODAL */}
      <SharedProfileModal
        isOpen={showSharedProfileModal}
        onClose={() => {
          setShowSharedProfileModal(false);
          setPendingJoinCode(null);
        }}
        initialJoinCode={pendingJoinCode}
        coachProfile={coachProfile}
        onRefreshData={() => {
          const updatedPlayers = storageService.getPlayers();
          const updatedSessions = storageService.getSessions();
          const updatedActivities = storageService.getActivities();
          const prof = storageService.getCoachProfile();
          setPlayers(updatedPlayers);
          setSessions(updatedSessions);
          setActivities(updatedActivities);
          setCoachProfile(prof);
          setShowOnboarding(false);
          const teamFilter = storageService.getActiveTeamFilter() || prof.activeTeam || 'All Teams';
          setActiveTeam(teamFilter);
        }}
      />

      {/* DOWNLOAD APP ONTO PHONE & ANDROID APK MODAL */}
      <DownloadAppModal
        isOpen={showDownloadModal}
        onClose={() => setShowDownloadModal(false)}
        pwaState={pwaState}
      />

      {/* GUIDED FIRST-INSTALL ONBOARDING WIZARD */}
      {showOnboarding && (
        <OnboardingWizard
          key={onboardingInstanceKey}
          initialProfile={onboardingSeedProfile}
          onComplete={handleOnboardingComplete}
          onSkip={handleSkipOnboarding}
        />
      )}

      {/* FIRST-TIME LAUNCH ANIMATION */}
      <AnimatePresence>
        {showLaunchSplash && (
          <LaunchSplash
            positioning={deviceFrameMode === 'none' ? 'fixed' : 'absolute'}
            onFinish={handleFinishLaunchSplash}
          />
        )}
      </AnimatePresence>
    </div>
  );

  // If iPhone 14 Pro Max frame simulator is selected
  if (deviceFrameMode === 'iphone14promax') {
    return (
      <MotionConfig reducedMotion="user">
        <div className="min-h-screen bg-neutral-950 print:bg-white flex items-center justify-center p-2 sm:p-6 print:p-0 print:block print:min-h-0 select-none">
          <div className="w-full max-w-[430px] h-[932px] print:max-w-none print:h-auto bg-black print:bg-white rounded-[54px] print:rounded-none border-[12px] print:border-0 border-neutral-800 shadow-2xl print:shadow-none overflow-hidden print:overflow-visible flex flex-col print:block relative ring-1 ring-neutral-700 print:ring-0 [transform:translateZ(0)] print:[transform:none]">
            {/* Apple iPhone 14 Pro Max Dynamic Island Status Bar */}
            <div className="print:hidden h-12 bg-black px-7 flex items-center justify-between text-[13px] font-semibold text-white select-none shrink-0 z-50 relative">
              <span className="font-mono">9:41</span>
              {/* Center Dynamic Island pill */}
              <div className="absolute left-1/2 -translate-x-1/2 top-2.5 w-28 h-7 bg-black rounded-full border border-neutral-800 flex items-center justify-between px-2.5 shadow-inner">
                <div className="w-2.5 h-2.5 bg-neutral-950 rounded-full border border-neutral-800/80" />
                <div className="w-2.5 h-2.5 bg-neutral-900 rounded-full" />
              </div>
              <div className="flex items-center gap-1.5 text-xs font-mono">
                <span>5G</span>
                <div className="w-5 h-2.5 border border-white rounded-xs p-0.5 flex items-center">
                  <div className="w-full h-full bg-white rounded-2xs" />
                </div>
              </div>
            </div>

            {/* App container within iPhone frame */}
            <div className="flex-1 overflow-y-auto print:overflow-visible relative flex flex-col print:block">
              {appContent}
            </div>

            {/* iOS Home Indicator */}
            <div className="print:hidden h-6 bg-black flex items-center justify-center shrink-0 z-50">
              <div className="w-36 h-1 bg-white/60 rounded-full" />
            </div>
          </div>
        </div>
      </MotionConfig>
    );
  }

  // If Android Frame mode is enabled, wrap in an Android device shell
  if (deviceFrameMode === 'android') {
    return (
      <MotionConfig reducedMotion="user">
        <div className="min-h-screen bg-neutral-900 print:bg-white flex items-center justify-center p-2 sm:p-6 print:p-0 print:block print:min-h-0 select-none">
          <div className="w-full max-w-[420px] h-[860px] print:max-w-none print:h-auto bg-black print:bg-white rounded-[48px] print:rounded-none border-[10px] print:border-0 border-neutral-800 shadow-2xl print:shadow-none overflow-hidden print:overflow-visible flex flex-col print:block relative ring-1 ring-neutral-700 print:ring-0 [transform:translateZ(0)] print:[transform:none]">
            {/* Android Status Bar */}
            <div className="print:hidden h-7 bg-neutral-950 px-6 flex items-center justify-between text-[11px] font-mono text-neutral-400 select-none shrink-0 z-50">
              <span>09:41</span>
              {/* Center camera punch hole */}
              <div className="w-3.5 h-3.5 bg-black rounded-full border border-neutral-800" />
              <div className="flex items-center gap-1.5">
                <span>5G</span>
                <span>100%</span>
              </div>
            </div>

            {/* App container within Android frame */}
            <div className="flex-1 overflow-y-auto print:overflow-visible relative flex flex-col print:block">
              {appContent}
            </div>

            {/* Android Bottom Navigation Pill */}
            <div className="print:hidden h-4 bg-neutral-950 flex items-center justify-center shrink-0 z-50">
              <div className="w-32 h-1 bg-neutral-600 rounded-full" />
            </div>
          </div>
        </div>
      </MotionConfig>
    );
  }

  return <MotionConfig reducedMotion="user">{appContent}</MotionConfig>;
}
