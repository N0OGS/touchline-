import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPatternMovementHeatmap,
  buildPlayerActivityIntensityMap,
} from './tacticsHeatmap';
import {
  findNextOpenBoardSpot,
  isPointerOutsidePitch,
  OPPONENT_PILE_SET,
  placeOpponentFromSet,
  placePlayerFromPile,
  removeOpponentFromBoard,
  removePlayerFromBoard,
} from './tacticsGeneralBoard';
import {
  Activity,
  OpponentToken,
  PlayerTacticalProfile,
  Session,
  SquadTacticalSummary,
  TacticalPlay,
  TacticalToken,
} from '../types/coach';

function makeSummary(): SquadTacticalSummary {
  const profiles: PlayerTacticalProfile[] = [
    {
      playerId: 'p1',
      name: 'Zsigmund Laguidao',
      shirtNumber: 1,
      position: 'GK',
      team: 'CDBS',
      isInjured: false,
      speedScore: 60,
      agilityScore: 65,
      enduranceScore: 62,
      technicalScore: 70,
      overallScore: 64,
      preferredTrait: 'Sweeper GK',
      sampleCount: 3,
    },
    {
      playerId: 'p9',
      name: 'Nathan Ayon-Ayon',
      shirtNumber: 9,
      position: 'ST',
      team: 'CDBS',
      isInjured: false,
      speedScore: 88,
      agilityScore: 84,
      enduranceScore: 79,
      technicalScore: 76,
      overallScore: 82,
      preferredTrait: 'Explosive Sprint',
      sampleCount: 5,
    },
    {
      playerId: 'p11',
      name: 'Noah Non',
      shirtNumber: 11,
      position: 'W',
      team: 'CDBS',
      isInjured: false,
      speedScore: 85,
      agilityScore: 86,
      enduranceScore: 75,
      technicalScore: 80,
      overallScore: 81,
      preferredTrait: '1v1 Wing Dribbler',
      sampleCount: 4,
    },
  ];
  return {
    team: 'CDBS',
    format: '7v7',
    playerProfiles: profiles,
    teamSpeedAvg: 78,
    teamAgilityAvg: 78,
    teamEnduranceAvg: 72,
    teamTechnicalAvg: 75,
    recommendedStyle: 'Vertical Wing Transition',
    keyInsight: 'Strong wide speed profile',
  };
}

test('buildPlayerActivityIntensityMap weights active valid drill logs and excludes deleted/invalid logs', () => {
  const activities: Activity[] = [
    {
      id: 'act_sprint',
      name: '20m Sprint',
      category: 'Speed & Agility',
      unit: 'seconds',
      winningRule: 'lower_is_better',
      description: '20m straight sprint timing',
      benchmarks: {},
      updatedAt: '2026-11-20T00:00:00Z',
    },
  ];
  const sessions: Session[] = [
    {
      id: 's1',
      title: 'Speed Night',
      type: 'training',
      date: '2026-11-25',
      time: '18:00',
      location: 'Pitch A',
      team: 'CDBS',
      attendance: { p9: 'Available', p11: 'Absent' },
      results: [
        {
          id: 'r1',
          sessionId: 's1',
          activityId: 'act_sprint',
          playerId: 'p9',
          result: 2.9,
          unit: 'seconds',
          timestamp: '2026-11-25T18:10:00Z',
          isPB: true,
        },
        {
          id: 'r2',
          sessionId: 's1',
          activityId: 'act_sprint',
          playerId: 'p11',
          result: 3.5,
          unit: 'seconds',
          timestamp: '2026-11-25T18:12:00Z',
          isInvalid: true,
        },
      ],
      baseVersion: 1,
      updatedAt: '2026-11-25T19:00:00Z',
    },
  ];

  const { playerWeights, totalActivityLogs } = buildPlayerActivityIntensityMap(sessions, activities);
  assert.equal(totalActivityLogs, 1);
  assert.ok((playerWeights.get('p9') || 1) > 1.4);
  assert.equal(playerWeights.get('p11'), undefined);
});

test('buildPatternMovementHeatmap separates spatial density by pattern and counts saved plays + drill logs', () => {
  const summary = makeSummary();
  const widePlay: TacticalPlay = {
    id: 'saved_wide_1',
    name: 'Left Touchline Overlap',
    team: 'CDBS',
    format: '7v7',
    formation: '2-3-1',
    phase: 'attacking',
    objective: 'Overload left wing and overlap',
    rationale: 'Wide speed',
    tokens: [
      {
        slotId: 'lw',
        playerId: 'p11',
        role: 'W',
        label: 'Noah',
        shirtNumber: 11,
        x: 16,
        y: 55,
        targetX: 12,
        targetY: 20,
        stepOrder: 1,
        routeType: 'run',
        instruction: 'Stretch touchline',
      },
      {
        slotId: 'st',
        playerId: 'p9',
        role: 'ST',
        label: 'Nathan',
        shirtNumber: 9,
        x: 45,
        y: 35,
        targetX: 18,
        targetY: 16,
        stepOrder: 2,
        routeType: 'run',
        instruction: 'Pull near-post channel',
      },
    ],
    ballStart: { x: 40, y: 65 },
    ballEnd: { x: 14, y: 20 },
    source: 'custom',
    usageCount: 4,
    successScore: 45,
    rating: 'worked',
    createdAt: '2026-11-25T00:00:00Z',
    updatedAt: '2026-11-25T00:00:00Z',
  };

  const wideHeatmap = buildPatternMovementHeatmap({
    savedPlays: [widePlay],
    sessions: [],
    activities: [],
    summary,
    patternFilter: 'Wide Overload & Overlap',
    formatFilter: '7v7',
  });

  assert.equal(wideHeatmap.matchingPlayCount, 1);
  assert.ok(wideHeatmap.cells.length > 0);
  // Top hotspot should be on the left side (x <= 35)
  assert.ok(wideHeatmap.cells[0].x <= 35);

  const pressHeatmap = buildPatternMovementHeatmap({
    savedPlays: [widePlay],
    sessions: [],
    activities: [],
    summary,
    patternFilter: 'High Press Trap',
    formatFilter: '7v7',
  });
  // Wide play does not match High Press Trap, so matchingPlayCount=0 and fallback historical template seeds activate
  assert.equal(pressHeatmap.matchingPlayCount, 0);
  assert.ok(pressHeatmap.playbookSeedCount >= 1);
  assert.ok(pressHeatmap.cells.length > 0);
});

test('general tactic board pile helpers place, clamp, offset, and remove squad & opponent markers cleanly', () => {
  const summary = makeSummary();
  const stProfile = summary.playerProfiles.find((p) => p.playerId === 'p9')!;
  const wProfile = summary.playerProfiles.find((p) => p.playerId === 'p11')!;

  let boardTokens: TacticalToken[] = [];
  boardTokens = placePlayerFromPile(boardTokens, stProfile, { x: 2, y: 99 }); // out of bounds -> clamps 6..94
  assert.equal(boardTokens.length, 1);
  assert.equal(boardTokens[0].x, 6);
  assert.equal(boardTokens[0].y, 94);

  // Clicking to add without drop coords finds non-overlapping spot
  const spot = findNextOpenBoardSpot([{ x: 50, y: 38 }], 50, 38);
  assert.ok(Math.hypot(spot.x - 50, spot.y - 38) >= 8);

  boardTokens = placePlayerFromPile(boardTokens, wProfile);
  assert.equal(boardTokens.length, 2);
  boardTokens = removePlayerFromBoard(boardTokens, stProfile.playerId);
  assert.equal(boardTokens.length, 1);
  assert.equal(boardTokens[0].playerId, 'p11');

  let boardOpps: OpponentToken[] = [];
  const oppGk = OPPONENT_PILE_SET[0];
  const oppSt = OPPONENT_PILE_SET[8];
  boardOpps = placeOpponentFromSet(boardOpps, oppGk, { x: 50, y: 12 });
  boardOpps = placeOpponentFromSet(boardOpps, oppSt, { x: 52, y: 58 });
  assert.equal(boardOpps.length, 2);
  boardOpps = removeOpponentFromBoard(boardOpps, oppGk.slotId);
  assert.equal(boardOpps.length, 1);
  assert.equal(boardOpps[0].slotId, oppSt.slotId);
});

test('isPointerOutsidePitch detects when pointer drags outside pitch bounds', () => {
  const rect = { left: 100, top: 200, width: 400, height: 540 };

  // Center and edge placements inside bounds stay on board
  assert.equal(isPointerOutsidePitch(300, 470, rect), false);
  assert.equal(isPointerOutsidePitch(104, 204, rect), false);
  assert.equal(isPointerOutsidePitch(496, 736, rect), false);

  // Dragging past any border (< 0.5% or > 99.5%) triggers drag-out removal
  assert.equal(isPointerOutsidePitch(90, 470, rect), true);
  assert.equal(isPointerOutsidePitch(510, 470, rect), true);
  assert.equal(isPointerOutsidePitch(300, 195, rect), true);
  assert.equal(isPointerOutsidePitch(300, 745, rect), true);

  // Zero-sized rect is handled safely
  assert.equal(isPointerOutsidePitch(0, 0, { left: 0, top: 0, width: 0, height: 0 }), false);
});

