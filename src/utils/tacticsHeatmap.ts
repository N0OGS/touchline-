import {
  Activity,
  GameFormat,
  HeatmapCell,
  PatternHeatmapResult,
  Session,
  SquadTacticalSummary,
  TacticalPatternCategory,
  TacticalPlay,
} from '../types/coach';
import { categorizeIncomingPlayPattern } from './tacticsTrainer';
import { instantiatePlayFromTemplate, PLAYBOOK_TEMPLATES } from './tacticsEngine';

export const HEATMAP_PATTERN_OPTIONS: Array<TacticalPatternCategory | 'All Patterns'> = [
  'All Patterns',
  'Wide Overload & Overlap',
  'Third-Man Build-Out',
  'High Press Trap',
  'Direct Vertical Transition',
  'Compact Mid/Low Block',
  'Set-Piece Decoy',
  'Custom Positional Shape',
];

function getPitchZoneLabel(x: number, y: number): string {
  const vertical =
    y <= 28 ? 'Attacking Box' : y <= 46 ? 'Final Third' : y <= 66 ? 'Midfield' : 'Build-Up Third';
  const horizontal =
    x < 24
      ? 'Left Flank'
      : x < 41
        ? 'Left Half-Space'
        : x <= 59
          ? 'Central Corridor'
          : x <= 76
            ? 'Right Half-Space'
            : 'Right Flank';
  return `${horizontal} · ${vertical}`;
}

export function buildPlayerActivityIntensityMap(
  sessions: Session[],
  activities: Activity[]
): { playerWeights: Map<string, number>; totalActivityLogs: number } {
  const activityById = new Map<string, Activity>(activities.map((a) => [a.id, a]));
  const countsByPlayer = new Map<string, number>();
  let totalActivityLogs = 0;

  for (const session of sessions) {
    if (session.deletedAt) continue;

    // Attendance presence gives minor baseline activity engagement
    for (const [playerId, status] of Object.entries(session.attendance || {})) {
      if (status === 'Available') {
        countsByPlayer.set(playerId, (countsByPlayer.get(playerId) || 0) + 0.35);
      }
    }

    for (const res of session.results || []) {
      if (res.deletedAt || res.isInvalid) continue;
      totalActivityLogs += 1;
      const act = activityById.get(res.activityId);
      const isHighLocomotor =
        act && /sprint|20m|beep|shuttle|agility|curve|endurance|yo-yo/i.test(act.name);
      const boost = (isHighLocomotor ? 0.14 : 0.09) + (res.isPB ? 0.06 : 0);
      countsByPlayer.set(res.playerId, (countsByPlayer.get(res.playerId) || 0) + boost);
    }
  }

  const playerWeights = new Map<string, number>();
  for (const [playerId, raw] of countsByPlayer.entries()) {
    // Bounded 1.0 .. 1.65 multiplier so active players highlight authentic movement density
    playerWeights.set(playerId, Math.min(1.65, 1 + Math.round(raw * 100) / 100));
  }

  return { playerWeights, totalActivityLogs };
}

export function buildPatternMovementHeatmap(params: {
  savedPlays: TacticalPlay[];
  sessions: Session[];
  activities: Activity[];
  summary: SquadTacticalSummary;
  patternFilter: TacticalPatternCategory | 'All Patterns';
  formatFilter: GameFormat | 'All';
  activePlay?: TacticalPlay;
}): PatternHeatmapResult {
  const { savedPlays, sessions, activities, summary, patternFilter, formatFilter, activePlay } =
    params;

  const { playerWeights, totalActivityLogs } = buildPlayerActivityIntensityMap(
    sessions,
    activities
  );

  // 1. Filter real saved historical TacticalPlays
  const formatSaved = savedPlays.filter((p) =>
    formatFilter === 'All' ? true : p.format === formatFilter
  );
  const matchingSaved = formatSaved.filter((play) => {
    if (patternFilter === 'All Patterns') return true;
    return categorizeIncomingPlayPattern(play).patternCategory === patternFilter;
  });

  // 2. Supplement with historical 50-year playbook references when local saved history for the pattern is sparse (< 2)
  const fallbackPlays: TacticalPlay[] = [];
  if (matchingSaved.length < 2) {
    const candidateTemplates = PLAYBOOK_TEMPLATES.filter((tpl) =>
      formatFilter === 'All' ? true : tpl.format === formatFilter
    );
    for (const tpl of candidateTemplates) {
      const instantiated = instantiatePlayFromTemplate({
        template: tpl,
        summary,
      });
      const cat = categorizeIncomingPlayPattern(instantiated).patternCategory;
      if (patternFilter === 'All Patterns' || cat === patternFilter) {
        // Avoid doubling exact activePlay name if already saved
        if (!matchingSaved.some((s) => s.name === instantiated.name)) {
          fallbackPlays.push(instantiated);
        }
      }
    }
  }

  const weightedSourcePlays: Array<{ play: TacticalPlay; sourceWeight: number }> = [
    ...matchingSaved.map((play) => {
      const usageBoost = Math.min(0.6, (play.usageCount || 0) * 0.1);
      const outcomeBoost =
        play.rating === 'worked' ? 0.35 : play.rating === 'ineffective' ? -0.1 : 0.1;
      const scoreBoost = Math.max(-0.2, Math.min(0.4, (play.successScore || 0) / 200));
      return {
        play,
        sourceWeight: Math.max(0.55, 1.15 + usageBoost + outcomeBoost + scoreBoost),
      };
    }),
    ...fallbackPlays.map((play) => ({
      play,
      sourceWeight: matchingSaved.length === 0 ? 0.85 : 0.45,
    })),
  ];

  // Include current activePlay lightly if nothing else matched or to reflect live board movements
  if (
    activePlay &&
    (formatFilter === 'All' || activePlay.format === formatFilter) &&
    (patternFilter === 'All Patterns' ||
      categorizeIncomingPlayPattern(activePlay).patternCategory === patternFilter) &&
    !matchingSaved.some((s) => s.id === activePlay.id)
  ) {
    weightedSourcePlays.push({ play: activePlay, sourceWeight: 0.65 });
  }

  // 3. Collect trajectory spatial samples (start + intermediate steps + phantom destination)
  const samples: Array<{ x: number; y: number; weight: number }> = [];

  for (const { play, sourceWeight } of weightedSourcePlays) {
    for (const tok of play.tokens || []) {
      const activityMult = tok.playerId ? playerWeights.get(tok.playerId) || 1.0 : 1.0;
      const roleBase = tok.role === 'GK' ? 0.4 : 1.0;
      const w = sourceWeight * activityMult * roleBase;

      // Start position occupancy
      samples.push({ x: tok.x, y: tok.y, weight: w * 0.45 });

      const dist = Math.hypot(tok.targetX - tok.x, tok.targetY - tok.y);
      if (dist >= 2.0) {
        // Movement corridor samples along the route
        for (const t of [0.3, 0.65]) {
          samples.push({
            x: tok.x + (tok.targetX - tok.x) * t,
            y: tok.y + (tok.targetY - tok.y) * t,
            weight: w * 0.65,
          });
        }
        // High weight at phantom target zone where action resolves
        samples.push({ x: tok.targetX, y: tok.targetY, weight: w * 1.2 });
      }
    }
  }

  // 4. Project onto smooth 9 x 13 pitch grid using Gaussian kernel density
  const cols = [10, 20, 30, 40, 50, 60, 70, 80, 90];
  const rows = [10, 16.5, 23, 29.5, 36, 42.5, 49, 55.5, 62, 68.5, 75, 81.5, 88];
  const sigmaSq2 = 2 * 10.5 * 10.5;

  const rawCells: Array<{ id: string; x: number; y: number; rawWeight: number }> = [];
  let maxWeight = 0;

  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < cols.length; c++) {
      const gx = cols[c];
      const gy = rows[r];
      let sum = 0;
      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        const d2 = (gx - s.x) * (gx - s.x) + (gy - s.y) * (gy - s.y);
        if (d2 <= 625) {
          sum += s.weight * Math.exp(-d2 / sigmaSq2);
        }
      }
      if (sum > maxWeight) maxWeight = sum;
      rawCells.push({ id: `hm_${c}_${r}`, x: gx, y: gy, rawWeight: sum });
    }
  }

  const cells: HeatmapCell[] = [];
  if (maxWeight > 0) {
    for (const rc of rawCells) {
      const intensity = Math.round((rc.rawWeight / maxWeight) * 100) / 100;
      if (intensity >= 0.16) {
        cells.push({
          id: rc.id,
          x: rc.x,
          y: rc.y,
          intensity,
          sampleWeight: Math.round(rc.rawWeight * 10) / 10,
          zoneLabel: getPitchZoneLabel(rc.x, rc.y),
        });
      }
    }
  }

  cells.sort((a, b) => b.intensity - a.intensity);

  const hotspotSummary =
    cells.length >= 2
      ? `${cells[0].zoneLabel} & ${cells[1].zoneLabel}`
      : cells.length === 1
        ? cells[0].zoneLabel
        : 'No movement samples yet';

  return {
    patternCategory: patternFilter,
    format: formatFilter,
    matchingPlayCount: matchingSaved.length,
    playbookSeedCount: fallbackPlays.length,
    activityLogCount: totalActivityLogs,
    hotspotSummary,
    cells,
  };
}
