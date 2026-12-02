/**
 * Standard 20-Meter Multi-Stage Fitness Test (Beep Test / Léger Protocol)
 * Pure timing calculations + Web Audio cue synthesis for pitch-side execution.
 */

export interface BeepTestLevelSpec {
  level: number;
  shuttles: number;
  speedKmh: number;
  shuttleDurationMs: number;
  levelDurationMs: number;
  cumulativeStartMs: number;
  cumulativeEndMs: number;
  cumulativeShuttlesBefore: number;
}

export interface BeepTestState {
  level: number;
  shuttle: number;
  totalShuttlesInLevel: number;
  speedKmh: number;
  shuttleDurationMs: number;
  shuttleElapsedMs: number;
  shuttleRemainingMs: number;
  shuttleProgress: number; // 0 to 1
  totalShuttleIndex: number; // 1-based cumulative shuttle
  completedShuttles: number;
  totalDistanceMeters: number;
  encodedScore: number; // level * 100 + shuttle (e.g. 9-3 => 903)
  formattedLevelShuttle: string;
  isComplete: boolean;
}

export const BEEP_TEST_REFERENCE_URL = 'https://www.youtube.com/watch?v=WVXTMqpPkj0&t=574s';

const RAW_BEEP_TEST_PROTOCOL: Array<{ level: number; shuttles: number; speedKmh: number }> = [
  { level: 1, shuttles: 7, speedKmh: 8.0 },
  { level: 2, shuttles: 8, speedKmh: 9.0 },
  { level: 3, shuttles: 8, speedKmh: 9.5 },
  { level: 4, shuttles: 9, speedKmh: 10.0 },
  { level: 5, shuttles: 9, speedKmh: 10.5 },
  { level: 6, shuttles: 10, speedKmh: 11.0 },
  { level: 7, shuttles: 10, speedKmh: 11.5 },
  { level: 8, shuttles: 11, speedKmh: 12.0 },
  { level: 9, shuttles: 11, speedKmh: 12.5 },
  { level: 10, shuttles: 11, speedKmh: 13.0 },
  { level: 11, shuttles: 12, speedKmh: 13.5 },
  { level: 12, shuttles: 12, speedKmh: 14.0 },
  { level: 13, shuttles: 13, speedKmh: 14.5 },
  { level: 14, shuttles: 13, speedKmh: 15.0 },
  { level: 15, shuttles: 13, speedKmh: 15.5 },
  { level: 16, shuttles: 14, speedKmh: 16.0 },
  { level: 17, shuttles: 14, speedKmh: 16.5 },
  { level: 18, shuttles: 15, speedKmh: 17.0 },
  { level: 19, shuttles: 15, speedKmh: 17.5 },
  { level: 20, shuttles: 16, speedKmh: 18.0 },
  { level: 21, shuttles: 16, speedKmh: 18.5 },
];

export const BEEP_TEST_LEVELS: BeepTestLevelSpec[] = (() => {
  let cursorMs = 0;
  let cumulativeShuttles = 0;

  return RAW_BEEP_TEST_PROTOCOL.map((item) => {
    // 20 meters at speed (km/h) => (20 / (speedKmh / 3.6)) * 1000 ms = (72 / speedKmh) * 1000 ms
    const shuttleDurationMs = Math.round((72 / item.speedKmh) * 1000);
    const levelDurationMs = shuttleDurationMs * item.shuttles;
    const spec: BeepTestLevelSpec = {
      level: item.level,
      shuttles: item.shuttles,
      speedKmh: item.speedKmh,
      shuttleDurationMs,
      levelDurationMs,
      cumulativeStartMs: cursorMs,
      cumulativeEndMs: cursorMs + levelDurationMs,
      cumulativeShuttlesBefore: cumulativeShuttles,
    };
    cursorMs += levelDurationMs;
    cumulativeShuttles += item.shuttles;
    return spec;
  });
})();

export function encodeLevelShuttle(level: number, shuttle: number): number {
  return Math.max(1, Math.round(level)) * 100 + Math.max(0, Math.round(shuttle));
}

export function formatLevelShuttle(level: number, shuttle: number): string {
  return `${level}-${shuttle}`;
}

export function getBeepTestMaxDurationMs(): number {
  const last = BEEP_TEST_LEVELS[BEEP_TEST_LEVELS.length - 1];
  return last ? last.cumulativeEndMs : 0;
}

export function getElapsedMsForLevelStart(level: number): number {
  const clamped = Math.max(1, Math.min(BEEP_TEST_LEVELS.length, Math.round(level)));
  const found = BEEP_TEST_LEVELS.find((l) => l.level === clamped);
  return found ? found.cumulativeStartMs : 0;
}

export function getBeepTestStateAtElapsed(elapsedMs: number): BeepTestState {
  const safeElapsed = Math.max(0, elapsedMs);
  const lastSpec = BEEP_TEST_LEVELS[BEEP_TEST_LEVELS.length - 1];

  if (safeElapsed >= lastSpec.cumulativeEndMs) {
    const totalShuttles = lastSpec.cumulativeShuttlesBefore + lastSpec.shuttles;
    return {
      level: lastSpec.level,
      shuttle: lastSpec.shuttles,
      totalShuttlesInLevel: lastSpec.shuttles,
      speedKmh: lastSpec.speedKmh,
      shuttleDurationMs: lastSpec.shuttleDurationMs,
      shuttleElapsedMs: lastSpec.shuttleDurationMs,
      shuttleRemainingMs: 0,
      shuttleProgress: 1,
      totalShuttleIndex: totalShuttles,
      completedShuttles: totalShuttles,
      totalDistanceMeters: totalShuttles * 20,
      encodedScore: encodeLevelShuttle(lastSpec.level, lastSpec.shuttles),
      formattedLevelShuttle: formatLevelShuttle(lastSpec.level, lastSpec.shuttles),
      isComplete: true,
    };
  }

  const spec =
    BEEP_TEST_LEVELS.find(
      (l) => safeElapsed >= l.cumulativeStartMs && safeElapsed < l.cumulativeEndMs
    ) || BEEP_TEST_LEVELS[0];

  const offsetInLevel = Math.max(0, safeElapsed - spec.cumulativeStartMs);
  const zeroBasedShuttle = Math.min(
    spec.shuttles - 1,
    Math.floor(offsetInLevel / spec.shuttleDurationMs)
  );
  const shuttle = zeroBasedShuttle + 1;
  const shuttleElapsedMs = offsetInLevel - zeroBasedShuttle * spec.shuttleDurationMs;
  const shuttleRemainingMs = Math.max(0, spec.shuttleDurationMs - shuttleElapsedMs);
  const shuttleProgress = Math.min(1, Math.max(0, shuttleElapsedMs / spec.shuttleDurationMs));

  const completedShuttles = spec.cumulativeShuttlesBefore + zeroBasedShuttle;
  const totalShuttleIndex = completedShuttles + 1;

  return {
    level: spec.level,
    shuttle,
    totalShuttlesInLevel: spec.shuttles,
    speedKmh: spec.speedKmh,
    shuttleDurationMs: spec.shuttleDurationMs,
    shuttleElapsedMs,
    shuttleRemainingMs,
    shuttleProgress,
    totalShuttleIndex,
    completedShuttles,
    totalDistanceMeters: completedShuttles * 20,
    encodedScore: encodeLevelShuttle(spec.level, shuttle),
    formattedLevelShuttle: formatLevelShuttle(spec.level, shuttle),
    isComplete: false,
  };
}

export type BeepToneType = 'countdown' | 'shuttle' | 'level_up' | 'complete' | 'test';

/**
 * Plays very loud, high-clarity offline-safe Web Audio cues for pitch-side 20m Beep Tests.
 * Uses a DynamicsCompressorNode limiter + layered oscillators so cues cut cleanly through outdoor noise.
 */
export function playBeepTone(type: BeepToneType, audioCtx: AudioContext | null): void {
  if (!audioCtx) return;

  try {
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }

    const now = audioCtx.currentTime;

    // Master high-output bus with soft peak limiting so outdoor mobile/laptop speakers hit maximum safe volume
    const masterGain = audioCtx.createGain();
    masterGain.gain.setValueAtTime(2.2, now);

    const hasCompressor = typeof audioCtx.createDynamicsCompressor === 'function';
    if (hasCompressor) {
      const compressor = audioCtx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-14, now);
      compressor.knee.setValueAtTime(4, now);
      compressor.ratio.setValueAtTime(12, now);
      compressor.attack.setValueAtTime(0.001, now);
      compressor.release.setValueAtTime(0.08, now);
      masterGain.connect(compressor);
      compressor.connect(audioCtx.destination);
    } else {
      masterGain.connect(audioCtx.destination);
    }

    const triggerPulse = (
      startOffset: number,
      freq: number,
      durationSec: number,
      gainPeak = 0.98,
      primaryWave: OscillatorType = 'square'
    ) => {
      const startAt = now + startOffset;
      const stopAt = startAt + durationSec;

      // Primary loud fundamental tone
      const oscPrimary = audioCtx.createOscillator();
      const gainPrimary = audioCtx.createGain();
      oscPrimary.type = primaryWave;
      oscPrimary.frequency.setValueAtTime(freq, startAt);

      gainPrimary.gain.setValueAtTime(0.0001, startAt);
      gainPrimary.gain.exponentialRampToValueAtTime(gainPeak, startAt + 0.008);
      gainPrimary.gain.setValueAtTime(gainPeak, Math.max(startAt + 0.015, stopAt - 0.015));
      gainPrimary.gain.exponentialRampToValueAtTime(0.0001, stopAt);

      oscPrimary.connect(gainPrimary);
      gainPrimary.connect(masterGain);

      oscPrimary.start(startAt);
      oscPrimary.stop(stopAt + 0.01);

      // Harmonic upper octave presence layer (~2x freq) for piercing outdoor audibility
      const oscHarmonic = audioCtx.createOscillator();
      const gainHarmonic = audioCtx.createGain();
      oscHarmonic.type = 'triangle';
      oscHarmonic.frequency.setValueAtTime(freq * 2, startAt);

      const harmonicPeak = Math.min(0.95, gainPeak * 0.58);
      gainHarmonic.gain.setValueAtTime(0.0001, startAt);
      gainHarmonic.gain.exponentialRampToValueAtTime(harmonicPeak, startAt + 0.008);
      gainHarmonic.gain.setValueAtTime(harmonicPeak, Math.max(startAt + 0.015, stopAt - 0.015));
      gainHarmonic.gain.exponentialRampToValueAtTime(0.0001, stopAt);

      oscHarmonic.connect(gainHarmonic);
      gainHarmonic.connect(masterGain);

      oscHarmonic.start(startAt);
      oscHarmonic.stop(stopAt + 0.01);
    };

    if (type === 'countdown') {
      triggerPulse(0, 780, 0.12, 0.92, 'triangle');
    } else if (type === 'shuttle' || type === 'test') {
      triggerPulse(0, 1050, 0.28, 1.0, 'square');
    } else if (type === 'level_up') {
      // Classic loud triple ascending cue signaling new stage speed
      triggerPulse(0, 980, 0.14, 1.0, 'square');
      triggerPulse(0.16, 1220, 0.14, 1.0, 'square');
      triggerPulse(0.32, 1560, 0.24, 1.0, 'square');
    } else if (type === 'complete') {
      triggerPulse(0, 1250, 0.2, 1.0, 'square');
      triggerPulse(0.22, 1600, 0.42, 1.0, 'square');
    }
  } catch {
    // Ignore audio context failures gracefully
  }
}

