/**
 * Pure calculation and data transformation logic for Touchline Coach
 */
import { Activity, ActivityUnit, Player, Session, WinningRule } from '../types/coach';
import {
  CsvValidationIssue,
  CsvValidationReport,
  sanitizeCsvPosition,
  sanitizeImportPayloadBeforeSave,
  validateAndSanitizeCsvActivityName,
  validateAndSanitizeCsvDate,
  validateAndSanitizeCsvPlayerName,
  validateAndSanitizeNumericScore,
} from './csvSchema';

function normalizeActivityToken(value: string): string {
  return value
    .toLowerCase()
    .replace(/^act_/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function isBeepAliasToken(token: string): boolean {
  return token === 'beep' || token === 'beep test' || token === '20m beep test' || token.includes('beep');
}

/**
 * Matches a result's activityId against an Activity, supporting exact ID matches
 * as well as legacy alias IDs (e.g. `act_10m_sprint` <-> activity named "10m Sprint").
 * When `allActivities` is provided, exact ID matches on another activity win first.
 */
export function doesResultMatchActivity(
  resultActivityId: string | undefined | null,
  activity: Pick<Activity, 'id' | 'name'> | null | undefined,
  allActivities?: Array<Pick<Activity, 'id' | 'name'>>
): boolean {
  if (!resultActivityId || !activity) return false;
  if (resultActivityId === activity.id) return true;

  if (allActivities && allActivities.some((a) => a.id === resultActivityId)) {
    return false;
  }

  const resToken = normalizeActivityToken(resultActivityId);
  const actToken = normalizeActivityToken(activity.name || '');
  if (!resToken || !actToken) return false;

  if (resToken === actToken) return true;

  const resCompact = resToken.replace(/\s+/g, '');
  const actCompact = actToken.replace(/\s+/g, '');
  if (resCompact === actCompact) return true;

  if (isBeepAliasToken(resToken) && isBeepAliasToken(actToken)) {
    return true;
  }

  return false;
}

/**
 * Resolves the canonical Activity object for a raw result.activityId (exact ID first, then name/alias fallback).
 */
export function resolveMatchingActivity<T extends Pick<Activity, 'id' | 'name'>>(
  resultActivityId: string | undefined | null,
  activities: T[]
): T | undefined {
  if (!resultActivityId) return undefined;
  const exact = activities.find((a) => a.id === resultActivityId);
  if (exact) return exact;
  return activities.find((a) => doesResultMatchActivity(resultActivityId, a, activities));
}

function stripDiacritics(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * Extracts normalized word tokens for flexible matching (e.g. "Soliman, Jonathan" or "Calix Nuñez").
 */
export function normalizeMatchWords(value: string): string[] {
  const clean = stripDiacritics(value)
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!clean) return [];
  return clean.split(/\s+/).filter(Boolean);
}

/**
 * Reorders "Last, First Middle" into "First Middle Last" while preserving original if no comma.
 */
function normalizeCommaName(raw: string): string {
  const trimmed = raw.trim();
  const commaIdx = trimmed.indexOf(',');
  if (commaIdx === -1) return trimmed;
  const before = trimmed.slice(0, commaIdx).trim();
  const after = trimmed.slice(commaIdx + 1).trim();
  if (!before || !after) return trimmed.replace(/,/g, ' ');
  return `${after} ${before}`;
}

/**
 * Matches an incoming CSV player name against roster players using diacritic-free word matching
 * (handles reordered names, "Last, First", punctuation/apostrophe variations, and unambiguous subsets),
 * while avoiding false matches across distinct players sharing a surname (e.g. "Kian Cordova" vs "Johann Cordova").
 */
export function matchPlayerByWords(
  rawName: string,
  rawTeam: string | undefined,
  candidates: Player[]
): Player | undefined {
  const activeCandidates = candidates.filter((p) => !p.deletedAt);
  if (activeCandidates.length === 0) return undefined;

  const normalizedInput = normalizeMatchWords(normalizeCommaName(rawName));
  if (normalizedInput.length === 0) return undefined;

  const inputJoined = normalizedInput.join(' ');
  const inputCompact = normalizedInput.join('');
  const inputUnique = Array.from(new Set(normalizedInput));
  const targetTeamLower = rawTeam?.trim().toLowerCase();

  const wordMatches = (a: string, b: string): boolean => {
    if (a === b) return true;
    const minLen = Math.min(a.length, b.length);
    if (minLen >= 4 && (a.startsWith(b) || b.startsWith(a))) return true;
    return false;
  };

  interface ScoredCandidate {
    player: Player;
    score: number;
  }

  const scored: ScoredCandidate[] = [];

  for (const player of activeCandidates) {
    const pWords = normalizeMatchWords(player.name);
    if (pWords.length === 0) continue;

    const pJoined = pWords.join(' ');
    const pCompact = pWords.join('');
    const pUnique = Array.from(new Set(pWords));

    let baseScore = 0;

    if (pJoined === inputJoined || pCompact === inputCompact) {
      baseScore = 1000;
    } else if (
      inputUnique.length === pUnique.length &&
      inputUnique.every((iw) => pUnique.some((pw) => pw === iw))
    ) {
      baseScore = 950;
    } else {
      const matchedFromInput = inputUnique.filter((iw) => pUnique.some((pw) => wordMatches(iw, pw)));
      const matchedFromPlayer = pUnique.filter((pw) => inputUnique.some((iw) => wordMatches(iw, pw)));

      const allInputWordsMatched =
        matchedFromInput.length === inputUnique.length && inputUnique.length > 0;
      const allPlayerWordsMatched =
        matchedFromPlayer.length === pUnique.length && pUnique.length > 0;

      if (allInputWordsMatched && allPlayerWordsMatched) {
        baseScore = 900;
      } else if (allInputWordsMatched && inputUnique.length >= 2) {
        baseScore = 820 + matchedFromInput.length * 20;
      } else if (allPlayerWordsMatched && pUnique.length >= 2) {
        baseScore = 780 + matchedFromPlayer.length * 20;
      } else if (allInputWordsMatched && inputUnique.length === 1) {
        // Single-word input (e.g. nickname or unique surname) — kept lower so uniqueness is checked below
        baseScore = 500;
      } else if (matchedFromInput.length >= 2 && matchedFromInput.length >= Math.ceil(inputUnique.length * 0.6)) {
        baseScore = 600 + matchedFromInput.length * 25;
      }
    }

    if (baseScore === 0) continue;

    let finalScore = baseScore;
    if (targetTeamLower && player.team.toLowerCase() === targetTeamLower) {
      finalScore += 60;
    }
    if (!player.isArchived) {
      finalScore += 15;
    }

    scored.push({ player, score: finalScore });
  }

  if (scored.length === 0) return undefined;

  scored.sort((a, b) => b.score - a.score);
  const top = scored[0];
  const runnerUp = scored[1];

  // For ambiguous single-word queries (score < 600 without full multi-word agreement), require unique winner
  if (top.score < 600 && runnerUp && top.score - runnerUp.score < 30) {
    return undefined;
  }

  return top.player;
}

/**
 * Normalizes CSV date formats (YYYY-MM-DD, YYYY/MM/DD, MM/DD/YYYY, DD/MM/YYYY, "Nov 12, 2026", ISO timestamps)
 * into canonical YYYY-MM-DD.
 */
export function normalizeImportDate(rawDate: string | undefined | null): string {
  const fallback = new Date().toISOString().split('T')[0];
  if (!rawDate) return fallback;
  const trimmed = rawDate.trim();
  if (!trimmed) return fallback;

  const isoPrefixMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
  if (isoPrefixMatch) {
    const [, y, m, d] = isoPrefixMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  const ymdSlashMatch = trimmed.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/);
  if (ymdSlashMatch) {
    const [, y, m, d] = ymdSlashMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  const slashMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (slashMatch) {
    const a = parseInt(slashMatch[1], 10);
    const b = parseInt(slashMatch[2], 10);
    let y = parseInt(slashMatch[3], 10);
    if (y < 100) y += 2000;
    // If first component > 12, it must be DD/MM/YYYY; otherwise treat as MM/DD/YYYY
    const month = a > 12 ? b : a;
    const day = a > 12 ? a : b;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${String(y).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const parsedMs = Date.parse(trimmed);
  if (!isNaN(parsedMs)) {
    const dt = new Date(parsedMs);
    const y = dt.getUTCFullYear();
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dt.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  return fallback;
}

/**
 * Matches an incoming CSV activity name against existing activities using alias matching + word matching,
 * while preventing conflicting numeric distance tokens (e.g. 10m vs 20m) from colliding.
 */
export function matchActivityByWords(
  rawActivity: string,
  candidates: Activity[]
): Activity | undefined {
  const activeCandidates = candidates.filter((a) => !a.deletedAt);
  if (activeCandidates.length === 0) return undefined;

  const direct = resolveMatchingActivity(rawActivity, activeCandidates);
  if (direct) return direct;

  const inputWords = normalizeMatchWords(rawActivity);
  if (inputWords.length === 0) return undefined;

  const inputSet = new Set(inputWords);
  const inputNums = inputWords.filter((w) => /\d/.test(w));

  let bestAct: Activity | undefined;
  let bestScore = 0;

  for (const act of activeCandidates) {
    const actWords = normalizeMatchWords(act.name);
    if (actWords.length === 0) continue;

    const actSet = new Set(actWords);
    const actNums = actWords.filter((w) => /\d/.test(w));

    // Guard against matching 10m Sprint to 20m Sprint or Curve 20m when distinct distance tokens conflict
    if (inputNums.length > 0 && actNums.length > 0) {
      const numsCompatible = inputNums.every((n) => actNums.includes(n)) || actNums.every((n) => inputNums.includes(n));
      if (!numsCompatible) continue;
    }

    const common = inputWords.filter((w) => actSet.has(w));
    if (common.length === 0) continue;

    // Exact word-set equality (e.g. "Sprint 10m" === "10m Sprint")
    if (inputSet.size === actSet.size && common.length === inputSet.size) {
      return act;
    }

    // Require all words of the shorter phrase to be present in the longer phrase
    const shorterSize = Math.min(inputSet.size, actSet.size);
    if (common.length < shorterSize) continue;

    const jaccard = common.length / new Set([...inputWords, ...actWords]).size;
    const score = jaccard * 100 + common.length * 10;
    if (score > bestScore) {
      bestScore = score;
      bestAct = act;
    }
  }

  return bestScore >= 40 ? bestAct : undefined;
}

/**
 * Calculates benchmark target and delta for a player performing an activity.
 * Returns null if no benchmark exists.
 */
export function calculateBenchmarkDelta(
  result: number,
  benchmarkValue: number | undefined,
  winningRule: WinningRule
): {
  target: number;
  delta: number;
  isHit: boolean;
  formattedDelta: string;
} | null {
  if (benchmarkValue === undefined || benchmarkValue === null || isNaN(benchmarkValue)) {
    return null;
  }

  const delta = Number((result - benchmarkValue).toFixed(2));
  // If lower is better (e.g. 10m sprint time in seconds):
  // hit if result <= benchmark. Delta <= 0 is better.
  // If higher is better (e.g. jump height in cm, reps):
  // hit if result >= benchmark. Delta >= 0 is better.
  const isHit = winningRule === 'lower_is_better' ? result <= benchmarkValue : result >= benchmarkValue;

  const sign = delta > 0 ? '+' : '';
  const formattedDelta = `${sign}${delta.toFixed(2)}`;

  return {
    target: benchmarkValue,
    delta,
    isHit,
    formattedDelta,
  };
}

/**
 * Resolves the most specific benchmark for a player (Position-specific first, falling back to 'All Positions')
 */
export function resolveBenchmark(
  activity: Activity,
  team: string,
  position: string
): number | undefined {
  const teamMatrix = activity.benchmarks?.[team];
  if (!teamMatrix) {
    // Check if there is a default or any team fallback
    const firstTeam = Object.keys(activity.benchmarks || {})[0];
    if (firstTeam && activity.benchmarks[firstTeam]) {
      return activity.benchmarks[firstTeam][position] ?? activity.benchmarks[firstTeam]['All Positions'];
    }
    return undefined;
  }

  if (teamMatrix[position] !== undefined && !isNaN(teamMatrix[position])) {
    return teamMatrix[position];
  }

  if (teamMatrix['All Positions'] !== undefined && !isNaN(teamMatrix['All Positions'])) {
    return teamMatrix['All Positions'];
  }

  return undefined;
}

/**
 * Checks whether the current result is a Personal Best (PB) compared to historical results.
 */
export function isPersonalBest(
  currentResult: number,
  previousResults: number[],
  winningRule: WinningRule
): boolean {
  if (!previousResults || previousResults.length === 0) {
    return true; // First recorded result is technically their PB
  }

  const validPrevious = previousResults.filter((r) => !isNaN(r));
  if (validPrevious.length === 0) return true;

  if (winningRule === 'lower_is_better') {
    const historicalBest = Math.min(...validPrevious);
    return currentResult < historicalBest;
  } else {
    const historicalBest = Math.max(...validPrevious);
    return currentResult > historicalBest;
  }
}

/**
 * Generates repeating session dates for future weeks without accidental duplication.
 */
export function generateRepeatingSessions(
  baseSession: Session,
  weeksToRepeat: number,
  existingDates: Set<string>
): Session[] {
  const newSessions: Session[] = [];
  const baseDate = new Date(`${baseSession.date}T00:00:00`);

  for (let i = 1; i <= weeksToRepeat; i++) {
    const nextDate = new Date(baseDate);
    nextDate.setDate(baseDate.getDate() + i * 7);

    const dateString = nextDate.toISOString().split('T')[0];

    // Avoid duplication if a session already exists for this team on that date with same title
    const key = `${dateString}_${baseSession.team}_${baseSession.title}`;
    if (!existingDates.has(key)) {
      newSessions.push({
        ...baseSession,
        id: `sess_${Date.now()}_rep_${i}_${Math.random().toString(36).substring(2, 6)}`,
        date: dateString,
        attendance: {},
        results: [],
        baseVersion: 1,
        updatedAt: new Date().toISOString(),
      });
      existingDates.add(key);
    }
  }

  return newSessions;
}

/**
 * Exponential backoff algorithm for offline pitch-side sync retry:
 * 1s, 3s, 7s, then capped at 15s.
 */
export function getNextBackoffDelay(attempts: number): number {
  if (attempts <= 0) return 1000;
  if (attempts === 1) return 1000;
  if (attempts === 2) return 3000;
  if (attempts === 3) return 7000;
  return 15000;
}

/**
 * Machine-Readable CSV Export
 * Standardized header:
 * Player_ID,Name,Team,Position,Date,Session_Type,Activity,Result,Unit,Target_Benchmark,Benchmark_Delta,Session_Notes
 * Enforce ISO 8601 dates (YYYY-MM-DD), raw numerical results, quote-wrapped text fields, blank cells for missing benchmarks.
 */
export function exportToMachineReadableCsv(
  sessions: Session[],
  players: Player[],
  activities: Activity[]
): string {
  const header = 'Player_ID,Name,Team,Position,Date,Session_Type,Activity,Result,Unit,Target_Benchmark,Benchmark_Delta,Session_Notes';

  const playerMap = new Map<string, Player>();
  for (const p of players) {
    playerMap.set(p.id, p);
  }

  const activityMap = new Map<string, Activity>();
  for (const a of activities) {
    activityMap.set(a.id, a);
  }

  const rows: string[] = [header];

  for (const session of sessions) {
    const sessionDate = session.date; // YYYY-MM-DD
    const sessionType = session.type === 'match' ? 'Match' : 'Training';
    const sessionNotesEscaped = session.notes ? `"${session.notes.replace(/"/g, '""')}"` : '""';

    if (session.results && session.results.length > 0) {
      for (const res of session.results) {
        if (res.isInvalid) continue;
        const player = playerMap.get(res.playerId);
        const activity = activityMap.get(res.activityId) || resolveMatchingActivity(res.activityId, activities);

        const playerId = res.playerId;
        const playerName = player ? `"${player.name.replace(/"/g, '""')}"` : '"Unknown Player"';
        const team = player ? `"${player.team.replace(/"/g, '""')}"` : `"${session.team.replace(/"/g, '""')}"`;
        const position = player ? player.position : 'All Positions';
        const activityName = activity ? `"${activity.name.replace(/"/g, '""')}"` : '"Unknown Activity"';
        const unit = res.unit;
        const normalizedScore =
          unit === 'level-shuttle' ? normalizeBeepEncodedNumber(res.result) : res.result;
        const rawResult =
          unit === 'level-shuttle'
            ? formatScoreOutput(normalizedScore, 'level-shuttle')
            : normalizedScore;

        let targetBenchmarkStr = '';
        let benchmarkDeltaStr = '';

        if (activity && player) {
          const target = resolveBenchmark(activity, player.team, player.position);
          if (target !== undefined && !isNaN(target)) {
            const normalizedTarget =
              unit === 'level-shuttle' ? normalizeBeepEncodedNumber(target) : target;
            targetBenchmarkStr =
              unit === 'level-shuttle'
                ? formatScoreOutput(normalizedTarget, 'level-shuttle')
                : normalizedTarget.toString();
            const delta = Number((normalizedScore - normalizedTarget).toFixed(2));
            const sign = delta > 0 ? '+' : '';
            benchmarkDeltaStr = `${sign}${delta.toFixed(2)}`;
          }
        }

        const row = `${playerId},${playerName},${team},${position},${sessionDate},${sessionType},${activityName},${rawResult},${unit},${targetBenchmarkStr},${benchmarkDeltaStr},${sessionNotesEscaped}`;
        rows.push(row);
      }
    }
  }

  return rows.join('\n');
}

/**
 * Splits a CSV text into array of rows, honoring quoted fields containing newlines and commas
 */
export function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let insideQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const char = csvText[i];
    const nextChar = csvText[i + 1];

    if (char === '"') {
      if (insideQuotes && nextChar === '"') {
        currentField += '"';
        i++; // skip escaped quote
      } else {
        insideQuotes = !insideQuotes;
      }
    } else if (char === ',' && !insideQuotes) {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if ((char === '\r' || char === '\n') && !insideQuotes) {
      if (char === '\r' && nextChar === '\n') {
        i++; // handle CRLF
      }
      currentRow.push(currentField.trim());
      if (currentRow.length > 0 && currentRow.some((f) => f.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += char;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    if (currentRow.some((f) => f.length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

export interface CsvImportResult {
  success: boolean;
  playersImported: number;
  sessionsImported: number;
  resultsImported: number;
  resultsOverwritten: number;
  matchedPlayers: number;
  matchedActivities: number;
  errors: string[];
  validationReport: CsvValidationReport;
  previewRows: Array<{
    playerId: string;
    name: string;
    team: string;
    position: string;
    date: string;
    sessionType: string;
    activity: string;
    result: number;
    formattedResult: string;
    rawResult: string;
    wasSanitized: boolean;
    sanitizationNote?: string;
    unit: string;
    action: 'new' | 'overwrite';
  }>;
  updatedPlayers: Player[];
  updatedSessions: Session[];
  updatedActivities: Activity[];
}

export interface CsvImportOptions {
  defaultTeam?: string;
}

/**
 * Parses and imports players, sessions, and performance data from CSV.
 * Enforces schema validation and sanitization on names, dates, units, and numeric formats
 * (such as Beep Test `number-number`) before returning updated application state.
 */
export function parseAndImportCsv(
  csvText: string,
  currentPlayers: Player[],
  currentSessions: Session[],
  currentActivities: Activity[],
  options: CsvImportOptions = {}
): CsvImportResult {
  const errors: string[] = [];
  const rejectedDetails: CsvValidationIssue[] = [];
  const rows = parseCsvRows(csvText.trim());

  const emptyValidationReport = (rejected: CsvValidationIssue[] = []): CsvValidationReport => ({
    totalDataRows: Math.max(0, rows.length - 1),
    validRows: 0,
    sanitizedRows: 0,
    rejectedRows: rejected.length,
    rejectedDetails: rejected,
  });

  if (rows.length < 2) {
    return {
      success: false,
      playersImported: 0,
      sessionsImported: 0,
      resultsImported: 0,
      resultsOverwritten: 0,
      matchedPlayers: 0,
      matchedActivities: 0,
      errors: ['CSV file is empty or missing data rows.'],
      validationReport: emptyValidationReport(),
      previewRows: [],
      updatedPlayers: currentPlayers,
      updatedSessions: currentSessions,
      updatedActivities: currentActivities,
    };
  }

  const rawHeader = rows[0].map((h) => h.toLowerCase().replace(/[^a-z0-9_]/g, ''));
  const getIndex = (names: string[]): number => {
    for (const name of names) {
      const exactIdx = rawHeader.findIndex((h) => h === name);
      if (exactIdx !== -1) return exactIdx;
    }
    for (const name of names) {
      const partialIdx = rawHeader.findIndex((h) => h.includes(name));
      if (partialIdx !== -1) return partialIdx;
    }
    return -1;
  };

  const idIdx = getIndex(['player_id', 'playerid']);
  const nameIdx = getIndex(['name', 'player']);
  const teamIdx = getIndex(['team', 'squad']);
  const posIdx = getIndex(['position', 'pos']);
  const dateIdx = getIndex(['date', 'session_date']);
  const typeIdx = getIndex(['session_type', 'type']);
  const actIdx = getIndex(['activity', 'drill', 'test']);
  const resultIdx = getIndex(['result', 'score', 'value']);
  const unitIdx = getIndex(['unit']);
  const targetIdx = getIndex(['target_benchmark', 'target', 'benchmark']);
  const notesIdx = getIndex(['session_notes', 'notes']);

  if (nameIdx === -1 || dateIdx === -1 || resultIdx === -1) {
    return {
      success: false,
      playersImported: 0,
      sessionsImported: 0,
      resultsImported: 0,
      resultsOverwritten: 0,
      matchedPlayers: 0,
      matchedActivities: 0,
      errors: [
        'Invalid CSV structure. Missing required columns: Name, Date, Result. Expected standard header: Player_ID,Name,Team,Position,Date,Session_Type,Activity,Result,Unit,Target_Benchmark,Benchmark_Delta,Session_Notes',
      ],
      validationReport: emptyValidationReport(),
      previewRows: [],
      updatedPlayers: currentPlayers,
      updatedSessions: currentSessions,
      updatedActivities: currentActivities,
    };
  }

  const fallbackTeam =
    options.defaultTeam && options.defaultTeam !== 'All Teams'
      ? options.defaultTeam
      : currentPlayers.find((p) => !p.isArchived && !p.deletedAt)?.team || 'CDBS';

  const workingPlayers: Player[] = currentPlayers.map((p) => ({ ...p }));
  const playersById = new Map<string, Player>();
  workingPlayers.forEach((p) => playersById.set(p.id, p));

  const workingActivities: Activity[] = currentActivities.map((a) => ({
    ...a,
    benchmarks: a.benchmarks ? { ...a.benchmarks } : {},
  }));

  const workingSessions: Session[] = currentSessions.map((s) => ({
    ...s,
    attendance: { ...(s.attendance || {}) },
    attendanceUpdatedAt: s.attendanceUpdatedAt ? { ...s.attendanceUpdatedAt } : undefined,
    results: (s.results || []).map((r) => ({ ...r })),
  }));

  const previewRows: CsvImportResult['previewRows'] = [];
  let nextShirtNumber = Math.max(0, ...workingPlayers.map((p) => p.shirtNumber || 0)) + 1;

  let totalDataRows = 0;
  let validRows = 0;
  let sanitizedRows = 0;
  let newPlayersCount = 0;
  let newSessionsCount = 0;
  let newResultsCount = 0;
  let overwrittenCount = 0;
  const matchedPlayerIds = new Set<string>();
  const matchedActivityIds = new Set<string>();
  // Tracks (playerId::date::activityId) tuples whose pre-existing results have already been cleared
  // so multiple attempts in the same CSV import append cleanly instead of overwriting each other.
  const clearedTuples = new Set<string>();
  const importTimestampIso = new Date().toISOString();

  const rejectRow = (
    rowNumber: number,
    field: CsvValidationIssue['field'],
    rawValue: string,
    reason: string
  ) => {
    rejectedDetails.push({ rowNumber, field, rawValue, reason });
    errors.push(`Row ${rowNumber} (${field}): ${reason}`);
  };

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (row.length < 3 || row.every((c) => c === '')) continue;
    totalDataRows += 1;

    const rowNumber = r + 1;
    const rawId = idIdx !== -1 && row[idIdx] ? row[idIdx].trim() : '';
    const nameCheck = validateAndSanitizeCsvPlayerName(row[nameIdx]);
    if (!nameCheck.valid) {
      rejectRow(rowNumber, 'Name', row[nameIdx] || '', nameCheck.reason);
      continue;
    }

    const dateCheck = validateAndSanitizeCsvDate(row[dateIdx]);
    if (!dateCheck.valid) {
      rejectRow(rowNumber, 'Date', row[dateIdx] || '', dateCheck.reason);
      continue;
    }

    const rawName = nameCheck.name;
    const normalizedDate = dateCheck.date;
    const rawTeamProvided = teamIdx !== -1 && row[teamIdx] ? row[teamIdx].trim() : '';
    const rawTeam = rawTeamProvided || fallbackTeam;
    const rawPos = posIdx !== -1 && row[posIdx] ? row[posIdx].trim() : '';
    const hasExplicitType = typeIdx !== -1 && Boolean(row[typeIdx]?.trim());
    const rawType: Session['type'] =
      hasExplicitType && row[typeIdx].toLowerCase().includes('match') ? 'match' : 'training';
    let rawActivity = '10m Sprint';
    let activityNameSanitized = false;
    if (actIdx !== -1) {
      const actNameCheck = validateAndSanitizeCsvActivityName(row[actIdx]);
      if (!actNameCheck.valid) {
        rejectRow(rowNumber, 'Activity', row[actIdx] || '', actNameCheck.reason);
        continue;
      }
      rawActivity = actNameCheck.name;
      activityNameSanitized = actNameCheck.wasSanitized;
    }

    const rawResultCell = (row[resultIdx] || '').trim();
    const rawUnitStr = unitIdx !== -1 && row[unitIdx] ? row[unitIdx].trim() : '';
    const rawTargetCell = targetIdx !== -1 && row[targetIdx] ? row[targetIdx].trim() : '';
    const rawNotes = notesIdx !== -1 && row[notesIdx] ? row[notesIdx].trim() : '';

    // 1. Resolve Activity & Unit, then enforce strict unit-specific numeric schema validation
    let activity = matchActivityByWords(rawActivity, workingActivities);
    const normalizedUnit = normalizeImportUnit(rawUnitStr, rawActivity, rawResultCell);
    if (rawUnitStr && !normalizedUnit && !activity) {
      rejectRow(rowNumber, 'Unit', rawUnitStr, `Unsupported measurement unit "${rawUnitStr}".`);
      continue;
    }
    const effectiveUnit: ActivityUnit = (normalizedUnit || activity?.unit || 'seconds') as ActivityUnit;

    const scoreCheck = validateAndSanitizeNumericScore(rawResultCell, effectiveUnit);
    if (!scoreCheck.valid) {
      rejectRow(rowNumber, 'Result', rawResultCell, scoreCheck.reason);
      continue;
    }

    const parsedScore = scoreCheck.numericValue;
    let rawTarget: number | undefined;
    let targetSanitized = false;
    if (rawTargetCell) {
      const targetCheck = validateAndSanitizeNumericScore(rawTargetCell, effectiveUnit);
      if (targetCheck.valid) {
        rawTarget = targetCheck.numericValue;
        targetSanitized = targetCheck.wasSanitized;
      } else {
        errors.push(`Row ${rowNumber} (Target_Benchmark): ${targetCheck.reason} Target skipped.`);
      }
    }

    validRows += 1;
    const rowWasSanitized =
      nameCheck.wasSanitized ||
      dateCheck.wasSanitized ||
      activityNameSanitized ||
      scoreCheck.wasSanitized ||
      targetSanitized;
    if (rowWasSanitized) {
      sanitizedRows += 1;
    }

    const stdPosition = sanitizeCsvPosition(rawPos);

    // 2. Resolve or create Player (ID first, then word matching on sanitized Name)
    let player = rawId ? playersById.get(rawId) : undefined;
    if (!player) {
      player = matchPlayerByWords(rawName, rawTeamProvided || undefined, workingPlayers);
    }

    if (player) {
      matchedPlayerIds.add(player.id);
    } else {
      const generatedId = rawId || `ply_imp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
      player = {
        id: generatedId,
        name: rawName,
        shirtNumber: nextShirtNumber++,
        team: rawTeam,
        position: stdPosition,
        isInjured: false,
        isArchived: false,
        createdAt: importTimestampIso,
        updatedAt: importTimestampIso,
      };
      workingPlayers.push(player);
      playersById.set(player.id, player);
      newPlayersCount++;
    }

    const playerTeam = player.team || rawTeam;

    if (activity) {
      matchedActivityIds.add(activity.id);
      if (
        rawTarget !== undefined &&
        !isNaN(rawTarget) &&
        (!activity.benchmarks?.[playerTeam] || activity.benchmarks[playerTeam]['All Positions'] === undefined)
      ) {
        if (!activity.benchmarks) activity.benchmarks = {};
        if (!activity.benchmarks[playerTeam]) activity.benchmarks[playerTeam] = {};
        activity.benchmarks[playerTeam]['All Positions'] = rawTarget;
        activity.updatedAt = importTimestampIso;
      }
    } else {
      const isTime = effectiveUnit === 'seconds' || effectiveUnit === 'minutes';
      const winningRule: WinningRule = isTime ? 'lower_is_better' : 'higher_is_better';
      activity = {
        id: `act_imp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        name: rawActivity,
        category: effectiveUnit === 'level-shuttle' ? 'Endurance' : 'Speed & Agility',
        unit: effectiveUnit,
        winningRule,
        description: `Imported activity for ${rawActivity}`,
        benchmarks:
          rawTarget !== undefined && !isNaN(rawTarget)
            ? {
                [playerTeam]: {
                  'All Positions': rawTarget,
                },
              }
            : {},
        updatedAt: importTimestampIso,
      };
      workingActivities.push(activity);
    }

    // 3. Overwrite any existing results for (player, normalizedDate, activity) once per import
    const tupleKey = `${player.id}::${normalizedDate}::${activity.id}`;
    let tupleOverwroteExisting = false;
    if (!clearedTuples.has(tupleKey)) {
      clearedTuples.add(tupleKey);
      for (const s of workingSessions) {
        if (s.deletedAt || s.date !== normalizedDate) continue;
        // Scope to same team if teams are populated and different
        if (
          rawTeamProvided &&
          s.team.toLowerCase() !== rawTeamProvided.toLowerCase() &&
          s.team.toLowerCase() !== playerTeam.toLowerCase()
        ) {
          continue;
        }
        const beforeLen = s.results.length;
        const retained = s.results.filter(
          (res) => !(res.playerId === player!.id && doesResultMatchActivity(res.activityId, activity!, workingActivities))
        );
        const removed = beforeLen - retained.length;
        if (removed > 0) {
          s.results = retained;
          s.baseVersion = (s.baseVersion || 1) + 1;
          s.updatedAt = importTimestampIso;
          overwrittenCount += removed;
          tupleOverwroteExisting = true;
        }
      }
    }

    // 4. Resolve best existing Session on normalizedDate (or create new one)
    const sessionTeamTarget = rawTeamProvided || playerTeam;
    const sameDateTeamSessions = workingSessions.filter(
      (s) => !s.deletedAt && s.date === normalizedDate && s.team.toLowerCase() === sessionTeamTarget.toLowerCase()
    );

    let session =
      sameDateTeamSessions.find(
        (s) =>
          (!hasExplicitType || s.type === rawType) &&
          s.results.some((res) => doesResultMatchActivity(res.activityId, activity!, workingActivities))
      ) ||
      sameDateTeamSessions.find((s) => !hasExplicitType || s.type === rawType) ||
      sameDateTeamSessions[0];

    if (!session) {
      session = {
        id: `sess_imp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        title: rawNotes ? rawNotes.slice(0, 40) : `${activity.name} Assessment`,
        type: rawType,
        date: normalizedDate,
        time: '17:00',
        location: 'Main Ground',
        team: sessionTeamTarget,
        notes: rawNotes,
        attendance: { [player.id]: 'Available' },
        results: [],
        baseVersion: 1,
        updatedAt: importTimestampIso,
      };
      workingSessions.push(session);
      newSessionsCount++;
    } else {
      if (!session.attendance[player.id]) {
        session.attendance[player.id] = 'Available';
      }
      session.baseVersion = (session.baseVersion || 1) + 1;
      session.updatedAt = importTimestampIso;
    }

    // 5. Evaluate benchmark hit and attach result
    const benchmarkVal = resolveBenchmark(activity, playerTeam, player.position);
    const benchEval = calculateBenchmarkDelta(parsedScore, benchmarkVal, activity.winningRule);

    const resId = `res_imp_${session.id}_${player.id}_${Math.random().toString(36).substring(2, 6)}`;
    session.results.push({
      id: resId,
      sessionId: session.id,
      activityId: activity.id,
      playerId: player.id,
      result: parsedScore,
      unit: activity.unit,
      targetHit: benchEval ? benchEval.isHit : undefined,
      timestamp: `${normalizedDate}T12:00:00Z`,
      updatedAt: importTimestampIso,
      notes: rawNotes || undefined,
    });
    newResultsCount++;

    if (previewRows.length < 15) {
      previewRows.push({
        playerId: player.id,
        name: player.name,
        team: player.team,
        position: player.position,
        date: normalizedDate,
        sessionType: session.type === 'match' ? 'Match' : 'Training',
        activity: activity.name,
        result: parsedScore,
        formattedResult: scoreCheck.formattedValue,
        rawResult: rawResultCell,
        wasSanitized: scoreCheck.wasSanitized,
        sanitizationNote: scoreCheck.sanitizationNote,
        unit: activity.unit,
        action: tupleOverwroteExisting ? 'overwrite' : 'new',
      });
    }
  }

  const validationReport: CsvValidationReport = {
    totalDataRows,
    validRows,
    sanitizedRows,
    rejectedRows: rejectedDetails.length,
    rejectedDetails,
  };

  if (newResultsCount === 0) {
    return {
      success: false,
      playersImported: 0,
      sessionsImported: 0,
      resultsImported: 0,
      resultsOverwritten: 0,
      matchedPlayers: 0,
      matchedActivities: 0,
      errors:
        errors.length > 0
          ? errors
          : ['No valid rows passed schema validation. Nothing was imported.'],
      validationReport,
      previewRows: [],
      updatedPlayers: currentPlayers,
      updatedSessions: currentSessions,
      updatedActivities: currentActivities,
    };
  }

  // 6. Final pre-save schema validation gate before exposing updated application state
  const sanitizedPayload = sanitizeImportPayloadBeforeSave({
    players: workingPlayers,
    sessions: workingSessions,
    activities: workingActivities,
  });

  return {
    success: true,
    playersImported: newPlayersCount,
    sessionsImported: newSessionsCount,
    resultsImported: newResultsCount,
    resultsOverwritten: overwrittenCount,
    matchedPlayers: matchedPlayerIds.size,
    matchedActivities: matchedActivityIds.size,
    errors,
    validationReport,
    previewRows,
    updatedPlayers: sanitizedPayload.players,
    updatedSessions: sanitizedPayload.sessions,
    updatedActivities: sanitizedPayload.activities,
  };
}

/**
 * Normalizes a CSV Unit column value or infers the right ActivityUnit from activity name / score cell.
 */
export function normalizeImportUnit(
  rawUnit: string | undefined,
  activityName: string = '',
  rawResultCell: string = ''
): ActivityUnit | undefined {
  const cleanUnit = (rawUnit || '').trim().toLowerCase();
  if (cleanUnit) {
    if (['s', 'sec', 'secs', 'second', 'seconds'].includes(cleanUnit)) return 'seconds';
    if (['min', 'mins', 'minute', 'minutes'].includes(cleanUnit)) return 'minutes';
    if (['m', 'meter', 'meters', 'metre', 'metres'].includes(cleanUnit)) return 'm';
    if (['cm', 'centimeter', 'centimeters', 'centimetre', 'centimetres'].includes(cleanUnit)) return 'cm';
    if (['rep', 'reps', 'touches', 'juggles'].includes(cleanUnit)) return 'reps';
    if (['count'].includes(cleanUnit)) return 'count';
    if (['pt', 'pts', 'point', 'points'].includes(cleanUnit)) return 'points';
    if (['%', 'pct', 'percent', 'percentage'].includes(cleanUnit)) return '%';
    if (['rating', 'rating_10', 'rating10', '1-10', '/10'].includes(cleanUnit)) return 'rating_10';
    if (['stars', 'stars_5', 'stars5', '/5'].includes(cleanUnit)) return 'stars_5';
    if (
      [
        'level-shuttle',
        'level_shuttle',
        'level shuttle',
        'levelshuttle',
        'level',
        'shuttle',
        'beep',
        'beeptest',
        'beep_test',
        'yoyo',
        'yo-yo',
      ].includes(cleanUnit)
    ) {
      return 'level-shuttle';
    }
  }

  const cleanAct = activityName.trim().toLowerCase();
  if (
    cleanAct.includes('beep') ||
    cleanAct.includes('shuttle') ||
    cleanAct.includes('yoyo') ||
    cleanAct.includes('yo-yo') ||
    cleanAct.includes('pacer') ||
    cleanAct.includes('multi-stage') ||
    /^(?:(?:level|lvl|stage)\s*|l(?=\d))?\d+\s*-\s*\d+$/i.test(rawResultCell.trim())
  ) {
    return 'level-shuttle';
  }

  if (
    cleanAct.includes('juggle') ||
    cleanAct.includes('reps') ||
    cleanAct.includes('count')
  ) {
    return 'reps';
  }

  return undefined;
}

/**
 * Unwraps double-multiplied Beep Test level-shuttle integers (e.g. 90300 -> 903 for 9-3,
 * 71000 -> 710 for 7-10) caused when encoded values were multiplied by 100 a second time.
 */
export function normalizeBeepEncodedNumber(rawVal: number): number {
  if (!isFinite(rawVal) || rawVal < 0) return 0;
  let val = Math.round(rawVal);
  while (val >= 10000 && val % 100 === 0) {
    val = Math.round(val / 100);
  }
  return val;
}



/**
 * Parses user input into a standardized numerical value.
 * For Beep Test 'level-shuttle':
 * Accepts '9-3', '9.3', '7.10', '9 - 3', '903' (already encoded), or '9' (level only)
 * and converts to level * 100 + shuttle (e.g. 903).
 * Also auto-heals double-encoded values (e.g. '90300' or '903-0' -> 903).
 * This ensures levels rank higher first, then shuttles (10-1 [1001] > 9-8 [908] > 9-3 [903]).
 */
export function parseScoreInput(raw: string | number, unit: ActivityUnit): number {
  if (typeof raw === 'number') {
    if (!isFinite(raw) || raw < 0) return 0;
    if (unit === 'level-shuttle') {
      if (raw >= 10000) return normalizeBeepEncodedNumber(raw);
      if (raw >= 100) return Math.round(raw);
      const lvl = Math.floor(raw);
      const sht = Math.round((raw - lvl) * 10);
      return lvl * 100 + sht;
    }
    return raw;
  }

  const str = String(raw)
    .trim()
    .replace(/^(?:level|lvl|stage)\s*/i, '')
    .replace(/^l(?=\d)/i, '')
    .trim();

  if (unit === 'level-shuttle') {
    if (str.includes('-')) {
      const parts = str.split('-').map((p) => parseInt(p.trim(), 10));
      const lvl = isNaN(parts[0]) ? 0 : parts[0];
      const sht = isNaN(parts[1]) ? 0 : parts[1];
      if (lvl >= 100 && sht === 0) {
        return normalizeBeepEncodedNumber(lvl);
      }
      return lvl * 100 + sht;
    }
    if (str.includes('.')) {
      const parts = str.split('.').map((p) => parseInt(p.trim(), 10));
      const lvl = isNaN(parts[0]) ? 0 : parts[0];
      const sht = isNaN(parts[1]) ? 0 : parts[1];
      if (lvl >= 100 && sht === 0) {
        return normalizeBeepEncodedNumber(lvl);
      }
      return lvl * 100 + sht;
    }
    const val = parseInt(str, 10);
    if (isNaN(val)) return 0;
    if (val >= 10000) return normalizeBeepEncodedNumber(val);
    if (val >= 100) return val;
    return val * 100;
  }

  if (unit === 'minutes') {
    const minSecMatch = str.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/);
    if (minSecMatch) {
      const mins = parseInt(minSecMatch[1], 10);
      const secs = parseFloat(minSecMatch[2]);
      if (!isNaN(mins) && !isNaN(secs) && secs < 60) {
        return Number((mins + secs / 60).toFixed(2));
      }
    }
  }

  const parsed = parseFloat(str.replace(/,/g, ''));
  return isNaN(parsed) ? 0 : parsed;
}

function roundMaxTwoDecimals(val: number): number {
  if (!Number.isFinite(val)) return 0;
  const rounded = Math.sign(val) * (Math.round(Math.abs(val) * 100) / 100);
  return Object.is(rounded, -0) || rounded === 0 ? 0 : rounded;
}

/**
 * Formats a numerical score based on activity unit, capping numeric decimals to max 2 digits.
 * For 'level-shuttle', turns 903 into '9-3'.
 */
export function formatScoreOutput(val: number, unit: ActivityUnit): string {
  if (unit === 'level-shuttle') {
    const normalized = val >= 10000 ? normalizeBeepEncodedNumber(val) : val;
    const level = Math.floor(normalized / 100);
    const shuttle = Math.round(normalized % 100);
    return `${level}-${shuttle}`;
  }
  if (unit === 'seconds') {
    return `${roundMaxTwoDecimals(val).toFixed(2)}s`;
  }
  if (unit === 'minutes') {
    return `${roundMaxTwoDecimals(val)}m`;
  }
  if (unit === 'cm') {
    return `${roundMaxTwoDecimals(val)}cm`;
  }
  if (unit === 'm') {
    return `${roundMaxTwoDecimals(val)}m`;
  }
  if (unit === '%') {
    return `${roundMaxTwoDecimals(val)}%`;
  }
  return `${roundMaxTwoDecimals(val)}`;
}

/**
 * Finds the latest measured session for an activity and team (excluding sessions without results).
 */
export function getLatestMeasuredSession(
  sessions: Session[],
  activityOrId: string | Pick<Activity, 'id' | 'name'>,
  team?: string,
  allActivities?: Array<Pick<Activity, 'id' | 'name'>>
): Session | null {
  const targetActivity =
    typeof activityOrId === 'string'
      ? allActivities?.find((a) => a.id === activityOrId)
      : activityOrId;

  const matching = sessions.filter((s) => {
    if (team && team !== 'All Teams' && s.team !== team) return false;
    return (s.results || []).some((r) => {
      if (r.isInvalid) return false;
      if (targetActivity) {
        return doesResultMatchActivity(r.activityId, targetActivity, allActivities);
      }
      return r.activityId === activityOrId;
    });
  });

  if (matching.length === 0) return null;

  // Sort latest by date then time desc
  const sorted = [...matching].sort((a, b) => {
    const dateCmp = b.date.localeCompare(a.date);
    if (dateCmp !== 0) return dateCmp;
    return (b.time || '').localeCompare(a.time || '');
  });

  return sorted[0] || null;
}

/**
 * Calculates the average score from each measured player's best attempt in a session.
 * Excludes absences and blank results. A recorded zero (0) counts as a result.
 */
export function calculateSessionAverage(
  session: Session,
  activity: Activity
): { average: number; formatted: string; measuredPlayerCount: number } | null {
  if (!session.results || session.results.length === 0) return null;

  const resultsForActivity = session.results.filter(
    (r) => doesResultMatchActivity(r.activityId, activity) && !r.isInvalid
  );
  if (resultsForActivity.length === 0) return null;

  // Group by player
  const playerAttemptsMap = new Map<string, number[]>();
  for (const r of resultsForActivity) {
    // Exclude if marked Absent
    const status = session.attendance?.[r.playerId];
    if (status === 'Absent') continue;

    // Check validity: 0 is valid!
    if (typeof r.result !== 'number' || isNaN(r.result)) continue;

    const list = playerAttemptsMap.get(r.playerId) || [];
    list.push(r.result);
    playerAttemptsMap.set(r.playerId, list);
  }

  if (playerAttemptsMap.size === 0) return null;

  // For each measured player, find best attempt based on winningRule
  const bestAttempts: number[] = [];
  for (const attempts of playerAttemptsMap.values()) {
    if (attempts.length === 0) continue;
    if (activity.winningRule === 'lower_is_better') {
      bestAttempts.push(Math.min(...attempts));
    } else {
      bestAttempts.push(Math.max(...attempts));
    }
  }

  if (bestAttempts.length === 0) return null;

  const avg =
    activity.unit === 'level-shuttle'
      ? (() => {
          const scaleAvg =
            bestAttempts.reduce(
              (acc, val) => acc + toNumericChartScale(val, 'level-shuttle'),
              0
            ) / bestAttempts.length;
          let avgLevel = Math.floor(Math.max(0, scaleAvg));
          let avgShuttle = Math.round((Math.max(0, scaleAvg) - avgLevel) * 15);
          if (avgShuttle >= 15) {
            avgLevel += 1;
            avgShuttle = 0;
          }
          return avgLevel * 100 + avgShuttle;
        })()
      : bestAttempts.reduce((acc, val) => acc + val, 0) / bestAttempts.length;

  const formatted = formatScoreOutput(avg, activity.unit);

  return {
    average: avg,
    formatted,
    measuredPlayerCount: bestAttempts.length,
  };
}

export type ProgressDirection = 'improved' | 'declined' | 'same' | 'none';

export interface LeaderboardComparisonEntry {
  rank: number;
  player: Player;
  primaryValue: number;
  formattedPrimary: string;
  compareValue: number | null;
  formattedCompare: string | null;
  progressDelta: number | null;
  formattedProgressDelta: string | null;
  progressDirection: ProgressDirection;
  benchmarkTarget: number | null;
  benchmarkHit: boolean | null;
  formattedBenchmarkDelta: string | null;
}

export interface SessionComparisonSummary {
  entries: LeaderboardComparisonEntry[];
  primarySessionId: string | null;
  compareSessionId: string | null;
  primaryAverage: { average: number; formatted: string; measuredPlayerCount: number } | null;
  compareAverage: { average: number; formatted: string; measuredPlayerCount: number } | null;
  averageDeltaFormatted: string | null;
  averageDirection: ProgressDirection;
  leader: LeaderboardComparisonEntry | null;
  benchmarkTarget: number | null;
}

/**
 * Returns sessions that contain at least one valid, non-absent result for the given activity
 * (and optional team filter), sorted newest-first by date then time.
 */
export function getMeasuredSessionsForActivity(
  sessions: Session[],
  activityOrId: string | Pick<Activity, 'id' | 'name'>,
  team?: string,
  allActivities?: Array<Pick<Activity, 'id' | 'name'>>
): Session[] {
  if (!activityOrId) return [];
  const targetActivity =
    typeof activityOrId === 'string'
      ? allActivities?.find((a) => a.id === activityOrId)
      : activityOrId;

  const matching = sessions.filter((s) => {
    if (team && team !== 'All Teams' && s.team !== team) return false;
    return (s.results || []).some((r) => {
      if (r.isInvalid) return false;
      const matches = targetActivity
        ? doesResultMatchActivity(r.activityId, targetActivity, allActivities)
        : r.activityId === activityOrId;
      if (!matches) return false;
      if (s.attendance?.[r.playerId] === 'Absent') return false;
      return typeof r.result === 'number' && !isNaN(r.result);
    });
  });

  return [...matching].sort((a, b) => {
    const dateCmp = b.date.localeCompare(a.date);
    if (dateCmp !== 0) return dateCmp;
    return (b.time || '').localeCompare(a.time || '');
  });
}

/**
 * Formats the signed progress delta between primaryVal and compareVal and classifies direction.
 */
export function evaluateProgressDelta(
  primaryVal: number,
  compareVal: number | null | undefined,
  unit: ActivityUnit,
  winningRule: WinningRule
): {
  delta: number | null;
  formatted: string | null;
  direction: ProgressDirection;
} {
  if (compareVal === null || compareVal === undefined || isNaN(compareVal) || isNaN(primaryVal)) {
    return { delta: null, formatted: null, direction: 'none' };
  }

  const rawDelta = Number((primaryVal - compareVal).toFixed(4));
  if (Math.abs(rawDelta) < 1e-6) {
    return { delta: 0, formatted: '0', direction: 'same' };
  }

  const isImproved =
    winningRule === 'lower_is_better' ? primaryVal < compareVal : primaryVal > compareVal;
  const direction: ProgressDirection = isImproved ? 'improved' : 'declined';

  if (unit === 'level-shuttle') {
    const pLvl = Math.floor(primaryVal / 100);
    const pSht = Math.round(primaryVal % 100);
    const cLvl = Math.floor(compareVal / 100);
    const cSht = Math.round(compareVal % 100);
    const lvlDiff = pLvl - cLvl;
    const shtDiff = pSht - cSht;

    if (lvlDiff !== 0) {
      const sign = lvlDiff > 0 ? '+' : '';
      return { delta: rawDelta, formatted: `${sign}${lvlDiff} lvl`, direction };
    }
    const sign = shtDiff > 0 ? '+' : '';
    return { delta: rawDelta, formatted: `${sign}${shtDiff} sht`, direction };
  }

  const sign = rawDelta > 0 ? '+' : '';
  if (unit === 'seconds') {
    return { delta: rawDelta, formatted: `${sign}${rawDelta.toFixed(2)}s`, direction };
  }
  if (unit === 'minutes' || unit === 'cm' || unit === 'm' || unit === '%') {
    const unitSuffix = unit === 'minutes' ? 'm' : unit;
    return { delta: rawDelta, formatted: `${sign}${rawDelta.toFixed(1)}${unitSuffix}`, direction };
  }
  if (unit === 'rating_10' || unit === 'stars_5') {
    return { delta: rawDelta, formatted: `${sign}${roundMaxTwoDecimals(rawDelta)}`, direction };
  }
  return { delta: rawDelta, formatted: `${sign}${roundMaxTwoDecimals(rawDelta)}`, direction };
}

function extractBestAttemptsByPlayer(
  session: Session | null | undefined,
  activity: Activity
): Map<string, number> {
  const bestMap = new Map<string, number>();
  if (!session || !session.results || session.results.length === 0) return bestMap;

  const grouped = new Map<string, number[]>();
  for (const r of session.results) {
    if (!doesResultMatchActivity(r.activityId, activity) || r.isInvalid) continue;
    if (session.attendance?.[r.playerId] === 'Absent') continue;
    if (typeof r.result !== 'number' || isNaN(r.result)) continue;

    const list = grouped.get(r.playerId) || [];
    list.push(r.result);
    grouped.set(r.playerId, list);
  }

  for (const [playerId, attempts] of grouped.entries()) {
    if (attempts.length === 0) continue;
    const best =
      activity.winningRule === 'lower_is_better'
        ? Math.min(...attempts)
        : Math.max(...attempts);
    bestMap.set(playerId, best);
  }

  return bestMap;
}

/**
 * Builds ranked player leaderboard entries for a primary session, optionally comparing
 * each player's performance side-by-side against a baseline comparison session.
 */
export function buildSessionComparisonLeaderboard(
  primarySession: Session | null,
  compareSession: Session | null,
  activity: Activity | null | undefined,
  players: Player[],
  positionFilter: string = 'All Positions'
): SessionComparisonSummary {
  if (!primarySession || !activity) {
    return {
      entries: [],
      primarySessionId: primarySession?.id ?? null,
      compareSessionId: compareSession?.id ?? null,
      primaryAverage: null,
      compareAverage: null,
      averageDeltaFormatted: null,
      averageDirection: 'none',
      leader: null,
      benchmarkTarget: null,
    };
  }

  const effectiveCompare =
    compareSession && compareSession.id !== primarySession.id ? compareSession : null;

  const playerMap = new Map<string, Player>();
  for (const p of players) {
    playerMap.set(p.id, p);
  }

  const primaryBestMap = extractBestAttemptsByPlayer(primarySession, activity);
  const compareBestMap = extractBestAttemptsByPlayer(effectiveCompare, activity);

  const rawRows: Omit<LeaderboardComparisonEntry, 'rank'>[] = [];
  const filteredPrimaryScores: number[] = [];
  const filteredCompareScores: number[] = [];

  for (const [playerId, primaryValue] of primaryBestMap.entries()) {
    const player = playerMap.get(playerId);
    if (!player) continue;
    if (positionFilter !== 'All Positions' && player.position !== positionFilter) continue;

    filteredPrimaryScores.push(primaryValue);

    const compareValRaw = compareBestMap.get(playerId);
    const compareValue = compareValRaw !== undefined ? compareValRaw : null;
    if (compareValue !== null) {
      filteredCompareScores.push(compareValue);
    }

    const progress = evaluateProgressDelta(
      primaryValue,
      compareValue,
      activity.unit,
      activity.winningRule
    );

    const benchmarkTargetVal = resolveBenchmark(activity, player.team, player.position);
    const benchmarkEval = calculateBenchmarkDelta(
      primaryValue,
      benchmarkTargetVal,
      activity.winningRule
    );

    rawRows.push({
      player,
      primaryValue,
      formattedPrimary: formatScoreOutput(primaryValue, activity.unit),
      compareValue,
      formattedCompare:
        compareValue !== null ? formatScoreOutput(compareValue, activity.unit) : null,
      progressDelta: progress.delta,
      formattedProgressDelta: progress.formatted,
      progressDirection: progress.direction,
      benchmarkTarget: benchmarkTargetVal ?? null,
      benchmarkHit: benchmarkEval ? benchmarkEval.isHit : null,
      formattedBenchmarkDelta: benchmarkEval ? benchmarkEval.formattedDelta : null,
    });
  }

  rawRows.sort((a, b) => {
    const cmp =
      activity.winningRule === 'lower_is_better'
        ? a.primaryValue - b.primaryValue
        : b.primaryValue - a.primaryValue;
    if (Math.abs(cmp) > 1e-6) return cmp;
    const shirtCmp = (a.player.shirtNumber || 0) - (b.player.shirtNumber || 0);
    if (shirtCmp !== 0) return shirtCmp;
    return a.player.name.localeCompare(b.player.name);
  });

  const entries: LeaderboardComparisonEntry[] = rawRows.map((row, idx) => {
    const rank =
      idx > 0 && Math.abs(rawRows[idx - 1].primaryValue - row.primaryValue) < 1e-6
        ? // Placeholder replaced below using previous entry
          -1
        : idx + 1;
    return {
      rank,
      ...row,
    };
  });

  for (let i = 0; i < entries.length; i++) {
    if (entries[i].rank === -1 && i > 0) {
      entries[i].rank = entries[i - 1].rank;
    }
  }

  const computeAverageSummary = (scores: number[]) => {
    if (scores.length === 0) return null;
    const avg =
      activity.unit === 'level-shuttle'
        ? (() => {
            const scaleAvg =
              scores.reduce((acc, v) => acc + toNumericChartScale(v, 'level-shuttle'), 0) /
              scores.length;
            let lvl = Math.floor(Math.max(0, scaleAvg));
            let sht = Math.round((Math.max(0, scaleAvg) - lvl) * 15);
            if (sht >= 15) {
              lvl += 1;
              sht = 0;
            }
            return lvl * 100 + sht;
          })()
        : scores.reduce((acc, v) => acc + v, 0) / scores.length;
    return {
      average: avg,
      formatted: formatScoreOutput(avg, activity.unit),
      measuredPlayerCount: scores.length,
    };
  };

  const primaryAverage = computeAverageSummary(filteredPrimaryScores);
  const compareAverage = effectiveCompare ? computeAverageSummary(filteredCompareScores) : null;

  const avgProgress =
    primaryAverage && compareAverage
      ? evaluateProgressDelta(
          primaryAverage.average,
          compareAverage.average,
          activity.unit,
          activity.winningRule
        )
      : { delta: null, formatted: null, direction: 'none' as ProgressDirection };

  const summaryBenchmark = resolveBenchmark(
    activity,
    primarySession.team,
    positionFilter === 'All Positions' ? 'All Positions' : positionFilter
  );

  return {
    entries,
    primarySessionId: primarySession.id,
    compareSessionId: effectiveCompare?.id ?? null,
    primaryAverage,
    compareAverage,
    averageDeltaFormatted: avgProgress.formatted,
    averageDirection: avgProgress.direction,
    leader: entries[0] ?? null,
    benchmarkTarget: summaryBenchmark ?? null,
  };
}

export const TOP_PERFORMER_COLORS = [
  '#1d4ed8', // #1 Royal Blue
  '#dc2626', // #2 Crimson Red
  '#047857', // #3 Emerald Green
  '#9333ea', // #4 Violet Purple
  '#c2410c', // #5 Burnt Orange
] as const;

export function formatScoreWithUnitLabel(val: number, unit: ActivityUnit): string {
  if (unit === 'level-shuttle') {
    const level = Math.floor(val / 100);
    const shuttle = Math.round(val % 100);
    return `${level}-${shuttle} level-shuttle`;
  }
  if (unit === 'seconds') {
    return `${val.toFixed(2)} seconds`;
  }
  if (unit === 'minutes') {
    return `${Number(val.toFixed(1)).toFixed(1)} minutes`;
  }
  if (unit === 'cm') {
    return `${val.toFixed(1)} cm`;
  }
  if (unit === 'm') {
    return `${val.toFixed(1)} m`;
  }
  if (unit === '%') {
    return `${val.toFixed(1)} %`;
  }
  if (unit === 'reps') {
    return `${Math.round(val)} reps`;
  }
  if (unit === 'rating_10') {
    return `${val.toFixed(1)} / 10`;
  }
  if (unit === 'stars_5') {
    return `${val.toFixed(1)} stars`;
  }
  return `${val}`;
}

export function getWinningRuleLabel(winningRule: WinningRule, unit: ActivityUnit): string {
  const ruleText = winningRule === 'lower_is_better' ? 'Lower is better' : 'Higher is better';
  return `${unit} · ${ruleText}`;
}

export function formatShortDateLabel(isoDate: string): string {
  if (!isoDate) return '';
  const parts = isoDate.split('-');
  if (parts.length >= 3) {
    return `${parts[1]}/${parts[2].slice(0, 2)}`;
  }
  return isoDate;
}

export function toNumericChartScale(val: number, unit: ActivityUnit): number {
  if (unit === 'level-shuttle') {
    const lvl = Math.floor(val / 100);
    const sht = Math.round(val % 100);
    return lvl + sht / 15;
  }
  return val;
}

export function formatYAxisTick(chartVal: number, unit: ActivityUnit): string {
  if (unit === 'level-shuttle') {
    const safe = Math.max(0, chartVal);
    let lvl = Math.floor(safe);
    let sht = Math.round((safe - lvl) * 15);
    if (sht >= 15) {
      lvl += 1;
      sht = 0;
    }
    return `${lvl}-${sht}`;
  }
  if (unit === 'seconds') {
    return chartVal.toFixed(2);
  }
  if (unit === 'reps' || unit === 'count' || unit === 'points') {
    return `${Math.round(chartVal)}`;
  }
  return chartVal.toFixed(1);
}

export interface ActivityTopPerformerPoint {
  sessionIndex: number;
  sessionId: string;
  date: string;
  shortDate: string;
  value: number;
  chartValue: number;
  formattedValue: string;
}

export interface ActivityTopPerformerEntry {
  rank: number;
  player: Player;
  bestValue: number;
  formattedWithUnit: string;
  formattedCompact: string;
  colorHex: string;
  points: ActivityTopPerformerPoint[];
}

export interface ActivityTop5PreviewData {
  sessions: Array<{ id: string; date: string; shortDate: string; title: string }>;
  performers: ActivityTopPerformerEntry[];
  yMin: number;
  yMid: number;
  yMax: number;
  yTicks: [string, string, string]; // [top, mid, bottom]
}

/**
 * Builds the top 5 performers series and 3-tier Y-axis grid for an Activity Card preview chart.
 */
export function buildActivityTop5Preview(
  sessions: Session[],
  activity: Activity,
  players: Player[],
  team?: string,
  limit: number = 5
): ActivityTop5PreviewData {
  const measuredChrono = [...getMeasuredSessionsForActivity(sessions, activity, team)].reverse();

  if (measuredChrono.length === 0) {
    return {
      sessions: [],
      performers: [],
      yMin: 0,
      yMid: 5,
      yMax: 10,
      yTicks: ['10.00', '5.00', '0.00'],
    };
  }

  const playerMap = new Map<string, Player>();
  for (const p of players) {
    playerMap.set(p.id, p);
  }

  const sessionBestMaps = measuredChrono.map((s) => extractBestAttemptsByPlayer(s, activity));
  const bestPerPlayer = new Map<string, number>();

  for (const bestMap of sessionBestMaps) {
    for (const [playerId, val] of bestMap.entries()) {
      const prev = bestPerPlayer.get(playerId);
      if (prev === undefined) {
        bestPerPlayer.set(playerId, val);
      } else {
        bestPerPlayer.set(
          playerId,
          activity.winningRule === 'lower_is_better' ? Math.min(prev, val) : Math.max(prev, val)
        );
      }
    }
  }

  const rankedCandidates: Array<{ player: Player; bestValue: number }> = [];
  for (const [playerId, bestValue] of bestPerPlayer.entries()) {
    const player = playerMap.get(playerId);
    if (!player) continue;
    rankedCandidates.push({ player, bestValue });
  }

  rankedCandidates.sort((a, b) => {
    const cmp =
      activity.winningRule === 'lower_is_better'
        ? a.bestValue - b.bestValue
        : b.bestValue - a.bestValue;
    if (Math.abs(cmp) > 1e-6) return cmp;
    const shirtCmp = (a.player.shirtNumber || 0) - (b.player.shirtNumber || 0);
    if (shirtCmp !== 0) return shirtCmp;
    return a.player.name.localeCompare(b.player.name);
  });

  const topList = rankedCandidates.slice(0, Math.max(1, limit));
  const allChartValues: number[] = [];

  const performers: ActivityTopPerformerEntry[] = topList.map((item, idx) => {
    const points: ActivityTopPerformerPoint[] = [];
    measuredChrono.forEach((sess, sIdx) => {
      const val = sessionBestMaps[sIdx].get(item.player.id);
      if (val !== undefined) {
        const chartValue = toNumericChartScale(val, activity.unit);
        allChartValues.push(chartValue);
        points.push({
          sessionIndex: sIdx,
          sessionId: sess.id,
          date: sess.date,
          shortDate: formatShortDateLabel(sess.date),
          value: val,
          chartValue,
          formattedValue: formatScoreWithUnitLabel(val, activity.unit),
        });
      }
    });

    return {
      rank: idx + 1,
      player: item.player,
      bestValue: item.bestValue,
      formattedWithUnit: formatScoreWithUnitLabel(item.bestValue, activity.unit),
      formattedCompact: formatScoreOutput(item.bestValue, activity.unit),
      colorHex: TOP_PERFORMER_COLORS[idx % TOP_PERFORMER_COLORS.length],
      points,
    };
  });

  const rawMin = allChartValues.length > 0 ? Math.min(...allChartValues) : 0;
  const rawMax = allChartValues.length > 0 ? Math.max(...allChartValues) : 10;
  const span = rawMax - rawMin;
  const pad = span > 0 ? Math.max(span * 0.45, 0.05) : Math.max(Math.abs(rawMin) * 0.08, 0.25);

  const yMin = rawMin >= 0 ? Math.max(0, rawMin - pad) : rawMin - pad;
  const yMax = rawMax + pad;
  const yMid = (yMin + yMax) / 2;

  return {
    sessions: measuredChrono.map((s) => ({
      id: s.id,
      date: s.date,
      shortDate: formatShortDateLabel(s.date),
      title: s.title,
    })),
    performers,
    yMin,
    yMid,
    yMax,
    yTicks: [
      formatYAxisTick(yMax, activity.unit),
      formatYAxisTick(yMid, activity.unit),
      formatYAxisTick(yMin, activity.unit),
    ],
  };
}

export interface TeamProgressionPoint {
  sessionId: string;
  date: string;
  shortDate: string;
  title: string;
  average: number;
  chartValue: number;
  formatted: string;
  measuredPlayerCount: number;
}

export interface TeamProgressionSeries {
  points: TeamProgressionPoint[];
  yMin: number;
  yMid: number;
  yMax: number;
  yTicks: [string, string, string];
}

export function buildTeamProgressionSeries(
  sessions: Session[],
  activity: Activity,
  team?: string
): TeamProgressionSeries {
  const chrono = [...getMeasuredSessionsForActivity(sessions, activity, team)].reverse();
  const points: TeamProgressionPoint[] = [];

  for (const s of chrono) {
    const avg = calculateSessionAverage(s, activity);
    if (!avg) continue;
    points.push({
      sessionId: s.id,
      date: s.date,
      shortDate: formatShortDateLabel(s.date),
      title: s.title,
      average: avg.average,
      chartValue: toNumericChartScale(avg.average, activity.unit),
      formatted: avg.formatted,
      measuredPlayerCount: avg.measuredPlayerCount,
    });
  }

  if (points.length === 0) {
    return {
      points: [],
      yMin: 0,
      yMid: 5,
      yMax: 10,
      yTicks: ['10.00', '5.00', '0.00'],
    };
  }

  const vals = points.map((p) => p.chartValue);
  const rawMin = Math.min(...vals);
  const rawMax = Math.max(...vals);
  const span = rawMax - rawMin;
  const pad = span > 0 ? Math.max(span * 0.35, 0.05) : Math.max(Math.abs(rawMin) * 0.1, 0.5);

  const yMin = rawMin >= 0 ? Math.max(0, rawMin - pad) : rawMin - pad;
  const yMax = rawMax + pad;
  const yMid = (yMin + yMax) / 2;

  return {
    points,
    yMin,
    yMid,
    yMax,
    yTicks: [
      formatYAxisTick(yMax, activity.unit),
      formatYAxisTick(yMid, activity.unit),
      formatYAxisTick(yMin, activity.unit),
    ],
  };
}

export interface FloatingTimerDockState {
  isDocked: boolean;
  topPx: number;
}

/**
 * Determines whether the Live Timer card has scrolled past the sticky header
 * and calculates the exact floating dock top offset (accounting for simulator frames).
 */
export function computeFloatingTimerDockState(params: {
  cardBottom: number;
  headerBottom: number;
  frameTop?: number;
  thresholdPx?: number;
  gapPx?: number;
}): FloatingTimerDockState {
  const {
    cardBottom,
    headerBottom,
    frameTop = 0,
    thresholdPx = 28,
    gapPx = 8,
  } = params;

  const isDocked = cardBottom <= headerBottom + thresholdPx;
  const topPx = Math.max(8, Math.round(headerBottom - frameTop + gapPx));

  return { isDocked, topPx };
}

/**
 * Pure helper to update a single recorded result score inside a session,
 * recomputing benchmark targetHit and bumping session timestamps & baseVersion for sync.
 */
export function updateSessionResultValue(
  sessions: Session[],
  params: {
    sessionId: string;
    resultId: string;
    rawValue: string | number;
    activity: Activity;
    players: Player[];
    notes?: string;
    nowIso?: string;
  }
): Session[] {
  const {
    sessionId,
    resultId,
    rawValue,
    activity,
    players,
    notes,
    nowIso = new Date().toISOString(),
  } = params;
  const parsedVal = parseScoreInput(rawValue, activity.unit);

  return sessions.map((session) => {
    if (session.id !== sessionId) return session;
    let changed = false;
    const nextResults = (session.results || []).map((res) => {
      if (res.id !== resultId) return res;
      changed = true;
      const player = players.find((p) => p.id === res.playerId);
      const targetVal = resolveBenchmark(
        activity,
        player?.team || session.team,
        player?.position || 'All Positions'
      );
      const deltaEval = calculateBenchmarkDelta(parsedVal, targetVal, activity.winningRule);
      return {
        ...res,
        result: parsedVal,
        unit: activity.unit,
        targetHit: deltaEval ? deltaEval.isHit : undefined,
        notes: notes !== undefined ? notes : res.notes,
        updatedAt: nowIso,
      };
    });
    if (!changed) return session;
    return {
      ...session,
      results: nextResults,
      baseVersion: (session.baseVersion || 1) + 1,
      updatedAt: nowIso,
    };
  });
}

/**
 * Pure helper to remove a single recorded result from a session.
 */
export function deleteSessionResultById(
  sessions: Session[],
  sessionId: string,
  resultId: string,
  nowIso: string = new Date().toISOString()
): Session[] {
  return sessions.map((session) => {
    if (session.id !== sessionId) return session;
    const before = session.results || [];
    const next = before.filter((r) => r.id !== resultId);
    if (next.length === before.length) return session;
    return {
      ...session,
      results: next,
      baseVersion: (session.baseVersion || 1) + 1,
      updatedAt: nowIso,
    };
  });
}

/**
 * Pure helper to clear recorded results for an activity across all sessions or a specific sessionId.
 */
export function deleteActivityResultsData(
  sessions: Session[],
  activity: Pick<Activity, 'id' | 'name'>,
  allActivities: Array<Pick<Activity, 'id' | 'name'>>,
  options: { sessionId?: string; team?: string; nowIso?: string } = {}
): { updatedSessions: Session[]; removedCount: number; affectedSessionCount: number } {
  const nowIso = options.nowIso || new Date().toISOString();
  let removedCount = 0;
  let affectedSessionCount = 0;

  const updatedSessions = sessions.map((session) => {
    if (options.sessionId && session.id !== options.sessionId) return session;
    if (!options.sessionId && options.team && options.team !== 'All Teams' && session.team !== options.team) {
      return session;
    }

    const before = session.results || [];
    const retained = before.filter(
      (res) => !doesResultMatchActivity(res.activityId, activity, allActivities)
    );
    const removedHere = before.length - retained.length;
    if (removedHere === 0) return session;

    removedCount += removedHere;
    affectedSessionCount += 1;
    return {
      ...session,
      results: retained,
      baseVersion: (session.baseVersion || 1) + 1,
      updatedAt: nowIso,
    };
  });

  return { updatedSessions, removedCount, affectedSessionCount };
}

export interface SessionDeletionImpact {
  sessionId: string;
  totalResultsCount: number;
  targetActivityResultsCount: number;
  otherActivityResultsCount: number;
}

/**
 * Computes how many results in a session belong to the inspected activity vs other activities,
 * so UI confirmation can warn before deleting a multi-activity session or cleanly remove accidental single-drill sessions.
 */
export function inspectSessionDeletionImpact(
  session: Session,
  activity: Pick<Activity, 'id' | 'name'> | null | undefined,
  allActivities: Array<Pick<Activity, 'id' | 'name'>>
): SessionDeletionImpact {
  const validResults = (session.results || []).filter((r) => !r.isInvalid);
  const targetActivityResultsCount = activity
    ? validResults.filter((r) => doesResultMatchActivity(r.activityId, activity, allActivities)).length
    : validResults.length;
  return {
    sessionId: session.id,
    totalResultsCount: validResults.length,
    targetActivityResultsCount,
    otherActivityResultsCount: Math.max(0, validResults.length - targetActivityResultsCount),
  };
}

/**
 * Pure helper to remove an entire accidental/unnecessary session by ID.
 */
export function deleteEntireSessionById(
  sessions: Session[],
  sessionId: string
): Session[] {
  return sessions.filter((s) => s.id !== sessionId);
}

/**
 * Formats a session date for narrow Weekly Results Matrix column headers (e.g. "2026-11-04" -> "11-04",
 * "10/28/2026" -> "10/28", preventing ".slice(5)" bugs that showed "/2026").
 */
export function formatSessionColumnDate(dateStr: string): string {
  const trimmed = (dateStr || '').trim();
  if (!trimmed) return 'No Date';

  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    return `${isoMatch[2]}-${isoMatch[3]}`;
  }

  const slashMatch = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (slashMatch) {
    const mm = slashMatch[1].padStart(2, '0');
    const dd = slashMatch[2].padStart(2, '0');
    return `${mm}/${dd}`;
  }

  return trimmed.length > 10 ? trimmed.slice(0, 10) : trimmed;
}

/**
 * Auto-heals any existing Beep Test (`level-shuttle`) results that were accidentally double-encoded
 * (e.g. 90300 -> 903 so they render as "9-3" instead of "903-0", 71000 -> 710 for "7-10").
 */
export function repairCorruptedBeepTestSessions(
  sessions: Session[],
  activities: Activity[]
): { sessions: Session[]; changed: boolean } {
  let changed = false;
  const nowIso = new Date().toISOString();

  const updated = sessions.map((sess) => {
    if (!sess.results || sess.results.length === 0) return sess;
    let sessChanged = false;

    const repairedResults = sess.results.map((res) => {
      const matchedAct = resolveMatchingActivity(res.activityId, activities);
      const isBeep =
        res.unit === 'level-shuttle' ||
        matchedAct?.unit === 'level-shuttle' ||
        isBeepAliasToken(normalizeActivityToken(res.activityId || ''));

      if (!isBeep || typeof res.result !== 'number' || res.result < 10000) {
        return res;
      }

      const fixedVal = normalizeBeepEncodedNumber(res.result);
      if (fixedVal === res.result) return res;

      sessChanged = true;
      changed = true;
      return {
        ...res,
        result: fixedVal,
        unit: 'level-shuttle' as ActivityUnit,
        updatedAt: nowIso,
      };
    });

    if (!sessChanged) return sess;
    return {
      ...sess,
      results: repairedResults,
      baseVersion: (sess.baseVersion || 1) + 1,
      updatedAt: nowIso,
    };
  });

  return { sessions: changed ? updated : sessions, changed };
}







