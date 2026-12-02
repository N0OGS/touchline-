import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BEEP_TEST_LEVELS,
  encodeLevelShuttle,
  formatLevelShuttle,
  getBeepTestMaxDurationMs,
  getBeepTestStateAtElapsed,
  getElapsedMsForLevelStart,
  playBeepTone,
} from './beepTest';
import { formatScoreOutput, parseScoreInput } from './coachMath';

test('BEEP_TEST_LEVELS defines all 21 standard 20m Léger levels', () => {
  assert.equal(BEEP_TEST_LEVELS.length, 21);
  assert.equal(BEEP_TEST_LEVELS[0].level, 1);
  assert.equal(BEEP_TEST_LEVELS[0].shuttles, 7);
  assert.equal(BEEP_TEST_LEVELS[0].speedKmh, 8.0);
  assert.equal(BEEP_TEST_LEVELS[0].shuttleDurationMs, 9000);
  assert.equal(BEEP_TEST_LEVELS[0].levelDurationMs, 63000);

  assert.equal(BEEP_TEST_LEVELS[1].level, 2);
  assert.equal(BEEP_TEST_LEVELS[1].shuttles, 8);
  assert.equal(BEEP_TEST_LEVELS[1].speedKmh, 9.0);
  assert.equal(BEEP_TEST_LEVELS[1].shuttleDurationMs, 8000);
});

test('getBeepTestStateAtElapsed tracks Level 1 shuttles and transitions accurately to Level 2', () => {
  const start = getBeepTestStateAtElapsed(0);
  assert.equal(start.level, 1);
  assert.equal(start.shuttle, 1);
  assert.equal(start.encodedScore, 101);
  assert.equal(start.formattedLevelShuttle, '1-1');
  assert.equal(start.totalDistanceMeters, 0);
  assert.equal(start.isComplete, false);

  const midL1S3 = getBeepTestStateAtElapsed(18500); // 2 * 9000 + 500ms => shuttle 3
  assert.equal(midL1S3.level, 1);
  assert.equal(midL1S3.shuttle, 3);
  assert.equal(midL1S3.encodedScore, 103);
  assert.equal(midL1S3.totalDistanceMeters, 40);

  const l2Start = getBeepTestStateAtElapsed(63000); // exact start of Level 2
  assert.equal(l2Start.level, 2);
  assert.equal(l2Start.shuttle, 1);
  assert.equal(l2Start.speedKmh, 9.0);
  assert.equal(l2Start.encodedScore, 201);
  assert.equal(l2Start.formattedLevelShuttle, '2-1');
  assert.equal(l2Start.totalDistanceMeters, 140);
});

test('getElapsedMsForLevelStart round-trips with getBeepTestStateAtElapsed across levels', () => {
  for (const targetLevel of [1, 5, 9, 10, 15, 21]) {
    const startMs = getElapsedMsForLevelStart(targetLevel);
    const state = getBeepTestStateAtElapsed(startMs);
    assert.equal(state.level, targetLevel);
    assert.equal(state.shuttle, 1);
    assert.equal(state.formattedLevelShuttle, `${targetLevel}-1`);
  }

  // Verify Level 9 ends around ~9m32s (572s), matching standard 20m Beep Test audio tracks
  const l10StartSec = Math.round(getElapsedMsForLevelStart(10) / 1000);
  assert.ok(l10StartSec >= 565 && l10StartSec <= 580, `Expected Level 10 start around 572s, got ${l10StartSec}s`);
});

test('encodeLevelShuttle and formatLevelShuttle stay 100% consistent with coachMath level-shuttle', () => {
  const encoded = encodeLevelShuttle(9, 3);
  assert.equal(encoded, 903);
  assert.equal(encoded, parseScoreInput('9-3', 'level-shuttle'));
  assert.equal(formatLevelShuttle(9, 3), formatScoreOutput(encoded, 'level-shuttle'));
});

test('getBeepTestStateAtElapsed clamps cleanly at completion of Level 21', () => {
  const maxMs = getBeepTestMaxDurationMs();
  const done = getBeepTestStateAtElapsed(maxMs + 5000);
  assert.equal(done.isComplete, true);
  assert.equal(done.level, 21);
  assert.equal(done.shuttle, 16);
  assert.equal(done.encodedScore, 2116);
});

test('playBeepTone gracefully no-ops when AudioContext is null in non-browser environment', () => {
  assert.doesNotThrow(() => playBeepTone('shuttle', null));
  assert.doesNotThrow(() => playBeepTone('level_up', null));
  assert.doesNotThrow(() => playBeepTone('test', null));
});

test('playBeepTone drives DynamicsCompressor limiter and high-gain layered oscillators for loud playback', () => {
  const createdOscillators: Array<{ type: string; freq: number }> = [];
  const gainPeaks: number[] = [];
  let compressorConnected = false;

  const mockParam = (onSet?: (v: number) => void) => ({
    setValueAtTime: (v: number) => {
      onSet?.(v);
    },
    exponentialRampToValueAtTime: (v: number) => {
      onSet?.(v);
    },
  });

  const mockAudioCtx = {
    currentTime: 10,
    state: 'running',
    destination: { kind: 'destination' },
    resume: async () => {},
    createGain: () => {
      const node = {
        gain: mockParam((v) => {
          gainPeaks.push(v);
        }),
        connect: () => {},
      };
      return node;
    },
    createDynamicsCompressor: () => ({
      threshold: mockParam(),
      knee: mockParam(),
      ratio: mockParam(),
      attack: mockParam(),
      release: mockParam(),
      connect: () => {
        compressorConnected = true;
      },
    }),
    createOscillator: () => {
      const osc = {
        type: 'sine',
        frequency: mockParam((f) => {
          oscRec.freq = f;
        }),
        connect: () => {},
        start: () => {
          oscRec.type = osc.type;
        },
        stop: () => {},
      };
      const oscRec = { type: 'sine', freq: 0 };
      createdOscillators.push(oscRec);
      return osc;
    },
  } as unknown as AudioContext;

  playBeepTone('shuttle', mockAudioCtx);

  assert.equal(compressorConnected, true);
  assert.equal(createdOscillators.length, 2); // primary fundamental + harmonic upper octave
  assert.ok(gainPeaks.includes(2.2)); // boosted master output gain before limiter
  assert.ok(gainPeaks.includes(1.0)); // near-unity fundamental drive
});

