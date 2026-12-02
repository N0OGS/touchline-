import {
  CategorizedPlayPattern,
  FormatPatternEfficiency,
  GameFormat,
  TacticalPatternCategory,
  TacticalPlay,
  TacticalRouteType,
  TacticalStoreAnalysis,
  TrainerPhantomAdjustment,
  TrainerRecommendationResult,
} from '../types/coach';

const FORMATS: GameFormat[] = ['7v7', '8v8', '11v11'];

function clampCoord(val: number, min = 4, max = 96): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 50;
  return Math.round(Math.min(max, Math.max(min, val)) * 10) / 10;
}

/**
 * Classifies an incoming TacticalPlay by game format (7v7, 8v8, 11v11) and tactical pattern
 * archetype using its phase, route mix, target width dispersion, and vertical sprint profile.
 */
export function categorizeIncomingPlayPattern(play: TacticalPlay): CategorizedPlayPattern {
  const outfield = (play.tokens || []).filter((t) => t.role !== 'GK');
  const count = Math.max(1, outfield.length);

  let totalRunDist = 0;
  let wideTargets = 0;
  let pressCount = 0;
  let passCount = 0;
  let coverCount = 0;
  let targetYSum = 0;

  for (const tok of outfield) {
    const dist = Math.hypot((tok.targetX ?? tok.x) - tok.x, (tok.targetY ?? tok.y) - tok.y);
    totalRunDist += dist;
    if (tok.targetX < 26 || tok.targetX > 74) wideTargets++;
    if (tok.routeType === 'press') pressCount++;
    else if (tok.routeType === 'pass') passCount++;
    else if (tok.routeType === 'cover') coverCount++;
    targetYSum += tok.targetY;
  }

  const avgRunDistance = Math.round((totalRunDist / count) * 10) / 10;
  const wideTargetRatio = Math.round((wideTargets / count) * 100) / 100;
  const pressRouteRatio = Math.round((pressCount / count) * 100) / 100;
  const coverRatio = coverCount / count;
  const avgTargetY = targetYSum / count;

  let patternCategory: TacticalPatternCategory = 'Custom Positional Shape';

  if (play.phase === 'set_piece') {
    patternCategory = 'Set-Piece Decoy';
  } else if (play.phase === 'defending') {
    patternCategory =
      pressRouteRatio >= 0.3 || avgTargetY <= 46
        ? 'High Press Trap'
        : 'Compact Mid/Low Block';
  } else if (play.phase === 'transition') {
    patternCategory =
      avgRunDistance >= 14 || coverRatio <= 0.45
        ? 'Direct Vertical Transition'
        : 'Compact Mid/Low Block';
  } else {
    // Attacking phase classification
    const text = `${play.name} ${play.objective}`;
    if (/third-man|half-space|cruyff|bounce/i.test(text) && !/overlap|wingback/i.test(text)) {
      patternCategory = 'Third-Man Build-Out';
    } else if (wideTargetRatio >= 0.45 || /overlap|wing|width|switch/i.test(text)) {
      patternCategory = 'Wide Overload & Overlap';
    } else if (passCount >= 2 || /triangle|box|build/i.test(text)) {
      patternCategory = 'Third-Man Build-Out';
    } else if (pressRouteRatio >= 0.25) {
      patternCategory = 'High Press Trap';
    } else if (avgRunDistance >= 18) {
      patternCategory = 'Direct Vertical Transition';
    }
  }

  // Efficiency Index (0..100) combining historical successScore, rating, outcomeTag, & spatial critique
  const baseFromSuccess = 50 + Math.max(-50, Math.min(50, (play.successScore || 0) * 0.5));
  const ratingBonus =
    play.rating === 'worked' ? 12 : play.rating === 'adjusted' ? 4 : play.rating === 'ineffective' ? -15 : 0;
  const tagBonus =
    play.outcomeTag === 'broke_press' || play.outcomeTag === 'created_chance'
      ? 6
      : play.outcomeTag === 'turnover_midfield' || play.outcomeTag === 'vulnerable_counter'
        ? -8
        : 0;
  const critiqueBlend =
    typeof play.critiqueScore === 'number' ? (play.critiqueScore - 75) * 0.25 : 0;

  const efficiencyIndex = Math.max(
    5,
    Math.min(100, Math.round(baseFromSuccess + ratingBonus + tagBonus + critiqueBlend))
  );

  return {
    playId: play.id,
    name: play.name,
    format: play.format,
    formation: play.formation,
    phase: play.phase,
    patternCategory,
    efficiencyIndex,
    avgRunDistance,
    wideTargetRatio,
    pressRouteRatio,
  };
}

/**
 * Continuously analyzes the saved TacticalPlays store grouped by game format (7v7, 8v8, 11v11)
 * and tactical pattern efficiency to feed the Gemini Tactical Trainer agent.
 */
export function analyzeTacticalPlaysStore(savedPlays: TacticalPlay[]): TacticalStoreAnalysis {
  const categorizedPlays = savedPlays.map((p) => categorizeIncomingPlayPattern(p));

  const byFormat = {} as Record<GameFormat, FormatPatternEfficiency>;

  for (const fmt of FORMATS) {
    const playsInFmt = savedPlays.filter((p) => p.format === fmt);
    const catsInFmt = categorizedPlays.filter((c) => c.format === fmt);
    const rated = playsInFmt.filter((p) => Boolean(p.rating) || (p.usageCount || 0) > 0);
    const workedCount = rated.filter((p) => p.rating === 'worked').length;

    const avgSuccessScore =
      playsInFmt.length > 0
        ? Math.round(
            playsInFmt.reduce((sum, p) => sum + (p.successScore || 0), 0) / playsInFmt.length
          )
        : 0;

    const avgEfficiencyIndex =
      catsInFmt.length > 0
        ? Math.round(
            catsInFmt.reduce((sum, c) => sum + c.efficiencyIndex, 0) / catsInFmt.length
          )
        : 0;

    const patternGroups = new Map<
      TacticalPatternCategory,
      { count: number; effSum: number; scoreSum: number }
    >();

    for (let i = 0; i < catsInFmt.length; i++) {
      const cat = catsInFmt[i];
      const rawPlay = playsInFmt[i];
      const cur = patternGroups.get(cat.patternCategory) || {
        count: 0,
        effSum: 0,
        scoreSum: 0,
      };
      cur.count += 1;
      cur.effSum += cat.efficiencyIndex;
      cur.scoreSum += rawPlay?.successScore || 0;
      patternGroups.set(cat.patternCategory, cur);
    }

    const patternStats = Array.from(patternGroups.entries())
      .map(([pattern, g]) => ({
        pattern,
        count: g.count,
        avgEfficiencyIndex: Math.round(g.effSum / g.count),
        avgSuccessScore: Math.round(g.scoreSum / g.count),
      }))
      .sort((a, b) => b.avgEfficiencyIndex - a.avgEfficiencyIndex);

    byFormat[fmt] = {
      format: fmt,
      playCount: playsInFmt.length,
      ratedCount: rated.length,
      avgSuccessScore,
      avgEfficiencyIndex,
      workedRatePct: rated.length > 0 ? Math.round((workedCount / rated.length) * 100) : null,
      dominantPattern: patternStats[0]?.pattern ?? null,
      patternStats,
    };
  }

  // Identify strongest and weakest efficiency signals across the TacticalPlays store
  let topWinningSignal = 'Save & rate plays to unlock cross-format winning pattern signals.';
  let topInefficiencySignal = 'No underperforming phantom patterns flagged yet.';

  if (categorizedPlays.length > 0) {
    const sortedBest = [...categorizedPlays].sort((a, b) => b.efficiencyIndex - a.efficiencyIndex);
    const best = sortedBest[0];
    topWinningSignal = `${best.format} ${best.patternCategory} leads at ${best.efficiencyIndex}% efficiency (${best.name}).`;

    const weakCandidates = categorizedPlays
      .filter((c) => c.efficiencyIndex < 55)
      .sort((a, b) => a.efficiencyIndex - b.efficiencyIndex);
    const worst = weakCandidates[0] || sortedBest[sortedBest.length - 1];
    if (worst && worst.efficiencyIndex < 65) {
      topInefficiencySignal = `${worst.format} ${worst.patternCategory} (${worst.name}) sits at ${worst.efficiencyIndex}% efficiency — prime target for phantom route optimization.`;
    } else if (categorizedPlays.length > 0) {
      topInefficiencySignal = `All ${categorizedPlays.length} stored play(s) maintain >= 65% efficiency; trainer ready to fine-tune phantom angles.`;
    }
  }

  return {
    totalPlays: savedPlays.length,
    byFormat,
    categorizedPlays,
    topInefficiencySignal,
    topWinningSignal,
  };
}

/**
 * Validates and clamps a Gemini AI Tactical Trainer response into safe phantom adjustments.
 */
export function sanitizeTrainerResponse(
  raw: any,
  activePlay: TacticalPlay
): TrainerRecommendationResult {
  const activeClassification = categorizeIncomingPlayPattern(activePlay);
  const tokenBySlot = new Map(activePlay.tokens.map((t) => [t.slotId, t]));
  const validRoutes: TacticalRouteType[] = ['run', 'pass', 'press', 'cover'];

  const rawAdjustments = Array.isArray(raw?.adjustments) ? raw.adjustments : [];
  const adjustments: TrainerPhantomAdjustment[] = [];

  for (const item of rawAdjustments) {
    if (!item || typeof item.slotId !== 'string') continue;
    const base = tokenBySlot.get(item.slotId);
    if (!base) continue;

    const stepNum = Number(item.stepOrder);
    const stepOrder: 1 | 2 | 3 = stepNum === 2 ? 2 : stepNum === 3 ? 3 : 1;
    const routeType: TacticalRouteType = validRoutes.includes(item.routeType)
      ? item.routeType
      : base.routeType;

    adjustments.push({
      slotId: base.slotId,
      targetX: clampCoord(Number(item.targetX ?? base.targetX)),
      targetY: clampCoord(Number(item.targetY ?? base.targetY)),
      stepOrder,
      routeType,
      instruction:
        typeof item.instruction === 'string' && item.instruction.trim()
          ? item.instruction.trim().slice(0, 120)
          : base.instruction,
      reason:
        typeof item.reason === 'string' && item.reason.trim()
          ? item.reason.trim().slice(0, 140)
          : 'Refines phantom spacing & efficiency angle.',
    });
  }

  return {
    headline:
      typeof raw?.headline === 'string' && raw.headline.trim()
        ? raw.headline.trim().slice(0, 100)
        : `Phantom Route Optimization (${activePlay.format})`,
    patternCategory: activeClassification.patternCategory,
    efficiencyDiagnosis:
      typeof raw?.efficiencyDiagnosis === 'string' && raw.efficiencyDiagnosis.trim()
        ? raw.efficiencyDiagnosis.trim().slice(0, 260)
        : 'Analyzed historical TacticalPlays efficiency to tighten passing triangles and sprint angles.',
    expectedGain:
      typeof raw?.expectedGain === 'string' && raw.expectedGain.trim()
        ? raw.expectedGain.trim().slice(0, 140)
        : 'Improves phantom lane separation and transition efficiency.',
    adjustments,
  };
}

/**
 * Applies trainer-suggested phantom destination improvements onto an active TacticalPlay
 * without altering starting positions or player assignments.
 */
export function applyTrainerPhantomAdjustments(
  play: TacticalPlay,
  result: TrainerRecommendationResult,
  nowIso: string = new Date().toISOString()
): TacticalPlay {
  const adjBySlot = new Map(result.adjustments.map((a) => [a.slotId, a]));

  const nextTokens = play.tokens.map((tok) => {
    const adj = adjBySlot.get(tok.slotId);
    if (!adj) return tok;
    return {
      ...tok,
      targetX: clampCoord(adj.targetX),
      targetY: clampCoord(adj.targetY),
      stepOrder: adj.stepOrder,
      routeType: adj.routeType,
      instruction: adj.instruction,
    };
  });

  return {
    ...play,
    tokens: nextTokens,
    rationale: `${result.headline}: ${result.expectedGain}`,
    updatedAt: nowIso,
  };
}
