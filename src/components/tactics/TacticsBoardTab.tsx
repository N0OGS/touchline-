import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  GameFormat,
  MatchTacticalState,
  Player,
  Session,
  TacticalOutcomeRating,
  TacticalOutcomeTag,
  TacticalPatternCategory,
  TacticalPhase,
  TacticalPlay,
  TacticalRouteType,
  TacticalToken,
  TrainerRecommendationResult,
} from '../../types/coach';
import {
  applyLearnedOutcomeToPlay,
  assignOptimalPlayersToFormation,
  autoFixPlayWithCritic,
  buildOpponentGhostShape,
  computeSquadTacticalSummary,
  evaluateTacticalPlayCritique,
  getFormationByIdOrName,
  getFormationsForFormat,
  instantiatePlayFromTemplate,
  PLAYBOOK_TEMPLATES,
  rankPlaybookTemplatesForSquad,
  sanitizeAiTacticalResponse,
} from '../../utils/tacticsEngine';
import {
  analyzeTacticalPlaysStore,
  applyTrainerPhantomAdjustments,
  categorizeIncomingPlayPattern,
} from '../../utils/tacticsTrainer';
import {
  buildPatternMovementHeatmap,
  HEATMAP_PATTERN_OPTIONS,
} from '../../utils/tacticsHeatmap';
import { TacticsPitchBoard } from './TacticsPitchBoard';
import { GeneralTacticWorkspace } from './GeneralTacticWorkspace';
import {
  Sparkles,
  Play,
  RotateCcw,
  Save,
  CheckCircle2,
  SlidersHorizontal,
  Share2,
  Trash2,
  Users,
  AlertCircle,
  ThumbsUp,
  Wrench,
  ThumbsDown,
  Zap,
  ShieldCheck,
  GitBranch,
  Eye,
  EyeOff,
  Brain,
  Check,
  X,
  Layers,
  LayoutGrid,
} from 'lucide-react';

interface TacticsBoardTabProps {
  players: Player[];
  sessions: Session[];
  activities: Activity[];
  activeTeam: string;
  availableTeams: string[];
  onTeamChange: (team: string) => void;
  savedPlays: TacticalPlay[];
  onSavePlays: (plays: TacticalPlay[]) => void;
  onSharePlayToChat?: (play: TacticalPlay) => void;
}

const FORMAT_OPTIONS: GameFormat[] = ['7v7', '8v8', '11v11'];

const PHASE_OPTIONS: Array<{ id: TacticalPhase; label: string }> = [
  { id: 'attacking', label: 'Attacking' },
  { id: 'defending', label: 'Defending' },
  { id: 'transition', label: 'Transition' },
  { id: 'set_piece', label: 'Set Piece' },
];

const MATCH_STATE_OPTIONS: Array<{ id: MatchTacticalState; label: string }> = [
  { id: 'balanced', label: 'Balanced' },
  { id: 'vs_high_press', label: 'Vs High Press' },
  { id: 'vs_low_block', label: 'Vs Low Block' },
  { id: 'chasing_goal', label: 'Chasing Goal' },
  { id: 'protecting_lead', label: 'Protect Lead' },
];

const OUTCOME_TAG_OPTIONS: Array<{ id: TacticalOutcomeTag; label: string }> = [
  { id: 'broke_press', label: 'Broke Press' },
  { id: 'created_chance', label: 'Created Chance' },
  { id: 'turnover_midfield', label: 'Turnover' },
  { id: 'vulnerable_counter', label: 'Counter Risk' },
];

const QUICK_PROMPTS = [
  'Exploit pace in wide channels',
  'High press trap on goal kick',
  'Third-man wall pass to break press',
];

export const TacticsBoardTab: React.FC<TacticsBoardTabProps> = ({
  players,
  sessions,
  activities,
  activeTeam,
  availableTeams,
  onTeamChange,
  savedPlays,
  onSavePlays,
  onSharePlayToChat,
}) => {
  const [boardMode, setBoardMode] = useState<'playbook' | 'general'>('playbook');
  const [format, setFormat] = useState<GameFormat>('7v7');
  const [phase, setPhase] = useState<TacticalPhase>('attacking');
  const [formationId, setFormationId] = useState<string>('7v7_2_3_1');
  const [opponentFormation, setOpponentFormation] = useState<string>('2-3-1');
  const [matchState, setMatchState] = useState<MatchTacticalState>('balanced');
  const [showOpponent, setShowOpponent] = useState<boolean>(false);
  const [showHeatmap, setShowHeatmap] = useState<boolean>(false);
  const [heatmapPattern, setHeatmapPattern] = useState<
    TacticalPatternCategory | 'All Patterns' | 'active'
  >('active');
  const [trainerEnabled, setTrainerEnabled] = useState<boolean>(false);
  const [isTrainerRunning, setIsTrainerRunning] = useState<boolean>(false);
  const [trainerSuggestion, setTrainerSuggestion] = useState<
    (TrainerRecommendationResult & { critiqueScore?: number }) | null
  >(null);
  const [dragMode, setDragMode] = useState<'current' | 'phantom'>('current');
  const [activeStepFilter, setActiveStepFilter] = useState<0 | 1 | 2 | 3>(0);
  const [previewProgress, setPreviewProgress] = useState<number>(0);
  const [isAnimating, setIsAnimating] = useState<boolean>(false);

  const [aiPrompt, setAiPrompt] = useState<string>('');
  const [aiModeRunning, setAiModeRunning] = useState<'new' | 'evolve' | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const squadSummary = useMemo(
    () =>
      computeSquadTacticalSummary({
        players,
        sessions,
        activities,
        activeTeam,
        format,
      }),
    [players, sessions, activities, activeTeam, format]
  );

  const availableFormations = useMemo(() => getFormationsForFormat(format), [format]);

  const rankedTemplates = useMemo(
    () =>
      rankPlaybookTemplatesForSquad({
        format,
        phase: 'all',
        opponentFormation,
        matchState,
        summary: squadSummary,
        savedPlays,
      }),
    [format, opponentFormation, matchState, squadSummary, savedPlays]
  );

  // Active play state shown on the board
  const [activePlay, setActivePlay] = useState<TacticalPlay>(() => {
    const topTemplate = PLAYBOOK_TEMPLATES.find((t) => t.format === '7v7')!;
    return instantiatePlayFromTemplate({
      template: topTemplate,
      summary: squadSummary,
      opponentFormation: '2-3-1',
      matchState: 'balanced',
    });
  });

  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(
    () => activePlay.tokens[0]?.slotId || null
  );

  const opponentTokens = useMemo(
    () => buildOpponentGhostShape(format, opponentFormation, matchState),
    [format, opponentFormation, matchState]
  );

  const liveCritique = useMemo(
    () =>
      evaluateTacticalPlayCritique({
        play: activePlay,
        summary: squadSummary,
        opponentFormation: showOpponent ? opponentFormation : undefined,
        matchState,
      }),
    [activePlay, squadSummary, showOpponent, opponentFormation, matchState]
  );

  const flaggedSlotIds = useMemo(() => {
    const ids = new Set<string>();
    for (const issue of liveCritique.issues) {
      for (const sid of issue.affectedSlotIds || []) {
        ids.add(sid);
      }
    }
    return Array.from(ids);
  }, [liveCritique]);

  const storeAnalysis = useMemo(() => analyzeTacticalPlaysStore(savedPlays), [savedPlays]);

  const activePattern = useMemo(
    () => categorizeIncomingPlayPattern(activePlay),
    [activePlay]
  );

  const resolvedHeatmapPattern =
    heatmapPattern === 'active' ? activePattern.patternCategory : heatmapPattern;

  const patternHeatmap = useMemo(
    () =>
      buildPatternMovementHeatmap({
        savedPlays,
        sessions,
        activities,
        summary: squadSummary,
        patternFilter: resolvedHeatmapPattern,
        formatFilter: format,
        activePlay,
      }),
    [savedPlays, sessions, activities, squadSummary, resolvedHeatmapPattern, format, activePlay]
  );

  useEffect(() => {
    setTrainerSuggestion(null);
  }, [activePlay.id, format, formationId]);

  const handleSelectFormat = (nextFormat: GameFormat) => {
    setFormat(nextFormat);
    setPreviewProgress(0);
    setIsAnimating(false);
    const nextFormations = getFormationsForFormat(nextFormat);
    const nextFormation = nextFormations[0];
    setFormationId(nextFormation.id);
    setOpponentFormation(nextFormation.name);

    const nextSummary = computeSquadTacticalSummary({
      players,
      sessions,
      activities,
      activeTeam,
      format: nextFormat,
    });
    const bestTemplate = rankPlaybookTemplatesForSquad({
      format: nextFormat,
      phase,
      opponentFormation: nextFormation.name,
      matchState,
      summary: nextSummary,
      savedPlays,
    })[0]?.template;

    if (bestTemplate) {
      const nextPlay = instantiatePlayFromTemplate({
        template: bestTemplate,
        summary: nextSummary,
        opponentFormation: nextFormation.name,
        matchState,
      });
      setFormationId(getFormationByIdOrName(nextFormat, nextPlay.formation).id);
      setActivePlay(nextPlay);
      setSelectedSlotId(nextPlay.tokens[0]?.slotId || null);
    } else {
      const nextTokens = assignOptimalPlayersToFormation({
        formation: nextFormation,
        summary: nextSummary,
      });
      setActivePlay({
        id: `play_${nextFormat}_${Date.now()}`,
        name: `${nextFormat} ${nextFormation.name} Custom`,
        team: activeTeam,
        format: nextFormat,
        formation: nextFormation.name,
        phase,
        opponentFormation: nextFormation.name,
        matchState,
        objective: 'Position squad shape and set phantom runs.',
        rationale: nextSummary.keyInsight,
        tokens: nextTokens,
        ballStart: { x: 50, y: 70 },
        ballEnd: { x: 50, y: 30 },
        source: 'custom',
        usageCount: 0,
        successScore: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      setSelectedSlotId(nextTokens[0]?.slotId || null);
    }
  };

  const handleSelectFormation = (nextFormationId: string) => {
    setFormationId(nextFormationId);
    setPreviewProgress(0);
    setIsAnimating(false);
    const formationDef = getFormationByIdOrName(format, nextFormationId);
    const nextTokens = assignOptimalPlayersToFormation({
      formation: formationDef,
      summary: squadSummary,
    });
    setActivePlay((prev) => ({
      ...prev,
      id: `play_${format}_${Date.now()}`,
      formation: formationDef.name,
      opponentFormation,
      matchState,
      tokens: nextTokens,
      source: 'custom',
      updatedAt: new Date().toISOString(),
    }));
    setSelectedSlotId(nextTokens[0]?.slotId || null);
  };

  const handleAutoAssignBestLineup = () => {
    const formationDef = getFormationByIdOrName(format, activePlay.formation || formationId);
    const optimalTokens = assignOptimalPlayersToFormation({
      formation: formationDef,
      summary: squadSummary,
    });
    // Preserve current phantom targets & instructions per slot
    const currentBySlot = new Map<string, TacticalToken>(
      activePlay.tokens.map((t) => [t.slotId, t])
    );
    const merged = optimalTokens.map((opt) => {
      const cur = currentBySlot.get(opt.slotId);
      if (!cur) return opt;
      return {
        ...cur,
        playerId: opt.playerId,
        label: opt.label,
        shirtNumber: opt.shirtNumber,
      };
    });
    setActivePlay((prev) => ({
      ...prev,
      tokens: merged,
      updatedAt: new Date().toISOString(),
    }));
    setStatusNotice(`Auto-assigned top available ${format} lineup from current squad drill stats.`);
  };

  const handleAutoFixSpacing = () => {
    const fixed = autoFixPlayWithCritic({
      play: activePlay,
      summary: squadSummary,
      opponentFormation: showOpponent ? opponentFormation : undefined,
      matchState,
    });
    setActivePlay(fixed.play);
    setStatusNotice(
      `Spatial Critic refined spacing & rest defense (${fixed.critique.score}/100 fit).`
    );
  };

  // Smooth step animation loop when Preview Execution is playing
  useEffect(() => {
    if (!isAnimating) return;
    let rafId = 0;
    const startTs = performance.now();
    const durationMs = 1700;

    const tick = (now: number) => {
      const elapsed = now - startTs;
      const ratio = Math.min(1, elapsed / durationMs);
      // Ease in-out cubic
      const eased =
        ratio < 0.5 ? 4 * ratio * ratio * ratio : 1 - Math.pow(-2 * ratio + 2, 3) / 2;
      setPreviewProgress(eased);
      if (ratio < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setIsAnimating(false);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isAnimating]);

  const handleTogglePlayPreview = () => {
    if (isAnimating) {
      setIsAnimating(false);
      return;
    }
    if (previewProgress >= 0.99) {
      setPreviewProgress(0);
    }
    setIsAnimating(true);
  };

  const handleMoveToken = (
    slotId: string,
    kind: 'current' | 'phantom',
    x: number,
    y: number
  ) => {
    setActivePlay((prev) => ({
      ...prev,
      tokens: prev.tokens.map((tok) => {
        if (tok.slotId !== slotId) return tok;
        return kind === 'phantom'
          ? { ...tok, targetX: x, targetY: y }
          : { ...tok, x, y };
      }),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleMoveBall = (kind: 'start' | 'end', x: number, y: number) => {
    setActivePlay((prev) => ({
      ...prev,
      ballStart: kind === 'start' ? { x, y } : prev.ballStart,
      ballEnd: kind === 'end' ? { x, y } : prev.ballEnd,
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleUpdateSelectedToken = (patch: Partial<TacticalToken>) => {
    if (!selectedSlotId) return;
    setActivePlay((prev) => ({
      ...prev,
      tokens: prev.tokens.map((t) => (t.slotId === selectedSlotId ? { ...t, ...patch } : t)),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleSwapPlayerInSlot = (slotId: string, playerId: string) => {
    const profile = squadSummary.playerProfiles.find((p) => p.playerId === playerId);
    if (!profile) return;

    setActivePlay((prev) => {
      const existingHolder = prev.tokens.find((t) => t.playerId === playerId);
      const targetSlot = prev.tokens.find((t) => t.slotId === slotId);

      return {
        ...prev,
        tokens: prev.tokens.map((t) => {
          if (t.slotId === slotId) {
            return {
              ...t,
              playerId: profile.playerId,
              label: profile.name.split(' ')[0],
              shirtNumber: profile.shirtNumber,
            };
          }
          if (existingHolder && targetSlot && t.slotId === existingHolder.slotId) {
            return {
              ...t,
              playerId: targetSlot.playerId,
              label: targetSlot.label,
              shirtNumber: targetSlot.shirtNumber,
            };
          }
          return t;
        }),
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const handleLoadTemplate = (templateId: string) => {
    const tpl = PLAYBOOK_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    setPreviewProgress(0);
    setIsAnimating(false);
    setFormat(tpl.format);
    setPhase(tpl.phase);
    const fDef = getFormationByIdOrName(tpl.format, tpl.formation);
    setFormationId(fDef.id);
    const nextPlay = instantiatePlayFromTemplate({
      template: tpl,
      summary: squadSummary,
      opponentFormation,
      matchState,
    });
    setActivePlay(nextPlay);
    setSelectedSlotId(nextPlay.tokens[0]?.slotId || null);
    setStatusNotice(`Loaded "${tpl.name}" (${tpl.era}) matched to ${activeTeam}.`);
  };

  const handleLoadSavedPlay = (play: TacticalPlay) => {
    setPreviewProgress(0);
    setIsAnimating(false);
    setFormat(play.format);
    setPhase(play.phase);
    const fDef = getFormationByIdOrName(play.format, play.formation);
    setFormationId(fDef.id);
    if (play.opponentFormation) {
      setOpponentFormation(play.opponentFormation);
    }
    if (play.matchState) {
      setMatchState(play.matchState);
    }
    setActivePlay(play);
    setSelectedSlotId(play.tokens[0]?.slotId || null);
    setStatusNotice(`Loaded saved play "${play.name}".`);
  };

  const handleSaveCurrentPlay = () => {
    const nowIso = new Date().toISOString();
    const existingIdx = savedPlays.findIndex((p) => p.id === activePlay.id);
    const playToSave: TacticalPlay = {
      ...activePlay,
      team: activeTeam,
      opponentFormation,
      matchState,
      critiqueScore: liveCritique.score,
      critiqueNotes: liveCritique.issues.map((i) => i.message),
      updatedAt: nowIso,
    };

    const nextList =
      existingIdx >= 0
        ? savedPlays.map((p, idx) => (idx === existingIdx ? playToSave : p))
        : [playToSave, ...savedPlays];

    onSavePlays(nextList);
    setActivePlay(playToSave);
    setStatusNotice(`Saved "${playToSave.name}" to your squad playbook.`);
  };

  const handleRatePlayOutcome = (
    playId: string,
    rating: TacticalOutcomeRating,
    outcomeTag?: TacticalOutcomeTag
  ) => {
    const nextList = savedPlays.map((p) =>
      p.id === playId ? applyLearnedOutcomeToPlay(p, rating, outcomeTag) : p
    );
    onSavePlays(nextList);
    const updated = nextList.find((p) => p.id === playId);
    if (updated && activePlay.id === playId) {
      setActivePlay(updated);
    }
    setStatusNotice(
      `Recorded "${rating}"${outcomeTag ? ` (${outcomeTag.replace('_', ' ')})` : ''} — tactical AI rankings updated.`
    );
  };

  const handleTagSavedPlay = (playId: string, outcomeTag: TacticalOutcomeTag) => {
    const target = savedPlays.find((p) => p.id === playId);
    if (!target) return;
    const rating: TacticalOutcomeRating = target.rating || 'worked';
    handleRatePlayOutcome(playId, rating, outcomeTag);
  };

  const handleDeleteSavedPlay = (playId: string) => {
    onSavePlays(savedPlays.filter((p) => p.id !== playId));
  };

  const handleAiRecommend = async (mode: 'new' | 'evolve' = 'new') => {
    setAiError(null);
    setStatusNotice(null);
    setAiModeRunning(mode);
    setPreviewProgress(0);
    setIsAnimating(false);

    try {
      const formationDef = getFormationByIdOrName(format, activePlay.formation || formationId);
      const response = await fetch('/api/tactics/recommend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode,
          format,
          formation: formationDef.name,
          phase,
          opponentFormation,
          matchState,
          customPrompt: aiPrompt.trim(),
          teamSummary: squadSummary,
          currentTokens: activePlay.tokens,
          learnedPlayHistory: savedPlays,
          currentPlaySummary:
            mode === 'evolve'
              ? {
                  name: activePlay.name,
                  objective: activePlay.objective,
                  eraOrigin: activePlay.eraOrigin,
                  critiqueScore: liveCritique.score,
                  critiqueIssues: liveCritique.issues.map((i) => i.message),
                }
              : undefined,
        }),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success || !data?.recommendation) {
        throw new Error(
          data?.error || `AI recommendation failed (HTTP ${response.status}).`
        );
      }

      const aiPlay = sanitizeAiTacticalResponse({
        raw: data.recommendation,
        format,
        formation: formationDef,
        phase,
        currentTokens: activePlay.tokens,
        team: activeTeam,
        summary: squadSummary,
        opponentFormation,
        matchState,
        parentPlayId: mode === 'evolve' ? activePlay.id : undefined,
      });

      setActivePlay(aiPlay);
      setPhase(aiPlay.phase);
      setSelectedSlotId(aiPlay.tokens[0]?.slotId || null);
      const lineageHint = aiPlay.eraOrigin ? ` (${aiPlay.eraOrigin})` : '';
      const scoreHint =
        typeof data?.critique?.score === 'number'
          ? ` · Spatial fit ${data.critique.score}/100`
          : '';
      setStatusNotice(
        `${mode === 'evolve' ? 'Evolved' : 'AI generated'} "${aiPlay.name}"${lineageHint}${scoreHint}.`
      );
    } catch (err: any) {
      setAiError(err?.message || 'Unable to reach AI Tactical Engine.');
    } finally {
      setAiModeRunning(null);
    }
  };

  const handleRunTacticalTrainer = async () => {
    setAiError(null);
    setStatusNotice(null);
    setIsTrainerRunning(true);
    setPreviewProgress(0);
    setIsAnimating(false);

    try {
      const response = await fetch('/api/tactics/trainer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activePlay,
          savedPlays,
          teamSummary: squadSummary,
          opponentFormation,
          matchState,
        }),
      });

      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success || !data?.trainerSuggestion) {
        throw new Error(
          data?.error || `AI Tactical Trainer failed (HTTP ${response.status}).`
        );
      }

      setTrainerSuggestion(data.trainerSuggestion);
      setStatusNotice(
        `AI Tactical Trainer audited ${storeAnalysis.totalPlays} stored play(s) and staged ${data.trainerSuggestion.adjustments?.length || 0} phantom improvement(s).`
      );
    } catch (err: any) {
      setAiError(err?.message || 'Unable to reach AI Tactical Trainer.');
    } finally {
      setIsTrainerRunning(false);
    }
  };

  const handleApplyTrainerAdjustments = () => {
    if (!trainerSuggestion) return;
    const updatedPlay = applyTrainerPhantomAdjustments(activePlay, trainerSuggestion);
    setActivePlay(updatedPlay);
    const count = trainerSuggestion.adjustments.length;
    setTrainerSuggestion(null);
    setStatusNotice(`Applied ${count} trainer-suggested phantom movement upgrade(s) to "${updatedPlay.name}".`);
  };

  const selectedToken = activePlay.tokens.find((t) => t.slotId === selectedSlotId) || null;
  const selectedProfile = selectedToken?.playerId
    ? squadSummary.playerProfiles.find((p) => p.playerId === selectedToken.playerId) || null
    : null;

  const teamPlays = savedPlays.filter(
    (p) => activeTeam === 'All Teams' || p.team === activeTeam || p.team === 'All Teams'
  );

  return (
    <div className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-6 py-3 space-y-3">
      {/* Compact Top Bar: Team Filter + Actions + Format/Formation/Phase */}
      <div className="bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h2 className="text-base font-black uppercase tracking-tight text-black dark:text-white">
              Tactical Coach Board
            </h2>

            {/* Board Mode Switcher: Playbook & AI vs General Tactic Board */}
            <div
              role="tablist"
              aria-label="Tactics Board Mode"
              className="flex items-center gap-1 bg-neutral-100 dark:bg-neutral-900 p-1 rounded-xl border border-neutral-200 dark:border-neutral-800"
            >
              <button
                type="button"
                role="tab"
                aria-selected={boardMode === 'playbook'}
                data-testid="mode-playbook-board"
                onClick={() => setBoardMode('playbook')}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer ${
                  boardMode === 'playbook'
                    ? 'bg-black text-white dark:bg-white dark:text-black'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
                }`}
              >
                Playbook &amp; AI
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={boardMode === 'general'}
                data-testid="mode-general-board"
                onClick={() => setBoardMode('general')}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1 transition-colors cursor-pointer ${
                  boardMode === 'general'
                    ? 'bg-black text-white dark:bg-white dark:text-black'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
                }`}
              >
                <LayoutGrid className="w-3 h-3" /> General Board
              </button>
            </div>

            {availableTeams.length > 0 && (
              <div className="flex items-center gap-1 overflow-x-auto">
                <button
                  type="button"
                  onClick={() => onTeamChange('All Teams')}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider shrink-0 transition-colors cursor-pointer ${
                    activeTeam === 'All Teams'
                      ? 'bg-black text-white dark:bg-white dark:text-black'
                      : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 border border-neutral-200 dark:border-neutral-800'
                  }`}
                >
                  All
                </button>
                {availableTeams.map((team) => (
                  <button
                    key={team}
                    type="button"
                    onClick={() => onTeamChange(team)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider shrink-0 transition-colors cursor-pointer ${
                      activeTeam === team
                        ? 'bg-black text-white dark:bg-white dark:text-black'
                        : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 border border-neutral-200 dark:border-neutral-800'
                    }`}
                  >
                    {team}
                  </button>
                ))}
              </div>
            )}
          </div>

          {boardMode === 'playbook' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleAutoAssignBestLineup}
                className="min-h-[36px] px-2.5 py-1 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-900 text-black dark:text-white text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 hover:bg-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
              >
                <Users className="w-3.5 h-3.5" /> Best Lineup
              </button>

              <button
                type="button"
                onClick={handleSaveCurrentPlay}
                className="min-h-[36px] px-3 py-1 rounded-xl bg-black dark:bg-white text-white dark:text-black text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" /> Save Play
              </button>

              {onSharePlayToChat && (
                <button
                  type="button"
                  onClick={() => {
                    onSharePlayToChat(activePlay);
                    setStatusNotice(`Posted "${activePlay.name}" tactical briefing to Staff Chat.`);
                  }}
                  className="min-h-[36px] px-2.5 py-1 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-black dark:text-white text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-900 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" /> Share
                </button>
              )}
            </div>
          )}
        </div>

        {boardMode === 'playbook' && (
          <>
            {/* Single Compact Toolbar: Format + Formation + Phase + Stat Strip */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800 items-center">
          <div className="md:col-span-3 grid grid-cols-3 gap-1 bg-neutral-100 dark:bg-neutral-900 p-1 rounded-xl border border-neutral-200 dark:border-neutral-800">
            {FORMAT_OPTIONS.map((fmt) => (
              <button
                key={fmt}
                type="button"
                onClick={() => handleSelectFormat(fmt)}
                className={`py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wider transition-colors cursor-pointer ${
                  format === fmt
                    ? 'bg-black text-white dark:bg-white dark:text-black'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
                }`}
              >
                {fmt}
              </button>
            ))}
          </div>

          <div className="md:col-span-2">
            <select
              id="tactics-formation-select"
              aria-label="Formation Shape"
              value={formationId}
              onChange={(e) => handleSelectFormation(e.target.value)}
              className="w-full h-[36px] px-2.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs font-bold text-black dark:text-white cursor-pointer"
            >
              {availableFormations.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.format} · {f.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              id="tactics-phase-select"
              aria-label="Tactical Phase"
              value={phase}
              onChange={(e) => {
                const nextPhase = e.target.value as TacticalPhase;
                setPhase(nextPhase);
                setActivePlay((prev) => ({ ...prev, phase: nextPhase }));
              }}
              className="w-full h-[36px] px-2.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs font-bold text-black dark:text-white cursor-pointer"
            >
              {PHASE_OPTIONS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          {/* Squad Stat Badges Inline */}
          <div className="md:col-span-5 grid grid-cols-4 gap-1.5">
            {[
              { label: 'SPD', val: squadSummary.teamSpeedAvg },
              { label: 'AGL', val: squadSummary.teamAgilityAvg },
              { label: 'END', val: squadSummary.teamEnduranceAvg },
              { label: 'TEC', val: squadSummary.teamTechnicalAvg },
            ].map((m) => (
              <div
                key={m.label}
                className="px-2 py-1 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-1"
              >
                <span className="text-[9px] font-black uppercase text-neutral-500">
                  {m.label}
                </span>
                <span className="font-mono text-xs font-black text-black dark:text-white">
                  {m.val !== null ? m.val : '—'}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Opponent Context & Match State Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
              <span>Vs Opponent:</span>
              <select
                id="tactics-opponent-select"
                aria-label="Opponent Formation"
                value={opponentFormation}
                onChange={(e) => setOpponentFormation(e.target.value)}
                className="h-8 px-2 rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs font-bold text-black dark:text-white cursor-pointer"
              >
                {availableFormations.map((f) => (
                  <option key={f.id} value={f.name}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-neutral-500">
              <span>State:</span>
              <select
                id="tactics-match-state-select"
                aria-label="Match Tactical State"
                value={matchState}
                onChange={(e) => setMatchState(e.target.value as MatchTacticalState)}
                className="h-8 px-2 rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs font-bold text-black dark:text-white cursor-pointer"
              >
                {MATCH_STATE_OPTIONS.map((ms) => (
                  <option key={ms.id} value={ms.id}>
                    {ms.label}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              aria-pressed={showOpponent}
              onClick={() => setShowOpponent((prev) => !prev)}
              className={`h-8 px-2.5 rounded-lg border text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors ${
                showOpponent
                  ? 'bg-black text-white dark:bg-white dark:text-black border-transparent'
                  : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800'
              }`}
            >
              {showOpponent ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              {showOpponent ? 'Opponent On' : 'Opponent Off'}
            </button>

            <button
              type="button"
              data-testid="toggle-ai-trainer"
              aria-pressed={trainerEnabled}
              onClick={() => setTrainerEnabled((prev) => !prev)}
              className={`h-8 px-2.5 rounded-lg border text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors ${
                trainerEnabled
                  ? 'bg-black text-white dark:bg-white dark:text-black border-transparent'
                  : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-600'
              }`}
            >
              <Brain className="w-3.5 h-3.5" />
              AI Trainer
            </button>

            <button
              type="button"
              data-testid="toggle-pattern-heatmap"
              aria-pressed={showHeatmap}
              onClick={() => setShowHeatmap((prev) => !prev)}
              className={`h-8 px-2.5 rounded-lg border text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-colors ${
                showHeatmap
                  ? 'bg-black text-white dark:bg-white dark:text-black border-transparent'
                  : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-600'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Heatmap
            </button>
          </div>

          <div
            data-testid="tactics-critic-badge"
            className="flex flex-wrap items-center gap-2"
          >
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-[11px] font-mono font-black text-black dark:text-white">
              <ShieldCheck className="w-3.5 h-3.5" />
              Spatial Critic: {liveCritique.score}/100
            </span>
            {liveCritique.issues.length > 0 && (
              <button
                type="button"
                onClick={handleAutoFixSpacing}
                className="h-8 px-2.5 rounded-lg bg-black dark:bg-white text-white dark:text-black text-[10px] font-black uppercase tracking-wider cursor-pointer hover:opacity-90"
              >
                Auto-Fix Spacing
              </button>
            )}
          </div>
        </div>

        {showHeatmap && (
          <div
            data-testid="heatmap-controls-bar"
            className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/60 -mx-1 px-2.5 py-2 rounded-xl"
          >
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-neutral-500">
                <span>Pattern Heatmap:</span>
                <select
                  aria-label="Heatmap Pattern Filter"
                  data-testid="heatmap-pattern-select"
                  value={heatmapPattern}
                  onChange={(e) =>
                    setHeatmapPattern(
                      e.target.value as TacticalPatternCategory | 'All Patterns' | 'active'
                    )
                  }
                  className="h-7 px-2 rounded-lg bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 text-[11px] font-bold text-black dark:text-white cursor-pointer"
                >
                  <option value="active">
                    Active Play ({activePattern.patternCategory})
                  </option>
                  {HEATMAP_PATTERN_OPTIONS.map((pat) => (
                    <option key={pat} value={pat}>
                      {pat}
                    </option>
                  ))}
                </select>
              </label>

              <span className="text-[10px] font-mono text-neutral-600 dark:text-neutral-300">
                Hotspots: <strong className="text-black dark:text-white">{patternHeatmap.hotspotSummary}</strong>
              </span>
            </div>

            <span className="text-[10px] font-mono text-neutral-500">
              {patternHeatmap.matchingPlayCount} saved · {patternHeatmap.playbookSeedCount} historical · {patternHeatmap.activityLogCount} drill logs
            </span>
          </div>
        )}
          </>
        )}

        {aiError && (
          <div
            role="alert"
            className="p-2.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-400 dark:border-neutral-700 text-xs text-black dark:text-white flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="flex-1">{aiError}</span>
            <button
              type="button"
              onClick={() => setAiError(null)}
              className="text-[10px] font-bold uppercase underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {statusNotice && (
          <div className="p-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-xs text-black dark:text-white flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 font-medium">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {statusNotice}
            </span>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              className="text-[10px] font-bold uppercase text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
            >
              Close
            </button>
          </div>
        )}
      </div>

      {boardMode === 'general' ? (
        <GeneralTacticWorkspace
          activeTeam={activeTeam}
          squadSummary={squadSummary}
          format={format}
          onSaveAsPlay={(play) => {
            onSavePlays([play, ...savedPlays]);
            setStatusNotice(`Saved general board layout "${play.name}" to your playbook.`);
          }}
        />
      ) : (
        /* Main Workspace Grid: Pitch Board Immediately Visible Left + AI/Inspector/Playbook Right */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left: Interactive Pitch Board + Compact Execution Bar */}
          <div className="lg:col-span-6 space-y-2.5">
            <TacticsPitchBoard
              format={format}
              tokens={activePlay.tokens}
              opponentTokens={opponentTokens}
              showOpponent={showOpponent}
              onToggleShowOpponent={() => setShowOpponent((prev) => !prev)}
              showHeatmap={showHeatmap}
              heatmapCells={patternHeatmap.cells}
              trainerAdjustments={
                trainerEnabled && trainerSuggestion ? trainerSuggestion.adjustments : []
              }
              flaggedSlotIds={flaggedSlotIds}
              ballStart={activePlay.ballStart}
              ballEnd={activePlay.ballEnd}
              selectedSlotId={selectedSlotId}
              dragMode={dragMode}
              activeStepFilter={activeStepFilter}
              previewProgress={previewProgress}
              onSelectSlot={setSelectedSlotId}
              onMoveToken={handleMoveToken}
              onMoveBall={handleMoveBall}
            />

          <div className="bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleTogglePlayPreview}
                  className="min-h-[34px] px-3 py-1 rounded-xl bg-black dark:bg-white text-white dark:text-black text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3 h-3" />
                  {isAnimating ? 'Pause' : previewProgress >= 0.99 ? 'Replay' : 'Animate Runs'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsAnimating(false);
                    setPreviewProgress(0);
                  }}
                  aria-label="Reset Play Animation"
                  className="min-h-[34px] px-2.5 py-1 rounded-xl border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" /> Reset
                </button>
              </div>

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
                  Move Start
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
                  Move Phantom
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[10px] text-neutral-500">
              <label className="flex items-center gap-2 flex-1">
                <span className="font-bold uppercase tracking-wider shrink-0">
                  Execution {Math.round(previewProgress * 100)}%
                </span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(previewProgress * 100)}
                  onChange={(e) => {
                    setIsAnimating(false);
                    setPreviewProgress(Number(e.target.value) / 100);
                  }}
                  aria-label="Execution Preview Slider"
                  className="w-full accent-black dark:accent-white cursor-pointer"
                />
              </label>

              <div className="flex items-center gap-1 shrink-0">
                <span className="font-bold uppercase mr-1">Wave:</span>
                {([0, 1, 2, 3] as const).map((step) => (
                  <button
                    key={step}
                    type="button"
                    onClick={() => setActiveStepFilter(step)}
                    className={`px-2 py-0.5 rounded-md font-mono font-bold cursor-pointer ${
                      activeStepFilter === step
                        ? 'bg-black text-white dark:bg-white dark:text-black'
                        : 'bg-neutral-100 dark:bg-neutral-900 text-neutral-500'
                    }`}
                  >
                    {step === 0 ? 'All' : `W${step}`}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Right: AI Engine + Active Play Rationale + Inspector + Playbook & Learning */}
        <div className="lg:col-span-6 space-y-3">
          {/* AI Tactical Assistant & Current Play Summary */}
          <div className="bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-3.5 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-1.5 sm:gap-2">
              <div className="min-w-0 flex-1">
                <input
                  type="text"
                  value={activePlay.name}
                  onChange={(e) =>
                    setActivePlay((prev) => ({ ...prev, name: e.target.value }))
                  }
                  aria-label="Play Name"
                  className="w-full bg-transparent text-sm font-black uppercase tracking-tight text-black dark:text-white border-b border-transparent focus:border-neutral-400 outline-none"
                />
                <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-0.5">
                  {activePlay.objective}
                </p>
              </div>
              <span className="self-start px-2 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 shrink-0">
                {activePlay.source === 'ai' ? 'AI Plan' : activePlay.source === 'playbook' ? 'Playbook' : 'Custom'} · {activePlay.formation}
              </span>
            </div>

            {(activePlay.eraOrigin || activePlay.inspiredBy) && (
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-neutral-600 dark:text-neutral-400">
                {activePlay.eraOrigin && (
                  <span className="px-2 py-0.5 rounded bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 font-bold text-black dark:text-white">
                    {activePlay.eraOrigin}
                  </span>
                )}
                {activePlay.inspiredBy && (
                  <span className="truncate">System: {activePlay.inspiredBy}</span>
                )}
              </div>
            )}

            <div className="p-2.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-[11px] text-neutral-700 dark:text-neutral-300 space-y-1.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-neutral-500">
                  <Zap className="w-3 h-3 shrink-0 text-black dark:text-white" />
                  <span>
                    Optimal Fit: <span className="text-black dark:text-white">{squadSummary.recommendedStyle}</span>
                  </span>
                </div>
                <span className="text-[10px] font-mono font-bold text-neutral-500 shrink-0">
                  Rest Def: {liveCritique.metrics.restDefenders} · Min Gap: {liveCritique.metrics.minSpacing}u
                </span>
              </div>
              <p>{activePlay.rationale || squadSummary.keyInsight}</p>
              <p className="text-[10px] font-medium text-neutral-600 dark:text-neutral-400 border-t border-neutral-200 dark:border-neutral-800 pt-1">
                Critic: {liveCritique.summary}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                placeholder="Ask AI for a play or counter..."
                aria-label="AI Tactical Focus Prompt"
                className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs text-black dark:text-white placeholder:text-neutral-500"
              />
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleAiRecommend('new')}
                  disabled={aiModeRunning !== null}
                  className="flex-1 sm:flex-initial min-h-[38px] px-3 py-1.5 rounded-xl bg-black dark:bg-white text-white dark:text-black text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className={`w-3.5 h-3.5 ${aiModeRunning === 'new' ? 'animate-spin' : ''}`} />
                  {aiModeRunning === 'new' ? 'Thinking...' : 'AI Suggest'}
                </button>
                <button
                  type="button"
                  onClick={() => handleAiRecommend('evolve')}
                  disabled={aiModeRunning !== null}
                  title="Evolve weakest routes in the active play against opponent shape"
                  className="flex-1 sm:flex-initial min-h-[38px] px-3 py-1.5 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-900 text-black dark:text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-1.5 hover:bg-neutral-200 dark:hover:bg-neutral-800 disabled:opacity-50 cursor-pointer"
                >
                  <GitBranch className={`w-3.5 h-3.5 ${aiModeRunning === 'evolve' ? 'animate-pulse' : ''}`} />
                  {aiModeRunning === 'evolve' ? 'Evolving...' : 'Evolve Play'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_PROMPTS.map((qp) => (
                <button
                  key={qp}
                  type="button"
                  onClick={() => setAiPrompt(qp)}
                  className="px-2 py-0.5 rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-[10px] font-medium text-neutral-600 dark:text-neutral-300 hover:border-black dark:hover:border-white cursor-pointer"
                >
                  {qp}
                </button>
              ))}
            </div>
          </div>

          {/* AI Tactical Trainer Continuous Store Audit & Phantom Improvement Agent */}
          {trainerEnabled && (
            <div
              data-testid="ai-trainer-panel"
              className="bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-2xl p-3.5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded-xl bg-black dark:bg-white text-white dark:text-black flex items-center justify-center shrink-0">
                    <Brain className="w-4 h-4" />
                  </span>
                  <div>
                    <h3 className="text-xs font-black uppercase tracking-wider text-black dark:text-white">
                      AI Tactical Trainer
                    </h3>
                    <p className="text-[10px] font-mono text-neutral-500">
                      Auditing {storeAnalysis.totalPlays} TacticalPlays across 7v7 · 8v8 · 11v11
                    </p>
                  </div>
                </div>
                <span className="px-2 py-1 rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-[10px] font-mono font-bold text-black dark:text-white">
                  {activePattern.format} · {activePattern.patternCategory} · {activePattern.efficiencyIndex}% eff
                </span>
              </div>

              {/* Format Efficiency Breakdown */}
              <div className="grid grid-cols-3 gap-2">
                {(['7v7', '8v8', '11v11'] as const).map((fmt) => {
                  const fmtStats = storeAnalysis.byFormat[fmt];
                  const isCurrentFmt = fmt === format;
                  return (
                    <div
                      key={fmt}
                      className={`p-2 rounded-xl border ${
                        isCurrentFmt
                          ? 'bg-neutral-100 dark:bg-neutral-900 border-black dark:border-white'
                          : 'bg-neutral-50 dark:bg-neutral-900/60 border-neutral-200 dark:border-neutral-800'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-black uppercase text-black dark:text-white">
                          {fmt}
                        </span>
                        <span className="text-[10px] font-mono font-bold text-neutral-500">
                          {fmtStats.playCount} {fmtStats.playCount === 1 ? 'play' : 'plays'}
                        </span>
                      </div>
                      <p className="text-[10px] text-neutral-700 dark:text-neutral-300 font-semibold truncate mt-0.5">
                        {fmtStats.dominantPattern || 'No stored pattern'}
                      </p>
                      <p className="text-[9px] font-mono text-neutral-500 mt-0.5">
                        {fmtStats.playCount > 0
                          ? `Eff ${fmtStats.avgEfficiencyIndex}%${fmtStats.workedRatePct !== null ? ` · ${fmtStats.workedRatePct}% won` : ''}`
                          : 'Awaiting plays'}
                      </p>
                    </div>
                  );
                })}
              </div>

              {/* Continuous Store Winning & Inefficiency Signals */}
              <div className="p-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-1 text-[10px]">
                <p className="text-neutral-800 dark:text-neutral-200">
                  <span className="font-black uppercase tracking-wider text-neutral-500 mr-1.5">
                    Top Signal:
                  </span>
                  {storeAnalysis.topWinningSignal}
                </p>
                <p className="text-neutral-700 dark:text-neutral-300">
                  <span className="font-black uppercase tracking-wider text-neutral-500 mr-1.5">
                    Focus Area:
                  </span>
                  {storeAnalysis.topInefficiencySignal}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  data-testid="trainer-suggest-btn"
                  onClick={handleRunTacticalTrainer}
                  disabled={isTrainerRunning}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-black dark:bg-white text-white dark:text-black text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  <Sparkles className={`w-3.5 h-3.5 ${isTrainerRunning ? 'animate-spin' : ''}`} />
                  {isTrainerRunning ? 'Analyzing Patterns...' : 'Suggest Phantom Improvements'}
                </button>

                {trainerSuggestion && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="trainer-apply-btn"
                      onClick={handleApplyTrainerAdjustments}
                      className="min-h-[34px] px-3 py-1 rounded-xl bg-black dark:bg-white text-white dark:text-black text-[10px] font-black uppercase tracking-wider flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" /> Apply Phantom Upgrades
                    </button>
                    <button
                      type="button"
                      onClick={() => setTrainerSuggestion(null)}
                      aria-label="Discard Trainer Suggestion"
                      className="min-h-[34px] px-2.5 py-1 rounded-xl border border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 text-[10px] font-bold uppercase flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" /> Discard
                    </button>
                  </div>
                )}
              </div>

              {trainerSuggestion && (
                <div className="p-2.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="text-xs font-black text-black dark:text-white">
                      {trainerSuggestion.headline}
                    </span>
                    {typeof trainerSuggestion.critiqueScore === 'number' && (
                      <span className="px-2 py-0.5 rounded bg-black dark:bg-white text-white dark:text-black text-[10px] font-mono font-black">
                        Projected Fit: {trainerSuggestion.critiqueScore}/100
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-neutral-700 dark:text-neutral-300">
                    {trainerSuggestion.efficiencyDiagnosis}
                  </p>
                  <p className="text-[10px] font-mono font-bold text-neutral-500">
                    Expected Gain: {trainerSuggestion.expectedGain}
                  </p>

                  {trainerSuggestion.adjustments.length > 0 && (
                    <div className="space-y-1 pt-1 border-t border-neutral-200 dark:border-neutral-800">
                      {trainerSuggestion.adjustments.map((adj) => {
                        const tok = activePlay.tokens.find((t) => t.slotId === adj.slotId);
                        return (
                          <div
                            key={adj.slotId}
                            className="text-[10px] flex items-start justify-between gap-2 text-neutral-800 dark:text-neutral-200"
                          >
                            <span className="font-mono font-bold shrink-0">
                              #{tok?.shirtNumber ?? '?'} {tok?.label ?? adj.slotId} (W{adj.stepOrder} {adj.routeType})
                            </span>
                            <span className="text-neutral-600 dark:text-neutral-400 text-right">
                              {adj.reason}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          {/* Selected Token & Phantom Instruction Inspector */}
          {selectedToken && (
            <div className="bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-black dark:bg-white text-white dark:text-black font-mono font-black text-sm flex items-center justify-center shrink-0">
                    {selectedToken.shirtNumber}
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-sm font-black text-black dark:text-white truncate">
                      {selectedProfile ? selectedProfile.name : selectedToken.label}
                    </h3>
                    <p className="text-[11px] text-neutral-500">
                      Role: {selectedToken.role} ·{' '}
                      {selectedProfile ? selectedProfile.preferredTrait : 'Unassigned slot'}
                    </p>
                  </div>
                </div>
                <SlidersHorizontal className="w-4 h-4 text-neutral-400 shrink-0" />
              </div>

              {selectedProfile && (
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { k: 'Speed', v: selectedProfile.speedScore },
                    { k: 'Agility', v: selectedProfile.agilityScore },
                    { k: 'Endur.', v: selectedProfile.enduranceScore },
                    { k: 'Tech.', v: selectedProfile.technicalScore },
                  ].map((stat) => (
                    <div
                      key={stat.k}
                      className="px-2 py-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-center"
                    >
                      <span className="block text-[9px] font-bold uppercase text-neutral-500">
                        {stat.k}
                      </span>
                      <span className="font-mono text-xs font-black text-black dark:text-white">
                        {stat.v !== null ? stat.v : '—'}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="sm:col-span-3">
                  <label
                    htmlFor="slot-player-swap"
                    className="block text-[10px] font-bold uppercase tracking-wider text-neutral-500 mb-1"
                  >
                    Assign Squad Player
                  </label>
                  <select
                    id="slot-player-swap"
                    value={selectedToken.playerId || ''}
                    onChange={(e) => handleSwapPlayerInSlot(selectedToken.slotId, e.target.value)}
                    className="w-full h-9 px-2.5 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs font-semibold text-black dark:text-white"
                  >
                    <option value="" disabled>
                      Select squad player...
                    </option>
                    {squadSummary.playerProfiles.map((p) => (
                      <option key={p.playerId} value={p.playerId}>
                        #{p.shirtNumber} {p.name} ({p.position}
                        {p.isInjured ? ' · INJURED' : ` · OVR ${p.overallScore}`})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="slot-route-type"
                    className="block text-[10px] font-bold uppercase tracking-wider text-neutral-500 mb-1"
                  >
                    Route Type
                  </label>
                  <select
                    id="slot-route-type"
                    value={selectedToken.routeType}
                    onChange={(e) =>
                      handleUpdateSelectedToken({
                        routeType: e.target.value as TacticalRouteType,
                      })
                    }
                    className="w-full h-9 px-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs font-semibold text-black dark:text-white"
                  >
                    <option value="run">Run</option>
                    <option value="pass">Pass</option>
                    <option value="press">Press</option>
                    <option value="cover">Cover</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="slot-step-wave"
                    className="block text-[10px] font-bold uppercase tracking-wider text-neutral-500 mb-1"
                  >
                    Step Wave
                  </label>
                  <select
                    id="slot-step-wave"
                    value={selectedToken.stepOrder}
                    onChange={(e) =>
                      handleUpdateSelectedToken({
                        stepOrder: Number(e.target.value) as 1 | 2 | 3,
                      })
                    }
                    className="w-full h-9 px-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs font-semibold text-black dark:text-white"
                  >
                    <option value={1}>Wave 1</option>
                    <option value={2}>Wave 2</option>
                    <option value={3}>Wave 3</option>
                  </select>
                </div>

                <div className="sm:col-span-3">
                  <label
                    htmlFor="slot-instruction"
                    className="block text-[10px] font-bold uppercase tracking-wider text-neutral-500 mb-1"
                  >
                    Phantom Route Cue
                  </label>
                  <input
                    id="slot-instruction"
                    type="text"
                    value={selectedToken.instruction}
                    onChange={(e) =>
                      handleUpdateSelectedToken({ instruction: e.target.value })
                    }
                    className="w-full h-9 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-xs text-black dark:text-white"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Stat-Matched Multi-Era Playbook Templates */}
          <div className="bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-black uppercase tracking-wider text-black dark:text-white">
                50-Year {format} Playbook (vs {opponentFormation})
              </h3>
              <span className="text-[10px] font-mono text-neutral-500 shrink-0">
                {rankedTemplates.length} plays
              </span>
            </div>

            <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
              {rankedTemplates.map(({ template, fitScore, learnedBonus, matchupBonus }) => (
                <div
                  key={template.id}
                  className="p-3 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 flex flex-col gap-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-black text-black dark:text-white">
                          {template.name}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-neutral-200 dark:bg-neutral-800 text-[9px] font-mono font-bold uppercase text-neutral-700 dark:text-neutral-300">
                          {template.formation} · {template.phase.replace('_', ' ')}
                        </span>
                      </div>
                      <p className="text-[10px] font-mono text-neutral-500 mt-0.5 truncate">
                        {template.era}
                      </p>
                      <p className="text-[11px] text-neutral-600 dark:text-neutral-400 mt-0.5">
                        {template.objective}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="block font-mono text-xs font-black text-black dark:text-white">
                        {fitScore}% fit
                      </span>
                      {matchupBonus > 0 && (
                        <span className="block font-mono text-[9px] text-neutral-500">
                          +{matchupBonus} vs {opponentFormation}
                        </span>
                      )}
                      {learnedBonus !== 0 && (
                        <span className="block font-mono text-[9px] text-neutral-500">
                          {learnedBonus > 0 ? `+${learnedBonus}` : learnedBonus} learned
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[10px] text-neutral-500 truncate">
                      {template.rationale}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleLoadTemplate(template.id)}
                      className="px-3 py-1 rounded-lg bg-black dark:bg-white text-white dark:text-black text-[10px] font-black uppercase tracking-wider shrink-0 hover:opacity-90 cursor-pointer"
                    >
                      Load Play
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Saved Plays & Outcome Learning Feedback */}
          <div className="bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-black uppercase tracking-wider text-black dark:text-white">
                Saved Plays &amp; AI Learning ({teamPlays.length})
              </h3>
              <span className="text-[10px] text-neutral-500">
                Rate outcomes to train AI agent
              </span>
            </div>

            {teamPlays.length === 0 ? (
              <p className="text-xs text-neutral-500 py-3 text-center border border-dashed border-neutral-300 dark:border-neutral-800 rounded-xl">
                Save a custom or AI play above, then rate how it performed in training or matches so the tactical engine learns your squad.
              </p>
            ) : (
              <div className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
                {teamPlays.map((sp) => (
                  <div
                    key={sp.id}
                    data-testid={`saved-play-${sp.id}`}
                    className="p-3 rounded-xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="text-xs font-black text-black dark:text-white block truncate">
                          {sp.name}
                        </span>
                        <span className="text-[10px] font-mono text-neutral-500 block truncate">
                          {sp.format} · {sp.formation}
                          {sp.opponentFormation ? ` vs ${sp.opponentFormation}` : ''} · Score{' '}
                          {sp.successScore > 0 ? `+${sp.successScore}` : sp.successScore}
                          {typeof sp.critiqueScore === 'number' ? ` · Critic ${sp.critiqueScore}` : ''}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleLoadSavedPlay(sp)}
                          className="px-2.5 py-1 rounded-lg bg-black dark:bg-white text-white dark:text-black text-[10px] font-bold uppercase cursor-pointer"
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSavedPlay(sp.id)}
                          aria-label={`Delete ${sp.name}`}
                          className="p-1.5 rounded-lg text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-neutral-200 dark:border-neutral-800">
                      <span className="text-[10px] font-bold uppercase text-neutral-500 mr-auto">
                        Outcome:
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRatePlayOutcome(sp.id, 'worked')}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 border cursor-pointer ${
                          sp.rating === 'worked'
                            ? 'bg-black text-white dark:bg-white dark:text-black border-transparent'
                            : 'border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
                        }`}
                      >
                        <ThumbsUp className="w-3 h-3" /> Worked
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRatePlayOutcome(sp.id, 'adjusted')}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 border cursor-pointer ${
                          sp.rating === 'adjusted'
                            ? 'bg-black text-white dark:bg-white dark:text-black border-transparent'
                            : 'border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
                        }`}
                      >
                        <Wrench className="w-3 h-3" /> Adjusted
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRatePlayOutcome(sp.id, 'ineffective')}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1 border cursor-pointer ${
                          sp.rating === 'ineffective'
                            ? 'bg-black text-white dark:bg-white dark:text-black border-transparent'
                            : 'border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300'
                        }`}
                      >
                        <ThumbsDown className="w-3 h-3" /> Ineffective
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1 pt-1">
                      {OUTCOME_TAG_OPTIONS.map((tag) => (
                        <button
                          key={tag.id}
                          type="button"
                          onClick={() => handleTagSavedPlay(sp.id, tag.id)}
                          className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase border cursor-pointer ${
                            sp.outcomeTag === tag.id
                              ? 'bg-neutral-800 text-white dark:bg-neutral-200 dark:text-black border-transparent'
                              : 'border-neutral-200 dark:border-neutral-800 text-neutral-500 hover:text-black dark:hover:text-white'
                          }`}
                        >
                          {tag.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        </div>
      )}
    </div>
  );
};
