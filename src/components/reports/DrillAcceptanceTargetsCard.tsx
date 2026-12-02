import React from 'react';
import {
  AcceptanceTargetMode,
  DrillAcceptanceChartPanel,
} from '../../utils/reportsMath';
import { Target } from 'lucide-react';

interface DrillAcceptanceTargetsCardProps {
  teamLabel: string;
  periodLabel: string;
  panels: DrillAcceptanceChartPanel[];
  targetMode: AcceptanceTargetMode;
  defaultCutoffPercent: number;
  cutoffPercentByActivity: Record<string, number>;
  onChangeTargetMode: (mode: AcceptanceTargetMode) => void;
  onChangeDefaultCutoff: (pct: number) => void;
  onChangeActivityCutoff: (activityId: string, pct: number) => void;
  onSelectPlayer: (playerId: string) => void;
}

const CUTOFF_OPTIONS = [95, 90, 85, 80, 75, 70, 60];
const QUICK_PRESETS = [95, 90, 80, 70];

const AcceptanceBarPanelChart: React.FC<{
  panel: DrillAcceptanceChartPanel;
  onSelectPlayer: (playerId: string) => void;
}> = ({ panel, onSelectPlayer }) => {
  const svgW = 390;
  const padLeft = 104;
  const padRight = 44;
  const padTop = 8;
  const padBottom = 38;
  const rowH = 22;
  const barH = 14;
  const plotH = Math.max(panel.bars.length * rowH, rowH);
  const svgH = padTop + plotH + padBottom;
  const plotW = svgW - padLeft - padRight;
  const safeMax = Math.max(panel.axisMax, 1);

  const xForScale = (scaleVal: number) => {
    const ratio = Math.max(0, Math.min(1.06, scaleVal / safeMax));
    return padLeft + ratio * plotW;
  };

  const thresholdX =
    panel.thresholdScaleValue !== null ? xForScale(panel.thresholdScaleValue) : null;

  return (
    <div className="w-full overflow-hidden">
      <svg
        viewBox={`0 0 ${svgW} ${svgH}`}
        className="w-full h-auto block select-none text-black dark:text-white print:text-black"
        role="img"
        aria-label={`${panel.activity.name} drill acceptance targets chart`}
      >
        {/* Plot Area Background */}
        <rect
          x={padLeft}
          y={padTop}
          width={plotW}
          height={plotH}
          className="fill-white dark:fill-neutral-900 print:fill-white"
        />

        {/* Vertical Gridlines & Bottom X-Axis Ticks */}
        {panel.axisTicks.map((tickVal) => {
          const x = xForScale(tickVal);
          return (
            <g key={tickVal}>
              <line
                x1={x}
                y1={padTop}
                x2={x}
                y2={padTop + plotH}
                className="stroke-neutral-200 dark:stroke-neutral-800 print:stroke-neutral-200"
                strokeWidth="1"
              />
              <text
                x={x}
                y={padTop + plotH + 14}
                textAnchor="middle"
                className="fill-neutral-600 dark:fill-neutral-400 print:fill-neutral-700 text-[9.5px] font-mono tabular-nums"
              >
                {tickVal}
              </text>
            </g>
          );
        })}

        {/* Ranked Horizontal Player Bars */}
        {panel.bars.map((bar, idx) => {
          const rowTop = padTop + idx * rowH;
          const barY = rowTop + (rowH - barH) / 2;
          const barEndX = xForScale(bar.scaleValue);
          const barWidth = Math.max(2.5, barEndX - padLeft);
          const labelY = rowTop + rowH / 2 + 3.2;

          return (
            <g
              key={bar.player.id}
              role="button"
              tabIndex={0}
              onClick={() => onSelectPlayer(bar.player.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectPlayer(bar.player.id);
                }
              }}
              className="cursor-pointer group focus:outline-none"
            >
              <title>
                {`${bar.displayLabel} (${bar.player.name}): ${bar.formattedValue} · ${
                  bar.meetsCutoff ? 'Meets cutoff' : 'Below cutoff'
                } (${bar.deltaToThresholdFormatted}). Click to open Player Report.`}
              </title>

              {/* Transparent full-row hit target */}
              <rect
                x={0}
                y={rowTop}
                width={svgW}
                height={rowH}
                fill="transparent"
                className="group-hover:fill-neutral-100/70 dark:group-hover:fill-neutral-800/60"
              />

              {/* Left Player Label (#Shirt LastName) */}
              <text
                x={padLeft - 7}
                y={labelY}
                textAnchor="end"
                className={`text-[10px] font-sans ${
                  bar.meetsCutoff
                    ? 'fill-black dark:fill-white print:fill-black font-bold'
                    : 'fill-neutral-600 dark:fill-neutral-400 print:fill-neutral-700 font-medium'
                }`}
              >
                {bar.displayLabel.length > 16
                  ? `${bar.displayLabel.slice(0, 15)}…`
                  : bar.displayLabel}
              </text>

              {/* Horizontal Bar */}
              <rect
                x={padLeft}
                y={barY}
                width={barWidth}
                height={barH}
                rx={1.5}
                className={
                  bar.meetsCutoff
                    ? 'fill-neutral-950 dark:fill-white print:fill-neutral-900 group-hover:opacity-80 transition-opacity'
                    : 'fill-neutral-400 dark:fill-neutral-600 print:fill-neutral-400 group-hover:opacity-80 transition-opacity'
                }
              />
            </g>
          );
        })}

        {/* Vertical Acceptance Threshold Dashed Line (Rendered behind numeric value halos) */}
        {thresholdX !== null && (
          <line
            x1={thresholdX}
            y1={padTop - 2}
            x2={thresholdX}
            y2={padTop + plotH + 2}
            strokeDasharray="5 4"
            strokeWidth="1.75"
            className="stroke-black dark:stroke-white print:stroke-black pointer-events-none"
          />
        )}

        {/* Numeric Value Labels on Top Layer with Background Halo */}
        {panel.bars.map((bar, idx) => {
          const rowTop = padTop + idx * rowH;
          const barEndX = xForScale(bar.scaleValue);
          const labelY = rowTop + rowH / 2 + 3.2;
          return (
            <text
              key={`${bar.player.id}-val`}
              x={barEndX + 5}
              y={labelY}
              textAnchor="start"
              paintOrder="stroke"
              strokeWidth="3.5"
              className={`text-[9.5px] font-mono tabular-nums font-bold stroke-white dark:stroke-neutral-900 print:stroke-white pointer-events-none ${
                bar.meetsCutoff
                  ? 'fill-black dark:fill-white print:fill-black'
                  : 'fill-neutral-700 dark:fill-neutral-300 print:fill-neutral-800'
              }`}
            >
              {bar.formattedValue}
            </text>
          );
        })}

        {/* X-Axis Baseline */}
        <line
          x1={padLeft}
          y1={padTop + plotH}
          x2={padLeft + plotW}
          y2={padTop + plotH}
          className="stroke-neutral-300 dark:stroke-neutral-700 print:stroke-neutral-400"
          strokeWidth="1"
        />

        {/* Unit & Direction Label */}
        <text
          x={padLeft + plotW / 2}
          y={svgH - 6}
          textAnchor="middle"
          className="fill-neutral-700 dark:fill-neutral-300 print:fill-neutral-800 text-[10px] font-semibold"
        >
          {panel.axisUnitLabel}
        </text>
      </svg>
    </div>
  );
};

export const DrillAcceptanceTargetsCard: React.FC<DrillAcceptanceTargetsCardProps> = ({
  teamLabel,
  periodLabel,
  panels,
  targetMode,
  defaultCutoffPercent,
  cutoffPercentByActivity,
  onChangeTargetMode,
  onChangeDefaultCutoff,
  onChangeActivityCutoff,
  onSelectPlayer,
}) => {
  if (panels.length === 0) return null;

  return (
    <section
      data-testid="drill-acceptance-targets-section"
      className="space-y-3 print:space-y-2.5"
    >
      {/* Dossier Chart Header + Friendly Target Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3 border-b border-neutral-200 dark:border-neutral-800 print:border-neutral-300 pb-3 print:pb-2">
        <div>
          <div className="flex items-center gap-2">
            <Target className="w-4 h-4 text-neutral-600 dark:text-neutral-300 print:hidden shrink-0" />
            <h3 className="text-base sm:text-lg font-black uppercase tracking-tight text-black dark:text-white print:text-black">
              {teamLabel} | DRILL ACCEPTANCE TARGETS
            </h3>
          </div>
          <p className="text-xs text-neutral-600 dark:text-neutral-400 print:text-neutral-700 mt-0.5">
            Best recorded result per player · {periodLabel}
          </p>
          <p className="print:hidden text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
            Tap any player bar to open their individual report. Adjust cutoff % per drill or switch to saved Benchmarks.
          </p>
        </div>

        {/* Target Controls (Hidden in Print) */}
        <div className="print:hidden flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Acceptance target mode"
            className="inline-flex bg-neutral-100 dark:bg-neutral-950 p-1 rounded-xl border border-neutral-200 dark:border-neutral-800"
          >
            <button
              type="button"
              aria-pressed={targetMode === 'cutoff_percent'}
              onClick={() => onChangeTargetMode('cutoff_percent')}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-black uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap ${
                targetMode === 'cutoff_percent'
                  ? 'bg-black text-white dark:bg-white dark:text-black'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
              }`}
            >
              Cutoff %
            </button>
            <button
              type="button"
              aria-pressed={targetMode === 'benchmark_target'}
              onClick={() => onChangeTargetMode('benchmark_target')}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-black uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap ${
                targetMode === 'benchmark_target'
                  ? 'bg-black text-white dark:bg-white dark:text-black'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
              }`}
            >
              Benchmark
            </button>
          </div>

          {targetMode === 'cutoff_percent' && (
            <div className="flex items-center gap-1 bg-neutral-100 dark:bg-neutral-950 p-1 rounded-xl border border-neutral-200 dark:border-neutral-800">
              <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 px-1.5">
                All:
              </span>
              {QUICK_PRESETS.map((pct) => {
                const isSelected = defaultCutoffPercent === pct;
                return (
                  <button
                    key={pct}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onChangeDefaultCutoff(pct)}
                    className={`min-h-[32px] px-2 py-1 rounded-lg text-[11px] font-mono font-bold transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-black text-white dark:bg-white dark:text-black'
                        : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
                    }`}
                  >
                    {pct}%
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Multi-Drill Side-by-Side Ranked Acceptance Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 print:grid-cols-3 gap-4 print:gap-3">
        {panels.map((panel) => {
          const currentPct =
            cutoffPercentByActivity[panel.activity.id] ?? defaultCutoffPercent;

          return (
            <div
              key={panel.activity.id}
              data-testid={`acceptance-panel-${panel.activity.id}`}
              className="print-avoid-break bg-neutral-50 dark:bg-neutral-950 print:bg-white border border-neutral-200 dark:border-neutral-800 print:border-neutral-300 rounded-xl p-3.5 sm:p-4 print:p-2.5 flex flex-col justify-between gap-2.5"
            >
              {/* Panel Header */}
              <div className="flex items-start justify-between gap-2 px-1">
                <div className="min-w-0">
                  <h4 className="text-sm print:text-xs font-black tracking-tight text-black dark:text-white print:text-black truncate">
                    {panel.activity.name}
                  </h4>
                  <p className="text-[11px] print:text-[9.5px] font-bold text-black dark:text-white print:text-black leading-snug mt-0.5 tabular-nums">
                    {panel.thresholdRuleText}
                  </p>
                  <p className="text-[11px] print:text-[9.5px] font-semibold text-neutral-600 dark:text-neutral-400 print:text-neutral-700 tabular-nums">
                    {panel.meetingCount} of {panel.totalCount} meet cutoff ({panel.passRatePercent}%)
                  </p>
                </div>

                {targetMode === 'cutoff_percent' && (
                  <select
                    aria-label={`${panel.activity.name} cutoff percentage`}
                    value={currentPct}
                    onChange={(e) =>
                      onChangeActivityCutoff(panel.activity.id, Number(e.target.value))
                    }
                    className="print:hidden min-h-[34px] px-2 py-1 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-[11px] font-mono font-bold text-black dark:text-white cursor-pointer shrink-0"
                  >
                    {CUTOFF_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}%
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Ranked Bar Chart */}
              <AcceptanceBarPanelChart panel={panel} onSelectPlayer={onSelectPlayer} />
            </div>
          );
        })}
      </div>

      {/* Shared Legend (Matching Reference Bottom Legend in Strict Grayscale) */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-1 px-1 text-[11px] print:text-[10px] font-bold text-neutral-700 dark:text-neutral-300 print:text-black">
        <div className="flex items-center gap-2">
          <span className="w-4 h-3 rounded-xs bg-neutral-950 dark:bg-white print:bg-neutral-900 inline-block shrink-0" />
          <span>
            <strong className="uppercase tracking-wider">SOLID</strong> Meets cutoff
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-4 h-3 rounded-xs bg-neutral-400 dark:bg-neutral-600 print:bg-neutral-400 inline-block shrink-0" />
          <span>
            <strong className="uppercase tracking-wider">GRAY</strong> Below cutoff
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-5 border-t-2 border-dashed border-black dark:border-white print:border-black inline-block shrink-0" />
          <span>
            <strong className="uppercase tracking-wider">DASHED LINE</strong> Acceptance threshold
          </span>
        </div>
      </div>
    </section>
  );
};
