import {
  Activity,
  ActivityResult,
  ActivityUnit,
  Player,
  Session,
  STANDARD_POSITIONS,
  StandardPosition,
} from '../types/coach';

export const VALID_ACTIVITY_UNITS: readonly ActivityUnit[] = [
  'seconds',
  'minutes',
  'cm',
  'm',
  'reps',
  'points',
  '%',
  'count',
  'rating_10',
  'stars_5',
  'level-shuttle',
] as const;

export const MAX_BEEP_LEVEL = 21;
export const MAX_BEEP_SHUTTLE = 20;

export interface CsvValidationIssue {
  rowNumber: number;
  field: 'Name' | 'Date' | 'Activity' | 'Unit' | 'Result' | 'Target_Benchmark' | 'Row';
  rawValue: string;
  reason: string;
}

export interface CsvValidationReport {
  totalDataRows: number;
  validRows: number;
  sanitizedRows: number;
  rejectedRows: number;
  rejectedDetails: CsvValidationIssue[];
}

export type NumericScoreValidationResult =
  | {
      valid: true;
      numericValue: number;
      formattedValue: string;
      wasSanitized: boolean;
      sanitizationNote?: string;
    }
  | {
      valid: false;
      reason: string;
    };

export type CsvDateValidationResult =
  | {
      valid: true;
      date: string;
      wasSanitized: boolean;
    }
  | {
      valid: false;
      reason: string;
    };

export type CsvNameValidationResult =
  | {
      valid: true;
      name: string;
      wasSanitized: boolean;
    }
  | {
      valid: false;
      reason: string;
    };

const POSITION_ALIASES: Record<string, StandardPosition> = {
  GK: 'GK',
  GOALKEEPER: 'GK',
  KEEPER: 'GK',
  CB: 'CB',
  CENTERBACK: 'CB',
  CENTREBACK: 'CB',
  DEF: 'CB',
  DEFENDER: 'CB',
  'FB/WB': 'FB/WB',
  FB: 'FB/WB',
  WB: 'FB/WB',
  FULLBACK: 'FB/WB',
  WINGBACK: 'FB/WB',
  LB: 'FB/WB',
  RB: 'FB/WB',
  CM: 'CM',
  MID: 'CM',
  MIDFIELDER: 'CM',
  CDM: 'CM',
  CAM: 'CM',
  W: 'W',
  WINGER: 'W',
  LW: 'W',
  RW: 'W',
  ST: 'ST',
  STRIKER: 'ST',
  FWD: 'ST',
  FORWARD: 'ST',
  CF: 'ST',
};

/**
 * Unwraps valid double-multiplied Beep Test integers (e.g. 90300 -> 903, 40500 -> 405)
 * only when divisible by 100 down to a plausible encoded score.
 */
export function unwrapBeepEncodedNumber(rawVal: number): number {
  if (!Number.isFinite(rawVal) || rawVal < 0) return -1;
  let val = Math.round(rawVal);
  while (val >= 10000 && val % 100 === 0) {
    val = Math.round(val / 100);
  }
  return val;
}

/**
 * Validates and sanitizes a Beep Test (`level-shuttle`) input into canonical `number-number`
 * format (e.g. "9-1", "10-5") and internal encoded integer (`level * 100 + shuttle`).
 */
export function validateAndSanitizeBeepTestScore(
  rawInput: string | number
): NumericScoreValidationResult {
  if (typeof rawInput === 'number') {
    if (!Number.isFinite(rawInput) || rawInput < 0) {
      return { valid: false, reason: `Invalid Beep Test score "${rawInput}". Expected number-number (e.g. 9-1).` };
    }

    let level = 0;
    let shuttle = 0;
    let wasSanitized = false;

    if (rawInput >= 10000) {
      const unwrapped = unwrapBeepEncodedNumber(rawInput);
      if (unwrapped < 100 || unwrapped >= 10000) {
        return {
          valid: false,
          reason: `Corrupted Beep Test value "${rawInput}". Use number-number format (e.g. 9-1).`,
        };
      }
      level = Math.floor(unwrapped / 100);
      shuttle = Math.round(unwrapped % 100);
      wasSanitized = true;
    } else if (rawInput >= 100) {
      if (!Number.isInteger(rawInput)) {
        return {
          valid: false,
          reason: `Invalid Beep Test value "${rawInput}". Use number-number format (e.g. 9-1).`,
        };
      }
      level = Math.floor(rawInput / 100);
      shuttle = Math.round(rawInput % 100);
      wasSanitized = true;
    } else {
      level = Math.floor(rawInput);
      shuttle = Math.round((rawInput - level) * 10);
      wasSanitized = true;
    }

    if (level < 1 || level > MAX_BEEP_LEVEL || shuttle < 0 || shuttle > MAX_BEEP_SHUTTLE) {
      return {
        valid: false,
        reason: `Beep Test "${level}-${shuttle}" is out of range (level 1-${MAX_BEEP_LEVEL}, shuttle 0-${MAX_BEEP_SHUTTLE}).`,
      };
    }

    const formattedValue = `${level}-${shuttle}`;
    if (!/^\d+-\d+$/.test(formattedValue)) {
      return { valid: false, reason: `Beep Test must match number-number format (e.g. 9-1).` };
    }

    return {
      valid: true,
      numericValue: level * 100 + shuttle,
      formattedValue,
      wasSanitized,
      sanitizationNote: wasSanitized ? `${rawInput} -> ${formattedValue}` : undefined,
    };
  }

  const rawText = String(rawInput ?? '').trim();
  if (!rawText) {
    return { valid: false, reason: 'Missing Beep Test score. Expected number-number (e.g. 9-1).' };
  }

  const stripped = rawText
    .replace(/^(?:level|lvl|stage)\s*/i, '')
    .replace(/^l(?=\d)/i, '')
    .trim();

  // Reject anything containing invalid characters, multiple separators, or negatives
  if (!/^\d+(?:\s*[-.]\s*\d+)?$/.test(stripped)) {
    return {
      valid: false,
      reason: `Invalid Beep Test format "${rawText}". Expected number-number (e.g. 9-1).`,
    };
  }

  let level = 0;
  let shuttle = 0;
  let wasSanitized = stripped !== rawText;

  if (stripped.includes('-')) {
    const parts = stripped.split('-').map((p) => p.trim());
    if (parts.length !== 2 || !/^\d+$/.test(parts[0]) || !/^\d+$/.test(parts[1])) {
      return {
        valid: false,
        reason: `Invalid Beep Test format "${rawText}". Expected number-number (e.g. 9-1).`,
      };
    }
    const rawLevel = parseInt(parts[0], 10);
    const rawShuttle = parseInt(parts[1], 10);

    // Handle legacy corrupted export artifacts like "903-0" or "1005-0" or "90300-0"
    if (rawLevel >= 100 && rawShuttle === 0) {
      const unwrapped = unwrapBeepEncodedNumber(rawLevel);
      if (unwrapped < 100 || unwrapped >= 10000) {
        return {
          valid: false,
          reason: `Corrupted Beep Test value "${rawText}". Expected number-number (e.g. 9-1).`,
        };
      }
      level = Math.floor(unwrapped / 100);
      shuttle = Math.round(unwrapped % 100);
      wasSanitized = true;
    } else {
      level = rawLevel;
      shuttle = rawShuttle;
      if (stripped !== `${level}-${shuttle}`) {
        wasSanitized = true;
      }
    }
  } else if (stripped.includes('.')) {
    const parts = stripped.split('.').map((p) => p.trim());
    if (parts.length !== 2 || !/^\d+$/.test(parts[0]) || !/^\d+$/.test(parts[1])) {
      return {
        valid: false,
        reason: `Invalid Beep Test format "${rawText}". Expected number-number (e.g. 9-1).`,
      };
    }
    const rawLevel = parseInt(parts[0], 10);
    const rawShuttle = parseInt(parts[1], 10);

    if (rawLevel >= 100 && rawShuttle === 0) {
      const unwrapped = unwrapBeepEncodedNumber(rawLevel);
      if (unwrapped < 100 || unwrapped >= 10000) {
        return {
          valid: false,
          reason: `Corrupted Beep Test value "${rawText}". Expected number-number (e.g. 9-1).`,
        };
      }
      level = Math.floor(unwrapped / 100);
      shuttle = Math.round(unwrapped % 100);
    } else {
      level = rawLevel;
      shuttle = rawShuttle;
    }
    wasSanitized = true;
  } else {
    const intVal = parseInt(stripped, 10);
    if (!Number.isFinite(intVal)) {
      return {
        valid: false,
        reason: `Invalid Beep Test format "${rawText}". Expected number-number (e.g. 9-1).`,
      };
    }
    if (intVal >= 10000) {
      const unwrapped = unwrapBeepEncodedNumber(intVal);
      if (unwrapped < 100 || unwrapped >= 10000) {
        return {
          valid: false,
          reason: `Corrupted Beep Test value "${rawText}". Expected number-number (e.g. 9-1).`,
        };
      }
      level = Math.floor(unwrapped / 100);
      shuttle = Math.round(unwrapped % 100);
    } else if (intVal >= 100) {
      level = Math.floor(intVal / 100);
      shuttle = Math.round(intVal % 100);
    } else {
      level = intVal;
      shuttle = 0;
    }
    wasSanitized = true;
  }

  if (level < 1 || level > MAX_BEEP_LEVEL || shuttle < 0 || shuttle > MAX_BEEP_SHUTTLE) {
    return {
      valid: false,
      reason: `Beep Test "${level}-${shuttle}" (from "${rawText}") is outside valid levels 1-${MAX_BEEP_LEVEL} and shuttles 0-${MAX_BEEP_SHUTTLE}.`,
    };
  }

  const formattedValue = `${level}-${shuttle}`;
  if (!/^\d+-\d+$/.test(formattedValue)) {
    return {
      valid: false,
      reason: `Beep Test value "${rawText}" failed number-number format check.`,
    };
  }

  return {
    valid: true,
    numericValue: level * 100 + shuttle,
    formattedValue,
    wasSanitized,
    sanitizationNote: wasSanitized ? `${rawText} -> ${formattedValue}` : undefined,
  };
}

/**
 * Schema validation & sanitization for any ActivityUnit score cell.
 */
export function validateAndSanitizeNumericScore(
  rawInput: string | number,
  unit: ActivityUnit
): NumericScoreValidationResult {
  if (unit === 'level-shuttle') {
    return validateAndSanitizeBeepTestScore(rawInput);
  }

  const rawText = typeof rawInput === 'number' ? String(rawInput) : String(rawInput ?? '').trim();
  if (!rawText) {
    return { valid: false, reason: `Missing numeric result for unit "${unit}".` };
  }

  if (unit === 'minutes') {
    const minSecMatch = rawText.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/);
    if (minSecMatch) {
      const mins = parseInt(minSecMatch[1], 10);
      const secs = parseFloat(minSecMatch[2]);
      if (!Number.isFinite(mins) || !Number.isFinite(secs) || secs >= 60 || secs < 0) {
        return { valid: false, reason: `Invalid mm:ss time "${rawText}" for minutes.` };
      }
      const val = Number((mins + secs / 60).toFixed(2));
      if (val <= 0 || val > 600) {
        return { valid: false, reason: `Minutes value "${rawText}" is outside valid range (0-600).` };
      }
      return {
        valid: true,
        numericValue: val,
        formattedValue: `${Number(val.toFixed(1))}m`,
        wasSanitized: true,
        sanitizationNote: `${rawText} -> ${val}m`,
      };
    }
  }

  const withoutCommas = rawText.replace(/^(-?\d{1,3}(?:,\d{3})+(?:\.\d+)?)$/, (m) =>
    m.replace(/,/g, '')
  );
  const stripped = withoutCommas
    .replace(/\s*(?:seconds?|secs?|minutes?|mins?|cm|meters?|metres?|m|reps?|points?|pts?|count|stars?|\/10|\/5|%|s)$/i, '')
    .trim();

  if (!/^-?\d+(?:\.\d+)?$/.test(stripped)) {
    return { valid: false, reason: `Non-numeric value "${rawText}" for unit "${unit}".` };
  }

  const num = parseFloat(stripped);
  if (!Number.isFinite(num)) {
    return { valid: false, reason: `Non-finite value "${rawText}" for unit "${unit}".` };
  }

  const wasUnitStripped = stripped !== rawText;

  if (unit === 'seconds') {
    if (num <= 0 || num > 3600) {
      return { valid: false, reason: `Seconds value "${rawText}" must be > 0 and <= 3600.` };
    }
    const clean = Number(num.toFixed(2));
    return {
      valid: true,
      numericValue: clean,
      formattedValue: `${clean.toFixed(2)}s`,
      wasSanitized: wasUnitStripped || clean !== num,
      sanitizationNote: wasUnitStripped ? `${rawText} -> ${clean.toFixed(2)}s` : undefined,
    };
  }

  if (unit === 'minutes') {
    if (num <= 0 || num > 600) {
      return { valid: false, reason: `Minutes value "${rawText}" must be > 0 and <= 600.` };
    }
    const clean = Number(num.toFixed(2));
    return {
      valid: true,
      numericValue: clean,
      formattedValue: `${Number(clean.toFixed(1))}m`,
      wasSanitized: wasUnitStripped || clean !== num,
    };
  }

  if (unit === 'cm') {
    if (num < 0 || num > 500) {
      return { valid: false, reason: `Centimeters value "${rawText}" must be between 0 and 500.` };
    }
    const clean = Number(num.toFixed(2));
    return {
      valid: true,
      numericValue: clean,
      formattedValue: `${Number(clean.toFixed(1))}cm`,
      wasSanitized: wasUnitStripped || clean !== num,
    };
  }

  if (unit === 'm') {
    if (num < 0 || num > 50000) {
      return { valid: false, reason: `Meters value "${rawText}" must be between 0 and 50000.` };
    }
    const clean = Number(num.toFixed(2));
    return {
      valid: true,
      numericValue: clean,
      formattedValue: `${Number(clean.toFixed(1))}m`,
      wasSanitized: wasUnitStripped || clean !== num,
    };
  }

  if (unit === 'reps' || unit === 'count') {
    if (num < 0 || num > 100000 || !Number.isInteger(num)) {
      return {
        valid: false,
        reason: `${unit === 'reps' ? 'Reps' : 'Count'} value "${rawText}" must be a non-negative whole number.`,
      };
    }
    return {
      valid: true,
      numericValue: num,
      formattedValue: `${num}`,
      wasSanitized: wasUnitStripped,
    };
  }

  if (unit === 'points') {
    if (num < 0 || num > 100000) {
      return { valid: false, reason: `Points value "${rawText}" must be between 0 and 100000.` };
    }
    const clean = Number(num.toFixed(2));
    return {
      valid: true,
      numericValue: clean,
      formattedValue: `${clean}`,
      wasSanitized: wasUnitStripped || clean !== num,
    };
  }

  if (unit === '%') {
    if (num < 0 || num > 100) {
      return { valid: false, reason: `Percentage "${rawText}" must be between 0 and 100.` };
    }
    const clean = Number(num.toFixed(2));
    return {
      valid: true,
      numericValue: clean,
      formattedValue: `${Number(clean.toFixed(1))}%`,
      wasSanitized: wasUnitStripped || clean !== num,
    };
  }

  if (unit === 'rating_10') {
    if (num < 0 || num > 10) {
      return { valid: false, reason: `Rating "${rawText}" must be between 0 and 10.` };
    }
    const clean = Number(num.toFixed(2));
    return {
      valid: true,
      numericValue: clean,
      formattedValue: `${clean}`,
      wasSanitized: wasUnitStripped || clean !== num,
    };
  }

  if (unit === 'stars_5') {
    if (num < 0 || num > 5) {
      return { valid: false, reason: `Star rating "${rawText}" must be between 0 and 5.` };
    }
    const clean = Number(num.toFixed(2));
    return {
      valid: true,
      numericValue: clean,
      formattedValue: `${clean}`,
      wasSanitized: wasUnitStripped || clean !== num,
    };
  }

  if (num < 0) {
    return { valid: false, reason: `Value "${rawText}" cannot be negative.` };
  }
  const clean = Number(num.toFixed(2));
  return {
    valid: true,
    numericValue: clean,
    formattedValue: `${clean}`,
    wasSanitized: wasUnitStripped || clean !== num,
  };
}

function isRealCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Validates and sanitizes CSV date cells into canonical YYYY-MM-DD,
 * rejecting empty, non-calendar (e.g. Feb 31), or unparseable dates.
 */
export function validateAndSanitizeCsvDate(
  rawDate: string | undefined | null
): CsvDateValidationResult {
  if (!rawDate || !rawDate.trim()) {
    return { valid: false, reason: 'Missing session date.' };
  }
  const trimmed = rawDate.trim();

  const isoPrefixMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
  if (isoPrefixMatch) {
    const y = parseInt(isoPrefixMatch[1], 10);
    const m = parseInt(isoPrefixMatch[2], 10);
    const d = parseInt(isoPrefixMatch[3], 10);
    if (!isRealCalendarDate(y, m, d)) {
      return { valid: false, reason: `Invalid calendar date "${trimmed}".` };
    }
    const canonical = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return { valid: true, date: canonical, wasSanitized: canonical !== trimmed };
  }

  const ymdSlashMatch = trimmed.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/);
  if (ymdSlashMatch) {
    const y = parseInt(ymdSlashMatch[1], 10);
    const m = parseInt(ymdSlashMatch[2], 10);
    const d = parseInt(ymdSlashMatch[3], 10);
    if (!isRealCalendarDate(y, m, d)) {
      return { valid: false, reason: `Invalid calendar date "${trimmed}".` };
    }
    const canonical = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return { valid: true, date: canonical, wasSanitized: true };
  }

  const slashMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (slashMatch) {
    const a = parseInt(slashMatch[1], 10);
    const b = parseInt(slashMatch[2], 10);
    let y = parseInt(slashMatch[3], 10);
    if (y < 100) y += 2000;
    const month = a > 12 ? b : a;
    const day = a > 12 ? a : b;
    if (!isRealCalendarDate(y, month, day)) {
      return { valid: false, reason: `Invalid calendar date "${trimmed}".` };
    }
    const canonical = `${String(y).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return { valid: true, date: canonical, wasSanitized: true };
  }

  // Only allow natural-language dates containing at least one alphabetic month token (e.g. "Nov 12, 2026")
  if (/[a-zA-Z]{3}/.test(trimmed)) {
    const parsedMs = Date.parse(trimmed);
    if (!isNaN(parsedMs)) {
      const dt = new Date(parsedMs);
      const y = dt.getUTCFullYear();
      const m = dt.getUTCMonth() + 1;
      const d = dt.getUTCDate();
      if (isRealCalendarDate(y, m, d)) {
        const canonical = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        return { valid: true, date: canonical, wasSanitized: true };
      }
    }
  }

  return { valid: false, reason: `Unrecognized date format "${trimmed}". Expected YYYY-MM-DD or MM/DD/YYYY.` };
}

/**
 * Validates and sanitizes a CSV player name (collapses spaces, handles "Last, First").
 */
export function validateAndSanitizeCsvPlayerName(
  rawName: string | undefined | null
): CsvNameValidationResult {
  const trimmed = (rawName || '').replace(/\s+/g, ' ').trim();
  if (!trimmed) {
    return { valid: false, reason: 'Missing player name.' };
  }
  if (!/[a-zA-Z\u00C0-\u024F]/.test(trimmed)) {
    return { valid: false, reason: `Invalid player name "${trimmed}". Must contain letters.` };
  }
  let sanitized = trimmed;
  const commaIdx = trimmed.indexOf(',');
  if (commaIdx !== -1) {
    const before = trimmed.slice(0, commaIdx).trim();
    const after = trimmed.slice(commaIdx + 1).trim();
    sanitized = before && after ? `${after} ${before}` : trimmed.replace(/,/g, ' ').replace(/\s+/g, ' ').trim();
  }
  if (sanitized.length > 100) {
    sanitized = sanitized.slice(0, 100).trim();
  }
  return {
    valid: true,
    name: sanitized,
    wasSanitized: sanitized !== (rawName || '').trim(),
  };
}

export function sanitizeCsvPosition(rawPos: string | undefined | null): StandardPosition {
  const clean = (rawPos || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!clean) return 'CM';
  if ((STANDARD_POSITIONS as readonly string[]).includes(clean)) {
    return clean as StandardPosition;
  }
  return POSITION_ALIASES[clean] || 'CM';
}

/**
 * Detects synthetic/corrupted placeholder activity names (e.g. "Unknown Activity",
 * "Timed drill (activity unspecified)", "Imp 1795443415476 Dv4c", raw "act_imp_*" IDs)
 * so they can never pollute the Sessions activities list or Activity Benchmarks.
 */
export function isPlaceholderActivityName(rawName: string | undefined | null): boolean {
  const normalized = (rawName || '').replace(/\s+/g, ' ').trim().toLowerCase();
  if (!normalized) return true;
  if (normalized === 'unknown activity' || normalized === 'unknown') return true;
  if (normalized === 'timed drill (activity unspecified)' || normalized === 'activity unspecified') {
    return true;
  }
  if (/^imp[\s_-]+\d{10,}[\s_-]+[a-z0-9]{2,8}$/i.test(normalized)) return true;
  if (/^act_imp_\d+_[a-z0-9]+$/i.test(normalized)) return true;
  if (normalized === 'act_default_timer' || normalized === 'act_general_stopwatch') return true;
  return false;
}

/**
 * Validates and sanitizes an incoming CSV Activity column cell.
 */
export function validateAndSanitizeCsvActivityName(
  rawName: string | undefined | null
): CsvNameValidationResult {
  const original = (rawName || '').trim();
  const sanitized = original.replace(/\s+/g, ' ').trim();
  if (!sanitized) {
    return { valid: false, reason: 'Missing activity name.' };
  }
  if (!/[a-zA-Z\u00C0-\u024F]/.test(sanitized)) {
    return { valid: false, reason: `Invalid activity name "${sanitized}". Must contain letters.` };
  }
  if (isPlaceholderActivityName(sanitized)) {
    return {
      valid: false,
      reason: `Placeholder or corrupted activity "${sanitized}" cannot be imported. Use a valid activity listed in Sessions.`,
    };
  }
  return {
    valid: true,
    name: sanitized.slice(0, 120),
    wasSanitized: sanitized !== original,
  };
}

export interface StateSanitizationSummary {
  players: Player[];
  sessions: Session[];
  activities: Activity[];
  droppedResultsCount: number;
  droppedBenchmarksCount: number;
  sanitizedRecordsCount: number;
}

/**
 * Final pre-save schema validation gate run immediately before committing CSV-imported
 * players, sessions, and activities into application state and persistent storage.
 * Prevents corrupted numeric scores, malformed Beep Test entries, invalid dates, or bad benchmarks.
 */
export function sanitizeImportPayloadBeforeSave(payload: {
  players: Player[];
  sessions: Session[];
  activities: Activity[];
}): StateSanitizationSummary {
  let droppedResultsCount = 0;
  let droppedBenchmarksCount = 0;
  let sanitizedRecordsCount = 0;

  // 1. Validate & sanitize Players
  const players: Player[] = payload.players
    .filter((p) => Boolean(p && p.id && p.name && p.name.trim().length > 0))
    .map((p) => {
      const cleanName = p.name.replace(/\s+/g, ' ').trim();
      const cleanTeam = (p.team || 'CDBS').trim() || 'CDBS';
      const cleanPos = sanitizeCsvPosition(p.position);
      const cleanShirt =
        typeof p.shirtNumber === 'number' && Number.isFinite(p.shirtNumber) && p.shirtNumber >= 0
          ? Math.round(p.shirtNumber)
          : 0;
      if (cleanName !== p.name || cleanPos !== p.position || cleanShirt !== p.shirtNumber) {
        sanitizedRecordsCount += 1;
      }
      return {
        ...p,
        name: cleanName,
        team: cleanTeam,
        position: cleanPos,
        shirtNumber: cleanShirt,
      };
    });

  // 2. Validate & sanitize Activities and their Benchmarks
  const activityById = new Map<string, Activity>();
  const activities: Activity[] = payload.activities
    .filter(
      (a) =>
        Boolean(a && a.id && a.name && a.name.trim().length > 0) &&
        !isPlaceholderActivityName(a.name)
    )
    .map((a) => {
      const validUnit: ActivityUnit = (VALID_ACTIVITY_UNITS as readonly string[]).includes(a.unit)
        ? a.unit
        : 'seconds';
      const sanitizedBenchmarks: Activity['benchmarks'] = {};

      if (a.benchmarks && typeof a.benchmarks === 'object') {
        for (const [teamKey, posMap] of Object.entries(a.benchmarks)) {
          if (!posMap || typeof posMap !== 'object') continue;
          const cleanPosMap: Record<string, number> = {};
          for (const [posKey, rawTarget] of Object.entries(posMap)) {
            if (typeof rawTarget !== 'number' && typeof rawTarget !== 'string') {
              droppedBenchmarksCount += 1;
              continue;
            }
            const check = validateAndSanitizeNumericScore(rawTarget, validUnit);
            if (!check.valid) {
              droppedBenchmarksCount += 1;
              continue;
            }
            if (check.wasSanitized || check.numericValue !== rawTarget) {
              sanitizedRecordsCount += 1;
            }
            cleanPosMap[posKey] = check.numericValue;
          }
          if (Object.keys(cleanPosMap).length > 0) {
            sanitizedBenchmarks[teamKey] = cleanPosMap;
          }
        }
      }

      const cleanActivity: Activity = {
        ...a,
        name: a.name.replace(/\s+/g, ' ').trim(),
        unit: validUnit,
        benchmarks: sanitizedBenchmarks,
      };
      activityById.set(cleanActivity.id, cleanActivity);
      return cleanActivity;
    });

  // 3. Validate & sanitize Sessions and every ActivityResult
  const sessions: Session[] = payload.sessions
    .filter((s) => Boolean(s && s.id))
    .map((s) => {
      const dateCheck = validateAndSanitizeCsvDate(s.date);
      const safeDate = dateCheck.valid ? dateCheck.date : new Date().toISOString().split('T')[0];
      if (!dateCheck.valid || dateCheck.wasSanitized) {
        sanitizedRecordsCount += 1;
      }

      const validResults: ActivityResult[] = [];
      for (const r of s.results || []) {
        if (!r || !r.id || !r.playerId || !r.activityId) {
          droppedResultsCount += 1;
          continue;
        }
        const linkedAct = activityById.get(r.activityId);
        const effectiveUnit: ActivityUnit = (
          (VALID_ACTIVITY_UNITS as readonly string[]).includes(r.unit)
            ? r.unit
            : linkedAct?.unit || 'seconds'
        ) as ActivityUnit;

        const scoreCheck = validateAndSanitizeNumericScore(r.result, effectiveUnit);
        if (!scoreCheck.valid) {
          droppedResultsCount += 1;
          continue;
        }

        // Extra Beep Test invariant: encoded value must format strictly as "number-number"
        if (effectiveUnit === 'level-shuttle' && !/^\d+-\d+$/.test(scoreCheck.formattedValue)) {
          droppedResultsCount += 1;
          continue;
        }

        if (scoreCheck.numericValue !== r.result || effectiveUnit !== r.unit) {
          sanitizedRecordsCount += 1;
        }

        validResults.push({
          ...r,
          result: scoreCheck.numericValue,
          unit: effectiveUnit,
        });
      }

      return {
        ...s,
        date: safeDate,
        results: validResults,
      };
    });

  return {
    players,
    sessions,
    activities,
    droppedResultsCount,
    droppedBenchmarksCount,
    sanitizedRecordsCount,
  };
}
