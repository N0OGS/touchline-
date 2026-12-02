import test from 'node:test';
import assert from 'node:assert/strict';
import { Activity, Player, Session } from '../types/coach';
import {
  applyLearnedOutcomeToPlay,
  assignOptimalPlayersToFormation,
  autoFixPlayWithCritic,
  buildOpponentGhostShape,
  computeSquadTacticalSummary,
  evaluateTacticalPlayCritique,
  FORMAT_PLAYER_COUNTS,
  getFormationsForFormat,
  instantiatePlayFromTemplate,
  PLAYBOOK_TEMPLATES,
  rankPlaybookTemplatesForSquad,
  retrieveHistoricalPlayReferences,
  sanitizeAiTacticalResponse,
} from './tacticsEngine';

const TEST_PLAYERS: Player[] = [
  { id: 'p1', name: 'Alex GK', shirtNumber: 1, team: 'CDBS', position: 'GK', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'p2', name: 'Ben CB', shirtNumber: 2, team: 'CDBS', position: 'CB', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'p3', name: 'Cal CB', shirtNumber: 3, team: 'CDBS', position: 'CB', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'p4', name: 'Dan FB', shirtNumber: 4, team: 'CDBS', position: 'FB/WB', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'p5', name: 'Eli CM', shirtNumber: 5, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'p6', name: 'Fin CM', shirtNumber: 6, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'p7', name: 'Gus W', shirtNumber: 7, team: 'CDBS', position: 'W', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'p8', name: 'Hal ST', shirtNumber: 9, team: 'CDBS', position: 'ST', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'p9', name: 'Ian Injured', shirtNumber: 10, team: 'CDBS', position: 'ST', isInjured: true, isArchived: false, createdAt: '2026-10-01' },
  { id: 'p10', name: 'Jay Archived', shirtNumber: 11, team: 'CDBS', position: 'W', isInjured: false, isArchived: true, createdAt: '2026-10-01' },
  { id: 'p11', name: 'Kai FB', shirtNumber: 12, team: 'CDBS', position: 'FB/WB', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'p12', name: 'Leo CM', shirtNumber: 14, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  { id: 'p13', name: 'Max W', shirtNumber: 17, team: 'CDBS', position: 'W', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
];

const TEST_ACTIVITIES: Activity[] = [
  {
    id: 'act_sprint',
    name: '20m Sprint',
    category: 'Speed & Agility',
    unit: 'seconds',
    winningRule: 'lower_is_better',
    description: '20m sprint speed',
    benchmarks: {},
  },
  {
    id: 'act_beep',
    name: '20m Beep Test',
    category: 'Endurance',
    unit: 'level-shuttle',
    winningRule: 'higher_is_better',
    description: 'Beep test',
    benchmarks: {},
  },
  {
    id: 'act_juggle',
    name: 'Juggling',
    category: 'Technical',
    unit: 'reps',
    winningRule: 'higher_is_better',
    description: 'Ball mastery touches',
    benchmarks: {},
  },
];

const TEST_SESSIONS: Session[] = [
  {
    id: 's1',
    title: 'Baseline Testing',
    type: 'training',
    date: '2026-11-10',
    time: '16:00',
    location: 'Main Pitch',
    team: 'CDBS',
    attendance: {},
    baseVersion: 1,
    updatedAt: '2026-11-10T16:00:00Z',
    results: [
      { id: 'r1', sessionId: 's1', activityId: 'act_sprint', playerId: 'p7', result: 2.85, unit: 'seconds', timestamp: '2026-11-10T16:10:00Z' },
      { id: 'r2', sessionId: 's1', activityId: 'act_sprint', playerId: 'p8', result: 2.95, unit: 'seconds', timestamp: '2026-11-10T16:11:00Z' },
      { id: 'r3', sessionId: 's1', activityId: 'act_sprint', playerId: 'p2', result: 3.65, unit: 'seconds', timestamp: '2026-11-10T16:12:00Z' },
      { id: 'r4', sessionId: 's1', activityId: 'act_beep', playerId: 'p5', result: 10.04, unit: 'level-shuttle', timestamp: '2026-11-10T16:20:00Z' },
      { id: 'r5', sessionId: 's1', activityId: 'act_beep', playerId: 'p2', result: 6.02, unit: 'level-shuttle', timestamp: '2026-11-10T16:21:00Z' },
      { id: 'r6', sessionId: 's1', activityId: 'act_juggle', playerId: 'p5', result: 55, unit: 'reps', timestamp: '2026-11-10T16:30:00Z' },
    ],
  },
];

test('formations across 7v7, 8v8, and 11v11 match exact player slot counts', () => {
  for (const format of ['7v7', '8v8', '11v11'] as const) {
    const formations = getFormationsForFormat(format);
    assert.ok(formations.length >= 3, `Expected >= 3 formations for ${format}`);
    for (const f of formations) {
      assert.equal(f.slots.length, FORMAT_PLAYER_COUNTS[format]);
      assert.equal(f.slots[0].role, 'GK');
    }
  }
});

test('squad stat profiling scores faster/fitter players higher and excludes injured/archived from auto-assignment', () => {
  const summary = computeSquadTacticalSummary({
    players: TEST_PLAYERS,
    sessions: TEST_SESSIONS,
    activities: TEST_ACTIVITIES,
    activeTeam: 'CDBS',
    format: '11v11',
  });

  // Archived player p10 is excluded completely
  assert.equal(summary.playerProfiles.some((p) => p.playerId === 'p10'), false);

  const gus = summary.playerProfiles.find((p) => p.playerId === 'p7');
  const ben = summary.playerProfiles.find((p) => p.playerId === 'p2');
  assert.ok(gus && ben);
  assert.ok((gus.speedScore ?? 0) > (ben.speedScore ?? 0), 'Faster 20m sprint player gets higher speed score');

  const formation11 = getFormationsForFormat('11v11')[0];
  const tokens = assignOptimalPlayersToFormation({ formation: formation11, summary });
  assert.equal(tokens.length, 11);
  // Injured player p9 must not be auto-assigned
  assert.equal(tokens.some((t) => t.playerId === 'p9'), false);
  // GK slot should receive GK player p1
  assert.equal(tokens[0].playerId, 'p1');
});

test('learned play feedback shifts template ranking for the squad', () => {
  const summary = computeSquadTacticalSummary({
    players: TEST_PLAYERS,
    sessions: TEST_SESSIONS,
    activities: TEST_ACTIVITIES,
    activeTeam: 'CDBS',
    format: '7v7',
  });

  const tpl = PLAYBOOK_TEMPLATES.find((t) => t.id === 'pb_7v7_press_trap')!;
  let play = instantiatePlayFromTemplate({ template: tpl, summary });
  play = applyLearnedOutcomeToPlay(play, 'worked');
  play = applyLearnedOutcomeToPlay(play, 'worked');
  assert.equal(play.usageCount, 2);
  assert.equal(play.successScore, 50);

  const rankedWithoutHistory = rankPlaybookTemplatesForSquad({
    format: '7v7',
    summary,
    savedPlays: [],
  });
  const rankedWithHistory = rankPlaybookTemplatesForSquad({
    format: '7v7',
    summary,
    savedPlays: [play],
  });

  const baseEntry = rankedWithoutHistory.find((r) => r.template.id === 'pb_7v7_press_trap')!;
  const learnedEntry = rankedWithHistory.find((r) => r.template.id === 'pb_7v7_press_trap')!;
  assert.ok(learnedEntry.fitScore > baseEntry.fitScore);
  assert.ok(learnedEntry.learnedBonus > 0);
});

test('AI response sanitizer clamps out-of-bounds coordinates and preserves valid slot IDs', () => {
  const summary = computeSquadTacticalSummary({
    players: TEST_PLAYERS,
    sessions: TEST_SESSIONS,
    activities: TEST_ACTIVITIES,
    activeTeam: 'CDBS',
    format: '7v7',
  });
  const formation = getFormationsForFormat('7v7')[0];
  const currentTokens = assignOptimalPlayersToFormation({ formation, summary });

  const sanitized = sanitizeAiTacticalResponse({
    raw: {
      name: 'AI Wing Trap',
      phase: 'transition',
      objective: 'Release wide winger immediately',
      rationale: 'Uses top sprint score',
      ballStart: { x: -20, y: 140 },
      ballEnd: { x: 99, y: 2 },
      tokens: [
        {
          slotId: 'st',
          x: 52,
          y: 25,
          targetX: 120,
          targetY: -10,
          stepOrder: 2,
          routeType: 'run',
          instruction: 'Sprint into right corner channel',
        },
      ],
    },
    format: '7v7',
    formation,
    phase: 'attacking',
    currentTokens,
    team: 'CDBS',
  });

  const st = sanitized.tokens.find((t) => t.slotId === 'st')!;
  assert.equal(st.targetX, 96);
  assert.equal(st.targetY, 4);
  assert.equal(st.stepOrder, 2);
  assert.equal(sanitized.ballStart.x, 4);
  assert.equal(sanitized.ballStart.y, 96);
  assert.equal(sanitized.source, 'ai');
});

test('50-year historical playbook templates span all formats and pass spatial critic quality bar', () => {
  assert.ok(PLAYBOOK_TEMPLATES.length >= 16, 'Expected expanded multi-era playbook corpus');
  for (const fmt of ['7v7', '8v8', '11v11'] as const) {
    const summary = computeSquadTacticalSummary({
      players: TEST_PLAYERS,
      sessions: TEST_SESSIONS,
      activities: TEST_ACTIVITIES,
      activeTeam: 'CDBS',
      format: fmt,
    });
    const list = PLAYBOOK_TEMPLATES.filter((t) => t.format === fmt);
    assert.ok(list.length >= 4, `Expected >= 4 historical plays for ${fmt}`);
    for (const tpl of list) {
      assert.ok(tpl.era.length > 0 && tpl.originSystem.length > 0);
      const play = instantiatePlayFromTemplate({ template: tpl, summary });
      const critique = evaluateTacticalPlayCritique({ play, summary });
      assert.ok(
        critique.score >= 78,
        `Template ${tpl.id} scored ${critique.score} (${critique.summary})`
      );
    }
  }
});

test('RAG retriever surfaces relevant historical eras based on opponent, match state, and coach focus', () => {
  const summary = computeSquadTacticalSummary({
    players: TEST_PLAYERS,
    sessions: TEST_SESSIONS,
    activities: TEST_ACTIVITIES,
    activeTeam: 'CDBS',
    format: '11v11',
  });

  const refs = retrieveHistoricalPlayReferences({
    format: '11v11',
    phase: 'defending',
    opponentFormation: '4-3-3',
    matchState: 'protecting_lead',
    customPrompt: 'compact zonal pressing block',
    summary,
    limit: 3,
  });

  assert.equal(refs.length, 3);
  assert.ok(refs.some((r) => r.era.includes('Sacchi') || r.era.includes('Klopp')));
});

test('opponent ghost shape flips downward and shifts for high press vs low block', () => {
  const highPress = buildOpponentGhostShape('11v11', '4-3-3', 'vs_high_press');
  const lowBlock = buildOpponentGhostShape('11v11', '4-3-3', 'vs_low_block');
  assert.equal(highPress.length, 11);
  assert.equal(lowBlock.length, 11);

  const hpSt = highPress.find((o) => o.slotId === 'opp_st')!;
  const lbSt = lowBlock.find((o) => o.slotId === 'opp_st')!;
  assert.ok(hpSt.y > lbSt.y, 'High press pushes opponent attackers further downfield toward own goal');
});

test('spatial critic catches clumped runners and autoFixPlayWithCritic resolves spacing & rest defense', () => {
  const summary = computeSquadTacticalSummary({
    players: TEST_PLAYERS,
    sessions: TEST_SESSIONS,
    activities: TEST_ACTIVITIES,
    activeTeam: 'CDBS',
    format: '7v7',
  });
  const tpl = PLAYBOOK_TEMPLATES.find((t) => t.id === 'pb_7v7_wide_triangle')!;
  const basePlay = instantiatePlayFromTemplate({ template: tpl, summary });

  // Deliberately break spacing & push all outfielders high to strip rest defense
  const flawedPlay = {
    ...basePlay,
    tokens: basePlay.tokens.map((t) =>
      t.role === 'GK'
        ? t
        : {
            ...t,
            targetX: 50,
            targetY: 18,
            routeType: 'run' as const,
          }
    ),
  };

  const badCritique = evaluateTacticalPlayCritique({ play: flawedPlay, summary });
  assert.ok(badCritique.score < 70, `Expected low critique score, got ${badCritique.score}`);
  assert.ok(badCritique.issues.some((i) => i.code === 'clumping'));
  assert.ok(badCritique.issues.some((i) => i.code === 'rest_defense'));

  const fixed = autoFixPlayWithCritic({ play: flawedPlay, summary });
  assert.ok(
    fixed.critique.score > badCritique.score,
    `Expected auto-fix score (${fixed.critique.score}) > bad score (${badCritique.score})`
  );
  assert.ok(fixed.critique.metrics.restDefenders >= 2);
});

test('applyLearnedOutcomeToPlay records tactical outcomeTag and weights opponent-matched history', () => {
  const summary = computeSquadTacticalSummary({
    players: TEST_PLAYERS,
    sessions: TEST_SESSIONS,
    activities: TEST_ACTIVITIES,
    activeTeam: 'CDBS',
    format: '7v7',
  });
  const tpl = PLAYBOOK_TEMPLATES.find((t) => t.id === 'pb_7v7_cruyff_third_man')!;
  let play = instantiatePlayFromTemplate({
    template: tpl,
    summary,
    opponentFormation: '3-2-1',
    matchState: 'vs_high_press',
  });
  play = applyLearnedOutcomeToPlay(play, 'worked', 'broke_press');
  assert.equal(play.outcomeTag, 'broke_press');
  assert.equal(play.successScore, 30);

  const ranked = rankPlaybookTemplatesForSquad({
    format: '7v7',
    opponentFormation: '3-2-1',
    matchState: 'vs_high_press',
    summary,
    savedPlays: [play],
  });
  const top = ranked.find((r) => r.template.id === 'pb_7v7_cruyff_third_man')!;
  assert.ok(top.matchupBonus > 0);
  assert.ok(top.learnedBonus > 0);
});

