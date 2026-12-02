import { Player } from '../types/coach';

export function togglePlayerSelection(selectedIds: string[], playerId: string): string[] {
  if (!playerId) return selectedIds;
  return selectedIds.includes(playerId)
    ? selectedIds.filter((id) => id !== playerId)
    : [...selectedIds, playerId];
}

export function areAllVisibleSelected(
  selectedIds: string[],
  visiblePlayers: Array<Pick<Player, 'id'>>
): boolean {
  if (visiblePlayers.length === 0) return false;
  const selectedSet = new Set(selectedIds);
  return visiblePlayers.every((p) => selectedSet.has(p.id));
}

export function toggleSelectAllVisible(
  selectedIds: string[],
  visiblePlayers: Array<Pick<Player, 'id'>>
): string[] {
  if (visiblePlayers.length === 0) return selectedIds;
  const visibleIdSet = new Set(visiblePlayers.map((p) => p.id));

  if (areAllVisibleSelected(selectedIds, visiblePlayers)) {
    return selectedIds.filter((id) => !visibleIdSet.has(id));
  }

  const next = new Set(selectedIds);
  for (const player of visiblePlayers) {
    next.add(player.id);
  }
  return Array.from(next);
}

export function getScopedSelectedPlayerIds(
  selectedIds: string[],
  players: Array<Pick<Player, 'id' | 'isArchived'>>,
  viewArchived: boolean
): string[] {
  if (selectedIds.length === 0) return [];
  const validIds = new Set(
    players.filter((p) => Boolean(p.isArchived) === viewArchived).map((p) => p.id)
  );
  return selectedIds.filter((id) => validIds.has(id));
}

export function applyBulkArchiveStatus(
  players: Player[],
  playerIds: string[],
  shouldArchive: boolean,
  nowIso: string,
  updatedByCoach?: string
): Player[] {
  if (playerIds.length === 0) return players;
  const targetSet = new Set(playerIds);
  let changed = false;

  const updated = players.map((player) => {
    if (!targetSet.has(player.id) || Boolean(player.isArchived) === shouldArchive) {
      return player;
    }
    changed = true;
    return {
      ...player,
      isArchived: shouldArchive,
      updatedAt: nowIso,
      ...(updatedByCoach ? { updatedByCoach } : {}),
    };
  });

  return changed ? updated : players;
}
