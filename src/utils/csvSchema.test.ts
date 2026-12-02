import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isPlaceholderActivityName,
  sanitizeImportPayloadBeforeSave,
  validateAndSanitizeBeepTestScore,
  validateAndSanitizeCsvActivityName,
  validateAndSanitizeCsvDate,
  validateAndSanitizeCsvPlayerName,
  validateAndSanitizeNumericScore,
} from './csvSchema';
import { parseAndImportCsv } from './coachMath';
import { Activity, Player, Session } from '../types/coach';

test('validateAndSanitizeBeepTestScore enforces number-number format and rejects corrupted values', () => {
  // Valid canonical and sanitizable formats
  const r1 = validateAndSanitizeBeepTestScore('9-1');
  assert.equal(r1.valid, true);
  if (r1.valid) {
    assert.equal(r1.formattedValue, '9-1');
    assert.equal(r1.numericValue, 901);
    assert.equal(r1.wasSanitized, false);
  }

  const rDot = validateAndSanitizeBeepTestScore('7.10');
  assert.equal(rDot.valid, true);
  if (rDot.valid) {
    assert.equal(rDot.formattedValue, '7-10');
    assert.equal(rDot.numericValue, 710);
    assert.equal(rDot.wasSanitized, true);
  }

  const rPrefix = validateAndSanitizeBeepTestScore('Level 10 - 5');
  assert.equal(rPrefix.valid, true);
  if (rPrefix.valid) {
    assert.equal(rPrefix.formattedValue, '10-5');
    assert.equal(rPrefix.numericValue, 1005);
    assert.equal(rPrefix.wasSanitized, true);
  }

  const rLegacy = validateAndSanitizeBeepTestScore('903');
  assert.equal(rLegacy.valid, true);
  if (rLegacy.valid) {
    assert.equal(rLegacy.formattedValue, '9-3');
    assert.equal(rLegacy.numericValue, 903);
    assert.equal(rLegacy.wasSanitized, true);
  }

  const rDouble = validateAndSanitizeBeepTestScore('40500');
  assert.equal(rDouble.valid, true);
  if (rDouble.valid) {
    assert.equal(rDouble.formattedValue, '4-5');
    assert.equal(rDouble.numericValue, 405);
    assert.equal(rDouble.wasSanitized, true);
  }

  // Corrupted / out-of-range / non-numeric rejections
  assert.equal(validateAndSanitizeBeepTestScore('90345').valid, false);
  assert.equal(validateAndSanitizeBeepTestScore('999').valid, false);
  assert.equal(validateAndSanitizeBeepTestScore('0-3').valid, false);
  assert.equal(validateAndSanitizeBeepTestScore('25-1').valid, false);
  assert.equal(validateAndSanitizeBeepTestScore('9-25').valid, false);
  assert.equal(validateAndSanitizeBeepTestScore('9-3-1').valid, false);
  assert.equal(validateAndSanitizeBeepTestScore('ABS').valid, false);
  assert.equal(validateAndSanitizeBeepTestScore('-5').valid, false);
});

test('validateAndSanitizeNumericScore sanitizes and validates unit-specific ranges', () => {
  const sec = validateAndSanitizeNumericScore('6.28s', 'seconds');
  assert.equal(sec.valid, true);
  if (sec.valid) {
    assert.equal(sec.numericValue, 6.28);
    assert.equal(sec.formattedValue, '6.28s');
  }
  assert.equal(validateAndSanitizeNumericScore('-1.5', 'seconds').valid, false);
  assert.equal(validateAndSanitizeNumericScore('0', 'seconds').valid, false);
  assert.equal(validateAndSanitizeNumericScore('5000', 'seconds').valid, false);

  const min = validateAndSanitizeNumericScore('1:30', 'minutes');
  assert.equal(min.valid, true);
  if (min.valid) assert.equal(min.numericValue, 1.5);
  assert.equal(validateAndSanitizeNumericScore('1:75', 'minutes').valid, false);

  const reps = validateAndSanitizeNumericScore('45 reps', 'reps');
  assert.equal(reps.valid, true);
  if (reps.valid) assert.equal(reps.numericValue, 45);
  assert.equal(validateAndSanitizeNumericScore('12.5', 'reps').valid, false);

  const pct = validateAndSanitizeNumericScore('88.5%', '%');
  assert.equal(pct.valid, true);
  if (pct.valid) assert.equal(pct.numericValue, 88.5);
  assert.equal(validateAndSanitizeNumericScore('120%', '%').valid, false);

  const rating = validateAndSanitizeNumericScore('8.5', 'rating_10');
  assert.equal(rating.valid, true);
  assert.equal(validateAndSanitizeNumericScore('15', 'rating_10').valid, false);
});

test('validateAndSanitizeCsvDate & PlayerName reject invalid dates and non-name garbage', () => {
  assert.deepEqual(validateAndSanitizeCsvDate('2026-11-17'), {
    valid: true,
    date: '2026-11-17',
    wasSanitized: false,
  });
  assert.deepEqual(validateAndSanitizeCsvDate('11/17/2026'), {
    valid: true,
    date: '2026-11-17',
    wasSanitized: true,
  });
  assert.equal(validateAndSanitizeCsvDate('2026-02-31').valid, false);
  assert.equal(validateAndSanitizeCsvDate('TBD').valid, false);
  assert.equal(validateAndSanitizeCsvDate('').valid, false);

  const nameOk = validateAndSanitizeCsvPlayerName('Soliman,  Jonathan');
  assert.equal(nameOk.valid, true);
  if (nameOk.valid) assert.equal(nameOk.name, 'Jonathan Soliman');
  assert.equal(validateAndSanitizeCsvPlayerName('12345').valid, false);
  assert.equal(validateAndSanitizeCsvPlayerName('').valid, false);
});

test('parseAndImportCsv enforces schema validation report, quarantines bad rows, and fails when all rows invalid', () => {
  const mixedCsv = `Name,Team,Date,Activity,Result,Unit,Target_Benchmark
"Zsigmund Laguidao",CDBS,2026-11-17,20m Beep Test,9.3,level-shuttle,9-5
"Jonathan Soliman",CDBS,2026-11-17,20m Beep Test,90345,level-shuttle,9-5
"Bad Date Player",CDBS,2026-02-31,10m Sprint,1.80,seconds,1.85
"Negative Sprint",CDBS,2026-11-17,10m Sprint,-2.4,seconds,1.85
"Gabriel Grajo",CDBS,2026-11-17,10m Sprint,1.74s,seconds,1.80s`;

  const res = parseAndImportCsv(mixedCsv, [], [], []);
  assert.equal(res.success, true);
  assert.equal(res.validationReport.totalDataRows, 5);
  assert.equal(res.validationReport.validRows, 2);
  assert.equal(res.validationReport.rejectedRows, 3);
  assert.equal(res.resultsImported, 2);
  assert.equal(res.previewRows[0].formattedResult, '9-3');
  assert.equal(res.previewRows[0].wasSanitized, true);
  assert.equal(res.previewRows[1].formattedResult, '1.74s');

  // Ensure corrupted rows did not leak into updatedSessions
  const allSavedResults = res.updatedSessions.flatMap((s) => s.results);
  assert.equal(allSavedResults.length, 2);
  assert.equal(allSavedResults[0].result, 903);
  assert.equal(allSavedResults[1].result, 1.74);

  // If every row is corrupted, import must fail cleanly and leave state untouched
  const allBadCsv = `Name,Team,Date,Activity,Result,Unit
"Bad Beep",CDBS,2026-11-17,20m Beep Test,90345,level-shuttle
"Bad Rating",CDBS,2026-11-17,Tactical Rating,99,rating_10`;
  const badRes = parseAndImportCsv(allBadCsv, [], [], []);
  assert.equal(badRes.success, false);
  assert.equal(badRes.resultsImported, 0);
  assert.equal(badRes.validationReport.rejectedRows, 2);
  assert.equal(badRes.updatedSessions.length, 0);
});

test('sanitizeImportPayloadBeforeSave strips corrupted results & benchmarks before state persistence', () => {
  const players: Player[] = [
    { id: 'p1', name: '  Alex   Reyes ', shirtNumber: 10, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '' },
  ];
  const activities: Activity[] = [
    {
      id: 'act_beep',
      name: '20m Beep Test',
      category: 'Endurance',
      unit: 'level-shuttle',
      winningRule: 'higher_is_better',
      description: '',
      benchmarks: {
        CDBS: {
          'All Positions': 90500, // double-encoded valid -> heals to 905
          GK: 90345, // corrupted -> dropped
        },
      },
    },
  ];
  const sessions: Session[] = [
    {
      id: 's1',
      title: 'Test',
      type: 'training',
      date: '11/17/2026',
      time: '17:00',
      location: 'Pitch',
      team: 'CDBS',
      attendance: { p1: 'Available' },
      results: [
        { id: 'r_ok', sessionId: 's1', activityId: 'act_beep', playerId: 'p1', result: 901, unit: 'level-shuttle', timestamp: '' },
        { id: 'r_bad1', sessionId: 's1', activityId: 'act_beep', playerId: 'p1', result: 90345, unit: 'level-shuttle', timestamp: '' },
        { id: 'r_bad2', sessionId: 's1', activityId: 'act_beep', playerId: 'p1', result: NaN, unit: 'level-shuttle', timestamp: '' },
      ],
      baseVersion: 1,
      updatedAt: '',
    },
  ];

  const sanitized = sanitizeImportPayloadBeforeSave({ players, sessions, activities });
  assert.equal(sanitized.players[0].name, 'Alex Reyes');
  assert.equal(sanitized.activities[0].benchmarks.CDBS['All Positions'], 905);
  assert.equal(sanitized.activities[0].benchmarks.CDBS.GK, undefined);
  assert.equal(sanitized.droppedBenchmarksCount, 1);
  assert.equal(sanitized.sessions[0].date, '2026-11-17');
  assert.equal(sanitized.sessions[0].results.length, 1);
  assert.equal(sanitized.sessions[0].results[0].id, 'r_ok');
  assert.equal(sanitized.droppedResultsCount, 2);
});

test('validateAndSanitizeCsvActivityName and parseAndImportCsv reject placeholder/corrupted activities and blank Activity cells', () => {
  assert.equal(isPlaceholderActivityName('Unknown Activity'), true);
  assert.equal(isPlaceholderActivityName('Timed drill (activity unspecified)'), true);
  assert.equal(isPlaceholderActivityName('Imp 1795443415476 Dv4c'), true);
  assert.equal(isPlaceholderActivityName('act_imp_1795443415476_dv4c'), true);
  assert.equal(isPlaceholderActivityName('act_default_timer'), true);
  assert.equal(isPlaceholderActivityName('10m Sprint'), false);

  assert.equal(validateAndSanitizeCsvActivityName('  10m   Sprint ').valid, true);
  assert.equal(validateAndSanitizeCsvActivityName('').valid, false);
  assert.equal(validateAndSanitizeCsvActivityName('Unknown Activity').valid, false);
  assert.equal(validateAndSanitizeCsvActivityName('Imp 1795443415476 Dv4c').valid, false);
  assert.equal(validateAndSanitizeCsvActivityName('Timed drill (activity unspecified)').valid, false);

  const csv = `Name,Team,Date,Activity,Result,Unit
"Zsigmund Laguidao",CDBS,2026-11-17,Unknown Activity,1.80,seconds
"Jonathan Soliman",CDBS,2026-11-17,Imp 1795443415476 Dv4c,2.65,seconds
"Gabriel Grajo",CDBS,2026-11-17,Timed drill (activity unspecified),2.10,seconds
"Calix Nunez",CDBS,2026-11-17,,1.75,seconds
"Eurwyn Tagum",CDBS,2026-11-17,10m Sprint,1.72,seconds`;

  const res = parseAndImportCsv(csv, [], [], []);
  assert.equal(res.success, true);
  assert.equal(res.validationReport.validRows, 1);
  assert.equal(res.validationReport.rejectedRows, 4);
  assert.equal(res.updatedActivities.length, 1);
  assert.equal(res.updatedActivities[0].name, '10m Sprint');
});

