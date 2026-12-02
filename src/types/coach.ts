/**
 * Touchline Coach - Core Type Definitions
 * Strict Black/White/Grayscale mobile coaching system
 */

export type StandardPosition = 'GK' | 'CB' | 'FB/WB' | 'CM' | 'W' | 'ST';

export const STANDARD_POSITIONS: StandardPosition[] = ['GK', 'CB', 'FB/WB', 'CM', 'W', 'ST'];

export type PositionFilter = StandardPosition | 'All Positions';

export type SessionType = 'training' | 'match';

export type AttendanceStatus = 'Available' | 'Absent' | 'Injured';

export type ActivityUnit =
  | 'seconds'
  | 'minutes'
  | 'cm'
  | 'm'
  | 'reps'
  | 'points'
  | '%'
  | 'count'
  | 'rating_10'
  | 'stars_5'
  | 'level-shuttle';

export type WinningRule = 'lower_is_better' | 'higher_is_better';

export interface Player {
  id: string;
  name: string;
  shirtNumber: number;
  team: string; // e.g. "U16 Boys", "First XI", "Reserves"
  position: StandardPosition;
  medicalNote?: string;
  isInjured: boolean;
  isArchived: boolean;
  createdAt: string;
  updatedAt?: string;
  deletedAt?: string | null;
  version?: number;
  updatedByCoach?: string;
}

export interface PlayerMatchStat {
  minutesPlayed: number;
  goals: number;
  assists: number;
  yellowCards: number;
  redCards: number;
  rating: number; // 1-10
}

export interface ActivityResult {
  id: string;
  sessionId: string;
  activityId: string;
  playerId: string;
  result: number;
  unit: ActivityUnit;
  timestamp: string; // ISO 8601
  updatedAt?: string;
  deletedAt?: string | null;
  notes?: string;
  isInvalid?: boolean;
  isPB?: boolean;
  targetHit?: boolean;
  recordedByCoach?: string;
}

export interface Session {
  id: string;
  title: string;
  type: SessionType;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  location: string;
  team: string;
  notes?: string;
  attachmentUrl?: string; // Base64 image or tactical diagram
  attendance: Record<string, AttendanceStatus>; // playerId -> status
  attendanceUpdatedAt?: Record<string, string>; // playerId -> ISO timestamp
  matchDetails?: {
    opponent: string;
    isHome: boolean;
    touchlineScore?: number;
    opponentScore?: number;
    playerStats: Record<string, PlayerMatchStat>; // playerId -> stats
  };
  results: ActivityResult[];
  baseVersion: number;
  updatedAt: string;
  deletedAt?: string | null;
  coachName?: string;
  coachRole?: string;
}

export interface BenchmarkMatrix {
  // team/age group -> position -> target numerical value
  [team: string]: {
    [position: string]: number; // 'All Positions' or specific StandardPosition
  };
}

export interface Activity {
  id: string;
  name: string;
  category: 'Speed & Agility' | 'Endurance' | 'Strength' | 'Technical' | 'Subjective';
  unit: ActivityUnit;
  winningRule: WinningRule;
  description: string;
  benchmarks: BenchmarkMatrix;
  updatedAt?: string;
  deletedAt?: string | null;
  version?: number;
}

export interface CoachProfile {
  id?: string;
  name: string;
  role: string;
  club: string;
  licenseLevel: string;
  activeTeam: string;
  email: string;
  shareCode?: string;
  squadId?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CoachDatabaseRecord {
  coachId: string;
  squadId?: string;
  profile: CoachProfile;
  players: Player[];
  staff: StaffMember[];
  sessions: Session[];
  activities: Activity[];
  version: number;
  updatedAt: string;
  createdAt: string;
}

export type SyncEntityType =
  | 'player'
  | 'session'
  | 'activity'
  | 'session_attendance'
  | 'activity_result';

export interface DeltaMutation {
  clientMutationId: string;
  entity: SyncEntityType;
  op: 'upsert' | 'delete';
  entityId: string;
  payload?: any;
  updatedAt: string;
  actionDescription?: string;
  staffMember?: {
    id: string;
    name: string;
    role: string;
    email?: string;
    avatarInitials?: string;
    coachId?: string;
    instanceId?: string;
  };
}

export interface SyncChangelogEntry {
  seq: number;
  squadId: string;
  clientMutationId: string;
  entity: SyncEntityType;
  op: 'upsert' | 'delete';
  entityId: string;
  payload: any;
  staffId?: string;
  staffName?: string;
  staffRole?: string;
  actionDescription?: string;
  createdAt: string;
}

export interface TombstoneRecord {
  entity: SyncEntityType;
  entityId: string;
  deletedAt: string;
}

export interface SyncQueueItem {
  id: string;
  clientMutationId?: string;
  squadId?: string;
  entityId?: string;
  action: 'create' | 'update' | 'delete';
  entity: SyncEntityType;
  payload: any;
  updatedAt?: string;
  actionDescription?: string;
  attempts: number;
  lastAttemptAt?: string;
  nextRetryTimestamp: number;
  status: 'pending' | 'syncing' | 'failed' | 'synced';
  error?: string;
}

export type StaffRole =
  | 'Head Coach'
  | 'Lead Academy Coach'
  | 'Assistant Coach'
  | 'Fitness & Conditioning Trainer'
  | 'Goalkeeper Coach'
  | 'Sports Scientist / Analyst'
  | 'Club Physiotherapist';

export interface StaffMember {
  id: string;
  name: string;
  role: StaffRole;
  email: string;
  isOwner?: boolean;
  avatarInitials: string;
  joinedAt: string;
  lastActiveAt: string;
  isOnline?: boolean;
  coachId?: string;
  instanceId?: string;
}

export interface SharedProfileActivityItem {
  id: string;
  staffId: string;
  staffName: string;
  staffRole: string;
  action: string;
  details?: string;
  timestamp: string;
  entityType: 'player' | 'session' | 'activity' | 'staff';
}

export interface StaffChatMessage {
  id: string;
  profileId: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  senderInitials: string;
  text: string;
  category?: 'general' | 'availability' | 'session' | 'medical';
  timestamp: string;
}

export interface SharedProfile {
  id: string;
  shareCode: string;
  name: string;
  club: string;
  team: string;
  createdAt: string;
  updatedAt: string;
  version: number;
  lastSeq?: number;
  staff: StaffMember[];
  activityFeed: SharedProfileActivityItem[];
  messages?: StaffChatMessage[];
}

export interface SharedProfileSyncPayload {
  profileId: string;
  staffMember: StaffMember;
  actionDescription: string;
  entityType: 'player' | 'session' | 'activity' | 'all';
  entityData: {
    players?: Player[];
    sessions?: Session[];
    activities?: Activity[];
  };
  clientVersion: number;
}

export type GameFormat = '7v7' | '8v8' | '11v11';

export type TacticalPhase = 'attacking' | 'defending' | 'transition' | 'set_piece';

export type TacticalRouteType = 'run' | 'pass' | 'press' | 'cover';

export type TacticalOutcomeRating = 'worked' | 'adjusted' | 'ineffective';

export interface TacticalToken {
  slotId: string;
  playerId?: string;
  role: StandardPosition;
  label: string;
  shirtNumber: number;
  x: number; // 0..100 left-to-right
  y: number; // 0..100 top (opponent goal) to bottom (own goal)
  targetX: number; // Phantom destination X (0..100)
  targetY: number; // Phantom destination Y (0..100)
  stepOrder: 1 | 2 | 3;
  routeType: TacticalRouteType;
  instruction: string;
}

export type MatchTacticalState =
  | 'balanced'
  | 'chasing_goal'
  | 'protecting_lead'
  | 'vs_high_press'
  | 'vs_low_block';

export type TacticalOutcomeTag =
  | 'broke_press'
  | 'created_chance'
  | 'turnover_midfield'
  | 'vulnerable_counter';

export interface OpponentToken {
  slotId: string;
  role: StandardPosition;
  label: string;
  x: number;
  y: number;
}

export interface TacticalCritiqueIssue {
  severity: 'high' | 'medium';
  code: 'clumping' | 'sprint_overload' | 'rest_defense' | 'lane_congestion';
  message: string;
  affectedSlotIds?: string[];
}

export interface TacticalCritiqueReport {
  score: number; // 0..100
  summary: string;
  issues: TacticalCritiqueIssue[];
  strengths: string[];
  metrics: {
    avgSpacing: number;
    minSpacing: number;
    restDefenders: number;
    maxSprintLoad: number;
    laneCongestionCount: number;
  };
}

export interface TacticalPlay {
  id: string;
  name: string;
  team: string;
  format: GameFormat;
  formation: string;
  phase: TacticalPhase;
  objective: string;
  rationale: string;
  tokens: TacticalToken[];
  ballStart: { x: number; y: number };
  ballEnd?: { x: number; y: number };
  source: 'playbook' | 'ai' | 'custom';
  rating?: TacticalOutcomeRating;
  outcomeTag?: TacticalOutcomeTag;
  usageCount: number;
  successScore: number; // -100..100 learned feedback score
  eraOrigin?: string;
  inspiredBy?: string;
  opponentFormation?: string;
  matchState?: MatchTacticalState;
  critiqueScore?: number;
  critiqueNotes?: string[];
  parentPlayId?: string;
  coachNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlayerTacticalProfile {
  playerId: string;
  name: string;
  shirtNumber: number;
  position: StandardPosition;
  team: string;
  isInjured: boolean;
  speedScore: number | null; // 0..100 normalized
  agilityScore: number | null; // 0..100 normalized
  enduranceScore: number | null; // 0..100 normalized
  technicalScore: number | null; // 0..100 normalized
  overallScore: number; // 0..100 composite
  preferredTrait: string;
  sampleCount: number;
}

export interface SquadTacticalSummary {
  team: string;
  format: GameFormat;
  playerProfiles: PlayerTacticalProfile[];
  teamSpeedAvg: number | null;
  teamAgilityAvg: number | null;
  teamEnduranceAvg: number | null;
  teamTechnicalAvg: number | null;
  recommendedStyle: string;
  keyInsight: string;
}

export type TacticalPatternCategory =
  | 'Wide Overload & Overlap'
  | 'Third-Man Build-Out'
  | 'High Press Trap'
  | 'Direct Vertical Transition'
  | 'Compact Mid/Low Block'
  | 'Set-Piece Decoy'
  | 'Custom Positional Shape';

export interface CategorizedPlayPattern {
  playId: string;
  name: string;
  format: GameFormat;
  formation: string;
  phase: TacticalPhase;
  patternCategory: TacticalPatternCategory;
  efficiencyIndex: number; // 0..100 normalized from successScore, usageCount, rating, critiqueScore
  avgRunDistance: number;
  wideTargetRatio: number; // 0..1 fraction of targets in wide flanks (x<26 or x>74)
  pressRouteRatio: number; // 0..1 fraction of press routes
}

export interface FormatPatternEfficiency {
  format: GameFormat;
  playCount: number;
  ratedCount: number;
  avgSuccessScore: number;
  avgEfficiencyIndex: number;
  workedRatePct: number | null;
  dominantPattern: TacticalPatternCategory | null;
  patternStats: Array<{
    pattern: TacticalPatternCategory;
    count: number;
    avgEfficiencyIndex: number;
    avgSuccessScore: number;
  }>;
}

export interface TacticalStoreAnalysis {
  totalPlays: number;
  byFormat: Record<GameFormat, FormatPatternEfficiency>;
  categorizedPlays: CategorizedPlayPattern[];
  topInefficiencySignal: string;
  topWinningSignal: string;
}

export interface TrainerPhantomAdjustment {
  slotId: string;
  targetX: number;
  targetY: number;
  stepOrder: 1 | 2 | 3;
  routeType: TacticalRouteType;
  instruction: string;
  reason: string;
}

export interface TrainerRecommendationResult {
  headline: string;
  patternCategory: TacticalPatternCategory;
  efficiencyDiagnosis: string;
  expectedGain: string;
  adjustments: TrainerPhantomAdjustment[];
  critiqueScore?: number;
}

export interface HeatmapCell {
  id: string;
  x: number;
  y: number;
  intensity: number; // 0..1 normalized
  sampleWeight: number;
  zoneLabel: string;
}

export interface PatternHeatmapResult {
  patternCategory: TacticalPatternCategory | 'All Patterns';
  format: GameFormat | 'All';
  matchingPlayCount: number;
  playbookSeedCount: number;
  activityLogCount: number;
  hotspotSummary: string;
  cells: HeatmapCell[];
}

