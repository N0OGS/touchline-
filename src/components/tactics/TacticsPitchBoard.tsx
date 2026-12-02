import React, { useRef, useState } from 'react';
import {
  GameFormat,
  HeatmapCell,
  OpponentToken,
  TacticalRouteType,
  TacticalToken,
  TrainerPhantomAdjustment,
} from '../../types/coach';
import { Eye, EyeOff } from 'lucide-react';
import { isPointerOutsidePitch } from '../../utils/tacticsGeneralBoard';

interface TacticsPitchBoardProps {
  format: GameFormat;
  boardLabel?: string;
  tokens: TacticalToken[];
  opponentTokens?: OpponentToken[];
  showOpponent?: boolean;
  interactiveOpponents?: boolean;
  selectedOpponentSlotId?: string | null;
  onSelectOpponentSlot?: (slotId: string) => void;
  onMoveOpponent?: (slotId: string, x: number, y: number) => void;
  onRemoveOpponent?: (slotId: string) => void;
  onToggleShowOpponent?: () => void;
  showHeatmap?: boolean;
  heatmapCells?: HeatmapCell[];
  trainerAdjustments?: TrainerPhantomAdjustment[];
  flaggedSlotIds?: string[];
  ballStart: { x: number; y: number };
  ballEnd?: { x: number; y: number };
  selectedSlotId: string | null;
  dragMode: 'current' | 'phantom';
  activeStepFilter: 0 | 1 | 2 | 3; // 0 = all steps
  previewProgress: number; // 0 = setup, 1 = full phantom execution
  onSelectSlot: (slotId: string) => void;
  onMoveToken: (slotId: string, kind: 'current' | 'phantom', x: number, y: number) => void;
  onRemoveToken?: (slotId: string) => void;
  onMoveBall?: (kind: 'start' | 'end', x: number, y: number) => void;
  onDropFromPile?: (payload: { kind: 'player' | 'opponent'; id: string }, x: number, y: number) => void;
  pendingPlacementLabel?: string | null;
  onTapEmptyPitch?: (x: number, y: number) => void;
}

const VIEW_W = 100;
const VIEW_H = 135;

function toSvgX(x: number): number {
  return (x / 100) * VIEW_W;
}

function toSvgY(y: number): number {
  return (y / 100) * VIEW_H;
}

function fromSvgCoords(clientX: number, clientY: number, rect: DOMRect): { x: number; y: number } {
  const rawX = ((clientX - rect.left) / Math.max(1, rect.width)) * 100;
  const rawY = ((clientY - rect.top) / Math.max(1, rect.height)) * 100;
  return {
    x: Math.round(Math.min(96, Math.max(4, rawX)) * 10) / 10,
    y: Math.round(Math.min(96, Math.max(4, rawY)) * 10) / 10,
  };
}

function buildRoutePath(x1: number, y1: number, x2: number, y2: number, routeType: TacticalRouteType): string {
  const sx1 = toSvgX(x1);
  const sy1 = toSvgY(y1);
  const sx2 = toSvgX(x2);
  const sy2 = toSvgY(y2);
  const dx = sx2 - sx1;
  const dy = sy2 - sy1;
  const dist = Math.hypot(dx, dy);

  if (dist < 1.5) return '';

  // Subtle natural arc for runs and passes so overlapping lanes remain legible
  if (routeType === 'run' || routeType === 'press') {
    const nx = -dy / dist;
    const ny = dx / dist;
    const curveOffset = Math.min(8, dist * 0.16) * (x1 <= 50 ? -1 : 1);
    const cx = (sx1 + sx2) / 2 + nx * curveOffset;
    const cy = (sy1 + sy2) / 2 + ny * curveOffset;
    return `M ${sx1.toFixed(2)} ${sy1.toFixed(2)} Q ${cx.toFixed(2)} ${cy.toFixed(2)} ${sx2.toFixed(2)} ${sy2.toFixed(2)}`;
  }

  return `M ${sx1.toFixed(2)} ${sy1.toFixed(2)} L ${sx2.toFixed(2)} ${sy2.toFixed(2)}`;
}

export const TacticsPitchBoard: React.FC<TacticsPitchBoardProps> = ({
  format,
  boardLabel,
  tokens,
  opponentTokens = [],
  showOpponent = false,
  interactiveOpponents = false,
  selectedOpponentSlotId = null,
  onSelectOpponentSlot,
  onMoveOpponent,
  onRemoveOpponent,
  onToggleShowOpponent,
  showHeatmap = false,
  heatmapCells = [],
  trainerAdjustments = [],
  flaggedSlotIds = [],
  ballStart,
  ballEnd,
  selectedSlotId,
  dragMode,
  activeStepFilter,
  previewProgress,
  onSelectSlot,
  onMoveToken,
  onRemoveToken,
  onMoveBall,
  onDropFromPile,
  pendingPlacementLabel = null,
  onTapEmptyPitch,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [isDragOverPitch, setIsDragOverPitch] = useState(false);
  const [isDraggingOutside, setIsDraggingOutside] = useState(false);
  const [draggingTarget, setDraggingTarget] = useState<
    | { type: 'token'; slotId: string; kind: 'current' | 'phantom' }
    | { type: 'opponent'; slotId: string }
    | { type: 'ball'; kind: 'start' | 'end' }
    | null
  >(null);

  const canDragRemoveTarget = (
    target:
      | { type: 'token'; slotId: string; kind: 'current' | 'phantom' }
      | { type: 'opponent'; slotId: string }
      | { type: 'ball'; kind: 'start' | 'end' }
      | null
  ): boolean => {
    if (!target) return false;
    if (target.type === 'token' && target.kind === 'current' && onRemoveToken) return true;
    if (target.type === 'opponent' && onRemoveOpponent) return true;
    return false;
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingTarget || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const removable = canDragRemoveTarget(draggingTarget);
    const outside = removable && isPointerOutsidePitch(e.clientX, e.clientY, rect);
    if (outside !== isDraggingOutside) {
      setIsDraggingOutside(outside);
    }
    if (outside) return;

    const { x, y } = fromSvgCoords(e.clientX, e.clientY, rect);

    if (draggingTarget.type === 'token') {
      onMoveToken(draggingTarget.slotId, draggingTarget.kind, x, y);
    } else if (draggingTarget.type === 'opponent' && onMoveOpponent) {
      onMoveOpponent(draggingTarget.slotId, x, y);
    } else if (draggingTarget.type === 'ball' && onMoveBall) {
      onMoveBall(draggingTarget.kind, x, y);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draggingTarget) return;
    if (svgRef.current && canDragRemoveTarget(draggingTarget)) {
      const rect = svgRef.current.getBoundingClientRect();
      if (isPointerOutsidePitch(e.clientX, e.clientY, rect)) {
        if (draggingTarget.type === 'token' && onRemoveToken) {
          onRemoveToken(draggingTarget.slotId);
        } else if (draggingTarget.type === 'opponent' && onRemoveOpponent) {
          onRemoveOpponent(draggingTarget.slotId);
        }
      }
    }
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    setDraggingTarget(null);
    setIsDraggingOutside(false);
  };

  const startDrag = (
    e: React.PointerEvent,
    target:
      | { type: 'token'; slotId: string; kind: 'current' | 'phantom' }
      | { type: 'opponent'; slotId: string }
      | { type: 'ball'; kind: 'start' | 'end' }
  ) => {
    e.stopPropagation();
    if (target.type === 'token') {
      onSelectSlot(target.slotId);
    } else if (target.type === 'opponent' && onSelectOpponentSlot) {
      onSelectOpponentSlot(target.slotId);
    }
    setDraggingTarget(target);
    setIsDraggingOutside(false);
    try {
      svgRef.current?.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!onTapEmptyPitch || !svgRef.current || draggingTarget) return;
    const rect = svgRef.current.getBoundingClientRect();
    const { x, y } = fromSvgCoords(e.clientX, e.clientY, rect);
    onTapEmptyPitch(x, y);
  };

  const handleDragOver = (e: React.DragEvent<SVGSVGElement>) => {
    if (!onDropFromPile) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!isDragOverPitch) setIsDragOverPitch(true);
  };

  const handleDragLeave = () => {
    if (isDragOverPitch) setIsDragOverPitch(false);
  };

  const handleDrop = (e: React.DragEvent<SVGSVGElement>) => {
    if (!onDropFromPile || !svgRef.current) return;
    e.preventDefault();
    setIsDragOverPitch(false);
    const rawPayload =
      e.dataTransfer.getData('application/x-touchline-pile') ||
      e.dataTransfer.getData('text/plain');
    if (!rawPayload) return;
    try {
      const parsed = JSON.parse(rawPayload) as { kind: 'player' | 'opponent'; id: string };
      if (!parsed || (parsed.kind !== 'player' && parsed.kind !== 'opponent') || !parsed.id) {
        return;
      }
      const rect = svgRef.current.getBoundingClientRect();
      const { x, y } = fromSvgCoords(e.clientX, e.clientY, rect);
      onDropFromPile(parsed, x, y);
    } catch {}
  };

  const visibleTokens = tokens.filter(
    (t) => activeStepFilter === 0 || t.stepOrder === activeStepFilter
  );

  // Interpolate ball position during execution preview
  const ballCurrentX =
    ballEnd && previewProgress > 0
      ? ballStart.x + (ballEnd.x - ballStart.x) * previewProgress
      : ballStart.x;
  const ballCurrentY =
    ballEnd && previewProgress > 0
      ? ballStart.y + (ballEnd.y - ballStart.y) * previewProgress
      : ballStart.y;

  const isCompact11 = format === '11v11';
  const tokenR = isCompact11 ? 3.7 : 4.2;
  const phantomR = isCompact11 ? 3.8 : 4.3;
  const pillW = isCompact11 ? 13.4 : 15;
  const pillH = isCompact11 ? 3.3 : 3.6;

  return (
    <div className="bg-neutral-950 dark:bg-black border border-neutral-300 dark:border-neutral-800 rounded-2xl p-2.5 sm:p-3 select-none">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5 px-1">
        <div className="flex items-center gap-2">
          <span className="text-[10px] font-black uppercase tracking-widest text-neutral-300">
            {boardLabel || `${format} Tactical Pitch`}
          </span>
          <span className="text-[10px] font-mono text-neutral-500">
            Attack ↑
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden sm:inline text-[10px] font-mono text-neutral-400">
            {isDraggingOutside
              ? 'Release outside board to remove'
              : pendingPlacementLabel
                ? `Click pitch to place ${pendingPlacementLabel}`
                : onRemoveToken
                  ? 'Drag off pitch to remove'
                  : `Drag ${dragMode === 'phantom' ? 'phantom targets' : 'player icons'}`}
          </span>
          {onToggleShowOpponent && (
            <button
              type="button"
              data-testid="pitch-toggle-opponents"
              aria-pressed={showOpponent}
              onClick={onToggleShowOpponent}
              className={`px-2 py-1 rounded-lg border text-[10px] font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer transition-colors ${
                showOpponent
                  ? 'bg-slate-800 text-slate-100 border-slate-500'
                  : 'bg-neutral-900 text-neutral-300 border-neutral-700 hover:border-neutral-500'
              }`}
            >
              {showOpponent ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
              {showOpponent ? 'Hide Opponents' : 'Show Opponents'}
            </button>
          )}
        </div>
      </div>

      <div className="relative w-full max-w-[390px] mx-auto">
        {isDraggingOutside && (
          <div
            data-testid="pitch-remove-indicator"
            className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 z-10 px-3 py-1 rounded-lg bg-white text-black text-[10px] font-black uppercase tracking-wider shadow-lg border border-black"
          >
            Release to Remove from Board
          </div>
        )}
        <svg
          ref={svgRef}
          data-testid="tactics-pitch-svg"
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          aria-label="Interactive Tactical Coach Board"
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onClick={handleSvgClick}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`w-full h-auto block rounded-xl border bg-[#0b0b0b] touch-none transition-colors ${
            isDraggingOutside
              ? 'border-white ring-2 ring-white/60 border-dashed'
              : isDragOverPitch
                ? 'border-white ring-2 ring-white/40'
                : pendingPlacementLabel
                  ? 'border-neutral-400 cursor-crosshair'
                  : 'border-neutral-800'
          }`}
        >
          <defs>
            {/* Monochrome / Slate Thermal Heatmap Gradients */}
            <radialGradient id="heatmap-low" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#64748b" stopOpacity="0.48" />
              <stop offset="60%" stopColor="#475569" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#475569" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="heatmap-mid" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#cbd5e1" stopOpacity="0.62" />
              <stop offset="55%" stopColor="#94a3b8" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#64748b" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="heatmap-high" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.78" />
              <stop offset="45%" stopColor="#e2e8f0" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#94a3b8" stopOpacity="0" />
            </radialGradient>
            {/* Arrowhead markers */}
            <marker
              id="arrow-solid"
              viewBox="0 0 8 8"
              refX="6.5"
              refY="4"
              markerWidth="4.2"
              markerHeight="4.2"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 7 4 L 0 7 z" fill="#ffffff" />
            </marker>
            <marker
              id="arrow-muted"
              viewBox="0 0 8 8"
              refX="6.5"
              refY="4"
              markerWidth="4"
              markerHeight="4"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 7 4 L 0 7 z" fill="#a3a3a3" />
            </marker>
            <marker
              id="arrow-press"
              viewBox="0 0 8 8"
              refX="6.5"
              refY="4"
              markerWidth="4.5"
              markerHeight="4.5"
              orient="auto-start-reverse"
            >
              <path d="M 0 0.8 L 7.5 4 L 0 7.2 L 1.8 4 z" fill="#ffffff" />
            </marker>
          </defs>

          {/* Subtle pitch mowing stripes */}
          {[0, 1, 2, 3, 4, 5, 6, 7].map((idx) => (
            <rect
              key={idx}
              x={0}
              y={idx * (VIEW_H / 8)}
              width={VIEW_W}
              height={VIEW_H / 8}
              fill={idx % 2 === 0 ? '#0c0c0c' : '#111111'}
            />
          ))}

          {/* Layer -1: Historical Pattern Player Movement Heatmap */}
          {showHeatmap && heatmapCells.length > 0 && (
            <g data-testid="pitch-heatmap-layer" className="pointer-events-none">
              {heatmapCells.map((cell) => {
                const cx = toSvgX(cell.x);
                const cy = toSvgY(cell.y);
                const radius = 8 + cell.intensity * 6.5;
                const fillId =
                  cell.intensity >= 0.72
                    ? 'url(#heatmap-high)'
                    : cell.intensity >= 0.44
                      ? 'url(#heatmap-mid)'
                      : 'url(#heatmap-low)';
                return (
                  <g key={cell.id}>
                    <circle
                      cx={cx}
                      cy={cy}
                      r={radius}
                      fill={fillId}
                      opacity={0.42 + cell.intensity * 0.5}
                    />
                    {cell.intensity >= 0.78 && (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={radius * 0.45}
                        fill="none"
                        stroke="#ffffff"
                        strokeOpacity={0.28}
                        strokeWidth="0.3"
                        strokeDasharray="0.9 0.9"
                      />
                    )}
                  </g>
                );
              })}
            </g>
          )}

          {/* Subtle tactical vertical third/half-space guides */}
          <line x1={22} y1={4} x2={22} y2={VIEW_H - 4} stroke="#1f1f1f" strokeWidth="0.35" strokeDasharray="1.5 2" />
          <line x1={38} y1={4} x2={38} y2={VIEW_H - 4} stroke="#1f1f1f" strokeWidth="0.35" strokeDasharray="1.5 2" />
          <line x1={62} y1={4} x2={62} y2={VIEW_H - 4} stroke="#1f1f1f" strokeWidth="0.35" strokeDasharray="1.5 2" />
          <line x1={78} y1={4} x2={78} y2={VIEW_H - 4} stroke="#1f1f1f" strokeWidth="0.35" strokeDasharray="1.5 2" />

          {/* Pitch Perimeter & Markings */}
          <rect
            x={4}
            y={4}
            width={VIEW_W - 8}
            height={VIEW_H - 8}
            fill="none"
            stroke="#404040"
            strokeWidth="0.6"
          />
          {/* Halfway line & center circle */}
          <line x1={4} y1={VIEW_H / 2} x2={VIEW_W - 4} y2={VIEW_H / 2} stroke="#404040" strokeWidth="0.5" />
          <circle cx={VIEW_W / 2} cy={VIEW_H / 2} r={11.5} fill="none" stroke="#404040" strokeWidth="0.5" />
          <circle cx={VIEW_W / 2} cy={VIEW_H / 2} r={0.8} fill="#525252" />

          {/* Top Opponent Penalty Box (Attack Target) */}
          <rect x={24} y={4} width={52} height={19} fill="none" stroke="#404040" strokeWidth="0.55" />
          <rect x={37} y={4} width={26} height={7} fill="none" stroke="#404040" strokeWidth="0.5" />
          <rect x={44} y={2} width={12} height={2} fill="none" stroke="#737373" strokeWidth="0.6" />
          <circle cx={VIEW_W / 2} cy={17} r={0.65} fill="#525252" />

          {/* Bottom Own Penalty Box */}
          <rect x={24} y={VIEW_H - 23} width={52} height={19} fill="none" stroke="#404040" strokeWidth="0.55" />
          <rect x={37} y={VIEW_H - 11} width={26} height={7} fill="none" stroke="#404040" strokeWidth="0.5" />
          <rect x={44} y={VIEW_H - 4} width={12} height={2} fill="none" stroke="#737373" strokeWidth="0.6" />
          <circle cx={VIEW_W / 2} cy={VIEW_H - 17} r={0.65} fill="#525252" />

          {/* Layer 0: Opponent Markers (Ghost Shape or Interactive Placed Set) */}
          {showOpponent &&
            opponentTokens.map((opp) => {
              const ox = toSvgX(opp.x);
              const oy = toSvgY(opp.y);
              const r = interactiveOpponents ? 3.5 : isCompact11 ? 2.6 : 2.9;
              const isOppSelected = interactiveOpponents && opp.slotId === selectedOpponentSlotId;
              const isBlocked =
                !interactiveOpponents &&
                tokens.some(
                  (t) =>
                    Math.hypot(t.x - opp.x, t.y - opp.y) < 7.5 ||
                    Math.hypot(t.targetX - opp.x, t.targetY - opp.y) < 7.0
                );
              return (
                <g
                  key={opp.slotId}
                  data-testid={`opponent-token-${opp.slotId}`}
                  onPointerDown={
                    interactiveOpponents
                      ? (e) => startDrag(e, { type: 'opponent', slotId: opp.slotId })
                      : undefined
                  }
                  className={
                    interactiveOpponents
                      ? 'cursor-grab active:cursor-grabbing'
                      : 'pointer-events-none'
                  }
                  opacity={
                    isDraggingOutside &&
                    draggingTarget?.type === 'opponent' &&
                    draggingTarget.slotId === opp.slotId
                      ? 0.25
                      : isBlocked
                        ? 0.2
                        : interactiveOpponents
                          ? 0.95
                          : 0.72
                  }
                >
                  {isOppSelected && (
                    <circle
                      cx={ox}
                      cy={oy}
                      r={r + 1.4}
                      fill="none"
                      stroke="#cbd5e1"
                      strokeWidth="0.55"
                    />
                  )}
                  <circle
                    cx={ox}
                    cy={oy}
                    r={r}
                    fill="#1e293b"
                    fillOpacity={interactiveOpponents ? 0.92 : 0.62}
                    stroke={isOppSelected ? '#ffffff' : '#64748b'}
                    strokeWidth={interactiveOpponents ? '0.6' : '0.45'}
                  />
                  <text
                    x={ox}
                    y={oy + (interactiveOpponents ? 0.9 : 0.75)}
                    textAnchor="middle"
                    fontSize={interactiveOpponents ? '2.2' : isCompact11 ? '1.75' : '1.95'}
                    fontWeight="800"
                    fill="#e2e8f0"
                    fontFamily="ui-monospace, monospace"
                  >
                    {opp.label.slice(0, 3)}
                  </text>
                </g>
              );
            })}

          {/* Ball Trajectory Vector */}
          {ballEnd && (
            <line
              x1={toSvgX(ballStart.x)}
              y1={toSvgY(ballStart.y)}
              x2={toSvgX(ballEnd.x)}
              y2={toSvgY(ballEnd.y)}
              stroke="#d4d4d4"
              strokeWidth="0.7"
              strokeDasharray="1.5 1.5"
              markerEnd="url(#arrow-solid)"
            />
          )}

          {/* Layer 1: Route Vectors from Start to Phantom Target */}
          {visibleTokens.map((tok) => {
            const pathD = buildRoutePath(tok.x, tok.y, tok.targetX, tok.targetY, tok.routeType);
            if (!pathD) return null;
            const isSelected = tok.slotId === selectedSlotId;
            const strokeColor = isSelected ? '#ffffff' : tok.routeType === 'cover' ? '#737373' : '#bdbdbd';
            const dash =
              tok.routeType === 'pass'
                ? undefined
                : tok.routeType === 'cover'
                  ? '1 1.6'
                  : tok.routeType === 'press'
                    ? '2.4 1.1'
                    : '2.2 1.6';
            const marker =
              tok.routeType === 'press'
                ? 'url(#arrow-press)'
                : isSelected || tok.routeType === 'pass'
                  ? 'url(#arrow-solid)'
                  : 'url(#arrow-muted)';

            return (
              <path
                key={`route-${tok.slotId}`}
                d={pathD}
                fill="none"
                stroke={strokeColor}
                strokeWidth={isSelected ? 0.95 : tok.routeType === 'press' ? 0.85 : 0.65}
                strokeDasharray={dash}
                markerEnd={marker}
                opacity={isSelected ? 0.95 : 0.78}
              />
            );
          })}

          {/* Layer 2: Semi-Solid Phantom Placements (Target Destinations) */}
          {visibleTokens.map((tok) => {
            const dist = Math.hypot(tok.targetX - tok.x, tok.targetY - tok.y);
            if (dist < 1.8) return null;
            if (tok.role === 'GK' && dist < 6.5 && tok.slotId !== selectedSlotId && dragMode !== 'phantom') {
              return null;
            }
            const px = toSvgX(tok.targetX);
            const py = toSvgY(tok.targetY);
            const isSelected = tok.slotId === selectedSlotId;
            const badgeOffset = phantomR - 0.7;

            return (
              <g
                key={`phantom-${tok.slotId}`}
                data-testid={`phantom-token-${tok.slotId}`}
                onPointerDown={(e) => startDrag(e, { type: 'token', slotId: tok.slotId, kind: 'phantom' })}
                className="cursor-grab active:cursor-grabbing"
              >
                {/* Critic warning halo when spacing/stamina issue affects this target */}
                {flaggedSlotIds.includes(tok.slotId) && (
                  <circle
                    cx={px}
                    cy={py}
                    r={phantomR + 1.4}
                    fill="none"
                    stroke="#a3a3a3"
                    strokeWidth="0.5"
                    strokeDasharray="1 1"
                  />
                )}
                {/* Outer dashed phantom halo */}
                <circle
                  cx={px}
                  cy={py}
                  r={isSelected ? phantomR + 0.6 : phantomR}
                  fill="#ffffff"
                  fillOpacity={isSelected ? 0.24 : 0.16}
                  stroke="#ffffff"
                  strokeOpacity={isSelected ? 0.9 : 0.68}
                  strokeWidth={isSelected ? 0.75 : 0.55}
                  strokeDasharray="1.8 1.2"
                />
                {/* Semi-solid inner core */}
                <circle
                  cx={px}
                  cy={py}
                  r={phantomR - 1.1}
                  fill="#ffffff"
                  fillOpacity={0.34}
                />
                <text
                  x={px}
                  y={py + 1.05}
                  textAnchor="middle"
                  fontSize={isCompact11 ? '2.8' : '3.1'}
                  fontWeight="800"
                  fill="#ffffff"
                  fillOpacity={0.92}
                  fontFamily="ui-monospace, monospace"
                >
                  {tok.shirtNumber}
                </text>
                {/* Step wave badge */}
                <circle
                  cx={px + badgeOffset}
                  cy={py - badgeOffset}
                  r={1.6}
                  fill="#171717"
                  stroke="#a3a3a3"
                  strokeWidth="0.38"
                />
                <text
                  x={px + badgeOffset}
                  y={py - badgeOffset + 0.85}
                  textAnchor="middle"
                  fontSize="2.05"
                  fontWeight="900"
                  fill="#ffffff"
                  fontFamily="ui-monospace, monospace"
                >
                  {tok.stepOrder}
                </text>
              </g>
            );
          })}

          {/* Layer 2B: AI Tactical Trainer Proposed Phantom Adjustments Preview */}
          {trainerAdjustments.map((adj) => {
            const tok = tokens.find((t) => t.slotId === adj.slotId);
            if (!tok) return null;
            const curX = toSvgX(tok.targetX);
            const curY = toSvgY(tok.targetY);
            const nextX = toSvgX(adj.targetX);
            const nextY = toSvgY(adj.targetY);
            return (
              <g
                key={`trainer-adj-${adj.slotId}`}
                data-testid={`trainer-preview-${adj.slotId}`}
                className="pointer-events-none"
              >
                <line
                  x1={curX}
                  y1={curY}
                  x2={nextX}
                  y2={nextY}
                  stroke="#e2e8f0"
                  strokeWidth="0.6"
                  strokeDasharray="1.1 0.9"
                  opacity={0.9}
                />
                <circle
                  cx={nextX}
                  cy={nextY}
                  r={phantomR + 0.5}
                  fill="#ffffff"
                  fillOpacity={0.14}
                  stroke="#ffffff"
                  strokeWidth="0.68"
                  strokeDasharray="1.4 0.8"
                />
                <text
                  x={nextX}
                  y={nextY + 0.95}
                  textAnchor="middle"
                  fontSize={isCompact11 ? '2.5' : '2.7'}
                  fontWeight="900"
                  fill="#ffffff"
                  fontFamily="ui-monospace, monospace"
                >
                  {tok.shirtNumber}
                </text>
              </g>
            );
          })}

          {/* Layer 3: Phantom Ball Destination */}
          {ballEnd && (
            <g
              onPointerDown={(e) => startDrag(e, { type: 'ball', kind: 'end' })}
              className="cursor-grab active:cursor-grabbing"
            >
              <circle
                cx={toSvgX(ballEnd.x)}
                cy={toSvgY(ballEnd.y)}
                r={2.2}
                fill="#ffffff"
                fillOpacity={0.25}
                stroke="#ffffff"
                strokeWidth="0.45"
                strokeDasharray="1 1"
              />
            </g>
          )}

          {/* Layer 4: Solid Active Player Tokens (Interpolated if previewProgress > 0) */}
          {tokens.map((tok) => {
            const stepActive = activeStepFilter === 0 || tok.stepOrder <= activeStepFilter;
            const moveFactor = stepActive ? previewProgress : 0;
            const drawX = tok.x + (tok.targetX - tok.x) * moveFactor;
            const drawY = tok.y + (tok.targetY - tok.y) * moveFactor;
            const sx = toSvgX(drawX);
            const sy = toSvgY(drawY);
            const isSelected = tok.slotId === selectedSlotId;
            const isGk = tok.role === 'GK';

            return (
              <g
                key={`token-${tok.slotId}`}
                data-testid={`pitch-token-${tok.slotId}`}
                onPointerDown={(e) =>
                  startDrag(e, {
                    type: 'token',
                    slotId: tok.slotId,
                    kind: dragMode === 'phantom' ? 'phantom' : 'current',
                  })
                }
                className="cursor-grab active:cursor-grabbing"
                opacity={
                  isDraggingOutside &&
                  draggingTarget?.type === 'token' &&
                  draggingTarget.slotId === tok.slotId
                    ? 0.28
                    : activeStepFilter !== 0 && tok.stepOrder !== activeStepFilter
                      ? 0.65
                      : 1
                }
              >
                {isSelected && (
                  <circle
                    cx={sx}
                    cy={sy}
                    r={tokenR + 1.5}
                    fill="none"
                    stroke="#ffffff"
                    strokeWidth="0.6"
                    strokeOpacity="0.9"
                  />
                )}
                <circle
                  cx={sx}
                  cy={sy}
                  r={tokenR}
                  fill={isGk ? '#262626' : '#ffffff'}
                  stroke={isGk ? '#ffffff' : '#0a0a0a'}
                  strokeWidth="0.7"
                />
                <text
                  x={sx}
                  y={sy + (isCompact11 ? 1.05 : 1.2)}
                  textAnchor="middle"
                  fontSize={isCompact11 ? '3.05' : '3.4'}
                  fontWeight="900"
                  fill={isGk ? '#ffffff' : '#000000'}
                  fontFamily="ui-monospace, monospace"
                >
                  {tok.shirtNumber}
                </text>
                {/* Compact name tag below token */}
                <rect
                  x={sx - pillW / 2}
                  y={sy + tokenR + 0.65}
                  width={pillW}
                  height={pillH}
                  rx={1.05}
                  fill="#0a0a0a"
                  fillOpacity={0.88}
                  stroke={isSelected ? '#ffffff' : '#262626'}
                  strokeWidth="0.3"
                />
                <text
                  x={sx}
                  y={sy + tokenR + pillH - 0.35}
                  textAnchor="middle"
                  fontSize={isCompact11 ? '2.2' : '2.45'}
                  fontWeight="700"
                  fill="#f5f5f5"
                  fontFamily="ui-sans-serif, system-ui, sans-serif"
                >
                  {tok.label.slice(0, 9)}
                </text>
              </g>
            );
          })}

          {/* Layer 5: Current Ball Marker */}
          <g
            onPointerDown={(e) => startDrag(e, { type: 'ball', kind: 'start' })}
            className="cursor-grab active:cursor-grabbing"
          >
            <circle
              cx={toSvgX(ballCurrentX)}
              cy={toSvgY(ballCurrentY)}
              r={2.1}
              fill="#ffffff"
              stroke="#000000"
              strokeWidth="0.65"
            />
            <circle cx={toSvgX(ballCurrentX)} cy={toSvgY(ballCurrentY)} r={0.75} fill="#000000" />
          </g>
        </svg>
      </div>

      {/* Monochrome Legend */}
      <div className="mt-2.5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[10px] text-neutral-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-white border border-black inline-block" />
          Start Position
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-white/30 border border-dashed border-white/80 inline-block" />
          Phantom Destination
        </span>
        {showOpponent && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-slate-800 border border-slate-500 inline-block" />
            {interactiveOpponents ? 'Opponent Marker' : 'Opponent Shape'}
          </span>
        )}
        {showHeatmap && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-gradient-to-tr from-slate-600 via-slate-300 to-white inline-block" />
            Pattern Heat
          </span>
        )}
        {trainerAdjustments.length > 0 && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-white/15 border border-dashed border-white inline-block" />
            Trainer Preview
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 border-t border-dashed border-neutral-300 inline-block" />
          Run / Press
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-4 border-t border-solid border-white inline-block" />
          Pass Line
        </span>
      </div>
    </div>
  );
};
