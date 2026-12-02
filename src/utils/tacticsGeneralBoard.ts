import {
  GameFormat,
  OpponentToken,
  PlayerTacticalProfile,
  SquadTacticalSummary,
  StandardPosition,
  TacticalToken,
} from '../types/coach';
import { assignOptimalPlayersToFormation, getFormationsForFormat } from './tacticsEngine';

export interface OpponentPileItem {
  slotId: string;
  role: StandardPosition;
  label: string;
  shirtNumber: number;
}

export const OPPONENT_PILE_SET: OpponentPileItem[] = [
  { slotId: 'opp_gk', role: 'GK', label: 'GK', shirtNumber: 1 },
  { slotId: 'opp_rb', role: 'FB/WB', label: 'RB', shirtNumber: 2 },
  { slotId: 'opp_lb', role: 'FB/WB', label: 'LB', shirtNumber: 3 },
  { slotId: 'opp_rcb', role: 'CB', label: 'RCB', shirtNumber: 4 },
  { slotId: 'opp_lcb', role: 'CB', label: 'LCB', shirtNumber: 5 },
  { slotId: 'opp_cdm', role: 'CM', label: 'CDM', shirtNumber: 6 },
  { slotId: 'opp_rw', role: 'W', label: 'RW', shirtNumber: 7 },
  { slotId: 'opp_rcm', role: 'CM', label: 'CM', shirtNumber: 8 },
  { slotId: 'opp_st', role: 'ST', label: 'ST', shirtNumber: 9 },
  { slotId: 'opp_cam', role: 'CM', label: 'CAM', shirtNumber: 10 },
  { slotId: 'opp_lw', role: 'W', label: 'LW', shirtNumber: 11 },
];

function clampBoardCoord(val: number): number {
  if (!Number.isFinite(val)) return 50;
  return Math.round(Math.min(94, Math.max(6, val)) * 10) / 10;
}

export function isPointerOutsidePitch(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number }
): boolean {
  if (rect.width <= 0 || rect.height <= 0) return false;
  const rawX = ((clientX - rect.left) / rect.width) * 100;
  const rawY = ((clientY - rect.top) / rect.height) * 100;
  return rawX < 0.5 || rawX > 99.5 || rawY < 0.5 || rawY > 99.5;
}

export function findNextOpenBoardSpot(
  occupied: Array<{ x: number; y: number }>,
  preferredX: number,
  preferredY: number
): { x: number; y: number } {
  const baseX = clampBoardCoord(preferredX);
  const baseY = clampBoardCoord(preferredY);
  const isClear = (cx: number, cy: number) =>
    occupied.every((o) => Math.hypot(o.x - cx, o.y - cy) >= 13.5);

  if (isClear(baseX, baseY)) return { x: baseX, y: baseY };

  const offsets = [
    [17, 0],
    [-17, 0],
    [0, 13],
    [0, -13],
    [16, 12],
    [-16, 12],
    [16, -12],
    [-16, -12],
    [28, 0],
    [-28, 0],
    [0, 22],
    [0, -22],
  ];

  for (const [dx, dy] of offsets) {
    const nx = clampBoardCoord(baseX + dx);
    const ny = clampBoardCoord(baseY + dy);
    if (isClear(nx, ny)) return { x: nx, y: ny };
  }

  return { x: baseX, y: baseY };
}

function defaultHomeCoordsForRole(role: StandardPosition): { x: number; y: number } {
  switch (role) {
    case 'GK':
      return { x: 50, y: 90 };
    case 'CB':
      return { x: 50, y: 75 };
    case 'FB/WB':
      return { x: 22, y: 71 };
    case 'CM':
      return { x: 50, y: 54 };
    case 'W':
      return { x: 22, y: 38 };
    case 'ST':
      return { x: 50, y: 24 };
  }
}

function defaultOpponentCoordsForLabel(label: string): { x: number; y: number } {
  switch (label) {
    case 'GK':
      return { x: 50, y: 10 };
    case 'LB':
      return { x: 82, y: 26 };
    case 'LCB':
      return { x: 61, y: 23 };
    case 'RCB':
      return { x: 39, y: 23 };
    case 'RB':
      return { x: 18, y: 26 };
    case 'CDM':
      return { x: 50, y: 38 };
    case 'CM':
      return { x: 38, y: 45 };
    case 'CAM':
      return { x: 60, y: 48 };
    case 'LW':
      return { x: 78, y: 56 };
    case 'RW':
      return { x: 22, y: 56 };
    case 'ST':
      return { x: 50, y: 62 };
    default:
      return { x: 50, y: 40 };
  }
}

export function placePlayerFromPile(
  boardTokens: TacticalToken[],
  profile: PlayerTacticalProfile,
  dropCoords?: { x: number; y: number }
): TacticalToken[] {
  const existing = boardTokens.find((t) => t.playerId === profile.playerId);
  if (existing) {
    if (!dropCoords) return boardTokens;
    const x = clampBoardCoord(dropCoords.x);
    const y = clampBoardCoord(dropCoords.y);
    return boardTokens.map((t) =>
      t.slotId === existing.slotId ? { ...t, x, y, targetX: x, targetY: y } : t
    );
  }

  const slotId = `free_p_${profile.playerId}`;
  const fallback = defaultHomeCoordsForRole(profile.position);
  const spot = dropCoords
    ? { x: clampBoardCoord(dropCoords.x), y: clampBoardCoord(dropCoords.y) }
    : findNextOpenBoardSpot(
        boardTokens.map((t) => ({ x: t.x, y: t.y })),
        fallback.x,
        fallback.y
      );

  const newToken: TacticalToken = {
    slotId,
    playerId: profile.playerId,
    role: profile.position,
    label: profile.name.split(' ')[0],
    shirtNumber: profile.shirtNumber,
    x: spot.x,
    y: spot.y,
    targetX: spot.x,
    targetY: spot.y,
    stepOrder: 1,
    routeType: 'run',
    instruction: 'Free-board placement',
  };

  return [...boardTokens, newToken];
}

export function removePlayerFromBoard(
  boardTokens: TacticalToken[],
  slotIdOrPlayerId: string
): TacticalToken[] {
  return boardTokens.filter(
    (t) => t.slotId !== slotIdOrPlayerId && t.playerId !== slotIdOrPlayerId
  );
}

export function placeOpponentFromSet(
  boardOpponents: OpponentToken[],
  item: OpponentPileItem,
  dropCoords?: { x: number; y: number }
): OpponentToken[] {
  const existing = boardOpponents.find((o) => o.slotId === item.slotId);
  if (existing) {
    if (!dropCoords) return boardOpponents;
    const x = clampBoardCoord(dropCoords.x);
    const y = clampBoardCoord(dropCoords.y);
    return boardOpponents.map((o) => (o.slotId === item.slotId ? { ...o, x, y } : o));
  }

  const fallback = defaultOpponentCoordsForLabel(item.label);
  const spot = dropCoords
    ? { x: clampBoardCoord(dropCoords.x), y: clampBoardCoord(dropCoords.y) }
    : findNextOpenBoardSpot(
        boardOpponents.map((o) => ({ x: o.x, y: o.y })),
        fallback.x,
        fallback.y
      );

  return [
    ...boardOpponents,
    {
      slotId: item.slotId,
      role: item.role,
      label: item.label,
      x: spot.x,
      y: spot.y,
    },
  ];
}

export function removeOpponentFromBoard(
  boardOpponents: OpponentToken[],
  slotId: string
): OpponentToken[] {
  return boardOpponents.filter((o) => o.slotId !== slotId);
}

export function buildFreeBoardQuickPreset(
  summary: SquadTacticalSummary,
  format: GameFormat
): TacticalToken[] {
  const formation = getFormationsForFormat(format)[0];
  const tokens = assignOptimalPlayersToFormation({ formation, summary });
  return tokens.map((t) => ({
    ...t,
    slotId: t.playerId ? `free_p_${t.playerId}` : t.slotId,
    targetX: t.x,
    targetY: t.y,
    instruction: 'Free-board starter shape',
  }));
}
