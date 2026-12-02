import test from 'node:test';
import assert from 'node:assert/strict';
import {
  togglePlayerSelection,
  areAllVisibleSelected,
  toggleSelectAllVisible,
  getScopedSelectedPlayerIds,
  applyBulkArchiveStatus,
} from './squadSelection';
import { Player } from '../types/coach';

const SAMPLE: Player[] = [
  {
    id: 'ply_1',
    name: 'Zsigmund',
    shirtNumber: 1,
    team: 'CDBS',
    position: 'GK',
    isInjured: false,
    isArchived: false,
    createdAt: '2026-10-01',
  },
  {
    id: 'ply_2',
    name: 'Jonathan Soliman',
    shirtNumber: 2,
    team: 'CDBS',
    position: 'CB',
    isInjured: false,
    isArchived: false,
    createdAt: '2026-10-01',
  },
  {
    id: 'ply_3',
    name: 'Gabriel Grajo',
    shirtNumber: 3,
    team: 'CDBS',
    position: 'CB',
    isInjured: false,
    isArchived: true,
    createdAt: '2026-10-01',
  },
];

test('togglePlayerSelection adds and removes player IDs cleanly', () => {
  assert.deepEqual(togglePlayerSelection([], 'ply_1'), ['ply_1']);
  assert.deepEqual(togglePlayerSelection(['ply_1'], 'ply_2'), ['ply_1', 'ply_2']);
  assert.deepEqual(togglePlayerSelection(['ply_1', 'ply_2'], 'ply_1'), ['ply_2']);
});

test('toggleSelectAllVisible selects all visible players and deselects only visible ones when all selected', () => {
  const visible = [SAMPLE[0], SAMPLE[1]];
  assert.equal(areAllVisibleSelected(['ply_1'], visible), false);

  const selected = toggleSelectAllVisible(['ply_99'], visible);
  assert.deepEqual(selected, ['ply_99', 'ply_1', 'ply_2']);
  assert.equal(areAllVisibleSelected(selected, visible), true);

  const cleared = toggleSelectAllVisible(selected, visible);
  assert.deepEqual(cleared, ['ply_99']);
  assert.equal(areAllVisibleSelected(cleared, visible), false);
});

test('getScopedSelectedPlayerIds keeps only IDs matching active/archived mode', () => {
  assert.deepEqual(getScopedSelectedPlayerIds(['ply_1', 'ply_3', 'missing'], SAMPLE, false), ['ply_1']);
  assert.deepEqual(getScopedSelectedPlayerIds(['ply_1', 'ply_3', 'missing'], SAMPLE, true), ['ply_3']);
});

test('applyBulkArchiveStatus archives multiple players and stamps updatedAt & updatedByCoach', () => {
  const now = '2026-11-23T14:00:00.000Z';
  const archived = applyBulkArchiveStatus(SAMPLE, ['ply_1', 'ply_2'], true, now, 'Coach Joe');

  assert.equal(archived[0].isArchived, true);
  assert.equal(archived[0].updatedAt, now);
  assert.equal(archived[0].updatedByCoach, 'Coach Joe');
  assert.equal(archived[1].isArchived, true);
  assert.equal(archived[1].updatedAt, now);
  // Already archived player remains untouched reference
  assert.equal(archived[2], SAMPLE[2]);
});

test('applyBulkArchiveStatus restores multiple archived players cleanly and no-ops if unchanged', () => {
  const now = '2026-11-23T15:00:00.000Z';
  const same = applyBulkArchiveStatus(SAMPLE, ['ply_1'], false, now);
  assert.equal(same, SAMPLE);

  const restored = applyBulkArchiveStatus(
    SAMPLE.map((p) => ({ ...p, isArchived: true })),
    ['ply_1', 'ply_3'],
    false,
    now,
    'Coach Joe'
  );
  assert.equal(restored[0].isArchived, false);
  assert.equal(restored[1].isArchived, true);
  assert.equal(restored[2].isArchived, false);
  assert.equal(restored[2].updatedAt, now);
});
