import React, { useState, useRef, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Activity,
  Player,
  Session,
  StandardPosition,
  STANDARD_POSITIONS,
} from '../../types/coach';
import {
  Search,
  Plus,
  AlertTriangle,
  Archive,
  RotateCcw,
  Edit2,
  Users,
  X,
  CheckSquare,
  Check,
  TrendingUp,
} from 'lucide-react';
import { sharedProfileService } from '../../services/sharedProfileService';
import { triggerHaptic } from '../../utils/haptics';
import {
  togglePlayerSelection,
  areAllVisibleSelected,
  toggleSelectAllVisible,
  getScopedSelectedPlayerIds,
} from '../../utils/squadSelection';
import {
  buildPlayerMetricSparkline,
  getAvailableSparklineMetrics,
  PlayerMetricSparkline,
} from '../../utils/squadSparkline';
import { PlayerMetricSparklineStrip } from './PlayerMetricSparklineStrip';

interface SquadTabProps {
  players: Player[];
  sessions?: Session[];
  activities?: Activity[];
  activeTeam: string;
  availableTeams: string[];
  onSavePlayer: (player: Player) => void;
  onArchiveToggle: (playerId: string, shouldArchive: boolean) => void;
  onBulkArchiveToggle?: (playerIds: string[], shouldArchive: boolean) => void;
}

export const SquadTab: React.FC<SquadTabProps> = ({
  players,
  sessions = [],
  activities = [],
  activeTeam,
  availableTeams,
  onSavePlayer,
  onArchiveToggle,
  onBulkArchiveToggle,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedPosition, setSelectedPosition] = useState<string>('All Positions');
  const [viewArchived, setViewArchived] = useState<boolean>(false);
  const [editingPlayer, setEditingPlayer] = useState<Player | null>(null);
  const [showAddModal, setShowAddModal] = useState<boolean>(false);
  const [actionPlayerId, setActionPlayerId] = useState<string | null>(null);
  const [pressingPlayerId, setPressingPlayerId] = useState<string | null>(null);
  const [isSelectionMode, setIsSelectionMode] = useState<boolean>(false);
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<string[]>([]);
  const [selectedMetricId, setSelectedMetricId] = useState<string>('');

  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressOriginRef = useRef<{ x: number; y: number } | null>(null);

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pressOriginRef.current = null;
    setPressingPlayerId(null);
  };

  useEffect(() => {
    return () => cancelLongPress();
  }, []);

  const startLongPress = (playerId: string, clientX: number, clientY: number) => {
    cancelLongPress();
    pressOriginRef.current = { x: clientX, y: clientY };
    setPressingPlayerId(playerId);

    longPressTimerRef.current = setTimeout(() => {
      longPressTimerRef.current = null;
      pressOriginRef.current = null;
      setPressingPlayerId(null);
      setActionPlayerId(playerId);
      triggerHaptic('medium');
    }, 450);
  };

  // Form states
  const [name, setName] = useState('');
  const [shirtNumber, setShirtNumber] = useState<number>(1);
  const [team, setTeam] = useState(activeTeam === 'All Teams' ? 'CDBS' : activeTeam);
  const [position, setPosition] = useState<StandardPosition>('CM');
  const [isInjured, setIsInjured] = useState(false);
  const [medicalNote, setMedicalNote] = useState('');

  const openAddModal = () => {
    setName('');
    setShirtNumber(players.length + 1);
    setTeam(activeTeam === 'All Teams' ? (availableTeams[0] || 'CDBS') : activeTeam);
    setPosition('CM');
    setIsInjured(false);
    setMedicalNote('');
    setEditingPlayer(null);
    setShowAddModal(true);
  };

  const openEditModal = (player: Player) => {
    setEditingPlayer(player);
    setName(player.name);
    setShirtNumber(player.shirtNumber);
    setTeam(player.team);
    setPosition(player.position);
    setIsInjured(player.isInjured);
    setMedicalNote(player.medicalNote || '');
    setShowAddModal(true);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    if (editingPlayer) {
      const coachName = sharedProfileService.getState().activeStaff.name;
      const updated: Player = {
        ...editingPlayer,
        name: name.trim(),
        shirtNumber: Number(shirtNumber),
        team,
        position,
        isInjured,
        medicalNote: medicalNote.trim() || undefined,
        updatedByCoach: coachName,
      };
      onSavePlayer(updated);
    } else {
      const coachName = sharedProfileService.getState().activeStaff.name;
      const created: Player = {
        id: `ply_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: name.trim(),
        shirtNumber: Number(shirtNumber),
        team,
        position,
        isInjured,
        medicalNote: medicalNote.trim() || undefined,
        isArchived: false,
        createdAt: new Date().toISOString(),
        updatedByCoach: coachName,
      };
      onSavePlayer(created);
    }

    setShowAddModal(false);
  };

  // Filter players
  const filteredPlayers = players.filter((p) => {
    // Archive check
    if (viewArchived ? !p.isArchived : p.isArchived) return false;

    // Team check
    if (activeTeam !== 'All Teams' && p.team !== activeTeam) return false;

    // Position check
    if (selectedPosition !== 'All Positions' && p.position !== selectedPosition) return false;

    // Search check
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        p.shirtNumber.toString().includes(q) ||
        p.position.toLowerCase().includes(q)
      );
    }

    return true;
  });

  const scopedSelectedIds = getScopedSelectedPlayerIds(selectedPlayerIds, players, viewArchived);
  const allFilteredSelected = areAllVisibleSelected(scopedSelectedIds, filteredPlayers);

  const availableMetrics = useMemo(
    () => getAvailableSparklineMetrics(activities, sessions),
    [activities, sessions]
  );

  const activeMetric = useMemo(() => {
    if (availableMetrics.length === 0) return null;
    return availableMetrics.find((m) => m.id === selectedMetricId) || availableMetrics[0];
  }, [availableMetrics, selectedMetricId]);

  const scopedSessions = useMemo(
    () =>
      sessions.filter((s) => {
        if (s.deletedAt) return false;
        if (activeTeam && activeTeam !== 'All Teams' && s.team !== activeTeam) return false;
        return true;
      }),
    [sessions, activeTeam]
  );

  const sparklineByPlayerId = useMemo(() => {
    const map = new Map<string, PlayerMetricSparkline>();
    if (!activeMetric) return map;
    for (const player of filteredPlayers) {
      map.set(
        player.id,
        buildPlayerMetricSparkline({
          playerId: player.id,
          activity: activeMetric,
          allActivities: activities,
          sessions: scopedSessions,
          maxSessions: 5,
        })
      );
    }
    return map;
  }, [activeMetric, filteredPlayers, activities, scopedSessions]);

  const exitSelectionMode = () => {
    setIsSelectionMode(false);
    setSelectedPlayerIds([]);
  };

  const handleToggleSelectionMode = () => {
    cancelLongPress();
    setActionPlayerId(null);
    if (isSelectionMode) {
      exitSelectionMode();
    } else {
      setSelectedPlayerIds([]);
      setIsSelectionMode(true);
      triggerHaptic('light');
    }
  };

  const handleToggleSelectCard = (playerId: string) => {
    setSelectedPlayerIds((prev) => togglePlayerSelection(prev, playerId));
    triggerHaptic('light');
  };

  const handleToggleSelectAllVisible = () => {
    setSelectedPlayerIds((prev) => toggleSelectAllVisible(prev, filteredPlayers));
    triggerHaptic('light');
  };

  const handleBulkAction = () => {
    if (scopedSelectedIds.length === 0) return;
    const shouldArchive = !viewArchived;
    if (onBulkArchiveToggle) {
      onBulkArchiveToggle(scopedSelectedIds, shouldArchive);
    } else {
      scopedSelectedIds.forEach((id) => onArchiveToggle(id, shouldArchive));
    }
    triggerHaptic('medium');
    exitSelectionMode();
  };

  return (
    <div className="flex-1 flex flex-col p-4 sm:p-5 max-w-5xl mx-auto w-full pb-6">
      {/* Top Header & Actions */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 mb-5">
        <div>
          <h2 className="text-xl font-black uppercase tracking-tight text-black dark:text-white flex items-center gap-2">
            <Users className="w-5 h-5 text-neutral-500" />
            {viewArchived ? 'Archived Players' : 'Active Squad'}
          </h2>
          <p className="text-xs text-neutral-500 tabular-nums">
            {filteredPlayers.length} {filteredPlayers.length === 1 ? 'player' : 'players'} ·{' '}
            {isSelectionMode
              ? `Tap players to select for ${viewArchived ? 'restore' : 'archive'}`
              : `Long-press a card to edit or ${viewArchived ? 'restore' : 'archive'}`}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
          {(filteredPlayers.length > 0 || isSelectionMode) && (
            <button
              type="button"
              onClick={handleToggleSelectionMode}
              aria-label={isSelectionMode ? 'Cancel multiple selection' : 'Select multiple players'}
              aria-pressed={isSelectionMode}
              className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold uppercase tracking-wider border transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                isSelectionMode
                  ? 'bg-black text-white dark:bg-white dark:text-black border-black dark:border-white'
                  : 'bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border-neutral-300 dark:border-neutral-800 hover:border-neutral-500 dark:hover:border-neutral-600'
              }`}
            >
              {isSelectionMode ? <X className="w-3.5 h-3.5" /> : <CheckSquare className="w-3.5 h-3.5" />}
              <span>{isSelectionMode ? 'Cancel' : 'Select'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              cancelLongPress();
              setActionPlayerId(null);
              exitSelectionMode();
              setViewArchived(!viewArchived);
            }}
            className={`min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold uppercase tracking-wider border transition-colors cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              viewArchived
                ? 'bg-black text-white dark:bg-white dark:text-black border-black dark:border-white'
                : 'bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 border-neutral-300 dark:border-neutral-800'
            }`}
          >
            <Archive className="w-3.5 h-3.5" />
            <span>{viewArchived ? 'View Active' : 'View Archived'}</span>
          </button>

          {!viewArchived && !isSelectionMode && (
            <button
              type="button"
              onClick={openAddModal}
              className="min-h-[44px] px-4 py-2 bg-black dark:bg-white text-white dark:text-black text-xs font-bold uppercase tracking-wider rounded-xl hover:opacity-90 transition-opacity cursor-pointer flex items-center gap-1.5 shadow-sm whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Add Player</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-3.5 mb-4 shadow-sm flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by name, # or position..."
              className="w-full min-h-[40px] pl-9 pr-3 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl text-xs font-semibold text-black dark:text-white placeholder:text-neutral-500 focus:outline-none"
            />
          </div>

          {/* Position Filter */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 no-scrollbar">
            {['All Positions', ...STANDARD_POSITIONS].map((pos) => (
              <motion.button
                key={pos}
                whileTap={{ scale: 0.94 }}
                onClick={() => setSelectedPosition(pos)}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-[11px] font-bold uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer ${
                  selectedPosition === pos
                    ? 'bg-black text-white dark:bg-white dark:text-black shadow-xs'
                    : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
                }`}
              >
                {pos}
              </motion.button>
            ))}
          </div>
        </div>

        {/* Performance Trend Sparkline Metric Selector */}
        {availableMetrics.length > 0 && activeMetric && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2.5 border-t border-neutral-100 dark:border-neutral-800">
            <div className="flex items-center gap-2 text-xs">
              <TrendingUp className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
              <span className="font-bold uppercase tracking-wider text-[10px] text-neutral-600 dark:text-neutral-300">
                Trend Metric (Last 5 Sessions)
              </span>
              <span className="text-[11px] text-neutral-500 hidden sm:inline">
                · {activeMetric.winningRule === 'lower_is_better' ? 'Lower is better' : 'Higher is better'}
              </span>
            </div>

            <select
              aria-label="Trend Metric"
              value={activeMetric.id}
              onChange={(e) => setSelectedMetricId(e.target.value)}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 text-xs font-bold text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white cursor-pointer sm:min-w-[220px]"
            >
              {availableMetrics.map((metric) => (
                <option key={metric.id} value={metric.id}>
                  {metric.name} · {metric.category}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Multi-Select Bulk Action Bar */}
      {isSelectionMode && (
        <div
          data-testid="squad-bulk-action-bar"
          className="bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-2xl p-3 mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-xs"
        >
          <div className="flex items-center justify-between sm:justify-start gap-2.5">
            <span className="text-xs font-black uppercase tracking-wider text-black dark:text-white tabular-nums">
              {scopedSelectedIds.length} Selected
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleToggleSelectAllVisible}
                disabled={filteredPlayers.length === 0}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-neutral-800 text-black dark:text-white border border-neutral-300 dark:border-neutral-700 text-xs font-bold uppercase tracking-wider cursor-pointer hover:border-black dark:hover:border-white disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors"
              >
                {allFilteredSelected ? 'Deselect All' : 'Select All'}
              </button>
              {scopedSelectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedPlayerIds([])}
                  className="min-h-[40px] px-2.5 py-1.5 rounded-xl text-xs font-bold uppercase tracking-wider text-neutral-600 dark:text-neutral-300 hover:text-black dark:hover:text-white hover:bg-neutral-200 dark:hover:bg-neutral-800 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleBulkAction}
              disabled={scopedSelectedIds.length === 0}
              data-testid={viewArchived ? 'bulk-restore-button' : 'bulk-archive-button'}
              className="flex-1 sm:flex-initial min-h-[44px] px-4 py-2 rounded-xl bg-black dark:bg-white text-white dark:text-black text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer hover:opacity-90 disabled:opacity-35 disabled:cursor-not-allowed transition-opacity whitespace-nowrap shrink-0 tabular-nums"
            >
              {viewArchived ? <RotateCcw className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
              <span>
                {viewArchived ? 'Restore' : 'Archive'} ({scopedSelectedIds.length})
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Squad List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {filteredPlayers.length === 0 ? (
          <div className="col-span-full p-12 text-center bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl">
            <Users className="w-8 h-8 text-neutral-400 mx-auto mb-2 opacity-50" />
            <p className="text-sm font-semibold text-neutral-500">No players match the current filter.</p>
          </div>
        ) : (
          <AnimatePresence mode="popLayout">
            {filteredPlayers.map((player) => {
              const isActionActive = !isSelectionMode && actionPlayerId === player.id;
              const isPressing = !isSelectionMode && pressingPlayerId === player.id;
              const isSelected = isSelectionMode && scopedSelectedIds.includes(player.id);

              if (isSelectionMode) {
                return (
                  <motion.button
                    key={player.id}
                    type="button"
                    role="checkbox"
                    aria-checked={isSelected}
                    aria-label={`${isSelected ? 'Deselect' : 'Select'} ${player.name}`}
                    layout
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96 }}
                    transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                    data-testid={`player-select-card-${player.id}`}
                    data-player-id={player.id}
                    onClick={() => handleToggleSelectCard(player.id)}
                    className={`w-full text-left p-3.5 border rounded-2xl flex items-center justify-between gap-3 shadow-xs transition-all cursor-pointer select-none min-h-[68px] ${
                      isSelected
                        ? 'bg-neutral-100 dark:bg-neutral-800 border-black dark:border-white ring-2 ring-black dark:ring-white'
                        : 'bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-700'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {/* Selection Indicator */}
                      <div
                        className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center shrink-0 transition-colors ${
                          isSelected
                            ? 'bg-black dark:bg-white border-black dark:border-white text-white dark:text-black'
                            : 'bg-transparent border-neutral-400 dark:border-neutral-600'
                        }`}
                      >
                        {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                      </div>

                      {/* Shirt Badge */}
                      <div className="w-10 h-10 rounded-xl bg-black dark:bg-white text-white dark:text-black flex items-center justify-center font-black font-mono tabular-nums text-sm shrink-0">
                        {player.shirtNumber}
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-bold text-black dark:text-white truncate">
                            {player.name}
                          </span>
                          {player.isInjured && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-neutral-900 text-white dark:bg-white dark:text-black text-[10px] font-black uppercase tracking-wider border border-neutral-400 shadow-sm shrink-0">
                              <AlertTriangle className="w-3 h-3 text-white dark:text-black" />
                              INJURED
                            </span>
                          )}
                          {player.isArchived && (
                            <span className="px-1.5 py-0.5 rounded bg-neutral-200 dark:bg-neutral-700 text-[10px] font-bold text-neutral-700 dark:text-neutral-200 shrink-0">
                              ARCHIVED
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-0.5 text-xs text-neutral-500 min-w-0">
                          <span className="font-bold text-neutral-800 dark:text-neutral-200 shrink-0">
                            {player.position}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{player.team}</span>
                        </div>
                      </div>
                    </div>
                  </motion.button>
                );
              }

              return (
                <motion.div
                  key={player.id}
                  layout
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                  whileHover={!isActionActive ? { y: -1 } : undefined}
                  data-testid={`player-card-${player.id}`}
                  data-player-id={player.id}
                  data-longpress-active={isActionActive ? 'true' : 'false'}
                  onPointerDown={(e) => {
                    if (e.pointerType === 'mouse' && e.button !== 0) return;
                    if ((e.target as HTMLElement).closest('button')) return;
                    startLongPress(player.id, e.clientX, e.clientY);
                  }}
                  onPointerMove={(e) => {
                    if (!pressOriginRef.current) return;
                    const dx = Math.abs(e.clientX - pressOriginRef.current.x);
                    const dy = Math.abs(e.clientY - pressOriginRef.current.y);
                    if (dx > 10 || dy > 10) {
                      cancelLongPress();
                    }
                  }}
                  onPointerUp={() => cancelLongPress()}
                  onPointerCancel={() => cancelLongPress()}
                  onContextMenu={(e) => e.preventDefault()}
                  className={`p-3.5 bg-white dark:bg-neutral-900 border rounded-2xl flex flex-col gap-3 shadow-xs transition-all select-none touch-pan-y ${
                    isActionActive
                      ? 'border-black dark:border-white ring-2 ring-black dark:ring-white'
                      : isPressing
                        ? 'border-neutral-500 dark:border-neutral-400 scale-[0.985]'
                        : 'border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {/* Shirt Badge */}
                      <div className="w-10 h-10 rounded-xl bg-black dark:bg-white text-white dark:text-black flex items-center justify-center font-black font-mono tabular-nums text-sm shrink-0">
                        {player.shirtNumber}
                      </div>

                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-bold text-black dark:text-white truncate">
                            {player.name}
                          </h3>

                          {/* Prominent Medical / Injury Flag */}
                          {player.isInjured && (
                            <span
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-neutral-900 text-white dark:bg-white dark:text-black text-[10px] font-black uppercase tracking-wider border border-neutral-400 shadow-sm shrink-0"
                              title={player.medicalNote || 'Active injury flag'}
                            >
                              <AlertTriangle className="w-3 h-3 text-white dark:text-black" />
                              INJURED
                            </span>
                          )}

                          {player.isArchived && (
                            <span className="px-1.5 py-0.5 rounded bg-neutral-200 dark:bg-neutral-800 text-[10px] font-bold text-neutral-600 dark:text-neutral-300 shrink-0">
                              ARCHIVED
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 mt-0.5 text-xs text-neutral-500 min-w-0">
                          <span className="font-bold text-neutral-800 dark:text-neutral-200 shrink-0">
                            {player.position}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">{player.team}</span>
                          {player.medicalNote && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[11px] italic text-neutral-600 dark:text-neutral-400 truncate max-w-[180px]">
                                {player.medicalNote}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Player 5-Session Trend Sparkline */}
                  {activeMetric && sparklineByPlayerId.get(player.id) && (
                    <PlayerMetricSparklineStrip
                      sparkline={sparklineByPlayerId.get(player.id)!}
                      playerName={player.name}
                    />
                  )}

                  {/* Long-press Revealed Actions: Both Edit and Archive/Restore */}
                  {isActionActive && (
                    <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-neutral-200 dark:border-neutral-800">
                      <div className="flex items-center gap-2 flex-1">
                        <button
                          type="button"
                          onClick={() => {
                            setActionPlayerId(null);
                            openEditModal(player);
                          }}
                          aria-label={`Edit ${player.name}`}
                          className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-black dark:bg-white text-white dark:text-black text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer hover:opacity-90 transition-opacity"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>

                        {player.isArchived ? (
                          <button
                            type="button"
                            onClick={() => {
                              setActionPlayerId(null);
                              onArchiveToggle(player.id, false);
                            }}
                            aria-label={`Restore ${player.name}`}
                            className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-black dark:text-white border border-neutral-300 dark:border-neutral-700 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Restore</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setActionPlayerId(null);
                              onArchiveToggle(player.id, true);
                            }}
                            aria-label={`Archive ${player.name}`}
                            className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-black dark:text-white border border-neutral-300 dark:border-neutral-700 text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
                          >
                            <Archive className="w-3.5 h-3.5" />
                            <span>Archive</span>
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setActionPlayerId(null)}
                        aria-label={`Done managing ${player.name}`}
                        className="min-h-[44px] min-w-[44px] px-2.5 py-2 rounded-xl text-neutral-500 hover:text-black dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center justify-center cursor-pointer transition-colors"
                        title="Dismiss actions"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </motion.div>
              );
            })}
          </AnimatePresence>
        )}
      </div>

      {/* Add / Edit Player Modal */}
      <AnimatePresence>
        {showAddModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setShowAddModal(false)}
              className="absolute inset-0 bg-black/70 backdrop-blur-xs"
            />
            <motion.form
              initial={{ opacity: 0, scale: 0.94, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 16 }}
              transition={{ type: 'spring', stiffness: 300, damping: 30 }}
              onSubmit={handleFormSubmit}
              className="relative z-10 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4"
            >
              <h3 className="text-lg font-black uppercase tracking-tight text-black dark:text-white">
                {editingPlayer ? 'Edit Player Profile' : 'Add New Player'}
              </h3>

              <div className="grid grid-cols-4 gap-2">
                <div className="col-span-1">
                  <label className="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-1">
                    # Shirt
                  </label>
                  <input
                    type="number"
                    value={shirtNumber}
                    onChange={(e) => setShirtNumber(parseInt(e.target.value) || 1)}
                    required
                    min={1}
                    max={99}
                    className="w-full px-3 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-center text-sm font-black text-black dark:text-white"
                  />
                </div>

                <div className="col-span-3">
                  <label className="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    placeholder="e.g. Jude Bellingham"
                    className="w-full px-3 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-sm font-semibold text-black dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-1">
                    Team / Squad
                  </label>
                  <input
                    type="text"
                    value={team}
                    onChange={(e) => setTeam(e.target.value)}
                    required
                    placeholder="e.g. CDBS"
                    className="w-full px-3 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-semibold text-black dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-neutral-500 mb-1">
                    Position
                  </label>
                  <select
                    value={position}
                    onChange={(e) => setPosition(e.target.value as StandardPosition)}
                    className="w-full px-3 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-semibold text-black dark:text-white"
                  >
                    {STANDARD_POSITIONS.map((pos) => (
                      <option key={pos} value={pos}>
                        {pos}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Medical / Injury Section */}
              <div className="p-3.5 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-neutral-500" />
                    Active Medical / Injury Flag
                  </span>
                  <input
                    type="checkbox"
                    id="injuredCheckbox"
                    checked={isInjured}
                    onChange={(e) => setIsInjured(e.target.checked)}
                    className="w-4 h-4 accent-black dark:accent-white cursor-pointer"
                  />
                </div>

                {isInjured && (
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-neutral-500 mb-1">
                      Medical Note / Return to Play Status
                    </label>
                    <input
                      type="text"
                      value={medicalNote}
                      onChange={(e) => setMedicalNote(e.target.value)}
                      placeholder="e.g. Ankle sprain - non-contact warmup only"
                      className="w-full px-3 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-lg text-xs font-medium text-black dark:text-white"
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 text-xs font-bold uppercase text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
                >
                  Cancel
                </motion.button>
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  type="submit"
                  className="px-5 py-2 bg-black dark:bg-white text-white dark:text-black font-bold uppercase text-xs rounded-xl hover:opacity-90 cursor-pointer shadow-sm"
                >
                  {editingPlayer ? 'Update Player' : 'Save Player'}
                </motion.button>
              </div>
            </motion.form>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
