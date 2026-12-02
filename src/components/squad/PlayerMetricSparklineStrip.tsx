import React from 'react';
import { PlayerMetricSparkline } from '../../utils/squadSparkline';

interface PlayerMetricSparklineStripProps {
  sparkline: PlayerMetricSparkline;
  playerName: string;
}

export const PlayerMetricSparklineStrip: React.FC<PlayerMetricSparklineStripProps> = ({
  sparkline,
  playerName,
}) => {
  const { activity, points, sessionsCount, latestFormatted, latestDateShort, deltaFormatted, direction } =
    sparkline;

  const svgW = 116;
  const svgH = 32;
  const padX = 8;
  const padY = 5;
  const plotW = svgW - padX * 2;
  const plotH = svgH - padY * 2;

  const coords = points.map((pt) => ({
    x: padX + pt.xRatio * plotW,
    y: padY + (1 - pt.yRatio) * plotH,
    pt,
  }));

  const polylinePoints = coords
    .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(' ');

  const areaPoints =
    coords.length >= 2
      ? `${coords[0].x.toFixed(1)},${(padY + plotH).toFixed(1)} ${polylinePoints} ${coords[
          coords.length - 1
        ].x.toFixed(1)},${(padY + plotH).toFixed(1)}`
      : '';

  const directionArrow =
    direction === 'improved' || direction === 'declined'
      ? activity.winningRule === 'lower_is_better'
        ? direction === 'improved'
          ? '▼'
          : '▲'
        : direction === 'improved'
          ? '▲'
          : '▼'
      : '';

  return (
    <div
      data-testid={`player-sparkline-${playerName.toLowerCase().replace(/[^a-z0-9]/g, '_')}`}
      className="pt-2.5 border-t border-neutral-100 dark:border-neutral-800/80 flex items-center justify-between gap-2.5"
    >
      {/* Left: Metric Name & Window Count */}
      <div className="min-w-0 flex-1">
        <div className="text-[11px] font-bold text-neutral-700 dark:text-neutral-300 truncate">
          {activity.name}
        </div>
        <div className="text-[10px] font-mono text-neutral-500 dark:text-neutral-400 tabular-nums truncate">
          {sessionsCount === 0
            ? 'No recorded sessions'
            : `Last ${sessionsCount} ${sessionsCount === 1 ? 'session' : 'sessions'}`}
        </div>
      </div>

      {/* Center: Inline Grayscale SVG Sparkline */}
      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        className="w-[112px] h-[30px] shrink-0 overflow-visible"
        role="img"
        aria-label={
          sessionsCount === 0
            ? `${playerName} ${activity.name} trend: no recorded sessions`
            : `${playerName} ${activity.name} last ${sessionsCount} sessions sparkline, latest ${latestFormatted}`
        }
      >
        <line
          x1={padX}
          y1={padY + plotH}
          x2={svgW - padX}
          y2={padY + plotH}
          strokeDasharray={points.length === 0 ? '3 3' : undefined}
          className="stroke-neutral-200 dark:stroke-neutral-800"
          strokeWidth="1"
        />

        {areaPoints && (
          <polygon
            points={areaPoints}
            className="fill-neutral-200/60 dark:fill-neutral-800/55"
          />
        )}

        {coords.length >= 2 && (
          <polyline
            fill="none"
            points={polylinePoints}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-black dark:stroke-white"
          />
        )}

        {coords.map((c, idx) => {
          const isLatest = idx === coords.length - 1;
          return (
            <circle
              key={`${c.pt.sessionId}_${idx}`}
              cx={c.x}
              cy={c.y}
              r={isLatest ? 3.2 : 2.3}
              strokeWidth="1.5"
              className={
                isLatest
                  ? 'fill-black dark:fill-white stroke-white dark:stroke-neutral-900'
                  : 'fill-white dark:fill-neutral-900 stroke-black dark:stroke-white'
              }
            >
              <title>{`${c.pt.shortDate} · ${c.pt.sessionTitle}: ${c.pt.formattedValue}`}</title>
            </circle>
          );
        })}
      </svg>

      {/* Right: Latest Score & Trend Delta */}
      <div className="text-right shrink-0 min-w-[60px]">
        <div className="text-xs font-black font-mono tabular-nums text-black dark:text-white leading-tight">
          {latestFormatted || '—'}
        </div>
        {deltaFormatted ? (
          <span
            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-mono font-bold tabular-nums mt-0.5 ${
              direction === 'improved'
                ? 'bg-black text-white dark:bg-white dark:text-black'
                : 'bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
            }`}
          >
            {directionArrow && <span aria-hidden="true">{directionArrow}</span>}
            <span>{deltaFormatted}</span>
          </span>
        ) : latestDateShort ? (
          <div className="text-[10px] font-mono text-neutral-500 tabular-nums mt-0.5">
            {latestDateShort}
          </div>
        ) : (
          <div className="text-[10px] font-mono text-neutral-400 dark:text-neutral-600 mt-0.5">
            No data
          </div>
        )}
      </div>
    </div>
  );
};
