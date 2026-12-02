import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Session,
  Activity,
  Player,
  AttendanceStatus,
  SessionType,
  ActivityResult,
} from '../../types/coach';
import {
  parseScoreInput,
  formatScoreOutput,
  resolveBenchmark,
  calculateBenchmarkDelta,
  isPersonalBest,
  doesResultMatchActivity,
  resolveMatchingActivity,
  inspectSessionDeletionImpact,
} from '../../utils/coachMath';
import { sharedProfileService } from '../../services/sharedProfileService';
import {
  X,
  ChevronRight,
  ChevronLeft,
  Check,
  UserPlus,
  AlertTriangle,
  Calendar,
  Clock,
  Dumbbell,
  FileText,
  Users,
  Trash2,
} from 'lucide-react';

interface SessionLoggingModalProps {
  isOpen: boolean;
  onClose: () => void;
  sessionToEdit?: Session | null;
  prefillDate?: string;
  prefillActivityId?: string;
  activities: Activity[];
  players: Player[];
  activeTeam: string;
  onSaveSession: (session: Session) => void;
  onDeleteSession?: (sessionId: string) => void;
}

export const SessionLoggingModal: React.FC<SessionLoggingModalProps> = ({
  isOpen,
  onClose,
  sessionToEdit,
  prefillDate,
  prefillActivityId,
  activities,
  players,
  activeTeam,
  onSaveSession,
  onDeleteSession,
}) => {
  // Step State: 1 = Session details, 2 = Enter results
  const [step, setStep] = useState<1 | 2>(1);

  // Step 1: Session Details State
  const [activityId, setActivityId] = useState<string>('');
  const [title, setTitle] = useState<string>('');
  const [date, setDate] = useState<string>('');
  const [duration, setDuration] = useState<number>(60);
  const [notes, setNotes] = useState<string>('');
  const [sessionType, setSessionType] = useState<SessionType>('training');

  // Step 2: Attendance & Comma-Separated Attempts State
  const [attendance, setAttendance] = useState<Record<string, AttendanceStatus>>({});
  const [attendanceUpdatedAt, setAttendanceUpdatedAt] = useState<Record<string, string>>({});
  const [attempts, setAttempts] = useState<Record<string, string>>({}); // playerId -> comma-separated string
  const [additionalPlayerIds, setAdditionalPlayerIds] = useState<string[]>([]);
  const [selectedMissingPlayerId, setSelectedMissingPlayerId] = useState<string>('');

  // Confirmation modal for switching activities with existing attempts
  const [pendingActivityId, setPendingActivityId] = useState<string | null>(null);
  // Confirmation modal for deleting the edited session
  const [showDeleteSessionConfirm, setShowDeleteSessionConfirm] = useState<boolean>(false);

  // Initialize or reset form when modal opens or sessionToEdit changes
  useEffect(() => {
    if (!isOpen) return;

    setStep(1);
    setPendingActivityId(null);
    setShowDeleteSessionConfirm(false);

    if (sessionToEdit) {
      setTitle(sessionToEdit.title);
      setDate(sessionToEdit.date);
      setNotes(sessionToEdit.notes || '');
      setSessionType(sessionToEdit.type);
      setDuration(60);

      // Extract activity from existing results if available
      const firstResultActId = sessionToEdit.results?.[0]?.activityId;
      const resolvedAct = firstResultActId
        ? resolveMatchingActivity(firstResultActId, activities)
        : undefined;
      const targetActId = resolvedAct?.id || firstResultActId || activities[0]?.id || '';
      setActivityId(targetActId);

      // Load attendance & timestamps
      setAttendance({ ...sessionToEdit.attendance });
      setAttendanceUpdatedAt({ ...(sessionToEdit.attendanceUpdatedAt || {}) });

      // Load comma-separated attempts from session results
      const initialAttempts: Record<string, string[]> = {};
      const activityObj = resolvedAct || activities.find((a) => a.id === targetActId);

      for (const res of sessionToEdit.results || []) {
        const matches = activityObj
          ? doesResultMatchActivity(res.activityId, activityObj, activities)
          : res.activityId === targetActId;
        if (matches && !res.isInvalid) {
          const list = initialAttempts[res.playerId] || [];
          const formatted = activityObj ? formatScoreOutput(res.result, activityObj.unit) : String(res.result);
          list.push(formatted);
          initialAttempts[res.playerId] = list;
        }
      }

      const stringMap: Record<string, string> = {};
      for (const [pId, list] of Object.entries(initialAttempts)) {
        stringMap[pId] = list.join(', ');
      }
      setAttempts(stringMap);
      setAdditionalPlayerIds([]);
    } else {
      // New session defaults
      const todayStr = prefillDate || new Date().toISOString().split('T')[0];
      const defaultAct =
        (prefillActivityId ? activities.find((a) => a.id === prefillActivityId) : undefined) ||
        activities[0];
      setActivityId(defaultAct?.id || '');
      setTitle(defaultAct ? `${defaultAct.name} Session` : 'Training Session');
      setDate(todayStr);
      setDuration(60);
      setNotes('');
      setSessionType('training');

      // Initialize all team players as Available with blank attempts
      const teamPlayers = players.filter(
        (p) => !p.isArchived && (activeTeam === 'All Teams' || p.team === activeTeam)
      );
      const initialAtt: Record<string, AttendanceStatus> = {};
      const initialAttTs: Record<string, string> = {};
      const nowIso = new Date().toISOString();
      for (const p of teamPlayers) {
        initialAtt[p.id] = p.isInjured ? 'Injured' : 'Available';
        initialAttTs[p.id] = nowIso;
      }
      setAttendance(initialAtt);
      setAttendanceUpdatedAt(initialAttTs);
      setAttempts({});
      setAdditionalPlayerIds([]);
    }
  }, [isOpen, sessionToEdit, prefillDate, prefillActivityId, activities, players, activeTeam]);

  if (!isOpen) return null;

  const currentActivity = activities.find((a) => a.id === activityId) || activities[0];

  // Base squad players for this session's team
  const targetTeam = sessionToEdit?.team || (activeTeam === 'All Teams' ? 'CDBS' : activeTeam);
  const baseSquad = players.filter((p) => !p.isArchived && p.team === targetTeam);

  // Combine base squad with any missing players added manually
  const allSessionPlayerIds = Array.from(
    new Set([...baseSquad.map((p) => p.id), ...additionalPlayerIds, ...Object.keys(attendance)])
  );
  const sessionPlayers = allSessionPlayerIds
    .map((id) => players.find((p) => p.id === id))
    .filter((p): p is Player => Boolean(p));

  // Available missing players that coach can add
  const missingCandidates = players.filter(
    (p) => !p.isArchived && !allSessionPlayerIds.includes(p.id)
  );

  // Check if any attempts are currently entered
  const hasEnteredAttempts = Object.values(attempts).some(
    (val) => val && val.trim().length > 0
  );

  // Handle activity change in Step 1
  const handleActivityChange = (newActId: string) => {
    if (newActId === activityId) return;

    if (hasEnteredAttempts) {
      setPendingActivityId(newActId);
    } else {
      setActivityId(newActId);
      const newAct = activities.find((a) => a.id === newActId);
      if (!sessionToEdit && newAct) {
        setTitle(`${newAct.name} Session`);
      }
    }
  };

  const handleConfirmActivitySwitch = () => {
    if (pendingActivityId) {
      setActivityId(pendingActivityId);
      setAttempts({}); // Clear entered attempts as requested
      const newAct = activities.find((a) => a.id === pendingActivityId);
      if (!sessionToEdit && newAct) {
        setTitle(`${newAct.name} Session`);
      }
      setPendingActivityId(null);
    }
  };

  const handleCancelActivitySwitch = () => {
    setPendingActivityId(null);
  };

  // Add missing player
  const handleAddMissingPlayer = () => {
    if (!selectedMissingPlayerId) return;
    setAdditionalPlayerIds((prev) => [...prev, selectedMissingPlayerId]);
    setAttendance((prev) => ({
      ...prev,
      [selectedMissingPlayerId]: 'Available',
    }));
    setSelectedMissingPlayerId('');
  };

  // Save session and commit results
  const handleSave = () => {
    if (!title.trim() || !date) return;

    const activeStaff = sharedProfileService.getState().activeStaff;
    const sessionId = sessionToEdit?.id || `sess_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const nowIso = new Date().toISOString();

    // Preserve results from OTHER activities if editing existing session
    const otherResults = currentActivity
      ? (sessionToEdit?.results || []).filter(
          (r) => !doesResultMatchActivity(r.activityId, currentActivity, activities)
        )
      : sessionToEdit?.results || [];

    // Build new results from comma-separated attempts in Step 2 (when an activity is selected)
    const newActivityResults: ActivityResult[] = [];

    if (currentActivity) {
      for (const [playerId, rawString] of Object.entries(attempts)) {
        if (!rawString || !rawString.trim()) continue; // Blank means not measured

        const status = attendance[playerId];
        if (status === 'Absent') continue; // Absences excluded from results

        // Split by comma
        const tokens = rawString.split(',').map((t) => t.trim()).filter(Boolean);

        tokens.forEach((token, idx) => {
          const parsedVal = parseScoreInput(token, currentActivity.unit);
          if (isNaN(parsedVal)) return;

          // PB and Benchmark hit evaluation
          const playerObj = players.find((p) => p.id === playerId);
          const targetBenchmark = playerObj
            ? resolveBenchmark(currentActivity, playerObj.team, playerObj.position)
            : undefined;

          const delta = calculateBenchmarkDelta(
            parsedVal,
            targetBenchmark,
            currentActivity.winningRule
          );

          const isPB = isPersonalBest(parsedVal, [], currentActivity.winningRule);

          newActivityResults.push({
            id: `res_${sessionId}_${playerId}_${idx}_${Date.now()}`,
            sessionId,
            activityId: currentActivity.id,
            playerId,
            result: parsedVal,
            unit: currentActivity.unit,
            timestamp: `${date}T12:00:00Z`,
            isPB,
            targetHit: delta?.isHit || false,
            recordedByCoach: activeStaff?.name || 'Coach',
          });
        });
      }
    }

    const updatedSession: Session = {
      id: sessionId,
      title: title.trim(),
      type: sessionType,
      date,
      time: sessionToEdit?.time || '18:00',
      location: sessionToEdit?.location || 'Main Pitch',
      team: targetTeam,
      notes: notes.trim(),
      attendance,
      attendanceUpdatedAt,
      results: [...otherResults, ...newActivityResults],
      baseVersion: (sessionToEdit?.baseVersion || 0) + 1,
      updatedAt: nowIso,
      coachName: activeStaff?.name || sessionToEdit?.coachName || 'Coach',
      coachRole: activeStaff?.role || sessionToEdit?.coachRole || 'Lead Coach',
    };

    onSaveSession(updatedSession);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      {/* Backdrop */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/80 backdrop-blur-xs"
      />

      {/* Modal Dialog */}
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 12 }}
        transition={{ type: 'spring', stiffness: 350, damping: 30 }}
        className="relative z-10 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-3xl max-w-lg w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden select-none"
      >
        {/* Header with 2-step indicator */}
        <div className="p-4 sm:p-5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-black text-white dark:bg-white dark:text-black">
                {step === 1 ? 'Step 1 of 2: Session Details' : 'Step 2 of 2: Enter Results'}
              </span>
              <span className="text-xs text-neutral-500 font-bold">
                {sessionToEdit ? 'Edit Session' : 'Log a Session'}
              </span>
            </div>
            <h2 className="text-lg font-black uppercase tracking-tight text-black dark:text-white">
              {step === 1
                ? 'Activity & Session Setup'
                : currentActivity
                ? `Results: ${currentActivity.name}`
                : 'Session Attendance & Notes'}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {sessionToEdit && onDeleteSession && (
              <button
                type="button"
                onClick={() => setShowDeleteSessionConfirm(true)}
                aria-label="Delete session data"
                className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-black hover:text-white dark:hover:bg-white dark:hover:text-black text-neutral-700 dark:text-neutral-300 text-[11px] font-black uppercase tracking-wider flex items-center gap-1 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Session</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close session modal"
              className="w-8 h-8 rounded-full bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 flex items-center justify-center text-neutral-600 dark:text-neutral-400 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Form Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* STEP 1: SESSION DETAILS */}
          {step === 1 && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-black uppercase tracking-wider text-neutral-600 dark:text-neutral-400 mb-1.5 flex items-center gap-1.5">
                  <Dumbbell className="w-3.5 h-3.5 text-neutral-500" />
                  Choose Activity / Test Drill
                </label>
                {activities.length === 0 ? (
                  <div className="w-full px-3.5 py-2.5 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs text-neutral-600 dark:text-neutral-400">
                    No testing activities created yet. Create drills in{' '}
                    <span className="font-bold text-black dark:text-white">Sessions → Activities</span>, or continue to record attendance &amp; session notes.
                  </div>
                ) : (
                  <>
                    <select
                      value={activityId}
                      onChange={(e) => handleActivityChange(e.target.value)}
                      className="w-full px-3 py-2.5 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-black text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-black dark:focus:ring-white"
                    >
                      {activities.map((act) => (
                        <option key={act.id} value={act.id}>
                          {act.name} ({act.unit}) — {act.category}
                        </option>
                      ))}
                    </select>
                    <span className="text-[10px] text-neutral-500 block mt-1">
                      Unit: {currentActivity?.unit} • {currentActivity?.winningRule === 'lower_is_better' ? 'Lower time/score is better' : 'Higher score is better'}
                    </span>
                  </>
                )}
              </div>

              <div>
                <label className="block text-xs font-black uppercase tracking-wider text-neutral-600 dark:text-neutral-400 mb-1.5">
                  Session Title
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Speed Assessment & 10m Gates"
                  required
                  className="w-full px-3.5 py-2.5 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-bold text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-black dark:focus:ring-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-black uppercase tracking-wider text-neutral-600 dark:text-neutral-400 mb-1.5 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-neutral-500" />
                    Date
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    required
                    className="w-full px-3 py-2.5 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-bold text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-black dark:focus:ring-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-black uppercase tracking-wider text-neutral-600 dark:text-neutral-400 mb-1.5 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-neutral-500" />
                    Duration (Minutes)
                  </label>
                  <input
                    type="number"
                    min={15}
                    max={240}
                    step={5}
                    value={duration}
                    onChange={(e) => setDuration(parseInt(e.target.value) || 60)}
                    className="w-full px-3 py-2.5 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-bold text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-black dark:focus:ring-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-black uppercase tracking-wider text-neutral-600 dark:text-neutral-400 mb-1.5 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-neutral-500" />
                  Pitch-side Notes
                </label>
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Testing conditions, gate calibration, pitch moisture..."
                  rows={2}
                  className="w-full px-3.5 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-medium text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-black dark:focus:ring-white"
                />
              </div>
            </div>
          )}

          {/* STEP 2: ENTER RESULTS */}
          {step === 2 && (
            <div className="space-y-4">
              <div className="p-3 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-2xl flex items-center justify-between text-xs gap-2">
                <div>
                  <span className="font-black uppercase text-black dark:text-white block">
                    {currentActivity ? currentActivity.name : 'Attendance-Only Session'}
                  </span>
                  <span className="text-[10px] text-neutral-500">
                    {currentActivity
                      ? 'Enter comma-separated values for multiple attempts (e.g. 1.85, 1.82). Blank = unmeasured.'
                      : 'No testing activity created yet — mark squad attendance and save.'}
                  </span>
                </div>
                {currentActivity && (
                  <span className="font-mono text-[11px] font-black px-2 py-0.5 rounded bg-black text-white dark:bg-white dark:text-black shrink-0">
                    Unit: {currentActivity.unit}
                  </span>
                )}
              </div>

              {/* Player Attendance & Results List */}
              <div className="space-y-2.5">
                {sessionPlayers.map((player) => {
                  const status = attendance[player.id] || 'Available';
                  const attemptVal = attempts[player.id] || '';

                  return (
                    <div
                      key={player.id}
                      className="p-3 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-2"
                    >
                      {/* Player info & attendance status toggle */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="w-6 h-6 rounded-lg bg-neutral-200 dark:bg-neutral-800 font-mono font-black text-xs flex items-center justify-center text-black dark:text-white">
                            {player.shirtNumber}
                          </span>
                          <div>
                            <span className="text-xs font-bold text-black dark:text-white">
                              {player.name}
                            </span>
                            <span className="text-[10px] text-neutral-400 font-normal ml-1">
                              ({player.position})
                            </span>
                          </div>
                        </div>

                        {/* 3-way attendance status pill selector */}
                        <div className="flex items-center gap-1 p-0.5 bg-neutral-200 dark:bg-neutral-800 rounded-xl text-[10px] font-bold">
                          {(['Available', 'Absent', 'Injured'] as AttendanceStatus[]).map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => {
                                const nowIso = new Date().toISOString();
                                setAttendance((prev) => ({ ...prev, [player.id]: st }));
                                setAttendanceUpdatedAt((prev) => ({ ...prev, [player.id]: nowIso }));
                              }}
                              className={`px-2 py-1 rounded-lg transition-colors cursor-pointer ${
                                status === st
                                  ? 'bg-black text-white dark:bg-white dark:text-black font-black'
                                  : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
                              }`}
                            >
                              {st}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Attempts input */}
                      {currentActivity && (
                        <div>
                          <input
                            type="text"
                            value={attemptVal}
                            disabled={status === 'Absent'}
                            onChange={(e) =>
                              setAttempts((prev) => ({
                                ...prev,
                                [player.id]: e.target.value,
                              }))
                            }
                            placeholder={
                              status === 'Absent'
                                ? 'Player marked absent'
                                : currentActivity.unit === 'level-shuttle'
                                ? 'e.g. 9-3, 9-4, 10-1 (blank = unmeasured)'
                                : 'e.g. 1.85, 1.82, 1.78 (blank = unmeasured)'
                            }
                            className={`w-full px-3 py-2 rounded-xl text-xs font-mono font-bold border transition-colors ${
                              status === 'Absent'
                                ? 'bg-neutral-200/50 dark:bg-neutral-900/50 text-neutral-400 border-neutral-300 dark:border-neutral-800 cursor-not-allowed'
                                : 'bg-white dark:bg-neutral-900 text-black dark:text-white border-neutral-300 dark:border-neutral-800 focus:outline-none focus:ring-2 focus:ring-black dark:focus:ring-white'
                            }`}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Add Missing Player Dropdown (Requirement 2: allow adding players missing from original record) */}
              {missingCandidates.length > 0 && (
                <div className="p-3 bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-2xl space-y-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                    <UserPlus className="w-3.5 h-3.5 text-neutral-500" />
                    Add Player Missing from Original Record
                  </span>
                  <div className="flex items-center gap-2">
                    <select
                      value={selectedMissingPlayerId}
                      onChange={(e) => setSelectedMissingPlayerId(e.target.value)}
                      className="flex-1 px-3 py-2 bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl text-xs font-bold text-black dark:text-white"
                    >
                      <option value="">Select player to add...</option>
                      {missingCandidates.map((p) => (
                        <option key={p.id} value={p.id}>
                          #{p.shirtNumber} {p.name} ({p.team} • {p.position})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!selectedMissingPlayerId}
                      onClick={handleAddMissingPlayer}
                      className="px-3.5 py-2 bg-black dark:bg-white text-white dark:text-black font-bold uppercase text-xs rounded-xl disabled:opacity-40 cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Modal Footer Controls */}
        <div className="p-4 sm:p-5 border-t border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3 bg-neutral-50 dark:bg-neutral-950">
          {step === 2 ? (
            <button
              type="button"
              onClick={() => setStep(1)}
              className="px-4 py-2 text-xs font-bold uppercase tracking-wider text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white flex items-center gap-1.5 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Back to Details</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold uppercase tracking-wider text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          )}

          {step === 1 ? (
            <motion.button
              whileTap={{ scale: 0.95 }}
              type="button"
              disabled={!title.trim() || !date}
              onClick={() => setStep(2)}
              className="px-5 py-2.5 bg-black dark:bg-white text-white dark:text-black font-black uppercase text-xs tracking-wider rounded-xl flex items-center gap-1.5 disabled:opacity-40 cursor-pointer shadow-sm hover:opacity-90"
            >
              <span>Next: Enter Results</span>
              <ChevronRight className="w-4 h-4" />
            </motion.button>
          ) : (
            <motion.button
              whileTap={{ scale: 0.95 }}
              type="button"
              onClick={handleSave}
              className="px-6 py-2.5 bg-black dark:bg-white text-white dark:text-black font-black uppercase text-xs tracking-wider rounded-xl flex items-center gap-1.5 cursor-pointer shadow-sm hover:opacity-90"
            >
              <Check className="w-4 h-4" />
              <span>Save Session & Results</span>
            </motion.button>
          )}
        </div>

        {/* Confirmation Prompt when switching activity after entering attempts */}
        <AnimatePresence>
          {pendingActivityId && (
            <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
              <motion.div
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.92 }}
                className="bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-2xl p-5 max-w-sm w-full shadow-2xl space-y-3"
              >
                <div className="flex items-center gap-2 text-black dark:text-white font-black text-sm uppercase">
                  <AlertTriangle className="w-4 h-4 text-neutral-500" />
                  Clear entered attempts?
                </div>
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  Switching to a different activity will clear the player attempts entered so far. Are you sure you want to proceed?
                </p>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleCancelActivitySwitch}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-bold uppercase text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
                  >
                    Keep Current
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmActivitySwitch}
                    className="px-4 py-1.5 bg-black dark:bg-white text-white dark:text-black rounded-lg text-xs font-black uppercase cursor-pointer"
                  >
                    Clear & Switch
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
        {/* Confirmation Prompt when deleting edited session */}
        <AnimatePresence>
          {showDeleteSessionConfirm && sessionToEdit && onDeleteSession && (() => {
            const impact = inspectSessionDeletionImpact(sessionToEdit, currentActivity, activities);
            const hasOtherActivities = impact.otherActivityResultsCount > 0 && Boolean(currentActivity);

            return (
              <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
                <motion.div
                  initial={{ opacity: 0, scale: 0.92 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.92 }}
                  className="bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-2xl p-5 max-w-sm w-full shadow-2xl space-y-3"
                >
                  <div className="flex items-center gap-2 text-black dark:text-white font-black text-sm uppercase">
                    <Trash2 className="w-4 h-4 text-neutral-500 shrink-0" />
                    Delete Session Data?
                  </div>
                  <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                    Remove <strong className="text-black dark:text-white">{sessionToEdit.title}</strong> ({sessionToEdit.date}) and{' '}
                    <strong className="text-black dark:text-white">{impact.totalResultsCount}</strong> recorded{' '}
                    {impact.totalResultsCount === 1 ? 'result' : 'results'}?
                    {hasOtherActivities && currentActivity && (
                      <span className="block mt-1.5 text-[11px] text-neutral-500">
                        Note: This session also holds {impact.otherActivityResultsCount} result(s) from other drills. You can clear only {currentActivity.name} or delete the entire session.
                      </span>
                    )}
                  </p>
                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                    <button
                      type="button"
                      onClick={() => setShowDeleteSessionConfirm(false)}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold uppercase text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                    {hasOtherActivities && currentActivity && (
                      <button
                        type="button"
                        onClick={() => {
                          const nowIso = new Date().toISOString();
                          const retained = (sessionToEdit.results || []).filter(
                            (r) => !doesResultMatchActivity(r.activityId, currentActivity, activities)
                          );
                          onSaveSession({
                            ...sessionToEdit,
                            results: retained,
                            baseVersion: (sessionToEdit.baseVersion || 1) + 1,
                            updatedAt: nowIso,
                          });
                          setShowDeleteSessionConfirm(false);
                          onClose();
                        }}
                        className="min-h-[38px] px-3.5 py-1.5 bg-neutral-200 dark:bg-neutral-800 text-black dark:text-white rounded-lg text-xs font-black uppercase cursor-pointer hover:bg-neutral-300 dark:hover:bg-neutral-700"
                      >
                        Clear {currentActivity.name} Only
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteSession(sessionToEdit.id);
                        setShowDeleteSessionConfirm(false);
                        onClose();
                      }}
                      className="min-h-[38px] px-4 py-1.5 bg-black dark:bg-white text-white dark:text-black rounded-lg text-xs font-black uppercase cursor-pointer hover:opacity-90 flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{hasOtherActivities ? 'Delete Entire Session' : 'Confirm Delete'}</span>
                    </button>
                  </div>
                </motion.div>
              </div>
            );
          })()}
        </AnimatePresence>
      </motion.div>
    </div>
  );
};
