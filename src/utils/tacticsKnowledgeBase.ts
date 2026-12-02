import {
  GameFormat,
  MatchTacticalState,
  SquadTacticalSummary,
  TacticalPhase,
  TacticalPlay,
  TacticalRouteType,
} from '../types/coach';

export interface PlaybookMoveSpec {
  targetX: number;
  targetY: number;
  stepOrder: 1 | 2 | 3;
  routeType: TacticalRouteType;
  instruction: string;
}

export interface PlaybookTemplate {
  id: string;
  name: string;
  format: GameFormat;
  formation: string;
  phase: TacticalPhase;
  objective: string;
  rationale: string;
  /** Historical era & tactical lineage (50+ years of football) */
  era: string;
  originSystem: string;
  beatsFormations: string[];
  recommendedMatchStates: MatchTacticalState[];
  tacticalPrinciples: string[];
  /** Ideal stat emphasis (0..1 weights summing ~1) for ranking against current squad stats */
  statProfileDemand: {
    speed: number;
    agility: number;
    endurance: number;
    technical: number;
  };
  ballStart: { x: number; y: number };
  ballEnd: { x: number; y: number };
  moves: Record<string, PlaybookMoveSpec>;
}

export interface RagTacticalReference {
  id: string;
  name: string;
  era: string;
  originSystem: string;
  formation: string;
  phase: TacticalPhase;
  principles: string[];
  beatsFormations: string[];
  relevanceScore: number;
  summary: string;
}

export const HISTORICAL_PLAYBOOK_TEMPLATES: PlaybookTemplate[] = [
  // =========================================================================
  // 7v7 MULTI-ERA ADAPTED PLAYBOOK (5 Plays)
  // =========================================================================
  {
    id: 'pb_7v7_wide_triangle',
    name: '7v7 Build-Out Wide Triangle',
    format: '7v7',
    formation: '2-3-1',
    phase: 'attacking',
    era: '1974 Total Football → Modern Youth Build-Out',
    originSystem: 'Michels / Cruyff Positional Triangles',
    beatsFormations: ['2-3-1', '2-2-2'],
    recommendedMatchStates: ['balanced', 'vs_high_press'],
    tacticalPrinciples: ['Wide CB splits', 'Touchline-to-halfspace triangle', 'Weak-side back-post finish'],
    objective: 'Break the first press with wide defender splits and a weak-side winger diagonal run.',
    rationale: 'Creates 3v2 build-out superiority before releasing the quickest wide runner into space.',
    statProfileDemand: { speed: 0.3, agility: 0.25, endurance: 0.15, technical: 0.3 },
    ballStart: { x: 50, y: 86 },
    ballEnd: { x: 82, y: 36 },
    moves: {
      gk: { targetX: 50, targetY: 88, stepOrder: 1, routeType: 'pass', instruction: 'Play crisp pass to wide RCB' },
      lcb: { targetX: 20, targetY: 66, stepOrder: 1, routeType: 'cover', instruction: 'Split wide for switch outlet' },
      rcb: { targetX: 78, targetY: 64, stepOrder: 1, routeType: 'pass', instruction: 'Receive & clip line pass to RW' },
      lw: { targetX: 24, targetY: 32, stepOrder: 3, routeType: 'run', instruction: 'Back-post sprint on switch' },
      cm: { targetX: 58, targetY: 46, stepOrder: 2, routeType: 'run', instruction: 'Angle support under ST' },
      rw: { targetX: 84, targetY: 28, stepOrder: 2, routeType: 'run', instruction: 'Dart outside defender shoulder' },
      st: { targetX: 44, targetY: 16, stepOrder: 2, routeType: 'run', instruction: 'Pin CB then attack near post' },
    },
  },
  {
    id: 'pb_7v7_press_trap',
    name: '7v7 Sideline Press Trap',
    format: '7v7',
    formation: '3-2-1',
    phase: 'defending',
    era: '1989 Sacchi Zonal Pressing',
    originSystem: 'Arrigo Sacchi Touchline Funnel',
    beatsFormations: ['2-3-1', '3-2-1'],
    recommendedMatchStates: ['balanced', 'protecting_lead', 'chasing_goal'],
    tacticalPrinciples: ['Curved striker cover-shadow', 'Ball-side double team', 'Sweeper-keeper compression'],
    objective: 'Force opponent build-up toward the touchline and collapse with ball-side midfielders.',
    rationale: 'Best suited when midfield & wide defenders hold strong endurance and recovery pace.',
    statProfileDemand: { speed: 0.3, agility: 0.2, endurance: 0.4, technical: 0.1 },
    ballStart: { x: 78, y: 34 },
    ballEnd: { x: 76, y: 42 },
    moves: {
      gk: { targetX: 52, targetY: 82, stepOrder: 2, routeType: 'cover', instruction: 'Step to top of box to sweep' },
      lfb: { targetX: 34, targetY: 64, stepOrder: 2, routeType: 'cover', instruction: 'Tuck inside to protect center' },
      cb: { targetX: 56, targetY: 62, stepOrder: 2, routeType: 'cover', instruction: 'Lock central passing lane' },
      rfb: { targetX: 82, targetY: 45, stepOrder: 1, routeType: 'press', instruction: 'Jump tight on touchline receiver' },
      lcm: { targetX: 46, targetY: 46, stepOrder: 2, routeType: 'cover', instruction: 'Screen pivot & cut back-pass' },
      rcm: { targetX: 70, targetY: 36, stepOrder: 1, routeType: 'press', instruction: 'Double-team ball carrier inside' },
      st: { targetX: 60, targetY: 26, stepOrder: 1, routeType: 'press', instruction: 'Curve press to block GK switch' },
    },
  },
  {
    id: 'pb_7v7_diamond_counter',
    name: '7v7 Vertical Counter Split',
    format: '7v7',
    formation: '2-2-2',
    phase: 'transition',
    era: '2000s Direct Vertical Transition',
    originSystem: 'Mourinho / Ancelotti Split-Striker Break',
    beatsFormations: ['3-2-1', '2-3-1'],
    recommendedMatchStates: ['vs_high_press', 'protecting_lead', 'balanced'],
    tacticalPrinciples: ['Immediate forward pass on regain', 'Opposing diagonal striker splits', '2-man rest defense'],
    objective: 'Punish high opponent lines within 2 passes after central regain.',
    rationale: 'Maximizes dual strikers making opposing diagonal runs on immediate transition.',
    statProfileDemand: { speed: 0.45, agility: 0.25, endurance: 0.15, technical: 0.15 },
    ballStart: { x: 36, y: 52 },
    ballEnd: { x: 68, y: 18 },
    moves: {
      gk: { targetX: 50, targetY: 84, stepOrder: 2, routeType: 'cover', instruction: 'Push up behind back two' },
      lcb: { targetX: 36, targetY: 62, stepOrder: 2, routeType: 'cover', instruction: 'Condense space behind CMs' },
      rcb: { targetX: 64, targetY: 62, stepOrder: 2, routeType: 'cover', instruction: 'Step up for rest defense' },
      lcm: { targetX: 46, targetY: 42, stepOrder: 1, routeType: 'pass', instruction: 'Drive vertical pass into channel' },
      rcm: { targetX: 66, targetY: 38, stepOrder: 2, routeType: 'run', instruction: 'Trail late for cutback shot' },
      lst: { targetX: 30, targetY: 18, stepOrder: 1, routeType: 'run', instruction: 'Check short then spin wide' },
      rst: { targetX: 68, targetY: 14, stepOrder: 2, routeType: 'run', instruction: 'Sprint diagonally behind CB' },
    },
  },
  {
    id: 'pb_7v7_cruyff_third_man',
    name: '7v7 Cruyff Central Bounce Escape',
    format: '7v7',
    formation: '2-3-1',
    phase: 'attacking',
    era: '1990s Cruyff Dream Team',
    originSystem: 'La Masia Third-Man Diamond',
    beatsFormations: ['3-2-1', '2-2-2'],
    recommendedMatchStates: ['vs_high_press', 'vs_low_block', 'balanced'],
    tacticalPrinciples: ['Up-back-through wall pass', 'Central pivot distraction', 'Inverted winger pocket run'],
    objective: 'Bypass aggressive central markers via a striker layoff to the blind-side midfielder.',
    rationale: 'Neutralizes high pressing lines using quick one-touch technical combinations rather than long sprints.',
    statProfileDemand: { speed: 0.2, agility: 0.3, endurance: 0.15, technical: 0.35 },
    ballStart: { x: 32, y: 70 },
    ballEnd: { x: 58, y: 24 },
    moves: {
      gk: { targetX: 50, targetY: 86, stepOrder: 1, routeType: 'cover', instruction: 'Offer safe central reset angle' },
      lcb: { targetX: 30, targetY: 64, stepOrder: 1, routeType: 'pass', instruction: 'Snap vertical pass into ST feet' },
      rcb: { targetX: 66, targetY: 66, stepOrder: 2, routeType: 'cover', instruction: 'Hold balance behind ball' },
      lw: { targetX: 20, targetY: 34, stepOrder: 2, routeType: 'run', instruction: 'Hold width then dart inside box' },
      cm: { targetX: 58, targetY: 34, stepOrder: 2, routeType: 'run', instruction: 'Arrive on ST blind side for through ball' },
      rw: { targetX: 76, targetY: 22, stepOrder: 3, routeType: 'run', instruction: 'Attack right half-space channel' },
      st: { targetX: 46, targetY: 34, stepOrder: 1, routeType: 'pass', instruction: 'Drop off CB & cushion layoff to CM' },
    },
  },
  {
    id: 'pb_7v7_funino_rotation',
    name: '7v7 Asymmetric Width & Overload',
    format: '7v7',
    formation: '3-2-1',
    phase: 'set_piece',
    era: '2020s Youth FUNino & Positional Play',
    originSystem: 'Horst Wein Multi-Option Restart',
    beatsFormations: ['2-3-1', '3-2-1', '2-2-2'],
    recommendedMatchStates: ['chasing_goal', 'vs_low_block'],
    tacticalPrinciples: ['Decoy short wall pass', 'Far-side fullback surge', '2-man edge-of-box lock'],
    objective: 'Pin defending blockers centrally on a wide restart and isolate the opposite wingback.',
    rationale: 'Exploits youth spacing gaps cleanly in Wave 1–3 without sacrificing transition security.',
    statProfileDemand: { speed: 0.25, agility: 0.3, endurance: 0.15, technical: 0.3 },
    ballStart: { x: 20, y: 36 },
    ballEnd: { x: 76, y: 18 },
    moves: {
      gk: { targetX: 50, targetY: 84, stepOrder: 1, routeType: 'cover', instruction: 'Sweeper cover on halfway' },
      lfb: { targetX: 22, targetY: 36, stepOrder: 1, routeType: 'pass', instruction: 'Play diagonal clip across zone' },
      cb: { targetX: 46, targetY: 58, stepOrder: 2, routeType: 'cover', instruction: 'Guard central clearance lane' },
      rfb: { targetX: 78, targetY: 20, stepOrder: 2, routeType: 'run', instruction: 'Arrive unmarked back post' },
      lcm: { targetX: 34, targetY: 26, stepOrder: 1, routeType: 'run', instruction: 'Show short to drag marker wide' },
      rcm: { targetX: 60, targetY: 42, stepOrder: 2, routeType: 'cover', instruction: 'Rebound pocket at top of box' },
      st: { targetX: 52, targetY: 15, stepOrder: 1, routeType: 'run', instruction: 'Screen near-post CBs cleanly' },
    },
  },

  // =========================================================================
  // 8v8 MULTI-ERA ADAPTED PLAYBOOK (5 Plays)
  // =========================================================================
  {
    id: 'pb_8v8_wingback_overload',
    name: '8v8 Wingback Overlap Overload',
    format: '8v8',
    formation: '3-3-1',
    phase: 'attacking',
    era: '2010s Modern Positional Overlap',
    originSystem: 'Guardiola / Arteta Half-Space + Overlap',
    beatsFormations: ['3-2-2', '2-3-2'],
    recommendedMatchStates: ['balanced', 'vs_low_block', 'chasing_goal'],
    tacticalPrinciples: ['Winger tucks into half-space', 'Fullback overlaps at pace', 'Back-2 rest defense slide'],
    objective: 'Pin enemy fullback with inverted winger so overlapping wingback delivers behind the line.',
    rationale: 'Rewards agile wide runners and composed central passers switching the point of attack.',
    statProfileDemand: { speed: 0.3, agility: 0.3, endurance: 0.2, technical: 0.2 },
    ballStart: { x: 50, y: 52 },
    ballEnd: { x: 86, y: 20 },
    moves: {
      gk: { targetX: 50, targetY: 85, stepOrder: 2, routeType: 'cover', instruction: 'Support back-3 reset' },
      lfb: { targetX: 28, targetY: 66, stepOrder: 2, routeType: 'cover', instruction: 'Slide inside to form back-2 rest shape' },
      cb: { targetX: 52, targetY: 66, stepOrder: 2, routeType: 'cover', instruction: 'Balance counter-attack zone' },
      rfb: { targetX: 88, targetY: 32, stepOrder: 2, routeType: 'run', instruction: 'Overlap full speed outside RW' },
      lw: { targetX: 32, targetY: 28, stepOrder: 3, routeType: 'run', instruction: 'Crash far post inside 6-yard box' },
      cm: { targetX: 58, targetY: 44, stepOrder: 1, routeType: 'pass', instruction: 'Slip reverse ball into overlap lane' },
      rw: { targetX: 70, targetY: 32, stepOrder: 1, routeType: 'run', instruction: 'Tuck inside half-space to drag FB' },
      st: { targetX: 48, targetY: 16, stepOrder: 2, routeType: 'run', instruction: 'Attack near-post cross zone' },
    },
  },
  {
    id: 'pb_8v8_mid_block_funnel',
    name: '8v8 Compact Mid-Block Funnel',
    format: '8v8',
    formation: '3-2-2',
    phase: 'defending',
    era: '1989 Sacchi → Simeone Compact 2-Striker Block',
    originSystem: 'Compact Central Lock & Wide Trap',
    beatsFormations: ['3-3-1', '2-3-2'],
    recommendedMatchStates: ['protecting_lead', 'balanced'],
    tacticalPrinciples: ['Shut Zone 14 pocket', '15m vertical compactness', 'Dual striker counter launch'],
    objective: 'Deny central progression and force hopeful wide balls into pressing pairs.',
    rationale: 'Disciplined spacing reduces sprint distance while enabling quick two-striker counters.',
    statProfileDemand: { speed: 0.25, agility: 0.2, endurance: 0.35, technical: 0.2 },
    ballStart: { x: 50, y: 40 },
    ballEnd: { x: 24, y: 48 },
    moves: {
      gk: { targetX: 48, targetY: 84, stepOrder: 2, routeType: 'cover', instruction: 'Communicate line height' },
      lcb: { targetX: 22, targetY: 56, stepOrder: 1, routeType: 'press', instruction: 'Step out if ball enters wide zone' },
      cb: { targetX: 46, targetY: 64, stepOrder: 2, routeType: 'cover', instruction: 'Hold central spine & cover behind' },
      rcb: { targetX: 68, targetY: 62, stepOrder: 2, routeType: 'cover', instruction: 'Tuck to edge of penalty area' },
      lcm: { targetX: 34, targetY: 46, stepOrder: 1, routeType: 'press', instruction: 'Close inside shoulder on trigger' },
      rcm: { targetX: 54, targetY: 50, stepOrder: 2, routeType: 'cover', instruction: 'Protect zone 14 central pocket' },
      lst: { targetX: 38, targetY: 32, stepOrder: 1, routeType: 'press', instruction: 'Screen pass back to central pivot' },
      rst: { targetX: 58, targetY: 35, stepOrder: 2, routeType: 'cover', instruction: 'Ready to burst into right channel' },
    },
  },
  {
    id: 'pb_8v8_freekick_screen',
    name: '8v8 Set-Piece Decoy & Far-Post Runner',
    format: '8v8',
    formation: '2-3-2',
    phase: 'set_piece',
    era: 'Modern Analytical Set-Piece Design',
    originSystem: 'Blind-Side Block & Far-Post Isolation',
    beatsFormations: ['3-3-1', '3-2-2', '2-3-2'],
    recommendedMatchStates: ['balanced', 'chasing_goal', 'vs_low_block'],
    tacticalPrinciples: ['Near-post decoy screen', 'Blind-side far-post timing', 'Rebound transition lock'],
    objective: 'Draw defenders to the near-post screen and isolate the strongest aerial/sprint runner far post.',
    rationale: 'Clean 3-step timing creates an uncontested back-post finish.',
    statProfileDemand: { speed: 0.25, agility: 0.25, endurance: 0.1, technical: 0.4 },
    ballStart: { x: 76, y: 32 },
    ballEnd: { x: 36, y: 12 },
    moves: {
      gk: { targetX: 50, targetY: 86, stepOrder: 1, routeType: 'cover', instruction: 'Guard against clearance counter' },
      lcb: { targetX: 38, targetY: 52, stepOrder: 2, routeType: 'cover', instruction: 'Edge-of-box rebound & transition lock' },
      rcb: { targetX: 60, targetY: 52, stepOrder: 2, routeType: 'cover', instruction: 'Cover right clearance channel' },
      lw: { targetX: 32, targetY: 12, stepOrder: 2, routeType: 'run', instruction: 'Time blind-side sprint to far post' },
      cm: { targetX: 74, targetY: 30, stepOrder: 1, routeType: 'pass', instruction: 'Whip in-swinging delivery far post' },
      rw: { targetX: 62, targetY: 20, stepOrder: 1, routeType: 'run', instruction: 'Check short for decoy wall split' },
      lst: { targetX: 44, targetY: 15, stepOrder: 1, routeType: 'run', instruction: 'Block CB lane across 6-yard line' },
      rst: { targetX: 56, targetY: 14, stepOrder: 1, routeType: 'run', instruction: 'Attack near post to occupy GK' },
    },
  },
  {
    id: 'pb_8v8_ajax_box_buildout',
    name: '8v8 Van Gaal Box Midfield Split',
    format: '8v8',
    formation: '3-3-1',
    phase: 'attacking',
    era: '1995 Ajax Positional Rotation',
    originSystem: 'Van Gaal Diamond & Box Midfield',
    beatsFormations: ['3-3-1', '3-2-2'],
    recommendedMatchStates: ['vs_high_press', 'balanced'],
    tacticalPrinciples: ['Fullback inverts next to #6', '4v3 central box overload', 'Quick diagonal release'],
    objective: 'Step one fullback into central midfield to form a 4-man progression box against high pressure.',
    rationale: 'Leverages high technical ball mastery to outnumber aggressive two-striker presses.',
    statProfileDemand: { speed: 0.2, agility: 0.25, endurance: 0.2, technical: 0.35 },
    ballStart: { x: 50, y: 74 },
    ballEnd: { x: 24, y: 26 },
    moves: {
      gk: { targetX: 50, targetY: 88, stepOrder: 1, routeType: 'pass', instruction: 'Play into CB under calm tempo' },
      lfb: { targetX: 38, targetY: 56, stepOrder: 1, routeType: 'run', instruction: 'Invert inside to form double pivot' },
      cb: { targetX: 48, targetY: 70, stepOrder: 1, routeType: 'pass', instruction: 'Attract ST then slip into inverted LFB' },
      rfb: { targetX: 74, targetY: 66, stepOrder: 2, routeType: 'cover', instruction: 'Tuck inside to protect back-2' },
      lw: { targetX: 18, targetY: 26, stepOrder: 2, routeType: 'run', instruction: 'Hold touchline width & dart behind' },
      cm: { targetX: 58, targetY: 42, stepOrder: 2, routeType: 'run', instruction: 'Push high into right pocket' },
      rw: { targetX: 80, targetY: 36, stepOrder: 2, routeType: 'run', instruction: 'Stretch back line to open central lane' },
      st: { targetX: 44, targetY: 20, stepOrder: 3, routeType: 'run', instruction: 'Spin across CB on through pass' },
    },
  },
  {
    id: 'pb_8v8_klopp_gegenpress',
    name: '8v8 Klopp Counter-Press Swarm',
    format: '8v8',
    formation: '3-2-2',
    phase: 'transition',
    era: '2015 Klopp Gegenpressing',
    originSystem: '4-Second Immediate Ball-Hunt',
    beatsFormations: ['2-3-2', '3-3-1'],
    recommendedMatchStates: ['chasing_goal', 'balanced'],
    tacticalPrinciples: ['Immediate 3-man ball enclosure', 'Aggressive line push', 'Direct 1-touch strike'],
    objective: 'Hunt possession inside 4 seconds of turnover in the middle third and shoot before shape resets.',
    rationale: 'Built for squads with superior Beep Test endurance and explosive short-area closing speed.',
    statProfileDemand: { speed: 0.35, agility: 0.25, endurance: 0.3, technical: 0.1 },
    ballStart: { x: 64, y: 40 },
    ballEnd: { x: 54, y: 16 },
    moves: {
      gk: { targetX: 50, targetY: 76, stepOrder: 2, routeType: 'cover', instruction: 'Hold high sweeper position' },
      lcb: { targetX: 34, targetY: 58, stepOrder: 2, routeType: 'cover', instruction: 'Tuck central to lock counter' },
      cb: { targetX: 52, targetY: 56, stepOrder: 2, routeType: 'cover', instruction: 'Push defensive line to halfway' },
      rcb: { targetX: 74, targetY: 48, stepOrder: 1, routeType: 'press', instruction: 'Step up & lock touchline outlet' },
      lcm: { targetX: 48, targetY: 40, stepOrder: 2, routeType: 'cover', instruction: 'Cut horizontal switch pass' },
      rcm: { targetX: 64, targetY: 34, stepOrder: 1, routeType: 'press', instruction: 'Press ball carrier backward' },
      lst: { targetX: 44, targetY: 18, stepOrder: 3, routeType: 'run', instruction: 'Burst between CBs on regain' },
      rst: { targetX: 60, targetY: 24, stepOrder: 1, routeType: 'press', instruction: 'Trap inside & finish on regain' },
    },
  },

  // =========================================================================
  // 11v11 50-YEAR MULTI-ERA PLAYBOOK (8 Plays)
  // =========================================================================
  {
    id: 'pb_11v11_total_football_rotation',
    name: '11v11 1974 Total Football Wing Rotation',
    format: '11v11',
    formation: '4-3-3',
    phase: 'attacking',
    era: '1974 Michels / Cruyff Total Football',
    originSystem: 'Dutch Wing-Fullback-8 Interchange',
    beatsFormations: ['4-4-2', '3-5-2'],
    recommendedMatchStates: ['balanced', 'vs_low_block'],
    tacticalPrinciples: ['Positional interchange on left flank', 'Blind-side #8 surge', '3-man rest cover'],
    objective: 'Swap LW, LCM, and LB seamlessly to pull rigid markers out of position and attack vacated channels.',
    rationale: 'Balances speed, agility, and endurance across interchangeable wide-left runners.',
    statProfileDemand: { speed: 0.28, agility: 0.27, endurance: 0.25, technical: 0.2 },
    ballStart: { x: 24, y: 60 },
    ballEnd: { x: 34, y: 16 },
    moves: {
      gk: { targetX: 50, targetY: 88, stepOrder: 2, routeType: 'cover', instruction: 'Support back-3 reset' },
      lb: { targetX: 16, targetY: 34, stepOrder: 2, routeType: 'run', instruction: 'Sprint high outside as LW tucks in' },
      lcb: { targetX: 34, targetY: 64, stepOrder: 1, routeType: 'pass', instruction: 'Step into midfield & feed diagonal run' },
      rcb: { targetX: 56, targetY: 66, stepOrder: 2, routeType: 'cover', instruction: 'Shift centrally to cover LB advance' },
      rb: { targetX: 76, targetY: 60, stepOrder: 2, routeType: 'cover', instruction: 'Tuck inside to form back-3 rest line' },
      cdm: { targetX: 46, targetY: 52, stepOrder: 1, routeType: 'cover', instruction: 'Anchor space & link switches' },
      lcm: { targetX: 28, targetY: 18, stepOrder: 3, routeType: 'run', instruction: 'Burst through vacated inside-left channel' },
      rcm: { targetX: 64, targetY: 36, stepOrder: 2, routeType: 'run', instruction: 'Hold edge of box for cutback' },
      lw: { targetX: 34, targetY: 42, stepOrder: 1, routeType: 'run', instruction: 'Drop inside to drag enemy RB narrow' },
      st: { targetX: 52, targetY: 16, stepOrder: 2, routeType: 'run', instruction: 'Pin RCB centrally away from LCM run' },
      rw: { targetX: 78, targetY: 20, stepOrder: 3, routeType: 'run', instruction: 'Ghost to back post for cross' },
    },
  },
  {
    id: 'pb_11v11_sacchi_zonal_trap',
    name: '11v11 1989 Sacchi 4-4-2 Pressing Block',
    format: '11v11',
    formation: '4-4-2',
    phase: 'defending',
    era: '1989 Arrigo Sacchi Milan Zonal Block',
    originSystem: '25m Compact Offside-Trap 4-4-2',
    beatsFormations: ['4-3-3', '3-5-2'],
    recommendedMatchStates: ['balanced', 'protecting_lead'],
    tacticalPrinciples: ['25m defense-to-striker compression', 'Ball-oriented zonal shifting', 'Force play into wide trap'],
    objective: 'Compress all 10 outfielders into a 25-meter zonal block, denying central pockets and forcing wide turnovers.',
    rationale: 'Ideal for disciplined endurance squads seeking structured defense without chasing wildly.',
    statProfileDemand: { speed: 0.25, agility: 0.2, endurance: 0.4, technical: 0.15 },
    ballStart: { x: 78, y: 40 },
    ballEnd: { x: 76, y: 46 },
    moves: {
      gk: { targetX: 50, targetY: 78, stepOrder: 2, routeType: 'cover', instruction: 'High sweeper stance behind back 4' },
      lb: { targetX: 32, targetY: 56, stepOrder: 2, routeType: 'cover', instruction: 'Tuck inside edge of center channel' },
      lcb: { targetX: 48, targetY: 58, stepOrder: 2, routeType: 'cover', instruction: 'Step line to halfway & hold offside' },
      rcb: { targetX: 64, targetY: 56, stepOrder: 2, routeType: 'cover', instruction: 'Lock near-side striker channel' },
      rb: { targetX: 80, targetY: 46, stepOrder: 1, routeType: 'press', instruction: 'Close touchline receiver immediately' },
      lm: { targetX: 34, targetY: 44, stepOrder: 2, routeType: 'cover', instruction: 'Narrow into central box' },
      lcm: { targetX: 50, targetY: 44, stepOrder: 2, routeType: 'cover', instruction: 'Protect central pivot lane' },
      rcm: { targetX: 66, targetY: 42, stepOrder: 1, routeType: 'press', instruction: 'Screen inside pass from flank' },
      rm: { targetX: 82, targetY: 34, stepOrder: 1, routeType: 'press', instruction: 'Arc press backward-pass lane' },
      lst: { targetX: 46, targetY: 32, stepOrder: 2, routeType: 'cover', instruction: 'Block switch pass to weak CB' },
      rst: { targetX: 62, targetY: 28, stepOrder: 1, routeType: 'press', instruction: 'Shut down RCB backward reset' },
    },
  },
  {
    id: 'pb_11v11_third_man_halfspace',
    name: '11v11 Half-Space Third-Man Rotation',
    format: '11v11',
    formation: '4-3-3',
    phase: 'attacking',
    era: '1995–2010 Cruyff / Guardiola Positional Play',
    originSystem: 'Vertical Bounce & Half-Space Penetration',
    beatsFormations: ['4-4-2', '4-3-3'],
    recommendedMatchStates: ['balanced', 'vs_low_block', 'vs_high_press'],
    tacticalPrinciples: ['Third-man wall pass', 'Opposite #8 pocket arrival', 'Winger diagonal blind-side dart'],
    objective: 'Bounce a vertical pass off the dropping striker into a surging #8 and release the winger behind.',
    rationale: 'Ideal when technical midfielders combine with explosive inverted wingers.',
    statProfileDemand: { speed: 0.3, agility: 0.25, endurance: 0.15, technical: 0.3 },
    ballStart: { x: 38, y: 74 },
    ballEnd: { x: 80, y: 14 },
    moves: {
      gk: { targetX: 50, targetY: 88, stepOrder: 2, routeType: 'cover', instruction: 'Support build-out reset' },
      lb: { targetX: 20, targetY: 60, stepOrder: 2, routeType: 'cover', instruction: 'Hold width & counter-balance' },
      lcb: { targetX: 38, targetY: 66, stepOrder: 1, routeType: 'pass', instruction: 'Thread firm pass into ST feet' },
      rcb: { targetX: 62, targetY: 66, stepOrder: 2, routeType: 'cover', instruction: 'Lock central rest defense' },
      rb: { targetX: 84, targetY: 42, stepOrder: 2, routeType: 'run', instruction: 'Push high to pin enemy LB' },
      cdm: { targetX: 48, targetY: 54, stepOrder: 2, routeType: 'cover', instruction: 'Offer underneath bounce option' },
      lcm: { targetX: 34, targetY: 36, stepOrder: 2, routeType: 'run', instruction: 'Occupy left half-space pocket' },
      rcm: { targetX: 62, targetY: 32, stepOrder: 1, routeType: 'run', instruction: 'Receive ST layoff & slide RW in' },
      lw: { targetX: 26, targetY: 16, stepOrder: 3, routeType: 'run', instruction: 'Attack back-post finishing lane' },
      st: { targetX: 48, targetY: 28, stepOrder: 1, routeType: 'pass', instruction: 'Drop toward ball & one-touch to RCM' },
      rw: { targetX: 78, targetY: 14, stepOrder: 2, routeType: 'run', instruction: 'Explosive diagonal sprint behind CB' },
    },
  },
  {
    id: 'pb_11v11_guardiola_inverted_32',
    name: '11v11 Guardiola Inverted FB 3-2 Box',
    format: '11v11',
    formation: '4-3-3',
    phase: 'attacking',
    era: '2016–2024 Guardiola 3-2-4-1 Rest Defense',
    originSystem: 'Inverted Fullback Box & 5-Lane Occupation',
    beatsFormations: ['4-4-2', '4-3-3'],
    recommendedMatchStates: ['vs_high_press', 'vs_low_block', 'chasing_goal'],
    tacticalPrinciples: ['3-2 rest defense control', 'Dual #10 half-space pockets', 'Touchline winger 1v1 isolation'],
    objective: 'Invert RB into central pivot beside CDM so both #8s push high into half-space pockets vs low blocks.',
    rationale: 'Combines technical midfield dominance with elite counter-attacking protection.',
    statProfileDemand: { speed: 0.2, agility: 0.25, endurance: 0.2, technical: 0.35 },
    ballStart: { x: 52, y: 54 },
    ballEnd: { x: 18, y: 20 },
    moves: {
      gk: { targetX: 50, targetY: 88, stepOrder: 1, routeType: 'cover', instruction: 'Calm build-out distribution' },
      lb: { targetX: 24, targetY: 64, stepOrder: 1, routeType: 'cover', instruction: 'Tuck inside as LCB in back-3' },
      lcb: { targetX: 48, targetY: 66, stepOrder: 1, routeType: 'cover', instruction: 'Anchor center of back-3 rest shape' },
      rcb: { targetX: 72, targetY: 64, stepOrder: 1, routeType: 'cover', instruction: 'Shift wide right in back-3' },
      rb: { targetX: 60, targetY: 50, stepOrder: 1, routeType: 'run', instruction: 'Invert into central double pivot' },
      cdm: { targetX: 42, targetY: 50, stepOrder: 1, routeType: 'pass', instruction: 'Control tempo & switch to LW 1v1' },
      lcm: { targetX: 34, targetY: 30, stepOrder: 2, routeType: 'run', instruction: 'Attack left half-space pocket' },
      rcm: { targetX: 64, targetY: 30, stepOrder: 2, routeType: 'run', instruction: 'Occupy right half-space pocket' },
      lw: { targetX: 14, targetY: 22, stepOrder: 2, routeType: 'run', instruction: 'Isolate enemy RB 1v1 wide' },
      st: { targetX: 50, targetY: 16, stepOrder: 2, routeType: 'run', instruction: 'Pin both CBs on 6-yard line' },
      rw: { targetX: 84, targetY: 22, stepOrder: 3, routeType: 'run', instruction: 'Hold back-post width for switch' },
    },
  },
  {
    id: 'pb_11v11_high_counter_press',
    name: '11v11 High Gegenpress Trigger',
    format: '11v11',
    formation: '4-3-3',
    phase: 'defending',
    era: '2015–2023 Klopp Gegenpressing',
    originSystem: 'Ball-Near Swarm & Curve Cover-Shadow',
    beatsFormations: ['4-3-3', '3-5-2'],
    recommendedMatchStates: ['chasing_goal', 'balanced'],
    tacticalPrinciples: ['Trigger on backward pass', 'Front-3 narrow trap', 'High line compression'],
    objective: 'Swarm the opponent back-four immediately on a backward pass with curved pressing angles.',
    rationale: 'Designed for squads with elite Beep Test endurance and top-end closing sprint speed.',
    statProfileDemand: { speed: 0.35, agility: 0.2, endurance: 0.35, technical: 0.1 },
    ballStart: { x: 64, y: 24 },
    ballEnd: { x: 62, y: 26 },
    moves: {
      gk: { targetX: 50, targetY: 78, stepOrder: 2, routeType: 'cover', instruction: 'High sweeper-keeper position' },
      lb: { targetX: 24, targetY: 52, stepOrder: 2, routeType: 'cover', instruction: 'Squeeze inward on weak side' },
      lcb: { targetX: 42, targetY: 56, stepOrder: 2, routeType: 'cover', instruction: 'Push line to halfway' },
      rcb: { targetX: 64, targetY: 54, stepOrder: 2, routeType: 'cover', instruction: 'Track striker channel runs' },
      rb: { targetX: 80, targetY: 42, stepOrder: 2, routeType: 'press', instruction: 'Jump up to deny enemy LW outlet' },
      cdm: { targetX: 54, targetY: 44, stepOrder: 2, routeType: 'cover', instruction: 'Lock central #10 lane' },
      lcm: { targetX: 42, targetY: 36, stepOrder: 2, routeType: 'cover', instruction: 'Step to screen switch pass' },
      rcm: { targetX: 66, targetY: 30, stepOrder: 1, routeType: 'press', instruction: 'Sprint onto ball-side #6' },
      lw: { targetX: 34, targetY: 22, stepOrder: 2, routeType: 'press', instruction: 'Tuck inside to trap back pass' },
      st: { targetX: 56, targetY: 18, stepOrder: 1, routeType: 'press', instruction: 'Arc run to cut GK pass off' },
      rw: { targetX: 74, targetY: 22, stepOrder: 1, routeType: 'press', instruction: 'Close RCB & force central error' },
    },
  },
  {
    id: 'pb_11v11_442_direct_switch',
    name: '11v11 Fast Switch & Box Attack',
    format: '11v11',
    formation: '4-4-2',
    phase: 'transition',
    era: '2007–2012 Ferguson / Mourinho Rapid Counter',
    originSystem: 'Weak-Side Diagonal Switch & 4-Runner Box Surge',
    beatsFormations: ['4-3-3', '3-5-2'],
    recommendedMatchStates: ['vs_high_press', 'protecting_lead', 'balanced'],
    tacticalPrinciples: ['Draw pressure one side', 'Hit early diagonal switch', 'Flood box with 4 finishers'],
    objective: 'Draw pressure left, switch diagonally to the weak-side wide midfielder, and flood the box with 4 runners.',
    rationale: 'Maximizes Curve 20m agility and dual-striker box presence.',
    statProfileDemand: { speed: 0.4, agility: 0.25, endurance: 0.15, technical: 0.2 },
    ballStart: { x: 26, y: 54 },
    ballEnd: { x: 84, y: 24 },
    moves: {
      gk: { targetX: 50, targetY: 88, stepOrder: 2, routeType: 'cover', instruction: 'Reset behind back line' },
      lb: { targetX: 20, targetY: 64, stepOrder: 2, routeType: 'cover', instruction: 'Support behind LM' },
      lcb: { targetX: 38, targetY: 68, stepOrder: 2, routeType: 'cover', instruction: 'Hold central line' },
      rcb: { targetX: 62, targetY: 68, stepOrder: 2, routeType: 'cover', instruction: 'Watch counter lane' },
      rb: { targetX: 84, targetY: 46, stepOrder: 3, routeType: 'run', instruction: 'Underlap/overlap behind RM' },
      lm: { targetX: 24, targetY: 44, stepOrder: 1, routeType: 'pass', instruction: 'Draw press & play inside to LCM' },
      lcm: { targetX: 46, targetY: 48, stepOrder: 1, routeType: 'pass', instruction: 'Hit diagonal switch out to RM' },
      rcm: { targetX: 58, targetY: 32, stepOrder: 3, routeType: 'run', instruction: 'Arrive late at top of box' },
      rm: { targetX: 86, targetY: 22, stepOrder: 2, routeType: 'run', instruction: 'Drive inside or deliver early cross' },
      lst: { targetX: 42, targetY: 15, stepOrder: 2, routeType: 'run', instruction: 'Spin to far-post goal zone' },
      rst: { targetX: 62, targetY: 16, stepOrder: 2, routeType: 'run', instruction: 'Sprint across near post' },
    },
  },
  {
    id: 'pb_11v11_352_wingback_overload',
    name: '11v11 Wingback Back-Post Switch',
    format: '11v11',
    formation: '3-5-2',
    phase: 'attacking',
    era: '2016–2024 Conte / Inzaghi 3-5-2 Wingback Wave',
    originSystem: '5th-Lane Wingback-to-Wingback Back-Post Finish',
    beatsFormations: ['4-4-2', '4-3-3'],
    recommendedMatchStates: ['balanced', 'vs_low_block', 'chasing_goal'],
    tacticalPrinciples: ['Right half-space #8 + RWB triangle', 'Opposite LWB ghost run', '3-1 rest defense'],
    objective: 'Overload right half-space with #8 and RWB before whipping a weak-side finish to surging LWB.',
    rationale: 'Tailored for relentless endurance wingbacks and strong dual strikers.',
    statProfileDemand: { speed: 0.3, agility: 0.2, endurance: 0.35, technical: 0.15 },
    ballStart: { x: 84, y: 40 },
    ballEnd: { x: 22, y: 18 },
    moves: {
      gk: { targetX: 50, targetY: 88, stepOrder: 2, routeType: 'cover', instruction: 'Command back-3 rest line' },
      lcb: { targetX: 28, targetY: 64, stepOrder: 2, routeType: 'cover', instruction: 'Step slightly forward to cover LWB' },
      ccb: { targetX: 50, targetY: 68, stepOrder: 2, routeType: 'cover', instruction: 'Anchor center against break' },
      rcb: { targetX: 72, targetY: 62, stepOrder: 2, routeType: 'cover', instruction: 'Support behind RWB' },
      lwb: { targetX: 20, targetY: 18, stepOrder: 3, routeType: 'run', instruction: 'Ghost in behind RB to far post' },
      cdm: { targetX: 52, targetY: 52, stepOrder: 2, routeType: 'cover', instruction: 'Sweep second balls' },
      lcm: { targetX: 40, targetY: 32, stepOrder: 2, routeType: 'run', instruction: 'Attack edge-of-box cutback lane' },
      rcm: { targetX: 70, targetY: 36, stepOrder: 1, routeType: 'pass', instruction: 'Feed overlapping RWB into corner' },
      rwb: { targetX: 88, targetY: 22, stepOrder: 2, routeType: 'run', instruction: 'Whip driven cross toward far post' },
      lst: { targetX: 42, targetY: 14, stepOrder: 2, routeType: 'run', instruction: 'Pull CB toward center' },
      rst: { targetX: 60, targetY: 15, stepOrder: 2, routeType: 'run', instruction: 'Attack near post space' },
    },
  },
  {
    id: 'pb_11v11_352_low_block_counter',
    name: '11v11 Deep Anchor & Dual-9 Release',
    format: '11v11',
    formation: '3-5-2',
    phase: 'transition',
    era: '1982 Bearzot → Modern Counter-3-5-2',
    originSystem: 'Compact 5-3-2 Funnel into Split-Striker Break',
    beatsFormations: ['4-3-3', '4-4-2'],
    recommendedMatchStates: ['protecting_lead', 'vs_high_press'],
    tacticalPrinciples: ['5-3 compact block', 'One-touch pivot release', 'Split striker channel darts'],
    objective: 'Absorb pressure in a 5-3 mid-low shape and snap an immediate vertical ball behind high opponent fullbacks.',
    rationale: 'Preserves squad stamina while weaponizing top-end forward pace.',
    statProfileDemand: { speed: 0.4, agility: 0.2, endurance: 0.25, technical: 0.15 },
    ballStart: { x: 50, y: 60 },
    ballEnd: { x: 74, y: 18 },
    moves: {
      gk: { targetX: 50, targetY: 88, stepOrder: 1, routeType: 'cover', instruction: 'Sweep behind low line' },
      lcb: { targetX: 30, targetY: 68, stepOrder: 2, routeType: 'cover', instruction: 'Hold tight back-3 spacing' },
      ccb: { targetX: 50, targetY: 70, stepOrder: 2, routeType: 'cover', instruction: 'Anchor penalty arc zone' },
      rcb: { targetX: 70, targetY: 68, stepOrder: 2, routeType: 'cover', instruction: 'Lock back-post channel' },
      lwb: { targetX: 16, targetY: 42, stepOrder: 2, routeType: 'run', instruction: 'Join counter on left flank' },
      cdm: { targetX: 50, targetY: 56, stepOrder: 1, routeType: 'pass', instruction: 'Snap vertical ball into RST channel' },
      lcm: { targetX: 38, targetY: 40, stepOrder: 2, routeType: 'run', instruction: 'Sprint forward as central support' },
      rcm: { targetX: 64, targetY: 36, stepOrder: 2, routeType: 'run', instruction: 'Trail ball-side striker for layoff' },
      rwb: { targetX: 84, targetY: 38, stepOrder: 3, routeType: 'run', instruction: 'Release wide overlap on transition' },
      lst: { targetX: 34, targetY: 16, stepOrder: 2, routeType: 'run', instruction: 'Diagonal sprint into far box lane' },
      rst: { targetX: 72, targetY: 18, stepOrder: 1, routeType: 'run', instruction: 'Dart behind high opposing LB' },
    },
  },
];

/**
 * Retrieves top-K historical football tactical blueprints + learned squad outcomes (RAG)
 * matching the current format, phase, opponent formation, match state, coach prompt, and squad stats.
 */
export function retrieveHistoricalPlayReferences(params: {
  format: GameFormat;
  phase?: TacticalPhase | 'all';
  opponentFormation?: string;
  matchState?: MatchTacticalState;
  customPrompt?: string;
  summary: SquadTacticalSummary;
  savedPlays?: TacticalPlay[];
  limit?: number;
}): RagTacticalReference[] {
  const {
    format,
    phase = 'all',
    opponentFormation,
    matchState = 'balanced',
    customPrompt = '',
    summary,
    savedPlays = [],
    limit = 4,
  } = params;

  const speed = summary.teamSpeedAvg ?? 65;
  const agility = summary.teamAgilityAvg ?? 65;
  const endurance = summary.teamEnduranceAvg ?? 65;
  const technical = summary.teamTechnicalAvg ?? 65;

  const queryTokens = customPrompt
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);

  const scored = HISTORICAL_PLAYBOOK_TEMPLATES.filter((t) => t.format === format).map((tpl) => {
    let score =
      speed * tpl.statProfileDemand.speed +
      agility * tpl.statProfileDemand.agility +
      endurance * tpl.statProfileDemand.endurance +
      technical * tpl.statProfileDemand.technical;

    if (phase !== 'all' && tpl.phase === phase) {
      score += 18;
    }

    if (opponentFormation && tpl.beatsFormations.includes(opponentFormation)) {
      score += 14;
    }

    if (matchState && tpl.recommendedMatchStates.includes(matchState)) {
      score += 10;
    }

    if (queryTokens.length > 0) {
      const haystack = [
        tpl.name,
        tpl.era,
        tpl.originSystem,
        tpl.objective,
        tpl.rationale,
        ...tpl.tacticalPrinciples,
      ]
        .join(' ')
        .toLowerCase();
      for (const word of queryTokens) {
        if (haystack.includes(word)) {
          score += 6;
        }
      }
    }

    // Factor in learned outcomes from saved plays with matching era/formation/phase
    for (const sp of savedPlays) {
      if (sp.format !== tpl.format) continue;
      const matchesLineage =
        sp.name === tpl.name ||
        sp.inspiredBy === tpl.originSystem ||
        (sp.formation === tpl.formation && sp.phase === tpl.phase);
      if (matchesLineage) {
        const oppMatchBoost =
          opponentFormation && sp.opponentFormation === opponentFormation ? 1.35 : 1.0;
        score += (sp.successScore || 0) * 0.2 * oppMatchBoost;
      }
    }

    return {
      id: tpl.id,
      name: tpl.name,
      era: tpl.era,
      originSystem: tpl.originSystem,
      formation: tpl.formation,
      phase: tpl.phase,
      principles: tpl.tacticalPrinciples,
      beatsFormations: tpl.beatsFormations,
      relevanceScore: Math.round(score),
      summary: `${tpl.era} (${tpl.originSystem}): ${tpl.objective}`,
    };
  });

  scored.sort((a, b) => b.relevanceScore - a.relevanceScore);
  return scored.slice(0, Math.max(1, limit));
}
