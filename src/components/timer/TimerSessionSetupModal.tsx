import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Activity,
  ActivityUnit,
  Player,
  Session,
  WinningRule,
} from '../../types/coach';
import {
  buildDefaultTimerSessionTitle,
  buildTimerCreatedActivity,
  buildTimerCreatedSession,
  formatDisplaySessionDate,
} from '../../utils/liveTimerHelpers';
import { sharedProfileService } from '../../services/sharedProfileService';
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Plus,
  Search,
  X,
} from 'lucide-react';

export type TimerSetupModalTab = 'new_session' | 'continue_existing' | 'new_activity';

interface TimerSessionSetupModalProps {
  isOpen: boolean;
  initialTab?: TimerSetupModalTab;
  onClose: () => void;
  activities: Activity[];
  sessions: Session[];
  players: Player[];
  activeTeam: string;
  availableTeams: string[];
  selectedActivityId: string;
  selectedSessionId: string;
  excludedPlayerIds: Set<string>;
  onCreateSession: (session: Session, selectedPlayerIds: Set<string>, activityId: string) => void;
  onSelectExistingSession: (session: Session, selectedPlayerIds: Set<string>) => void;
  onCreateActivity: (activity: Activity, keepModalOnNewSession: boolean) => void;
}

const DEFAULT_PLAYER_PREVIEW_LIMIT = 6;

export const TimerSessionSetupModal: React.FC<TimerSessionSetupModalProps> = ({
  isOpen,
  initialTab = 'new_session',
  onClose,
  activities,
  sessions,
  players,
  activeTeam,
  availableTeams,
  selectedActivityId,
  selectedSessionId,
  excludedPlayerIds,
  onCreateSession,
  onSelectExistingSession,
  onCreateActivity,
}) => {
  const todayIso = new Date().toISOString().split('T')[0];

  const teamOptions = useMemo(() => {
    const merged = Array.from(
      new Set(
        [
          ...(activeTeam && activeTeam !== 'All Teams' ? [activeTeam] : []),
          ...availableTeams,
          ...players.map((p) => p.team),
          ...sessions.map((s) => s.team),
        ].filter((t) => Boolean(t) && t !== 'All Teams')
      )
    );
    return merged.length > 0 ? merged : ['CDBS'];
  }, [activeTeam, availableTeams, players, sessions]);

  const activeActivities = useMemo(
    () => activities.filter((a) => !a.deletedAt),
    [activities]
  );

  const [modalTab, setModalTab] = useState<TimerSetupModalTab>(initialTab);
  const [returnToNewSessionAfterActivity, setReturnToNewSessionAfterActivity] =
    useState<boolean>(false);

  // New Session fields
  const [draftActivityId, setDraftActivityId] = useState<string>('');
  const [draftDate, setDraftDate] = useState<string>(todayIso);
  const [draftTitle, setDraftTitle] = useState<string>('');
  const [hasCustomTitle, setHasCustomTitle] = useState<boolean>(false);
  const [draftTeam, setDraftTeam] = useState<string>(teamOptions[0]);
  const [draftNotes, setDraftNotes] = useState<string>('');
  const [showNotes, setShowNotes] = useState<boolean>(false);

  // Player Checklist state (shared by New session & Continue existing)
  const [playerSearch, setPlayerSearch] = useState<string>('');
  const [showAllPlayers, setShowAllPlayers] = useState<boolean>(false);
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<Set<string>>(() => new Set());

  // Continue Existing state
  const [existingSearch, setExistingSearch] = useState<string>('');
  const [chosenExistingId, setChosenExistingId] = useState<string>('');

  // New Activity fields
  const [newActName, setNewActName] = useState<string>('');
  const [newActCategory, setNewActCategory] =
    useState<Activity['category']>('Speed & Agility');
  const [newActUnit, setNewActUnit] = useState<ActivityUnit>('seconds');
  const [newActWinningRule, setNewActWinningRule] =
    useState<WinningRule>('lower_is_better');
  const [newActBaseline, setNewActBaseline] = useState<string>('');
  const [newActDescription, setNewActDescription] = useState<string>('');
  const [activityError, setActivityError] = useState<string | null>(null);

  const resolvedActivityName = (actId: string) => {
    if (actId === 'act_beep_test') return '20m Beep Test';
    return activeActivities.find((a) => a.id === actId)?.name || 'Quick Stopwatch';
  };

  // Initialize modal state cleanly when opened
  useEffect(() => {
    if (!isOpen) return;
    setModalTab(initialTab);
    setReturnToNewSessionAfterActivity(false);
    setActivityError(null);

    const initialTeam =
      activeTeam && activeTeam !== 'All Teams' && teamOptions.includes(activeTeam)
        ? activeTeam
        : teamOptions[0];
    setDraftTeam(initialTeam);

    const fallbackActId =
      selectedActivityId ||
      activeActivities[0]?.id ||
      'act_beep_test';
    setDraftActivityId(fallbackActId);
    setDraftDate(todayIso);
    setHasCustomTitle(false);
    setDraftTitle(
      buildDefaultTimerSessionTitle(resolvedActivityName(fallbackActId), todayIso)
    );
    setDraftNotes('');
    setShowNotes(false);
    setPlayerSearch('');
    setShowAllPlayers(false);

    const teamRoster = players.filter(
      (p) => !p.isArchived && (initialTeam === 'All Teams' || p.team === initialTeam)
    );
    setSelectedPlayerIds(
      new Set(
        teamRoster
          .filter((p) => !excludedPlayerIds.has(p.id) && !p.isInjured)
          .map((p) => p.id)
      )
    );

    const activeSessionsSorted = [...sessions]
      .filter((s) => !s.deletedAt)
      .sort((a, b) => b.date.localeCompare(a.date));
    const initialExisting =
      activeSessionsSorted.find((s) => s.id === selectedSessionId)?.id ||
      activeSessionsSorted[0]?.id ||
      '';
    setChosenExistingId(initialExisting);
    setExistingSearch('');

    setNewActName('');
    setNewActCategory('Speed & Agility');
    setNewActUnit('seconds');
    setNewActWinningRule('lower_is_better');
    setNewActBaseline('');
    setNewActDescription('');
  }, [isOpen, initialTab]);

  // Keep auto-title synchronized with Activity + Date until coach types custom title
  useEffect(() => {
    if (!isOpen || hasCustomTitle) return;
    setDraftTitle(
      buildDefaultTimerSessionTitle(resolvedActivityName(draftActivityId), draftDate)
    );
  }, [draftActivityId, draftDate, hasCustomTitle, isOpen, activeActivities]);

  const teamRoster = useMemo(
    () =>
      players
        .filter((p) => !p.isArchived && (!draftTeam || p.team === draftTeam))
        .sort((a, b) => a.shirtNumber - b.shirtNumber),
    [players, draftTeam]
  );

  const filteredRoster = useMemo(() => {
    const q = playerSearch.trim().toLowerCase();
    if (!q) return teamRoster;
    return teamRoster.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        String(p.shirtNumber).includes(q) ||
        p.position.toLowerCase().includes(q)
    );
  }, [teamRoster, playerSearch]);

  const visibleRoster = useMemo(() => {
    if (showAllPlayers || playerSearch.trim().length > 0) {
      return filteredRoster;
    }
    return filteredRoster.slice(0, DEFAULT_PLAYER_PREVIEW_LIMIT);
  }, [filteredRoster, showAllPlayers, playerSearch]);

  const selectedInRosterCount = useMemo(
    () => teamRoster.filter((p) => selectedPlayerIds.has(p.id)).length,
    [teamRoster, selectedPlayerIds]
  );

  const availableExistingSessions = useMemo(() => {
    const q = existingSearch.trim().toLowerCase();
    return [...sessions]
      .filter((s) => {
        if (s.deletedAt) return false;
        if (q) {
          return (
            s.title.toLowerCase().includes(q) ||
            s.date.toLowerCase().includes(q) ||
            s.team.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) =>
        b.date !== a.date
          ? b.date.localeCompare(a.date)
          : (b.updatedAt || '').localeCompare(a.updatedAt || '')
      );
  }, [sessions, existingSearch]);

  const handleTeamChange = (nextTeam: string) => {
    setDraftTeam(nextTeam);
    const nextRoster = players.filter((p) => !p.isArchived && p.team === nextTeam);
    setSelectedPlayerIds(
      new Set(nextRoster.filter((p) => !p.isInjured).map((p) => p.id))
    );
  };

  const togglePlayer = (playerId: string) => {
    setSelectedPlayerIds((prev) => {
      const next = new Set(prev);
      if (next.has(playerId)) next.delete(playerId);
      else next.add(playerId);
      return next;
    });
  };

  const handleSelectAllPlayers = () => {
    setSelectedPlayerIds(new Set(teamRoster.map((p) => p.id)));
  };

  const handleClearPlayers = () => {
    setSelectedPlayerIds(new Set());
  };

  const handleSubmitNewSession = (e: React.FormEvent) => {
    e.preventDefault();
    const staff = sharedProfileService.getState().activeStaff;
    const newSession = buildTimerCreatedSession({
      title: draftTitle,
      date: draftDate,
      team: draftTeam,
      activityName: resolvedActivityName(draftActivityId),
      notes: draftNotes,
      allTeamPlayers: teamRoster,
      selectedPlayerIds,
      coachName: staff?.name || 'Head Coach',
      coachRole: staff?.role || 'Lead Academy Coach',
    });
    onCreateSession(newSession, selectedPlayerIds, draftActivityId);
    onClose();
  };

  const handleSubmitContinueExisting = (e: React.FormEvent) => {
    e.preventDefault();
    const picked = sessions.find((s) => s.id === chosenExistingId && !s.deletedAt);
    if (!picked) return;
    onSelectExistingSession(picked, selectedPlayerIds);
    onClose();
  };

  const handleSubmitNewActivity = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newActName.trim();
    if (!trimmed) {
      setActivityError('Please enter an activity name.');
      return;
    }

    const parsedBaseline = parseFloat(newActBaseline);
    const created = buildTimerCreatedActivity({
      name: trimmed,
      category: newActCategory,
      unit: newActUnit,
      winningRule: newActWinningRule,
      description: newActDescription,
      team: draftTeam,
      baselineBenchmark:
        !Number.isNaN(parsedBaseline) && parsedBaseline > 0 ? parsedBaseline : undefined,
    });

    const keepOpenInSession = returnToNewSessionAfterActivity;
    onCreateActivity(created, keepOpenInSession);

    if (keepOpenInSession) {
      setDraftActivityId(created.id);
      setHasCustomTitle(false);
      setDraftTitle(buildDefaultTimerSessionTitle(created.name, draftDate));
      setReturnToNewSessionAfterActivity(false);
      setModalTab('new_session');
    } else {
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="timer-session-setup-title"
          data-testid="timer-session-setup-modal"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/75 backdrop-blur-xs"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.16 }}
            className="relative z-10 w-full max-w-2xl max-h-[92vh] flex flex-col bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-3xl shadow-2xl overflow-hidden text-black dark:text-white"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-5 sm:px-6 pt-5 pb-3">
              <h2
                id="timer-session-setup-title"
                className="text-lg sm:text-xl font-black tracking-tight text-black dark:text-white"
              >
                Session setup
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close session setup"
                className="p-1.5 rounded-xl text-neutral-500 hover:text-black dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-900 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Segmented Mode Switcher: New session | Continue existing | New activity */}
            <div className="px-5 sm:px-6 pb-4">
              <div
                role="tablist"
                aria-label="Timer Setup Mode"
                className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={modalTab === 'new_session'}
                  data-testid="modal-tab-new-session"
                  onClick={() => {
                    setReturnToNewSessionAfterActivity(false);
                    setModalTab('new_session');
                  }}
                  className={`py-2 px-2 sm:px-3 rounded-xl text-xs sm:text-sm font-black transition-colors cursor-pointer whitespace-nowrap ${
                    modalTab === 'new_session'
                      ? 'bg-black text-white dark:bg-white dark:text-black shadow-xs'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
                  }`}
                >
                  New session
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={modalTab === 'continue_existing'}
                  data-testid="modal-tab-continue-existing"
                  onClick={() => {
                    setReturnToNewSessionAfterActivity(false);
                    setModalTab('continue_existing');
                  }}
                  className={`py-2 px-2 sm:px-3 rounded-xl text-xs sm:text-sm font-black transition-colors cursor-pointer whitespace-nowrap ${
                    modalTab === 'continue_existing'
                      ? 'bg-black text-white dark:bg-white dark:text-black shadow-xs'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
                  }`}
                >
                  Continue existing
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={modalTab === 'new_activity'}
                  data-testid="modal-tab-new-activity"
                  onClick={() => {
                    setReturnToNewSessionAfterActivity(false);
                    setModalTab('new_activity');
                  }}
                  className={`py-2 px-2 sm:px-3 rounded-xl text-xs sm:text-sm font-black transition-colors cursor-pointer whitespace-nowrap ${
                    modalTab === 'new_activity'
                      ? 'bg-black text-white dark:bg-white dark:text-black shadow-xs'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
                  }`}
                >
                  New activity
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-5 sm:px-6 pb-4">
              {modalTab === 'new_session' && (
                <form
                  id="timer-new-session-form"
                  onSubmit={handleSubmitNewSession}
                  className="space-y-4"
                >
                  {/* 2x2 Primary Fields Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="timer-setup-activity"
                          className="text-xs font-bold text-neutral-600 dark:text-neutral-400"
                        >
                          Activity
                        </label>
                        <button
                          type="button"
                          data-testid="inline-new-activity-link"
                          onClick={() => {
                            setReturnToNewSessionAfterActivity(true);
                            setModalTab('new_activity');
                          }}
                          className="text-[11px] font-black uppercase tracking-wider text-black dark:text-white hover:underline cursor-pointer flex items-center gap-0.5"
                        >
                          <Plus className="w-3 h-3" /> New activity
                        </button>
                      </div>
                      <select
                        id="timer-setup-activity"
                        value={draftActivityId}
                        onChange={(e) => setDraftActivityId(e.target.value)}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-sm font-semibold text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
                      >
                        {!activeActivities.some(
                          (a) => a.unit === 'level-shuttle' || a.id === 'act_beep_test'
                        ) && (
                          <option value="act_beep_test">20m Beep Test (level-shuttle)</option>
                        )}
                        {activeActivities.map((act) => (
                          <option key={act.id} value={act.id}>
                            {act.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="timer-setup-date"
                          className="text-xs font-bold text-neutral-600 dark:text-neutral-400"
                        >
                          Date
                        </label>
                        <span className="text-[11px] font-mono text-neutral-500">
                          {formatDisplaySessionDate(draftDate)}
                        </span>
                      </div>
                      <div className="relative">
                        <Calendar className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="timer-setup-date"
                          type="date"
                          value={draftDate}
                          onChange={(e) => setDraftDate(e.target.value || todayIso)}
                          className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-sm font-semibold text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="timer-setup-title"
                        className="block text-xs font-bold text-neutral-600 dark:text-neutral-400 mb-1.5"
                      >
                        Session title
                      </label>
                      <input
                        id="timer-setup-title"
                        type="text"
                        value={draftTitle}
                        onChange={(e) => {
                          setHasCustomTitle(true);
                          setDraftTitle(e.target.value);
                        }}
                        placeholder="e.g. 20m Sprint · 26 Nov"
                        required
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-sm font-semibold text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="timer-setup-team"
                        className="block text-xs font-bold text-neutral-600 dark:text-neutral-400 mb-1.5"
                      >
                        Team
                      </label>
                      <select
                        id="timer-setup-team"
                        value={draftTeam}
                        onChange={(e) => handleTeamChange(e.target.value)}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-sm font-semibold text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
                      >
                        {teamOptions.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Players Selection Section */}
                  <div className="pt-1 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-black text-black dark:text-white">
                        Players
                      </span>
                      <span className="text-xs font-mono text-neutral-500 dark:text-neutral-400 tabular-nums">
                        {selectedInRosterCount} of {teamRoster.length} selected
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={playerSearch}
                          onChange={(e) => setPlayerSearch(e.target.value)}
                          placeholder="Search players"
                          aria-label="Search players"
                          className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-xs sm:text-sm font-medium text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleSelectAllPlayers}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border border-neutral-300 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 hover:border-black dark:hover:border-white text-xs font-bold text-black dark:text-white cursor-pointer shrink-0 transition-colors"
                      >
                        Select all
                      </button>
                      <button
                        type="button"
                        onClick={handleClearPlayers}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl border border-neutral-300 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 hover:border-black dark:hover:border-white text-xs font-bold text-neutral-600 dark:text-neutral-300 cursor-pointer shrink-0 transition-colors"
                      >
                        Clear
                      </button>
                    </div>

                    {filteredRoster.length === 0 ? (
                      <div className="py-5 text-center text-xs text-neutral-500 bg-neutral-50 dark:bg-neutral-900/60 rounded-xl border border-neutral-200 dark:border-neutral-800">
                        {teamRoster.length === 0
                          ? `No active players in ${draftTeam}.`
                          : 'No players match your search.'}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {visibleRoster.map((player) => {
                          const isChecked = selectedPlayerIds.has(player.id);
                          return (
                            <button
                              key={player.id}
                              type="button"
                              aria-pressed={isChecked}
                              onClick={() => togglePlayer(player.id)}
                              className={`min-h-[42px] px-3 py-2 rounded-xl border flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
                                isChecked
                                  ? 'bg-neutral-100 dark:bg-neutral-900 border-black dark:border-neutral-600 text-black dark:text-white'
                                  : 'bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 text-neutral-500 hover:border-neutral-400 dark:hover:border-neutral-700'
                              }`}
                            >
                              <span
                                className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                                  isChecked
                                    ? 'bg-black border-black text-white dark:bg-white dark:border-white dark:text-black'
                                    : 'border-neutral-400 dark:border-neutral-600 bg-transparent'
                                }`}
                              >
                                {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                              </span>
                              <span className="px-1.5 py-0.5 rounded-md bg-black text-white dark:bg-white dark:text-black font-mono font-black text-[11px] shrink-0">
                                #{player.shirtNumber}
                              </span>
                              <span className="text-xs sm:text-sm font-bold truncate flex-1">
                                {player.name}
                              </span>
                              {player.isInjured && (
                                <span
                                  className="text-[10px] font-mono font-bold uppercase text-neutral-500 shrink-0"
                                  title={player.medicalNote || 'Injured'}
                                >
                                  INJ
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {filteredRoster.length > DEFAULT_PLAYER_PREVIEW_LIMIT &&
                      playerSearch.trim().length === 0 && (
                        <button
                          type="button"
                          onClick={() => setShowAllPlayers((prev) => !prev)}
                          className="text-xs font-bold underline text-neutral-700 dark:text-neutral-300 hover:text-black dark:hover:text-white cursor-pointer"
                        >
                          {showAllPlayers
                            ? 'Show fewer players'
                            : `Show all ${filteredRoster.length} players`}
                        </button>
                      )}
                  </div>

                  {/* Collapsible Notes (optional) */}
                  <div className="border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden bg-neutral-50 dark:bg-neutral-900/50">
                    <button
                      type="button"
                      aria-expanded={showNotes}
                      onClick={() => setShowNotes((prev) => !prev)}
                      className="w-full px-4 py-2.5 flex items-center justify-between text-xs sm:text-sm font-bold text-black dark:text-white cursor-pointer"
                    >
                      <span>
                        Notes{' '}
                        <span className="font-normal text-neutral-500">(optional)</span>
                      </span>
                      {showNotes ? (
                        <ChevronUp className="w-4 h-4 text-neutral-500" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-neutral-500" />
                      )}
                    </button>
                    {showNotes && (
                      <div className="px-4 pb-3">
                        <textarea
                          value={draftNotes}
                          onChange={(e) => setDraftNotes(e.target.value)}
                          placeholder="Session focus, surface conditions, rest intervals..."
                          rows={2}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 text-xs font-medium text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
                        />
                      </div>
                    )}
                  </div>
                </form>
              )}

              {modalTab === 'continue_existing' && (
                <form
                  id="timer-continue-session-form"
                  onSubmit={handleSubmitContinueExisting}
                  className="space-y-4"
                >
                  <div className="relative">
                    <Search className="w-4 h-4 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={existingSearch}
                      onChange={(e) => setExistingSearch(e.target.value)}
                      placeholder="Search existing sessions by title, date, or team..."
                      className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-xs sm:text-sm font-medium text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
                    />
                  </div>

                  {availableExistingSessions.length === 0 ? (
                    <div className="py-10 text-center space-y-3 bg-neutral-50 dark:bg-neutral-900/50 rounded-2xl border border-neutral-200 dark:border-neutral-800">
                      <p className="text-xs font-semibold text-neutral-500">
                        No matching sessions found yet.
                      </p>
                      <button
                        type="button"
                        onClick={() => setModalTab('new_session')}
                        className="px-4 py-2 rounded-xl bg-black dark:bg-white text-white dark:text-black text-xs font-black uppercase tracking-wider cursor-pointer"
                      >
                        Create New Session
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                      {availableExistingSessions.map((sess) => {
                        const isChosen = sess.id === chosenExistingId;
                        const resultsCount = (sess.results || []).filter(
                          (r) => !r.isInvalid
                        ).length;
                        const presentCount = Object.values(sess.attendance || {}).filter(
                          (st) => st === 'Available'
                        ).length;

                        return (
                          <button
                            key={sess.id}
                            type="button"
                            onClick={() => setChosenExistingId(sess.id)}
                            className={`w-full p-3.5 rounded-2xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                              isChosen
                                ? 'bg-black text-white dark:bg-white dark:text-black border-black dark:border-white shadow-sm'
                                : 'bg-neutral-50 dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 hover:border-black dark:hover:border-white text-black dark:text-white'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-sm font-black truncate">{sess.title}</div>
                              <div
                                className={`text-[11px] font-mono mt-0.5 flex flex-wrap items-center gap-2 ${
                                  isChosen
                                    ? 'text-neutral-300 dark:text-neutral-700'
                                    : 'text-neutral-500'
                                }`}
                              >
                                <span>{formatDisplaySessionDate(sess.date)}</span>
                                <span>• {sess.team}</span>
                                <span>• {resultsCount} results</span>
                                {presentCount > 0 && <span>• {presentCount} available</span>}
                              </div>
                            </div>
                            <span
                              className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                                isChosen
                                  ? 'bg-white text-black border-white dark:bg-black dark:text-white dark:border-black'
                                  : 'border-neutral-400 dark:border-neutral-600'
                              }`}
                            >
                              {isChosen && <Check className="w-3 h-3 stroke-[3]" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </form>
              )}

              {modalTab === 'new_activity' && (
                <form
                  id="timer-new-activity-form"
                  onSubmit={handleSubmitNewActivity}
                  className="space-y-4"
                >
                  <div>
                    <label
                      htmlFor="timer-new-activity-name"
                      className="block text-xs font-bold text-neutral-600 dark:text-neutral-400 mb-1.5"
                    >
                      Activity name
                    </label>
                    <input
                      id="timer-new-activity-name"
                      type="text"
                      value={newActName}
                      onChange={(e) => {
                        setNewActName(e.target.value);
                        if (activityError) setActivityError(null);
                      }}
                      placeholder="e.g. 30m Flying Sprint or 5-10-5 Agility"
                      required
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-sm font-semibold text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
                    />
                    {activityError && (
                      <p className="mt-1 text-xs font-bold text-neutral-700 dark:text-neutral-300">
                        {activityError}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label
                        htmlFor="timer-new-activity-category"
                        className="block text-xs font-bold text-neutral-600 dark:text-neutral-400 mb-1.5"
                      >
                        Category
                      </label>
                      <select
                        id="timer-new-activity-category"
                        value={newActCategory}
                        onChange={(e) =>
                          setNewActCategory(e.target.value as Activity['category'])
                        }
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-sm font-semibold text-black dark:text-white"
                      >
                        <option value="Speed & Agility">Speed &amp; Agility</option>
                        <option value="Endurance">Endurance</option>
                        <option value="Strength">Strength</option>
                        <option value="Technical">Technical</option>
                        <option value="Subjective">Subjective</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="timer-new-activity-unit"
                        className="block text-xs font-bold text-neutral-600 dark:text-neutral-400 mb-1.5"
                      >
                        Measurement unit
                      </label>
                      <select
                        id="timer-new-activity-unit"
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
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-sm font-semibold text-black dark:text-white"
                      >
                        <option value="seconds">Seconds (s)</option>
                        <option value="minutes">Minutes (min)</option>
                        <option value="level-shuttle">Level–Shuttle (Beep Test)</option>
                        <option value="m">Meters (m)</option>
                        <option value="cm">Centimeters (cm)</option>
                        <option value="reps">Reps</option>
                        <option value="count">Count</option>
                        <option value="points">Points</option>
                        <option value="%">Percent (%)</option>
                        <option value="rating_10">Rating 1-10</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="timer-new-activity-rule"
                        className="block text-xs font-bold text-neutral-600 dark:text-neutral-400 mb-1.5"
                      >
                        Scoring rule
                      </label>
                      <select
                        id="timer-new-activity-rule"
                        value={
                          newActUnit === 'level-shuttle'
                            ? 'higher_is_better'
                            : newActWinningRule
                        }
                        onChange={(e) =>
                          setNewActWinningRule(e.target.value as WinningRule)
                        }
                        disabled={newActUnit === 'level-shuttle'}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-sm font-semibold text-black dark:text-white disabled:opacity-60"
                      >
                        <option value="lower_is_better">Lower is better (Time)</option>
                        <option value="higher_is_better">Higher is better (Score)</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="timer-new-activity-target"
                        className="block text-xs font-bold text-neutral-600 dark:text-neutral-400 mb-1.5"
                      >
                        Baseline target{' '}
                        <span className="font-normal text-neutral-500">(optional)</span>
                      </label>
                      <input
                        id="timer-new-activity-target"
                        type="number"
                        step="any"
                        value={newActBaseline}
                        onChange={(e) => setNewActBaseline(e.target.value)}
                        placeholder={newActUnit === 'seconds' ? 'e.g. 4.85' : 'e.g. 25'}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-sm font-mono font-semibold text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="timer-new-activity-description"
                      className="block text-xs font-bold text-neutral-600 dark:text-neutral-400 mb-1.5"
                    >
                      Protocol notes{' '}
                      <span className="font-normal text-neutral-500">(optional)</span>
                    </label>
                    <textarea
                      id="timer-new-activity-description"
                      value={newActDescription}
                      onChange={(e) => setNewActDescription(e.target.value)}
                      placeholder="Cone layout, timing gates, recovery interval..."
                      rows={2}
                      className="w-full px-3 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-xs sm:text-sm font-medium text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
                    />
                  </div>
                </form>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 sm:px-6 py-4 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="text-xs text-neutral-500 dark:text-neutral-400">
                {modalTab === 'new_activity'
                  ? 'Creates an activity in Sessions & Activities.'
                  : modalTab === 'continue_existing'
                    ? 'Loads an existing session from Activities & Schedule.'
                    : 'Creates a session in Activities & Schedule.'}
              </span>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (modalTab === 'new_activity' && returnToNewSessionAfterActivity) {
                      setReturnToNewSessionAfterActivity(false);
                      setModalTab('new_session');
                      return;
                    }
                    onClose();
                  }}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-xs sm:text-sm font-bold text-black dark:text-white cursor-pointer transition-colors"
                >
                  {modalTab === 'new_activity' && returnToNewSessionAfterActivity
                    ? 'Back'
                    : 'Cancel'}
                </button>

                {modalTab === 'new_session' && (
                  <button
                    type="submit"
                    form="timer-new-session-form"
                    data-testid="save-session-open-timer-btn"
                    className="min-h-[40px] px-5 py-2 rounded-xl bg-black dark:bg-white text-white dark:text-black font-black text-xs sm:text-sm hover:opacity-90 cursor-pointer shadow-sm transition-opacity"
                  >
                    Save session &amp; open timer
                  </button>
                )}

                {modalTab === 'continue_existing' && (
                  <button
                    type="submit"
                    form="timer-continue-session-form"
                    disabled={!chosenExistingId}
                    data-testid="open-existing-session-btn"
                    className="min-h-[40px] px-5 py-2 rounded-xl bg-black dark:bg-white text-white dark:text-black font-black text-xs sm:text-sm hover:opacity-90 disabled:opacity-40 cursor-pointer shadow-sm transition-opacity"
                  >
                    Open session in timer
                  </button>
                )}

                {modalTab === 'new_activity' && (
                  <button
                    type="submit"
                    form="timer-new-activity-form"
                    data-testid="save-timer-activity-btn"
                    className="min-h-[40px] px-5 py-2 rounded-xl bg-black dark:bg-white text-white dark:text-black font-black text-xs sm:text-sm hover:opacity-90 cursor-pointer shadow-sm transition-opacity"
                  >
                    {returnToNewSessionAfterActivity
                      ? 'Save & use in session'
                      : 'Save activity & select'}
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
