import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeTacticalPlaysStore,
  applyTrainerPhantomAdjustments,
  categorizeIncomingPlayPattern,
  sanitizeTrainerResponse,
} from './tacticsTrainer';
import { TacticalPlay } from '../types/coach';

function makePlay(overrides: Partial<TacticalPlay> = {}): TacticalPlay {
  return {
    id: 'play_1',
    name: 'Wide Wing Overlap',
    team: 'CDBS',
    format: '7v7',
    formation: '2-3-1',
    phase: 'attacking',
    objective: 'Exploit wide channels with fullback overlap',
    rationale: 'Squad pace advantage out wide',
    tokens: [
      {
        slotId: 'gk',
        role: 'GK',
        label: 'Zsigmund',
        shirtNumber: 1,
        x: 50,
        y: 90,
        targetX: 50,
        targetY: 88,
        stepOrder: 1,
        routeType: 'cover',
        instruction: 'Organize rest defense',
      },
      {
        slotId: 'lw',
        role: 'W',
        label: 'Nathan',
        shirtNumber: 9,
        x: 20,
        y: 52,
        targetX: 12,
        targetY: 22,
        stepOrder: 2,
        routeType: 'run',
        instruction: 'Pin touchline and burst behind',
      },
      {
        slotId: 'rw',
        role: 'W',
        label: 'Noah',
        shirtNumber: 11,
        x: 80,
        y: 52,
        targetX: 86,
        targetY: 24,
        stepOrder: 2,
        routeType: 'run',
        instruction: 'Attack far post zone',
      },
      {
        slotId: 'cm',
        role: 'CM',
        label: 'Calix',
        shirtNumber: 5,
        x: 50,
        y: 56,
        targetX: 50,
        targetY: 42,
        stepOrder: 1,
        routeType: 'pass',
        instruction: 'Switch point of attack',
      },
    ],
    ballStart: { x: 50, y: 65 },
    ballEnd: { x: 14, y: 24 },
    source: 'playbook',
    usageCount: 3,
    successScore: 40,
    rating: 'worked',
    outcomeTag: 'created_chance',
    critiqueScore: 87,
    createdAt: '2026-11-26T00:00:00.000Z',
    updatedAt: '2026-11-26T00:00:00.000Z',
    ...overrides,
  };
}

test('categorizeIncomingPlayPattern classifies 7v7, 8v8, and 11v11 patterns accurately', () => {
  const widePlay = makePlay();
  const wideCat = categorizeIncomingPlayPattern(widePlay);
  assert.equal(wideCat.format, '7v7');
  assert.equal(wideCat.patternCategory, 'Wide Overload & Overlap');
  assert.ok(wideCat.efficiencyIndex >= 80);

  const buildOutPlay = makePlay({
    id: 'play_build_8v8',
    format: '8v8',
    name: 'Cruyff Third-Man Diamond',
    objective: 'Triangle build-out through half-spaces',
    tokens: [
      {
        slotId: 'gk',
        role: 'GK',
        label: 'GK',
        shirtNumber: 1,
        x: 50,
        y: 90,
        targetX: 50,
        targetY: 89,
        stepOrder: 1,
        routeType: 'cover',
        instruction: 'Hold angle',
      },
      {
        slotId: 'cm1',
        role: 'CM',
        label: 'A',
        shirtNumber: 6,
        x: 45,
        y: 62,
        targetX: 46,
        targetY: 50,
        stepOrder: 1,
        routeType: 'pass',
        instruction: 'Bounce pass',
      },
      {
        slotId: 'cm2',
        role: 'CM',
        label: 'B',
        shirtNumber: 8,
        x: 56,
        y: 55,
        targetX: 54,
        targetY: 42,
        stepOrder: 2,
        routeType: 'pass',
        instruction: 'Play third man',
      },
    ],
    rating: 'ineffective',
    outcomeTag: 'turnover_midfield',
    successScore: -20,
    critiqueScore: 60,
  });
  const buildCat = categorizeIncomingPlayPattern(buildOutPlay);
  assert.equal(buildCat.format, '8v8');
  assert.equal(buildCat.patternCategory, 'Third-Man Build-Out');
  assert.ok(buildCat.efficiencyIndex < 40);

  const pressPlay11 = makePlay({
    id: 'play_press_11',
    format: '11v11',
    phase: 'defending',
    name: '11v11 Gegenpress Trap',
    objective: 'Lock sideline and press trigger',
    tokens: [
      {
        slotId: 'st',
        role: 'ST',
        label: '9',
        shirtNumber: 9,
        x: 50,
        y: 35,
        targetX: 58,
        targetY: 24,
        stepOrder: 1,
        routeType: 'press',
        instruction: 'Curve press arc',
      },
      {
        slotId: 'lw',
        role: 'W',
        label: '11',
        shirtNumber: 11,
        x: 24,
        y: 38,
        targetX: 30,
        targetY: 26,
        stepOrder: 1,
        routeType: 'press',
        instruction: 'Close inside lane',
      },
    ],
  });
  const pressCat = categorizeIncomingPlayPattern(pressPlay11);
  assert.equal(pressCat.format, '11v11');
  assert.equal(pressCat.patternCategory, 'High Press Trap');
});

test('analyzeTacticalPlaysStore aggregates efficiency metrics across formats and exposes top/focus signals', () => {
  const play7 = makePlay({ id: 'p7', format: '7v7', rating: 'worked', successScore: 50 });
  const play11Weak = makePlay({
    id: 'p11',
    format: '11v11',
    phase: 'transition',
    name: '11v11 Long Counter',
    objective: 'Direct vertical transition',
    rating: 'ineffective',
    outcomeTag: 'vulnerable_counter',
    successScore: -35,
    critiqueScore: 58,
  });

  const summary = analyzeTacticalPlaysStore([play7, play11Weak]);
  assert.equal(summary.totalPlays, 2);
  assert.equal(summary.byFormat['7v7'].playCount, 1);
  assert.equal(summary.byFormat['7v7'].workedRatePct, 100);
  assert.equal(summary.byFormat['8v8'].playCount, 0);
  assert.equal(summary.byFormat['11v11'].playCount, 1);
  assert.equal(summary.byFormat['11v11'].workedRatePct, 0);
  assert.match(summary.topWinningSignal, /7v7/);
  assert.match(summary.topInefficiencySignal, /11v11/);
});

test('sanitizeTrainerResponse and applyTrainerPhantomAdjustments clamp bounds and preserve start positions', () => {
  const basePlay = makePlay();
  const sanitized = sanitizeTrainerResponse(
    {
      headline: 'Widen Left Channel',
      efficiencyDiagnosis: 'Left wing target was too narrow against back 3.',
      expectedGain: 'Opens half-space crossing lane',
      adjustments: [
        {
          slotId: 'lw',
          targetX: -12, // out of bounds -> should clamp to 4
          targetY: 18,
          stepOrder: 2,
          routeType: 'run',
          instruction: 'Stay wide to stretch RCB',
          reason: 'Pulls RCB out of central channel',
        },
        {
          slotId: 'non_existent_slot',
          targetX: 50,
          targetY: 50,
          stepOrder: 1,
          routeType: 'run',
          instruction: 'Ignore me',
          reason: 'Ignore',
        },
      ],
    },
    basePlay
  );

  assert.equal(sanitized.adjustments.length, 1);
  assert.equal(sanitized.adjustments[0].slotId, 'lw');
  assert.equal(sanitized.adjustments[0].targetX, 4);
  assert.equal(sanitized.adjustments[0].targetY, 18);

  const applied = applyTrainerPhantomAdjustments(basePlay, sanitized, '2026-11-26T12:00:00.000Z');
  const lwOrig = basePlay.tokens.find((t) => t.slotId === 'lw')!;
  const lwNext = applied.tokens.find((t) => t.slotId === 'lw')!;
  const rwNext = applied.tokens.find((t) => t.slotId === 'rw')!;

  assert.equal(lwNext.x, lwOrig.x);
  assert.equal(lwNext.y, lwOrig.y);
  assert.equal(lwNext.playerId, lwOrig.playerId);
  assert.equal(lwNext.targetX, 4);
  assert.equal(lwNext.targetY, 18);
  assert.equal(lwNext.instruction, 'Stay wide to stretch RCB');
  assert.equal(rwNext.targetX, basePlay.tokens.find((t) => t.slotId === 'rw')!.targetX);
});
