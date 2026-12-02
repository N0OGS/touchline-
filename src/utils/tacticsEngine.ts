import {
  Activity,
  ActivityUnit,
  GameFormat,
  MatchTacticalState,
  OpponentToken,
  Player,
  PlayerTacticalProfile,
  Session,
  SquadTacticalSummary,
  StandardPosition,
  TacticalCritiqueIssue,
  TacticalCritiqueReport,
  TacticalOutcomeRating,
  TacticalOutcomeTag,
  TacticalPhase,
  TacticalPlay,
  TacticalRouteType,
  TacticalToken,
} from '../types/coach';
import { toNumericChartScale } from './coachMath';
import { resolveCanonicalActivities } from './reportsMath';
import {
  HISTORICAL_PLAYBOOK_TEMPLATES,
  PlaybookMoveSpec,
  PlaybookTemplate,
  RagTacticalReference,
  retrieveHistoricalPlayReferences,
} from './tacticsKnowledgeBase';

export type { PlaybookMoveSpec, PlaybookTemplate, RagTacticalReference };
export const PLAYBOOK_TEMPLATES = HISTORICAL_PLAYBOOK_TEMPLATES;
export { retrieveHistoricalPlayReferences };

export interface FormationSlotTemplate {
  slotId: string;
  role: StandardPosition;
  label: string;
  x: number;
  y: number;
}

export interface FormationDefinition {
  id: string;
  name: string;
  format: GameFormat;
  slots: FormationSlotTemplate[];
}

export const FORMAT_PLAYER_COUNTS: Record<GameFormat, number> = {
  '7v7': 7,
  '8v8': 8,
  '11v11': 11,
};

export const FORMATIONS: FormationDefinition[] = [
  // 7v7 Formations
  {
    id: '7v7_2_3_1',
    name: '2-3-1',
    format: '7v7',
    slots: [
      { slotId: 'gk', role: 'GK', label: 'GK', x: 50, y: 90 },
      { slotId: 'lcb', role: 'CB', label: 'LCB', x: 30, y: 72 },
      { slotId: 'rcb', role: 'CB', label: 'RCB', x: 70, y: 72 },
      { slotId: 'lw', role: 'W', label: 'LM/W', x: 18, y: 48 },
      { slotId: 'cm', role: 'CM', label: 'CM', x: 50, y: 50 },
      { slotId: 'rw', role: 'W', label: 'RM/W', x: 82, y: 48 },
      { slotId: 'st', role: 'ST', label: 'ST', x: 50, y: 24 },
    ],
  },
  {
    id: '7v7_3_2_1',
    name: '3-2-1',
    format: '7v7',
    slots: [
      { slotId: 'gk', role: 'GK', label: 'GK', x: 50, y: 90 },
      { slotId: 'lfb', role: 'FB/WB', label: 'LFB', x: 20, y: 70 },
      { slotId: 'cb', role: 'CB', label: 'CB', x: 50, y: 74 },
      { slotId: 'rfb', role: 'FB/WB', label: 'RFB', x: 80, y: 70 },
      { slotId: 'lcm', role: 'CM', label: 'LCM', x: 35, y: 48 },
      { slotId: 'rcm', role: 'CM', label: 'RCM', x: 65, y: 48 },
      { slotId: 'st', role: 'ST', label: 'ST', x: 50, y: 24 },
    ],
  },
  {
    id: '7v7_2_2_2',
    name: '2-2-2',
    format: '7v7',
    slots: [
      { slotId: 'gk', role: 'GK', label: 'GK', x: 50, y: 90 },
      { slotId: 'lcb', role: 'CB', label: 'LCB', x: 32, y: 73 },
      { slotId: 'rcb', role: 'CB', label: 'RCB', x: 68, y: 73 },
      { slotId: 'lcm', role: 'CM', label: 'LCM', x: 33, y: 50 },
      { slotId: 'rcm', role: 'CM', label: 'RCM', x: 67, y: 50 },
      { slotId: 'lst', role: 'ST', label: 'LST', x: 35, y: 26 },
      { slotId: 'rst', role: 'ST', label: 'RST', x: 65, y: 26 },
    ],
  },

  // 8v8 Formations
  {
    id: '8v8_3_3_1',
    name: '3-3-1',
    format: '8v8',
    slots: [
      { slotId: 'gk', role: 'GK', label: 'GK', x: 50, y: 90 },
      { slotId: 'lfb', role: 'FB/WB', label: 'LFB', x: 20, y: 70 },
      { slotId: 'cb', role: 'CB', label: 'CB', x: 50, y: 74 },
      { slotId: 'rfb', role: 'FB/WB', label: 'RFB', x: 80, y: 70 },
      { slotId: 'lw', role: 'W', label: 'LM', x: 20, y: 47 },
      { slotId: 'cm', role: 'CM', label: 'CM', x: 50, y: 50 },
      { slotId: 'rw', role: 'W', label: 'RM', x: 80, y: 47 },
      { slotId: 'st', role: 'ST', label: 'ST', x: 50, y: 23 },
    ],
  },
  {
    id: '8v8_3_2_2',
    name: '3-2-2',
    format: '8v8',
    slots: [
      { slotId: 'gk', role: 'GK', label: 'GK', x: 50, y: 90 },
      { slotId: 'lcb', role: 'FB/WB', label: 'LCB', x: 22, y: 72 },
      { slotId: 'cb', role: 'CB', label: 'CCB', x: 50, y: 75 },
      { slotId: 'rcb', role: 'FB/WB', label: 'RCB', x: 78, y: 72 },
      { slotId: 'lcm', role: 'CM', label: 'LCM', x: 34, y: 50 },
      { slotId: 'rcm', role: 'CM', label: 'RCM', x: 66, y: 50 },
      { slotId: 'lst', role: 'ST', label: 'LST', x: 35, y: 25 },
      { slotId: 'rst', role: 'ST', label: 'RST', x: 65, y: 25 },
    ],
  },
  {
    id: '8v8_2_3_2',
    name: '2-3-2',
    format: '8v8',
    slots: [
      { slotId: 'gk', role: 'GK', label: 'GK', x: 50, y: 90 },
      { slotId: 'lcb', role: 'CB', label: 'LCB', x: 32, y: 73 },
      { slotId: 'rcb', role: 'CB', label: 'RCB', x: 68, y: 73 },
      { slotId: 'lw', role: 'W', label: 'LM', x: 18, y: 50 },
      { slotId: 'cm', role: 'CM', label: 'CM', x: 50, y: 52 },
      { slotId: 'rw', role: 'W', label: 'RM', x: 82, y: 50 },
      { slotId: 'lst', role: 'ST', label: 'LST', x: 36, y: 25 },
      { slotId: 'rst', role: 'ST', label: 'RST', x: 64, y: 25 },
    ],
  },

  // 11v11 Formations
  {
    id: '11v11_4_3_3',
    name: '4-3-3',
    format: '11v11',
    slots: [
      { slotId: 'gk', role: 'GK', label: 'GK', x: 50, y: 92 },
      { slotId: 'lb', role: 'FB/WB', label: 'LB', x: 16, y: 72 },
      { slotId: 'lcb', role: 'CB', label: 'LCB', x: 38, y: 76 },
      { slotId: 'rcb', role: 'CB', label: 'RCB', x: 62, y: 76 },
      { slotId: 'rb', role: 'FB/WB', label: 'RB', x: 84, y: 72 },
      { slotId: 'cdm', role: 'CM', label: 'CDM', x: 50, y: 58 },
      { slotId: 'lcm', role: 'CM', label: 'LCM', x: 32, y: 45 },
      { slotId: 'rcm', role: 'CM', label: 'RCM', x: 68, y: 45 },
      { slotId: 'lw', role: 'W', label: 'LW', x: 18, y: 25 },
      { slotId: 'st', role: 'ST', label: 'ST', x: 50, y: 20 },
      { slotId: 'rw', role: 'W', label: 'RW', x: 82, y: 25 },
    ],
  },
  {
    id: '11v11_4_4_2',
    name: '4-4-2',
    format: '11v11',
    slots: [
      { slotId: 'gk', role: 'GK', label: 'GK', x: 50, y: 92 },
      { slotId: 'lb', role: 'FB/WB', label: 'LB', x: 16, y: 73 },
      { slotId: 'lcb', role: 'CB', label: 'LCB', x: 38, y: 76 },
      { slotId: 'rcb', role: 'CB', label: 'RCB', x: 62, y: 76 },
      { slotId: 'rb', role: 'FB/WB', label: 'RB', x: 84, y: 73 },
      { slotId: 'lm', role: 'W', label: 'LM', x: 16, y: 48 },
      { slotId: 'lcm', role: 'CM', label: 'LCM', x: 38, y: 51 },
      { slotId: 'rcm', role: 'CM', label: 'RCM', x: 62, y: 51 },
      { slotId: 'rm', role: 'W', label: 'RM', x: 84, y: 48 },
      { slotId: 'lst', role: 'ST', label: 'LST', x: 38, y: 23 },
      { slotId: 'rst', role: 'ST', label: 'RST', x: 62, y: 23 },
    ],
  },
  {
    id: '11v11_3_5_2',
    name: '3-5-2',
    format: '11v11',
    slots: [
      { slotId: 'gk', role: 'GK', label: 'GK', x: 50, y: 92 },
      { slotId: 'lcb', role: 'CB', label: 'LCB', x: 26, y: 75 },
      { slotId: 'ccb', role: 'CB', label: 'CCB', x: 50, y: 78 },
      { slotId: 'rcb', role: 'CB', label: 'RCB', x: 74, y: 75 },
      { slotId: 'lwb', role: 'FB/WB', label: 'LWB', x: 14, y: 50 },
      { slotId: 'cdm', role: 'CM', label: 'CDM', x: 50, y: 58 },
      { slotId: 'lcm', role: 'CM', label: 'LCM', x: 34, y: 44 },
      { slotId: 'rcm', role: 'CM', label: 'RCM', x: 66, y: 44 },
      { slotId: 'rwb', role: 'FB/WB', label: 'RWB', x: 86, y: 50 },
      { slotId: 'lst', role: 'ST', label: 'LST', x: 38, y: 22 },
      { slotId: 'rst', role: 'ST', label: 'RST', x: 62, y: 22 },
    ],
  },
];


export function getFormationsForFormat(format: GameFormat): FormationDefinition[] {
  return FORMATIONS.filter((f) => f.format === format);
}

export function getFormationByIdOrName(format: GameFormat, idOrName?: string): FormationDefinition {
  const list = getFormationsForFormat(format);
  if (idOrName) {
    const match = list.find(
      (f) => f.id === idOrName || f.name.toLowerCase() === idOrName.toLowerCase()
    );
    if (match) return match;
  }
  return list[0];
}

function clampCoord(val: number, min = 4, max = 96): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 50;
  return Math.round(Math.min(max, Math.max(min, val)) * 10) / 10;
}

/**
 * Classifies an activity into one of the four tactical trait dimensions.
 */
function classifyActivityDimension(
  activity: Activity
): 'speed' | 'agility' | 'endurance' | 'technical' {
  const nameLower = (activity.name || '').toLowerCase();
  if (
    nameLower.includes('curve') ||
    nameLower.includes('agility') ||
    nameLower.includes('cone') ||
    (nameLower.includes('shuttle') && activity.unit === 'seconds')
  ) {
    return 'agility';
  }
  if (
    activity.category === 'Endurance' ||
    activity.unit === 'level-shuttle' ||
    nameLower.includes('beep') ||
    nameLower.includes('yo-yo') ||
    nameLower.includes('endurance')
  ) {
    return 'endurance';
  }
  if (
    activity.category === 'Technical' ||
    nameLower.includes('juggl') ||
    nameLower.includes('touch') ||
    nameLower.includes('pass') ||
    nameLower.includes('dribbl') ||
    nameLower.includes('control') ||
    nameLower.includes('shoot') ||
    activity.unit === 'reps' ||
    activity.unit === 'points' ||
    activity.unit === 'rating_10' ||
    activity.unit === 'stars_5'
  ) {
    return 'technical';
  }
  if (
    activity.category === 'Speed & Agility' ||
    nameLower.includes('sprint') ||
    nameLower.includes('dash') ||
    nameLower.includes('speed')
  ) {
    return 'speed';
  }
  return 'technical';
}

function averageNullable(values: Array<number | null>): number | null {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (valid.length === 0) return null;
  return Math.round(valid.reduce((sum, v) => sum + v, 0) / valid.length);
}

/**
 * Computes normalized 0..100 tactical attribute scores per player from recorded session results
 * and match stats, plus team-level tactical insights.
 */
export function computeSquadTacticalSummary(params: {
  players: Player[];
  sessions: Session[];
  activities: Activity[];
  activeTeam: string;
  format: GameFormat;
}): SquadTacticalSummary {
  const { players, sessions, activities, activeTeam, format } = params;

  const teamPlayers = players.filter((p) => {
    if (p.isArchived || p.deletedAt) return false;
    if (activeTeam && activeTeam !== 'All Teams') {
      return p.team === activeTeam;
    }
    return true;
  });

  const teamSessions = sessions.filter((s) => {
    if (s.deletedAt) return false;
    if (activeTeam && activeTeam !== 'All Teams') {
      return s.team === activeTeam;
    }
    return true;
  });

  const resolution = resolveCanonicalActivities(activities, teamSessions);

  // Collect best score per player per canonical activity across team sessions
  const activityBestByPlayer = new Map<string, Map<string, number>>(); // activityId -> playerId -> bestScaled
  const sampleCountByPlayer = new Map<string, number>();

  for (const session of teamSessions) {
    for (const res of session.results || []) {
      if (!res || res.deletedAt || res.isInvalid) continue;
      if (typeof res.result !== 'number' || !Number.isFinite(res.result)) continue;
      const canonicalId = resolution.resolveActivityId(res.activityId, res.unit as ActivityUnit);
      if (!canonicalId) continue;
      const act = resolution.getActivityByCanonicalId(canonicalId);
      if (!act) continue;

      const scaled = toNumericChartScale(res.result, act.unit);
      if (!activityBestByPlayer.has(act.id)) {
        activityBestByPlayer.set(act.id, new Map());
      }
      const pMap = activityBestByPlayer.get(act.id)!;
      const prev = pMap.get(res.playerId);
      if (prev === undefined) {
        pMap.set(res.playerId, scaled);
      } else {
        const better =
          act.winningRule === 'lower_is_better' ? Math.min(prev, scaled) : Math.max(prev, scaled);
        pMap.set(res.playerId, better);
      }
      sampleCountByPlayer.set(res.playerId, (sampleCountByPlayer.get(res.playerId) || 0) + 1);
    }
  }

  // Normalize each activity's scores across tested squad members into 20..98 range
  const normalizedByPlayerDimension = new Map<
    string,
    { speed: number[]; agility: number[]; endurance: number[]; technical: number[] }
  >();

  for (const act of resolution.activities) {
    const pMap = activityBestByPlayer.get(act.id);
    if (!pMap || pMap.size === 0) continue;

    const entries = Array.from(pMap.entries());
    const values = entries.map(([, v]) => v);
    const minVal = Math.min(...values);
    const maxVal = Math.max(...values);
    const span = maxVal - minVal;
    const dimension = classifyActivityDimension(act);

    for (const [playerId, val] of entries) {
      let score = 68;
      if (span > 1e-6) {
        const ratio =
          act.winningRule === 'lower_is_better'
            ? (maxVal - val) / span
            : (val - minVal) / span;
        score = Math.round(30 + ratio * 68);
      } else {
        // Single distinct score or tied squad: check against team benchmark if set
        const bench =
          act.benchmarks?.[activeTeam]?.['All Positions'] ??
          Object.values(act.benchmarks?.[activeTeam] || {})[0];
        if (typeof bench === 'number' && Number.isFinite(bench) && bench > 0) {
          const benchScaled = toNumericChartScale(bench, act.unit);
          const met =
            act.winningRule === 'lower_is_better' ? val <= benchScaled : val >= benchScaled;
          score = met ? 82 : 58;
        }
      }

      if (!normalizedByPlayerDimension.has(playerId)) {
        normalizedByPlayerDimension.set(playerId, {
          speed: [],
          agility: [],
          endurance: [],
          technical: [],
        });
      }
      normalizedByPlayerDimension.get(playerId)![dimension].push(score);
    }
  }

  // Incorporate match ratings if recorded
  for (const session of teamSessions) {
    const pStats = session.matchDetails?.playerStats;
    if (!pStats) continue;
    for (const [playerId, stat] of Object.entries(pStats)) {
      if (typeof stat?.rating === 'number' && stat.rating > 0) {
        if (!normalizedByPlayerDimension.has(playerId)) {
          normalizedByPlayerDimension.set(playerId, {
            speed: [],
            agility: [],
            endurance: [],
            technical: [],
          });
        }
        normalizedByPlayerDimension
          .get(playerId)!
          .technical.push(Math.min(98, Math.max(25, Math.round(stat.rating * 10))));
      }
    }
  }

  const playerProfiles: PlayerTacticalProfile[] = teamPlayers.map((player) => {
    const dims = normalizedByPlayerDimension.get(player.id);
    const speedScore = dims ? averageNullable(dims.speed) : null;
    const agilityScore = dims ? averageNullable(dims.agility) : null;
    const enduranceScore = dims ? averageNullable(dims.endurance) : null;
    const technicalScore = dims ? averageNullable(dims.technical) : null;

    const validScores = [speedScore, agilityScore, enduranceScore, technicalScore].filter(
      (v): v is number => v !== null
    );
    const overallScore =
      validScores.length > 0
        ? Math.round(validScores.reduce((s, v) => s + v, 0) / validScores.length)
        : 60;

    // Identify standout tactical trait
    const traitCandidates: Array<{ label: string; score: number }> = [];
    if (speedScore !== null) traitCandidates.push({ label: 'Direct Pace', score: speedScore });
    if (agilityScore !== null) traitCandidates.push({ label: 'Sharp Agility', score: agilityScore });
    if (enduranceScore !== null) traitCandidates.push({ label: 'Press Engine', score: enduranceScore });
    if (technicalScore !== null) traitCandidates.push({ label: 'Ball Control', score: technicalScore });
    traitCandidates.sort((a, b) => b.score - a.score);

    const preferredTrait =
      player.isInjured
        ? 'Injured / Bench'
        : traitCandidates[0]?.label || `${player.position} Baseline`;

    return {
      playerId: player.id,
      name: player.name,
      shirtNumber: player.shirtNumber,
      position: player.position,
      team: player.team,
      isInjured: player.isInjured,
      speedScore,
      agilityScore,
      enduranceScore,
      technicalScore,
      overallScore,
      preferredTrait,
      sampleCount: sampleCountByPlayer.get(player.id) || 0,
    };
  });

  // Sort profiles so available highest-rated players lead
  playerProfiles.sort((a, b) => {
    if (a.isInjured !== b.isInjured) return a.isInjured ? 1 : -1;
    if (b.overallScore !== a.overallScore) return b.overallScore - a.overallScore;
    return a.shirtNumber - b.shirtNumber;
  });

  const activeAvailable = playerProfiles.filter((p) => !p.isInjured);
  const teamSpeedAvg = averageNullable(activeAvailable.map((p) => p.speedScore));
  const teamAgilityAvg = averageNullable(activeAvailable.map((p) => p.agilityScore));
  const teamEnduranceAvg = averageNullable(activeAvailable.map((p) => p.enduranceScore));
  const teamTechnicalAvg = averageNullable(activeAvailable.map((p) => p.technicalScore));

  // Derive optimal style recommendation from team averages
  let recommendedStyle = 'Balanced Positional Structure';
  let keyInsight = `Select ${FORMAT_PLAYER_COUNTS[format]} active players or log drill sessions to tailor route speeds and pressing intensity.`;

  const dimsRanked: Array<{ key: string; val: number; style: string; insight: string }> = [];
  if (teamSpeedAvg !== null) {
    dimsRanked.push({
      key: 'speed',
      val: teamSpeedAvg,
      style: 'Vertical Counter & Wing Breaks',
      insight: `High squad sprint index (${teamSpeedAvg}/100) favors early vertical balls into diagonal channel runs.`,
    });
  }
  if (teamEnduranceAvg !== null) {
    dimsRanked.push({
      key: 'endurance',
      val: teamEnduranceAvg,
      style: 'High-Line Pressing Traps',
      insight: `Strong endurance engine (${teamEnduranceAvg}/100) supports aggressive sideline pressing traps and overlapping wingbacks.`,
    });
  }
  if (teamTechnicalAvg !== null) {
    dimsRanked.push({
      key: 'technical',
      val: teamTechnicalAvg,
      style: 'Third-Man Build-Out & Half-Space Control',
      insight: `Strong technical scores (${teamTechnicalAvg}/100) support short triangular build-ups and third-man combinations.`,
    });
  }
  if (teamAgilityAvg !== null) {
    dimsRanked.push({
      key: 'agility',
      val: teamAgilityAvg,
      style: '1v1 Wide Overloads & Quick Switches',
      insight: `Sharp change-of-direction agility (${teamAgilityAvg}/100) excels at 1v1 wide isolations and quick switches.`,
    });
  }

  dimsRanked.sort((a, b) => b.val - a.val);
  if (dimsRanked.length > 0) {
    recommendedStyle = dimsRanked[0].style;
    keyInsight = dimsRanked[0].insight;
  }

  return {
    team: activeTeam || 'All Teams',
    format,
    playerProfiles,
    teamSpeedAvg,
    teamAgilityAvg,
    teamEnduranceAvg,
    teamTechnicalAvg,
    recommendedStyle,
    keyInsight,
  };
}

function getSlotFitnessScore(profile: PlayerTacticalProfile, slotRole: StandardPosition): number {
  let score = profile.overallScore;
  if (slotRole === 'GK') {
    score += profile.position === 'GK' ? 150 : -50;
    return score;
  }
  if (profile.position === 'GK') {
    score -= 60;
  }
  if (profile.position === slotRole) {
    score += 35;
  } else if (
    (slotRole === 'FB/WB' && (profile.position === 'CB' || profile.position === 'W')) ||
    (slotRole === 'W' && (profile.position === 'ST' || profile.position === 'CM' || profile.position === 'FB/WB')) ||
    (slotRole === 'CB' && profile.position === 'FB/WB') ||
    (slotRole === 'CM' && (profile.position === 'W' || profile.position === 'CB')) ||
    (slotRole === 'ST' && profile.position === 'W')
  ) {
    score += 12;
  }
  if (slotRole === 'W' || slotRole === 'ST') {
    score += ((profile.speedScore ?? 60) + (profile.agilityScore ?? 60)) * 0.15;
  } else if (slotRole === 'CM') {
    score += ((profile.enduranceScore ?? 60) + (profile.technicalScore ?? 60)) * 0.15;
  } else if (slotRole === 'FB/WB') {
    score += ((profile.enduranceScore ?? 60) + (profile.speedScore ?? 60)) * 0.15;
  }
  return score;
}

/**
 * Assigns the optimal available squad players into a formation's positional slots
 * based on position match, availability, and recorded drill profile scores.
 */
export function assignOptimalPlayersToFormation(params: {
  formation: FormationDefinition;
  summary: SquadTacticalSummary;
  existingAssignments?: Record<string, string>; // slotId -> playerId
}): TacticalToken[] {
  const { formation, summary, existingAssignments } = params;
  const available = summary.playerProfiles.filter((p) => !p.isInjured);
  const usedIds = new Set<string>();
  const profileById = new Map(available.map((p) => [p.playerId, p]));

  const assignedBySlot = new Map<string, PlayerTacticalProfile | undefined>();

  // 1. Honor valid manual assignments first if provided
  if (existingAssignments) {
    for (const slot of formation.slots) {
      const pid = existingAssignments[slot.slotId];
      if (pid && profileById.has(pid) && !usedIds.has(pid)) {
        assignedBySlot.set(slot.slotId, profileById.get(pid));
        usedIds.add(pid);
      }
    }
  }

  // 2. Assign GK first so goalkeeper doesn't get pulled outfield or vice versa
  const sortedSlots = [...formation.slots].sort((a, b) => {
    if (a.role === 'GK' && b.role !== 'GK') return -1;
    if (b.role === 'GK' && a.role !== 'GK') return 1;
    return 0;
  });

  for (const slot of sortedSlots) {
    if (assignedBySlot.has(slot.slotId)) continue;
    const candidates = available.filter((p) => !usedIds.has(p.playerId));
    if (candidates.length === 0) {
      assignedBySlot.set(slot.slotId, undefined);
      continue;
    }

    candidates.sort((a, b) => getSlotFitnessScore(b, slot.role) - getSlotFitnessScore(a, slot.role));
    const best = candidates[0];
    assignedBySlot.set(slot.slotId, best);
    usedIds.add(best.playerId);
  }

  return formation.slots.map((slot, idx) => {
    const assigned = assignedBySlot.get(slot.slotId);
    const defaultTargetY =
      slot.role === 'GK' ? slot.y - 4 : Math.max(10, slot.y - 12);

    return {
      slotId: slot.slotId,
      playerId: assigned?.playerId,
      role: slot.role,
      label: assigned ? assigned.name.split(' ')[0] : slot.label,
      shirtNumber: assigned?.shirtNumber ?? idx + 1,
      x: slot.x,
      y: slot.y,
      targetX: slot.x,
      targetY: defaultTargetY,
      stepOrder: 1,
      routeType: slot.role === 'GK' ? 'pass' : 'run',
      instruction: assigned
        ? `${slot.label}: Hold shape & support (${assigned.preferredTrait})`
        : `${slot.label}: Hold tactical shape`,
    };
  });
}

/**
 * Projects an opponent formation downward from the top goal (y=8) into tactical zones
 * adjusted for the match state (e.g. high press pushes opponent higher downfield, low block drops deeper).
 */
export function buildOpponentGhostShape(
  format: GameFormat,
  opponentFormationName?: string,
  matchState: MatchTacticalState = 'balanced'
): OpponentToken[] {
  const def = getFormationByIdOrName(format, opponentFormationName);
  const yShift =
    matchState === 'vs_high_press'
      ? 11
      : matchState === 'vs_low_block'
        ? -10
        : matchState === 'chasing_goal'
          ? -5
          : 0;

  return def.slots.map((slot) => {
    const baseMirroredY = 100 - slot.y;
    const adjustedY = slot.role === 'GK' ? clampCoord(baseMirroredY, 6, 12) : clampCoord(baseMirroredY + yShift, 14, 72);
    return {
      slotId: `opp_${slot.slotId}`,
      role: slot.role,
      label: slot.label,
      x: clampCoord(100 - slot.x, 8, 92),
      y: adjustedY,
    };
  });
}

/**
 * Deterministic spatial, stamina, rest-defense, and opponent-lane critic for any tactical play.
 */
export function evaluateTacticalPlayCritique(params: {
  play: Pick<TacticalPlay, 'format' | 'phase' | 'tokens'>;
  summary: SquadTacticalSummary;
  opponentFormation?: string;
  matchState?: MatchTacticalState;
}): TacticalCritiqueReport {
  const { play, summary, opponentFormation, matchState = 'balanced' } = params;
  const issues: TacticalCritiqueIssue[] = [];
  const strengths: string[] = [];

  const profileById = new Map(summary.playerProfiles.map((p) => [p.playerId, p]));
  const outfieldTokens = play.tokens.filter((t) => t.role !== 'GK');

  // 1. Spacing & Clumping check at target phantom positions
  let minSpacing = 99;
  let spacingSum = 0;
  let spacingPairs = 0;
  const clumpedSlots = new Set<string>();

  for (let i = 0; i < outfieldTokens.length; i++) {
    for (let j = i + 1; j < outfieldTokens.length; j++) {
      const a = outfieldTokens[i];
      const b = outfieldTokens[j];
      const d = Math.hypot(a.targetX - b.targetX, a.targetY - b.targetY);
      spacingSum += d;
      spacingPairs++;
      if (d < minSpacing) minSpacing = d;
      if (d < 7.5) {
        clumpedSlots.add(a.slotId);
        clumpedSlots.add(b.slotId);
      }
    }
  }
  const avgSpacing = spacingPairs > 0 ? Math.round((spacingSum / spacingPairs) * 10) / 10 : 25;
  const roundedMinSpacing = spacingPairs > 0 ? Math.round(minSpacing * 10) / 10 : 25;

  let score = 96;

  if (clumpedSlots.size > 0) {
    const severity = roundedMinSpacing < 5.5 ? 'high' : 'medium';
    score -= severity === 'high' ? 16 : 9;
    issues.push({
      severity,
      code: 'clumping',
      message: `${clumpedSlots.size} runners end within ${roundedMinSpacing} pitch units — separate phantom zones to preserve passing triangles.`,
      affectedSlotIds: Array.from(clumpedSlots),
    });
  } else {
    strengths.push(`Clean spatial dispersion (min gap ${roundedMinSpacing}u) keeps passing angles open.`);
  }

  // 2. Stamina & Sprint Distance Feasibility against player / squad endurance
  let maxSprintLoad = 0;
  const overloadedSlots: string[] = [];
  for (const tok of outfieldTokens) {
    const routeDist = Math.hypot(tok.targetX - tok.x, tok.targetY - tok.y);
    if (routeDist > maxSprintLoad) maxSprintLoad = routeDist;
    if (tok.routeType === 'run' || tok.routeType === 'press') {
      const profile = tok.playerId ? profileById.get(tok.playerId) : undefined;
      const endurance = profile?.enduranceScore ?? summary.teamEnduranceAvg ?? 65;
      const speed = profile?.speedScore ?? summary.teamSpeedAvg ?? 65;
      const threshold = endurance < 55 ? 40 : endurance < 70 ? 50 : 60;
      if (routeDist > threshold && speed < 82) {
        overloadedSlots.push(tok.slotId);
      }
    }
  }
  maxSprintLoad = Math.round(maxSprintLoad * 10) / 10;

  if (overloadedSlots.length > 0) {
    score -= Math.min(16, overloadedSlots.length * 7);
    issues.push({
      severity: overloadedSlots.length >= 2 ? 'high' : 'medium',
      code: 'sprint_overload',
      message: `${overloadedSlots.length} sprint/press route(s) exceed current endurance threshold (max ${maxSprintLoad}u).`,
      affectedSlotIds: overloadedSlots,
    });
  } else {
    strengths.push(`Route distances match squad endurance & pace thresholds (max ${maxSprintLoad}u).`);
  }

  // 3. Rest Defense Balance (players protecting transition counter zones)
  const restDefenders = outfieldTokens.filter((t) => t.targetY >= 56).length;
  const requiredRest =
    play.phase === 'defending'
      ? 3
      : matchState === 'chasing_goal'
        ? 1
        : play.format === '11v11'
          ? 3
          : 2;

  if (restDefenders < requiredRest) {
    const deficit = requiredRest - restDefenders;
    score -= deficit >= 2 ? 18 : 10;
    issues.push({
      severity: deficit >= 2 ? 'high' : 'medium',
      code: 'rest_defense',
      message: `Only ${restDefenders} outfield cover player(s) stay behind y=56 — vulnerable to fast counters.`,
    });
  } else {
    strengths.push(`Solid ${restDefenders}-player rest defense anchors transition protection.`);
  }

  // 4. Opponent Congestion check when opponent shape is active
  let laneCongestionCount = 0;
  if (opponentFormation) {
    const oppTokens = buildOpponentGhostShape(play.format, opponentFormation, matchState).filter(
      (o) => o.role !== 'GK'
    );
    const congested: string[] = [];
    for (const tok of outfieldTokens) {
      if (tok.routeType !== 'run' && tok.routeType !== 'pass') continue;
      const hitOpp = oppTokens.some((o) => Math.hypot(o.x - tok.targetX, o.y - tok.targetY) < 5.5);
      if (hitOpp) {
        laneCongestionCount++;
        congested.push(tok.slotId);
      }
    }
    if (laneCongestionCount >= 2) {
      score -= Math.min(14, laneCongestionCount * 4);
      issues.push({
        severity: laneCongestionCount >= 3 ? 'high' : 'medium',
        code: 'lane_congestion',
        message: `${laneCongestionCount} phantom targets land directly on ${opponentFormation} defender zones — shift into half-space gaps.`,
        affectedSlotIds: congested,
      });
    } else {
      strengths.push(`Routes exploit gaps between ${opponentFormation} opponent lines.`);
    }
  }

  const finalScore = Math.max(25, Math.min(100, Math.round(score)));
  const summaryText =
    issues.length === 0
      ? `Spatial & stamina balance verified (${finalScore}/100) for ${play.format}.`
      : issues[0].message;

  return {
    score: finalScore,
    summary: summaryText,
    issues,
    strengths,
    metrics: {
      avgSpacing,
      minSpacing: roundedMinSpacing,
      restDefenders,
      maxSprintLoad,
      laneCongestionCount,
    },
  };
}

/**
 * Deterministically resolves spacing collisions, sprint overloads, and missing rest defense
 * on an active TacticalPlay while keeping tactical intent intact.
 */
export function autoFixPlayWithCritic(params: {
  play: TacticalPlay;
  summary: SquadTacticalSummary;
  opponentFormation?: string;
  matchState?: MatchTacticalState;
}): { play: TacticalPlay; critique: TacticalCritiqueReport } {
  const { play, summary, opponentFormation, matchState = 'balanced' } = params;
  const profileById = new Map(summary.playerProfiles.map((p) => [p.playerId, p]));
  const tokens = play.tokens.map((t) => ({ ...t }));

  // 1. Separate clumped outfield phantom destinations
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i].role === 'GK') continue;
      for (let j = i + 1; j < tokens.length; j++) {
        if (tokens[j].role === 'GK') continue;
        const a = tokens[i];
        const b = tokens[j];
        const dx = b.targetX - a.targetX;
        const dy = b.targetY - a.targetY;
        const dist = Math.hypot(dx, dy);
        if (dist < 8.5) {
          const push = (8.8 - Math.max(0.5, dist)) / 2;
          const nx = dist > 0.2 ? dx / dist : i % 2 === 0 ? 1 : -1;
          const ny = dist > 0.2 ? dy / dist : 0.3;
          a.targetX = clampCoord(a.targetX - nx * push, 6, 94);
          a.targetY = clampCoord(a.targetY - ny * push, 8, 92);
          b.targetX = clampCoord(b.targetX + nx * push, 6, 94);
          b.targetY = clampCoord(b.targetY + ny * push, 8, 92);
        }
      }
    }
  }

  // 2. Cap overloaded sprint routes for lower-endurance players
  for (const tok of tokens) {
    if (tok.role === 'GK') continue;
    if (tok.routeType !== 'run' && tok.routeType !== 'press') continue;
    const profile = tok.playerId ? profileById.get(tok.playerId) : undefined;
    const endurance = profile?.enduranceScore ?? summary.teamEnduranceAvg ?? 65;
    const cap = endurance < 55 ? 36 : endurance < 70 ? 46 : 56;
    const dx = tok.targetX - tok.x;
    const dy = tok.targetY - tok.y;
    const dist = Math.hypot(dx, dy);
    if (dist > cap) {
      const ratio = cap / dist;
      tok.targetX = clampCoord(tok.x + dx * ratio, 6, 94);
      tok.targetY = clampCoord(tok.y + dy * ratio, 8, 92);
    }
  }

  // 3. Ensure minimum rest defense cover behind y=56
  const requiredRest =
    play.phase === 'defending'
      ? 3
      : matchState === 'chasing_goal'
        ? 1
        : play.format === '11v11'
          ? 3
          : 2;
  const currentRest = tokens.filter((t) => t.role !== 'GK' && t.targetY >= 56).length;
  if (currentRest < requiredRest) {
    const candidates = tokens
      .filter((t) => t.role !== 'GK' && t.targetY < 56)
      .sort((a, b) => {
        const aDef = a.role === 'CB' || a.role === 'FB/WB' ? 1 : 0;
        const bDef = b.role === 'CB' || b.role === 'FB/WB' ? 1 : 0;
        if (bDef !== aDef) return bDef - aDef;
        return b.y - a.y;
      });
    let needed = requiredRest - currentRest;
    for (const c of candidates) {
      if (needed <= 0) break;
      c.targetY = clampCoord(Math.max(60, c.y - 6), 58, 76);
      c.routeType = 'cover';
      c.instruction = `${c.label}: Hold rest-defense balance`;
      needed--;
    }
  }

  const draftPlay: TacticalPlay = {
    ...play,
    tokens,
    opponentFormation: opponentFormation ?? play.opponentFormation,
    matchState,
    updatedAt: new Date().toISOString(),
  };

  const critique = evaluateTacticalPlayCritique({
    play: draftPlay,
    summary,
    opponentFormation: draftPlay.opponentFormation,
    matchState,
  });

  return {
    play: {
      ...draftPlay,
      critiqueScore: critique.score,
      critiqueNotes: critique.issues.map((i) => i.message),
    },
    critique,
  };
}

/**
 * Applies a curated playbook template onto a formation + squad summary, producing a full TacticalPlay
 * with semi-solid phantom destinations, era lineage, and spatial critique score.
 */
export function instantiatePlayFromTemplate(params: {
  template: PlaybookTemplate;
  summary: SquadTacticalSummary;
  opponentFormation?: string;
  matchState?: MatchTacticalState;
  nowIso?: string;
}): TacticalPlay {
  const {
    template,
    summary,
    opponentFormation,
    matchState = 'balanced',
    nowIso = new Date().toISOString(),
  } = params;
  const formation = getFormationByIdOrName(template.format, template.formation);
  const baseTokens = assignOptimalPlayersToFormation({ formation, summary });

  const tokens: TacticalToken[] = baseTokens.map((tok) => {
    const move = template.moves[tok.slotId];
    if (!move) return tok;
    return {
      ...tok,
      targetX: clampCoord(move.targetX),
      targetY: clampCoord(move.targetY),
      stepOrder: move.stepOrder,
      routeType: move.routeType,
      instruction: move.instruction,
    };
  });

  const play: TacticalPlay = {
    id: `play_${template.id}_${Date.now()}`,
    name: template.name,
    team: summary.team,
    format: template.format,
    formation: formation.name,
    phase: template.phase,
    objective: template.objective,
    rationale: template.rationale,
    tokens,
    ballStart: template.ballStart,
    ballEnd: template.ballEnd,
    source: 'playbook',
    eraOrigin: template.era,
    inspiredBy: template.originSystem,
    opponentFormation,
    matchState,
    usageCount: 0,
    successScore: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const critique = evaluateTacticalPlayCritique({
    play,
    summary,
    opponentFormation,
    matchState,
  });

  return {
    ...play,
    critiqueScore: critique.score,
    critiqueNotes: critique.issues.map((i) => i.message),
  };
}

/**
 * Ranks multi-era playbook templates and saved tactical plays for the current squad's stats,
 * opponent formation matchup, match state, AND historical coaching feedback (learned successScore).
 */
export function rankPlaybookTemplatesForSquad(params: {
  format: GameFormat;
  phase?: TacticalPhase | 'all';
  opponentFormation?: string;
  matchState?: MatchTacticalState;
  summary: SquadTacticalSummary;
  savedPlays: TacticalPlay[];
}): Array<{
  template: PlaybookTemplate;
  fitScore: number;
  learnedBonus: number;
  matchupBonus: number;
}> {
  const {
    format,
    phase = 'all',
    opponentFormation,
    matchState = 'balanced',
    summary,
    savedPlays,
  } = params;

  const speed = summary.teamSpeedAvg ?? 65;
  const agility = summary.teamAgilityAvg ?? 65;
  const endurance = summary.teamEnduranceAvg ?? 65;
  const technical = summary.teamTechnicalAvg ?? 65;

  const matchingTemplates = PLAYBOOK_TEMPLATES.filter((t) => {
    if (t.format !== format) return false;
    if (phase !== 'all' && t.phase !== phase) return false;
    return true;
  });

  return matchingTemplates
    .map((template) => {
      const statFit =
        speed * template.statProfileDemand.speed +
        agility * template.statProfileDemand.agility +
        endurance * template.statProfileDemand.endurance +
        technical * template.statProfileDemand.technical;

      let matchupBonus = 0;
      if (opponentFormation && template.beatsFormations.includes(opponentFormation)) {
        matchupBonus += 10;
      }
      if (matchState && template.recommendedMatchStates.includes(matchState)) {
        matchupBonus += 6;
      }

      // Aggregate learned feedback from saved plays that share this era/formation/phase or name
      const relatedSaved = savedPlays.filter(
        (p) =>
          p.format === template.format &&
          (p.name === template.name ||
            p.inspiredBy === template.originSystem ||
            (p.formation === template.formation && p.phase === template.phase))
      );

      let learnedBonus = 0;
      for (const sp of relatedSaved) {
        const oppMultiplier =
          opponentFormation && sp.opponentFormation === opponentFormation ? 1.35 : 1.0;
        learnedBonus += (sp.successScore || 0) * 0.25 * oppMultiplier;
      }

      return {
        template,
        fitScore: Math.round(statFit + matchupBonus + learnedBonus),
        learnedBonus: Math.round(learnedBonus),
        matchupBonus: Math.round(matchupBonus),
      };
    })
    .sort((a, b) => b.fitScore - a.fitScore);
}

/**
 * Records a coaching/match outcome (with optional tactical outcome tag) on a saved TacticalPlay
 * so future RAG retrieval and playbook rankings learn from real squad performance.
 */
export function applyLearnedOutcomeToPlay(
  play: TacticalPlay,
  rating: TacticalOutcomeRating,
  outcomeTag?: TacticalOutcomeTag,
  nowIso: string = new Date().toISOString()
): TacticalPlay {
  const baseDelta = rating === 'worked' ? 25 : rating === 'adjusted' ? 8 : -20;
  const tagDelta =
    outcomeTag === 'broke_press' || outcomeTag === 'created_chance'
      ? 5
      : outcomeTag === 'turnover_midfield' || outcomeTag === 'vulnerable_counter'
        ? -5
        : 0;
  const nextScore = Math.max(-100, Math.min(100, (play.successScore || 0) + baseDelta + tagDelta));
  return {
    ...play,
    rating,
    outcomeTag: outcomeTag ?? play.outcomeTag,
    usageCount: (play.usageCount || 0) + 1,
    successScore: nextScore,
    updatedAt: nowIso,
  };
}

/**
 * Validates and clamps an AI-generated tactical recommendation payload into a safe TacticalPlay,
 * preserving historical inspiration metadata and running spatial critic metrics.
 */
export function sanitizeAiTacticalResponse(params: {
  raw: any;
  format: GameFormat;
  formation: FormationDefinition;
  phase: TacticalPhase;
  currentTokens: TacticalToken[];
  team: string;
  summary?: SquadTacticalSummary;
  opponentFormation?: string;
  matchState?: MatchTacticalState;
  parentPlayId?: string;
  nowIso?: string;
}): TacticalPlay {
  const {
    raw,
    format,
    formation,
    phase,
    currentTokens,
    team,
    summary,
    opponentFormation,
    matchState = 'balanced',
    parentPlayId,
    nowIso = new Date().toISOString(),
  } = params;
  const tokenBySlot = new Map(currentTokens.map((t) => [t.slotId, t]));
  const rawTokens: any[] = Array.isArray(raw?.tokens) ? raw.tokens : [];
  const rawBySlot = new Map<string, any>();
  for (const rt of rawTokens) {
    if (rt && typeof rt.slotId === 'string') {
      rawBySlot.set(rt.slotId, rt);
    }
  }

  const validRouteTypes: TacticalRouteType[] = ['run', 'pass', 'press', 'cover'];

  const tokens: TacticalToken[] = currentTokens.map((base) => {
    const aiTok = rawBySlot.get(base.slotId);
    if (!aiTok) return base;

    const routeType: TacticalRouteType = validRouteTypes.includes(aiTok.routeType)
      ? aiTok.routeType
      : base.routeType;

    const stepNum = Number(aiTok.stepOrder);
    const stepOrder: 1 | 2 | 3 = stepNum === 2 ? 2 : stepNum === 3 ? 3 : 1;

    return {
      ...base,
      x: typeof aiTok.x === 'number' ? clampCoord(aiTok.x) : base.x,
      y: typeof aiTok.y === 'number' ? clampCoord(aiTok.y) : base.y,
      targetX: typeof aiTok.targetX === 'number' ? clampCoord(aiTok.targetX) : base.targetX,
      targetY: typeof aiTok.targetY === 'number' ? clampCoord(aiTok.targetY) : base.targetY,
      stepOrder,
      routeType,
      instruction:
        typeof aiTok.instruction === 'string' && aiTok.instruction.trim()
          ? aiTok.instruction.trim().slice(0, 120)
          : base.instruction,
    };
  });

  const validPhase: TacticalPhase =
    raw?.phase === 'attacking' ||
    raw?.phase === 'defending' ||
    raw?.phase === 'transition' ||
    raw?.phase === 'set_piece'
      ? raw.phase
      : phase;

  const ballStart = {
    x: clampCoord(Number(raw?.ballStart?.x ?? 50)),
    y: clampCoord(Number(raw?.ballStart?.y ?? 65)),
  };
  const ballEnd =
    raw?.ballEnd && typeof raw.ballEnd.x === 'number' && typeof raw.ballEnd.y === 'number'
      ? { x: clampCoord(raw.ballEnd.x), y: clampCoord(raw.ballEnd.y) }
      : undefined;

  const basePlay: TacticalPlay = {
    id: `play_ai_${Date.now()}`,
    name:
      typeof raw?.name === 'string' && raw.name.trim()
        ? raw.name.trim().slice(0, 80)
        : `AI ${format} ${formation.name} Plan`,
    team,
    format,
    formation:
      typeof raw?.formation === 'string' && raw.formation.trim()
        ? raw.formation.trim()
        : formation.name,
    phase: validPhase,
    objective:
      typeof raw?.objective === 'string' && raw.objective.trim()
        ? raw.objective.trim().slice(0, 200)
        : 'Stat-optimized tactical movement plan',
    rationale:
      typeof raw?.rationale === 'string' && raw.rationale.trim()
        ? raw.rationale.trim().slice(0, 320)
        : 'Generated from current squad testing metrics and positional roles.',
    tokens: tokens.length > 0 ? tokens : Array.from(tokenBySlot.values()),
    ballStart,
    ballEnd,
    source: 'ai',
    eraOrigin:
      typeof raw?.eraOrigin === 'string' && raw.eraOrigin.trim()
        ? raw.eraOrigin.trim().slice(0, 90)
        : undefined,
    inspiredBy:
      typeof raw?.inspiredBy === 'string' && raw.inspiredBy.trim()
        ? raw.inspiredBy.trim().slice(0, 90)
        : undefined,
    opponentFormation,
    matchState,
    parentPlayId,
    usageCount: 0,
    successScore: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (summary) {
    const critique = evaluateTacticalPlayCritique({
      play: basePlay,
      summary,
      opponentFormation,
      matchState,
    });
    return {
      ...basePlay,
      critiqueScore: critique.score,
      critiqueNotes: critique.issues.map((i) => i.message),
    };
  }

  return basePlay;
}

