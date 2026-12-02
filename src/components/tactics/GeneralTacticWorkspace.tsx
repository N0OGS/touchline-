import React, { useMemo, useState } from 'react';
import {
  GameFormat,
  OpponentToken,
  PlayerTacticalProfile,
  SquadTacticalSummary,
  StandardPosition,
  TacticalPlay,
  TacticalRouteType,
  TacticalToken,
} from '../../types/coach';
import { TacticsPitchBoard } from './TacticsPitchBoard';
import {
  buildFreeBoardQuickPreset,
  OPPONENT_PILE_SET,
  OpponentPileItem,
  placeOpponentFromSet,
  placePlayerFromPile,
  removeOpponentFromBoard,
  removePlayerFromBoard,
} from '../../utils/tacticsGeneralBoard';
import { buildOpponentGhostShape } from '../../utils/tacticsEngine';
import {
  GripVertical,
  Plus,
  RotateCcw,
  Save,
  Search,
  Shield,
  Trash2,
  Users,
  X,
} from 'lucide-react';

interface GeneralTacticWorkspaceProps {
  activeTeam: string;
  squadSummary: SquadTacticalSummary;
  format: GameFormat;
  onSaveAsPlay: (play: TacticalPlay) => void;
}

const POS_FILTERS: Array<StandardPosition | 'All'> = ['All', 'GK', 'CB', 'FB/WB', 'CM', 'W', 'ST'];

export const GeneralTacticWorkspace: React.FC<GeneralTacticWorkspaceProps> = ({
  activeTeam,
  squadSummary,
  format,
  onSaveAsPlay,
}) => {
  const [boardName, setBoardName] = useState<string>('General Tactic Sketch');
  const [boardTokens, setBoardTokens] = useState<TacticalToken[]>([]);
  const [boardOpponents, setBoardOpponents] = useState<OpponentToken[]>([]);
  const [ballStart, setBallStart] = useState<{ x: number; y: number }>({ x: 50, y: 50 });
  const [ballEnd, setBallEnd] = useState<{ x: number; y: number } | undefined>(undefined);
  const [dragMode, setDragMode] = useState<'current' | 'phantom'>('current');
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [selectedOpponentSlotId, setSelectedOpponentSlotId] = useState<string | null>(null);
  const [pendingPlacement, setPendingPlacement] = useState<
    | { kind: 'player'; profile: PlayerTacticalProfile }
    | { kind: 'opponent'; item: OpponentPileItem }
    | null
  >(null);
  const [pileSearch, setPileSearch] = useState<string>('');
  const [posFilter, setPosFilter] = useState<StandardPosition | 'All'>('All');
  const [notice, setNotice] = useState<string | null>(null);

  const placedPlayerIds = useMemo(
    () => new Set(boardTokens.map((t) => t.playerId).filter(Boolean) as string[]),
    [boardTokens]
  );

  const placedOpponentIds = useMemo(
    () => new Set(boardOpponents.map((o) => o.slotId)),
    [boardOpponents]
  );

  const filteredPile = useMemo(() => {
    const q = pileSearch.trim().toLowerCase();
    return squadSummary.playerProfiles.filter((p) => {
      if (posFilter !== 'All' && p.position !== posFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        String(p.shirtNumber).includes(q) ||
        p.position.toLowerCase().includes(q)
      );
    });
  }, [squadSummary.playerProfiles, pileSearch, posFilter]);

  const handleDropFromPile = (
    payload: { kind: 'player' | 'opponent'; id: string },
    x: number,
    y: number
  ) => {
    if (payload.kind === 'player') {
      const profile = squadSummary.playerProfiles.find((p) => p.playerId === payload.id);
      if (!profile) return;
      const next = placePlayerFromPile(boardTokens, profile, { x, y });
      setBoardTokens(next);
      setSelectedSlotId(`free_p_${profile.playerId}`);
      setSelectedOpponentSlotId(null);
      setPendingPlacement(null);
      setNotice(`Placed #${profile.shirtNumber} ${profile.name} on the general board.`);
    } else {
      const item = OPPONENT_PILE_SET.find((o) => o.slotId === payload.id);
      if (!item) return;
      const next = placeOpponentFromSet(boardOpponents, item, { x, y });
      setBoardOpponents(next);
      setSelectedOpponentSlotId(item.slotId);
      setSelectedSlotId(null);
      setPendingPlacement(null);
      setNotice(`Placed opponent ${item.label} marker on the general board.`);
    }
  };

  const handleTapEmptyPitch = (x: number, y: number) => {
    if (!pendingPlacement) return;
    if (pendingPlacement.kind === 'player') {
      handleDropFromPile({ kind: 'player', id: pendingPlacement.profile.playerId }, x, y);
    } else {
      handleDropFromPile({ kind: 'opponent', id: pendingPlacement.item.slotId }, x, y);
    }
  };

  const handleMoveToken = (slotId: string, kind: 'current' | 'phantom', x: number, y: number) => {
    setBoardTokens((prev) =>
      prev.map((tok) => {
        if (tok.slotId !== slotId) return tok;
        if (kind === 'phantom') {
          return { ...tok, targetX: x, targetY: y };
        }
        // Keep phantom synced when token hasn't diverged yet
        const hadDiverged = Math.hypot(tok.targetX - tok.x, tok.targetY - tok.y) >= 1.8;
        return {
          ...tok,
          x,
          y,
          targetX: hadDiverged ? tok.targetX : x,
          targetY: hadDiverged ? tok.targetY : y,
        };
      })
    );
  };

  const handleMoveOpponent = (slotId: string, x: number, y: number) => {
    setBoardOpponents((prev) =>
      prev.map((o) => (o.slotId === slotId ? { ...o, x, y } : o))
    );
  };

  const handleQuickAddPlayer = (profile: PlayerTacticalProfile) => {
    if (placedPlayerIds.has(profile.playerId)) {
      setBoardTokens((prev) => removePlayerFromBoard(prev, profile.playerId));
      if (selectedSlotId === `free_p_${profile.playerId}`) setSelectedSlotId(null);
      return;
    }
    const next = placePlayerFromPile(boardTokens, profile);
    setBoardTokens(next);
    setSelectedSlotId(`free_p_${profile.playerId}`);
    setSelectedOpponentSlotId(null);
  };

  const handleQuickAddOpponent = (item: OpponentPileItem) => {
    if (placedOpponentIds.has(item.slotId)) {
      setBoardOpponents((prev) => removeOpponentFromBoard(prev, item.slotId));
      if (selectedOpponentSlotId === item.slotId) setSelectedOpponentSlotId(null);
      return;
    }
    const next = placeOpponentFromSet(boardOpponents, item);
    setBoardOpponents(next);
    setSelectedOpponentSlotId(item.slotId);
    setSelectedSlotId(null);
  };

  const handleDropPresetSquad = (presetFormat: GameFormat) => {
    const presetTokens = buildFreeBoardQuickPreset(squadSummary, presetFormat);
    setBoardTokens(presetTokens);
    setSelectedSlotId(presetTokens[0]?.slotId || null);
    setNotice(`Dropped ${presetTokens.length} squad players (${presetFormat}) onto the general board.`);
  };

  const handleDropPresetOpponents = (presetFormat: GameFormat) => {
    const formationName = presetFormat === '7v7' ? '2-3-1' : presetFormat === '8v8' ? '3-3-1' : '4-3-3';
    const oppShape = buildOpponentGhostShape(presetFormat, formationName, 'balanced').map(
      (opp, idx) => ({
        ...opp,
        slotId: OPPONENT_PILE_SET[idx]?.slotId || `opp_gen_${idx}`,
      })
    );
    setBoardOpponents(oppShape);
    setNotice(`Dropped ${oppShape.length} opponent markers (${formationName}) onto the board.`);
  };

  const handleSaveBoardAsPlay = () => {
    if (boardTokens.length === 0) {
      setNotice('Place at least 1 squad player on the pitch before saving.');
      return;
    }
    const inferredFormat: GameFormat =
      boardTokens.length <= 7 ? '7v7' : boardTokens.length <= 8 ? '8v8' : '11v11';
    const nowIso = new Date().toISOString();
    const play: TacticalPlay = {
      id: `free_play_${Date.now()}`,
      name: boardName.trim() || 'General Tactic Sketch',
      team: activeTeam,
      format: inferredFormat,
      formation: 'Free Shape',
      phase: 'attacking',
      objective: `Custom general board layout (${boardTokens.length} squad vs ${boardOpponents.length} opponents).`,
      rationale: 'Built on the General Tactic Board from squad pile & opponent set.',
      tokens: boardTokens,
      ballStart,
      ballEnd,
      source: 'custom',
      usageCount: 0,
      successScore: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    onSaveAsPlay(play);
    setNotice(`Saved "${play.name}" to your Saved Plays store.`);
  };

  const selectedToken = boardTokens.find((t) => t.slotId === selectedSlotId) || null;
  const selectedOpponent = boardOpponents.find((o) => o.slotId === selectedOpponentSlotId) || null;

  return (
    <div data-testid="general-tactic-board" className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      {/* Left: Interactive Free Pitch + Quick Pile Actions */}
      <div className="lg:col-span-6 space-y-2.5">
        <TacticsPitchBoard
          format={boardTokens.length > 8 ? '11v11' : format}
          boardLabel="General Tactic Board (Free Placement)"
          tokens={boardTokens}
          opponentTokens={boardOpponents}
          showOpponent={true}
          interactiveOpponents={true}
          selectedOpponentSlotId={selectedOpponentSlotId}
          onSelectOpponentSlot={(slotId) => {
            setSelectedOpponentSlotId(slotId);
            setSelectedSlotId(null);
          }}
          onMoveOpponent={handleMoveOpponent}
          onRemoveOpponent={(slotId) => {
            setBoardOpponents((prev) => removeOpponentFromBoard(prev, slotId));
            if (selectedOpponentSlotId === slotId) setSelectedOpponentSlotId(null);
            setNotice('Dragged opponent off board back to Opponent Set.');
          }}
          ballStart={ballStart}
          ballEnd={ballEnd}
          selectedSlotId={selectedSlotId}
          dragMode={dragMode}
          activeStepFilter={0}
          previewProgress={0}
          onSelectSlot={(slotId) => {
            setSelectedSlotId(slotId);
            setSelectedOpponentSlotId(null);
          }}
          onMoveToken={handleMoveToken}
          onRemoveToken={(slotId) => {
            setBoardTokens((prev) => removePlayerFromBoard(prev, slotId));
            if (selectedSlotId === slotId) setSelectedSlotId(null);
            setNotice('Dragged player off board back to Squad Pile.');
          }}
          onMoveBall={(kind, x, y) => {
            if (kind === 'start') setBallStart({ x, y });
            else setBallEnd({ x, y });
          }}
          onDropFromPile={handleDropFromPile}
          pendingPlacementLabel={
            pendingPlacement
              ? pendingPlacement.kind === 'player'
                ? `#${pendingPlacement.profile.shirtNumber} ${pendingPlacement.profile.name}`
                : `Opp ${pendingPlacement.item.label}`
              : null
          }
          onTapEmptyPitch={handleTapEmptyPitch}
        />

        {/* Free Board Controls */}
        <div className="bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 bg-neutral-100 dark:bg-neutral-900 p-1 rounded-xl border border-neutral-200 dark:border-neutral-800">
              <button
                type="button"
                onClick={() => setDragMode('current')}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase cursor-pointer ${
                  dragMode === 'current'
                    ? 'bg-black text-white dark:bg-white dark:text-black'
                    : 'text-neutral-500'
                }`}
              >
                Move Pieces
              </button>
              <button
                type="button"
                onClick={() => setDragMode('phantom')}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase cursor-pointer ${
                  dragMode === 'phantom'
                    ? 'bg-black text-white dark:bg-white dark:text-black'
                    : 'text-neutral-500'
                }`}
              >
                Draw Phantom Run
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setBoardTokens([]);
                  setBoardOpponents([]);
                  setBallStart({ x: 50, y: 50 });
                  setBallEnd(undefined);
                  setSelectedSlotId(null);
                  setSelectedOpponentSlotId(null);
                  setPendingPlacement(null);
                }}
                className="min-h-[32px] px-2.5 py-1 rounded-xl border border-neutral-300 dark:border-neutral-700 text-[10px] font-bold uppercase text-neutral-700 dark:text-neutral-300 flex items-center gap-1 cursor-pointer hover:bg-neutral-100 dark:hover:bg-neutral-900"
              >
                <RotateCcw className="w-3 h-3" /> Clear Pitch
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={boardName}
              onChange={(e) => setBoardName(e.target.value)}
              aria-label="General Board Play Name"
              className="flex-1 h-9 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs font-bold text-black dark:text-white"
            />
            <button
              type="button"
              onClick={handleSaveBoardAsPlay}
              className="h-9 px-3.5 rounded-xl bg-black dark:bg-white text-white dark:text-black text-[11px] font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer hover:opacity-90 shrink-0"
            >
              <Save className="w-3.5 h-3.5" /> Save to Playbook
            </button>
          </div>

          {notice && (
            <p className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
              {notice}
            </p>
          )}
        </div>
      </div>

      {/* Right: Squad Pile + Opponent Set + Selected Piece Controls */}
      <div className="lg:col-span-6 space-y-3">
        {/* Selected Placed Piece Controls */}
        {(selectedToken || selectedOpponent) && (
          <div className="bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 block">
                  {selectedToken ? 'Selected Squad Piece' : 'Selected Opponent Piece'}
                </span>
                <h3 className="text-sm font-black text-black dark:text-white">
                  {selectedToken
                    ? `#${selectedToken.shirtNumber} ${selectedToken.label} (${selectedToken.role})`
                    : `${selectedOpponent?.label} Opponent Marker`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (selectedToken) {
                    setBoardTokens((prev) => removePlayerFromBoard(prev, selectedToken.slotId));
                    setSelectedSlotId(null);
                  } else if (selectedOpponent) {
                    setBoardOpponents((prev) =>
                      removeOpponentFromBoard(prev, selectedOpponent.slotId)
                    );
                    setSelectedOpponentSlotId(null);
                  }
                }}
                className="px-2.5 py-1.5 rounded-xl border border-neutral-300 dark:border-neutral-700 text-[10px] font-bold uppercase text-black dark:text-white flex items-center gap-1 cursor-pointer hover:bg-neutral-100 dark:hover:bg-neutral-900"
              >
                <Trash2 className="w-3.5 h-3.5" /> Remove from Pitch
              </button>
            </div>

            {selectedToken && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block text-[9px] font-bold uppercase text-neutral-500 mb-1">
                    Route Type
                  </label>
                  <select
                    value={selectedToken.routeType}
                    onChange={(e) =>
                      setBoardTokens((prev) =>
                        prev.map((t) =>
                          t.slotId === selectedToken.slotId
                            ? { ...t, routeType: e.target.value as TacticalRouteType }
                            : t
                        )
                      )
                    }
                    className="w-full h-8 px-2 rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs font-semibold text-black dark:text-white"
                  >
                    <option value="run">Run</option>
                    <option value="pass">Pass</option>
                    <option value="press">Press</option>
                    <option value="cover">Cover</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[9px] font-bold uppercase text-neutral-500 mb-1">
                    Cue / Note
                  </label>
                  <input
                    type="text"
                    value={selectedToken.instruction}
                    onChange={(e) =>
                      setBoardTokens((prev) =>
                        prev.map((t) =>
                          t.slotId === selectedToken.slotId
                            ? { ...t, instruction: e.target.value }
                            : t
                        )
                      )
                    }
                    className="w-full h-8 px-2.5 rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs text-black dark:text-white"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Squad Player Pile */}
        <div
          data-testid="general-player-pile"
          className="bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-3.5 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-black dark:text-white" />
              <div>
                <h3 className="text-xs font-black uppercase tracking-wider text-black dark:text-white">
                  Squad Player Pile ({boardTokens.length}/{squadSummary.playerProfiles.length} on pitch)
                </h3>
                <p className="text-[10px] text-neutral-500">
                  Drag chips onto pitch · drag off pitch or click × to remove
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleDropPresetSquad('7v7')}
                className="px-2 py-1 rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-[10px] font-bold uppercase text-black dark:text-white cursor-pointer hover:border-black dark:hover:border-white"
              >
                Drop 7v7
              </button>
              <button
                type="button"
                onClick={() => handleDropPresetSquad('11v11')}
                className="px-2 py-1 rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-[10px] font-bold uppercase text-black dark:text-white cursor-pointer hover:border-black dark:hover:border-white"
              >
                Drop 11v11
              </button>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={pileSearch}
                onChange={(e) => setPileSearch(e.target.value)}
                placeholder="Search player # or name..."
                aria-label="Search Squad Pile"
                className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs text-black dark:text-white"
              />
            </div>

            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              {POS_FILTERS.map((pos) => (
                <button
                  key={pos}
                  type="button"
                  onClick={() => setPosFilter(pos)}
                  className={`px-2 py-1 rounded-md text-[10px] font-bold uppercase shrink-0 cursor-pointer ${
                    posFilter === pos
                      ? 'bg-black text-white dark:bg-white dark:text-black'
                      : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-500'
                  }`}
                >
                  {pos}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-[240px] overflow-y-auto pr-1">
            {filteredPile.map((p) => {
              const isPlaced = placedPlayerIds.has(p.playerId);
              const isArmed =
                pendingPlacement?.kind === 'player' &&
                pendingPlacement.profile.playerId === p.playerId;

              return (
                <div
                  key={p.playerId}
                  draggable
                  onDragStart={(e) => {
                    const payload = JSON.stringify({ kind: 'player', id: p.playerId });
                    e.dataTransfer.setData('application/x-touchline-pile', payload);
                    e.dataTransfer.setData('text/plain', payload);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  data-testid={`pile-player-${p.playerId}`}
                  className={`flex items-center justify-between gap-2 p-2 rounded-xl border transition-colors ${
                    isPlaced
                      ? 'bg-neutral-100 dark:bg-neutral-900 border-black dark:border-white'
                      : isArmed
                        ? 'bg-neutral-200 dark:bg-neutral-800 border-black dark:border-white'
                        : 'bg-neutral-50 dark:bg-neutral-900/60 border-neutral-200 dark:border-neutral-800 hover:border-neutral-400'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (isPlaced) {
                        setSelectedSlotId(`free_p_${p.playerId}`);
                        setSelectedOpponentSlotId(null);
                      } else {
                        setPendingPlacement(
                          isArmed ? null : { kind: 'player', profile: p }
                        );
                      }
                    }}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-grab active:cursor-grabbing"
                  >
                    <GripVertical className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    <span className="w-6 h-6 rounded-lg bg-black dark:bg-white text-white dark:text-black font-mono text-[10px] font-black flex items-center justify-center shrink-0">
                      {p.shirtNumber}
                    </span>
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-black dark:text-white block truncate">
                        {p.name}
                      </span>
                      <span className="text-[9px] font-mono text-neutral-500 block">
                        {p.position} · OVR {p.overallScore}
                        {p.isInjured ? ' · INJ' : ''}
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    data-testid={`pile-player-toggle-${p.playerId}`}
                    aria-label={isPlaced ? `Remove ${p.name}` : `Place ${p.name}`}
                    onClick={() => handleQuickAddPlayer(p)}
                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 cursor-pointer ${
                      isPlaced
                        ? 'bg-black text-white dark:bg-white dark:text-black'
                        : 'border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-800'
                    }`}
                  >
                    {isPlaced ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Opponent Marker Set */}
        <div
          data-testid="general-opponent-set"
          className="bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-3.5 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-slate-600 dark:text-slate-300" />
              <div>
                <h3 className="text-xs font-black uppercase tracking-wider text-black dark:text-white">
                  Opponent Marker Set ({boardOpponents.length}/{OPPONENT_PILE_SET.length} on pitch)
                </h3>
                <p className="text-[10px] text-neutral-500">
                  Drag opponent pieces onto the pitch or click to drop &amp; reposition
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleDropPresetOpponents('7v7')}
                className="px-2 py-1 rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-[10px] font-bold uppercase text-black dark:text-white cursor-pointer"
              >
                + 7v7 Set
              </button>
              <button
                type="button"
                onClick={() => handleDropPresetOpponents('11v11')}
                className="px-2 py-1 rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-[10px] font-bold uppercase text-black dark:text-white cursor-pointer"
              >
                + 11v11 Set
              </button>
              {boardOpponents.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setBoardOpponents([]);
                    setSelectedOpponentSlotId(null);
                  }}
                  className="px-2 py-1 rounded-lg border border-neutral-300 dark:border-neutral-700 text-[10px] font-bold uppercase text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
            {OPPONENT_PILE_SET.map((opp) => {
              const isPlaced = placedOpponentIds.has(opp.slotId);
              const isArmed =
                pendingPlacement?.kind === 'opponent' &&
                pendingPlacement.item.slotId === opp.slotId;

              return (
                <div
                  key={opp.slotId}
                  draggable
                  onDragStart={(e) => {
                    const payload = JSON.stringify({ kind: 'opponent', id: opp.slotId });
                    e.dataTransfer.setData('application/x-touchline-pile', payload);
                    e.dataTransfer.setData('text/plain', payload);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  data-testid={`pile-opponent-${opp.slotId}`}
                  className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-xl border transition-colors ${
                    isPlaced
                      ? 'bg-slate-900 text-slate-100 border-slate-500'
                      : isArmed
                        ? 'bg-slate-800 text-white border-white'
                        : 'bg-neutral-100 dark:bg-neutral-900 text-black dark:text-white border-neutral-200 dark:border-neutral-800 hover:border-slate-500'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (isPlaced) {
                        setSelectedOpponentSlotId(opp.slotId);
                        setSelectedSlotId(null);
                      } else {
                        setPendingPlacement(
                          isArmed ? null : { kind: 'opponent', item: opp }
                        );
                      }
                    }}
                    className="flex items-center gap-1.5 min-w-0 cursor-grab active:cursor-grabbing"
                  >
                    <span className="w-5 h-5 rounded-full bg-slate-800 border border-slate-500 text-[9px] font-mono font-bold text-slate-100 flex items-center justify-center shrink-0">
                      {opp.shirtNumber}
                    </span>
                    <span className="text-[11px] font-mono font-bold truncate">
                      {opp.label}
                    </span>
                  </button>
                  <button
                    type="button"
                    data-testid={`pile-opponent-toggle-${opp.slotId}`}
                    aria-label={isPlaced ? `Remove opponent ${opp.label}` : `Place opponent ${opp.label}`}
                    onClick={() => handleQuickAddOpponent(opp)}
                    className="p-0.5 rounded hover:bg-black/15 dark:hover:bg-white/15 cursor-pointer shrink-0"
                  >
                    {isPlaced ? <X className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
