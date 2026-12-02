import React, { useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Activity,
  ActivityUnit,
  CoachProfile,
  Player,
  PositionFilter,
  Session,
  STANDARD_POSITIONS,
} from '../../types/coach';
import {
  CsvImportResult,
  exportToMachineReadableCsv,
  formatScoreOutput,
  parseAndImportCsv,
} from '../../utils/coachMath';
import { sanitizeImportPayloadBeforeSave } from '../../utils/csvSchema';
import {
  AcceptanceTargetMode,
  buildDrillAcceptanceTargets,
  buildSquadOverviewCharts,
  computePlayerReportSummary,
  computeSquadReportSummary,
  PlayerActivityBreakdown,
  prepareCanonicalExportData,
  SquadOverviewActivityChart,
  SquadSortKey,
} from '../../utils/reportsMath';
import { DrillAcceptanceTargetsCard } from './DrillAcceptanceTargetsCard';
import { TouchlineLogo } from '../common/TouchlineLogo';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileUp,
  Printer,
  Upload,
} from 'lucide-react';

interface ReportsTabProps {
  sessions: Session[];
  players: Player[];
  activities: Activity[];
  coachProfile: CoachProfile;
  activeTeam: string;
  onRestoreBackup: (jsonStr: string) => boolean;
  onImportCsvData: (imported: {
    players: Player[];
    sessions: Session[];
    activities: Activity[];
  }) => void;
}

const PlayerProgressionChart: React.FC<{ breakdown: PlayerActivityBreakdown }> = ({ breakdown }) => {
  const { history, yMin, yMax, yTicks, benchmarkChartValue, formattedTarget } = breakdown;
  const width = 440;
  const height = 164;
  const padLeft = 46;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const ySpan = Math.max(0.0001, yMax - yMin);
  const toY = (val: number) => {
    const ratio = (val - yMin) / ySpan;
    return padTop + plotH - Math.max(0, Math.min(1, ratio)) * plotH;
  };

  const toX = (index: number, total: number) => {
    if (total <= 1) return padLeft + plotW / 2;
    return padLeft + (index / (total - 1)) * plotW;
  };

  const coords = history.map((pt, idx) => ({
    x: toX(idx, history.length),
    y: toY(pt.chartValue),
    point: pt,
  }));

  const polylinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const benchmarkY =
    benchmarkChartValue !== null ? Math.max(padTop, Math.min(padTop + plotH, toY(benchmarkChartValue))) : null;

  return (
    <div className="w-full overflow-hidden">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-44 print:h-32 text-black dark:text-white print:text-black select-none"
        role="img"
        aria-label={`${breakdown.activity.name} progression chart`}
      >
        {/* Horizontal Grid Lines (Top, Mid, Bottom) */}
        {[padTop, padTop + plotH / 2, padTop + plotH].map((yPos, idx) => (
          <g key={idx}>
            <line
              x1={padLeft}
              y1={yPos}
              x2={width - padRight}
              y2={yPos}
              className="stroke-neutral-200 dark:stroke-neutral-800 print:stroke-neutral-300"
              strokeWidth="1"
            />
            <text
              x={padLeft - 6}
              y={yPos + 3}
              textAnchor="end"
              className="fill-neutral-500 dark:fill-neutral-400 print:fill-neutral-600 text-[9px] font-mono tabular-nums"
            >
              {yTicks[idx]}
            </text>
          </g>
        ))}

        {/* Benchmark Dashed Line */}
        {benchmarkY !== null && (
          <g>
            <line
              x1={padLeft}
              y1={benchmarkY}
              x2={width - padRight}
              y2={benchmarkY}
              className="stroke-neutral-500 dark:stroke-neutral-400 print:stroke-neutral-600"
              strokeWidth="1.25"
              strokeDasharray="4 4"
            />
            {formattedTarget && (
              <text
                x={width - padRight}
                y={Math.max(padTop + 9, benchmarkY - 4)}
                textAnchor="end"
                className="fill-neutral-600 dark:fill-neutral-300 print:fill-neutral-700 text-[9px] font-bold uppercase tracking-wider"
              >
                Target {formattedTarget}
              </text>
            )}
          </g>
        )}

        {/* Progression Line */}
        {coords.length >= 2 && (
          <polyline
            fill="none"
            className="stroke-black dark:stroke-white print:stroke-black"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={polylinePoints}
          />
        )}

        {/* Session Data Points */}
        {coords.map((c, idx) => (
          <g key={`${c.point.sessionId}_${idx}`}>
            <circle
              cx={c.x}
              cy={c.y}
              r={c.point.isPB ? 5 : 4}
              className={
                c.point.isPB
                  ? 'fill-black dark:fill-white print:fill-black stroke-white dark:stroke-neutral-900 print:stroke-white'
                  : 'fill-white dark:fill-neutral-900 print:fill-white stroke-black dark:stroke-white print:stroke-black'
              }
              strokeWidth="2"
            />
            <text
              x={c.x}
              y={Math.max(12, c.y - 9)}
              textAnchor="middle"
              className="fill-black dark:fill-white print:fill-black text-[9px] font-bold font-mono tabular-nums"
            >
              {c.point.formattedValue}
            </text>
            <text
              x={c.x}
              y={height - 6}
              textAnchor="middle"
              className="fill-neutral-500 dark:fill-neutral-400 print:fill-neutral-600 text-[9px] font-mono"
            >
              {c.point.shortDate}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
};

const SquadActivityChartsCard: React.FC<{ chart: SquadOverviewActivityChart }> = ({ chart }) => {
  const {
    activity,
    progression,
    playerBars,
    barYMin,
    barYMax,
    barYTicks,
    benchmarkChartValue,
    benchmarkTargetFormatted,
  } = chart;

  // 1. Squad Progression SVG coordinates
  const progW = 400;
  const progH = 158;
  const pLeft = 46;
  const pRight = 16;
  const pTop = 20;
  const pBot = 28;
  const pPlotW = progW - pLeft - pRight;
  const pPlotH = progH - pTop - pBot;
  const pSpan = Math.max(0.0001, progression.yMax - progression.yMin);

  const pToY = (val: number) => {
    const ratio = (val - progression.yMin) / pSpan;
    return pTop + pPlotH - Math.max(0, Math.min(1, ratio)) * pPlotH;
  };
  const pToX = (idx: number, total: number) => {
    if (total <= 1) return pLeft + pPlotW / 2;
    return pLeft + (idx / (total - 1)) * pPlotW;
  };

  const progCoords = progression.points.map((pt, idx) => ({
    x: pToX(idx, progression.points.length),
    y: pToY(pt.chartValue),
    point: pt,
  }));

  // 2. Player Comparison Bars SVG coordinates
  const barW = 420;
  const barH = 158;
  const bLeft = 46;
  const bRight = 14;
  const bTop = 22;
  const bBot = 30;
  const bPlotW = barW - bLeft - bRight;
  const bPlotH = barH - bTop - bBot;
  const bSpan = Math.max(0.0001, barYMax - barYMin);

  const bToY = (val: number) => {
    const ratio = (val - barYMin) / bSpan;
    return bTop + bPlotH - Math.max(0.06, Math.min(1, ratio)) * bPlotH;
  };
  const barBenchY =
    benchmarkChartValue !== null
      ? Math.max(bTop, Math.min(bTop + bPlotH, bToY(benchmarkChartValue)))
      : null;

  return (
    <div className="print-avoid-break p-4 bg-neutral-50 dark:bg-neutral-950 print:bg-white border border-neutral-200 dark:border-neutral-800 print:border-neutral-300 rounded-xl space-y-3">
      <div className="flex items-center justify-between gap-2 border-b border-neutral-200 dark:border-neutral-800 print:border-neutral-300 pb-2">
        <div>
          <h4 className="text-xs sm:text-sm font-black uppercase tracking-tight text-black dark:text-white print:text-black">
            {activity.name}
          </h4>
          <p className="text-[10px] text-neutral-500 print:text-neutral-600">
            {activity.winningRule === 'lower_is_better' ? 'Lower is better' : 'Higher is better'} ·{' '}
            {activity.unit}
          </p>
        </div>
        {benchmarkTargetFormatted && (
          <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-white dark:bg-neutral-900 print:bg-neutral-100 border border-neutral-200 dark:border-neutral-800 print:border-neutral-300 text-neutral-700 dark:text-neutral-300 print:text-black">
            Target {benchmarkTargetFormatted}
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 print:grid-cols-2 gap-3 print:gap-2.5">
        {/* Chart A: Squad Average Over Time */}
        <div className="bg-white dark:bg-neutral-900 print:bg-white border border-neutral-200 dark:border-neutral-800 print:border-neutral-300 rounded-lg p-2.5">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-black uppercase tracking-wider text-neutral-600 dark:text-neutral-400 print:text-neutral-700">
              Squad Average Trend
            </span>
            <span className="text-[10px] font-mono text-neutral-500 print:text-neutral-600">
              {progression.points.length} {progression.points.length === 1 ? 'session' : 'sessions'}
            </span>
          </div>
          <svg
            viewBox={`0 0 ${progW} ${progH}`}
            className="w-full h-40 print:h-32 select-none"
            role="img"
            aria-label={`${activity.name} squad average progression chart`}
          >
            {[pTop, pTop + pPlotH / 2, pTop + pPlotH].map((yPos, idx) => (
              <g key={idx}>
                <line
                  x1={pLeft}
                  y1={yPos}
                  x2={progW - pRight}
                  y2={yPos}
                  className="stroke-neutral-200 dark:stroke-neutral-800 print:stroke-neutral-300"
                  strokeWidth="1"
                />
                <text
                  x={pLeft - 6}
                  y={yPos + 3}
                  textAnchor="end"
                  className="fill-neutral-500 dark:fill-neutral-400 print:fill-neutral-600 text-[9px] font-mono tabular-nums"
                >
                  {progression.yTicks[idx]}
                </text>
              </g>
            ))}

            {progCoords.length >= 2 && (
              <polyline
                fill="none"
                className="stroke-black dark:stroke-white print:stroke-black"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={progCoords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ')}
              />
            )}

            {progCoords.map((c) => (
              <g key={c.point.sessionId}>
                <circle
                  cx={c.x}
                  cy={c.y}
                  r="4.5"
                  className="fill-black dark:fill-white print:fill-black stroke-white dark:stroke-neutral-900 print:stroke-white"
                  strokeWidth="2"
                />
                <text
                  x={c.x}
                  y={Math.max(12, c.y - 8)}
                  textAnchor="middle"
                  className="fill-black dark:fill-white print:fill-black text-[9px] font-bold font-mono tabular-nums"
                >
                  {c.point.formatted}
                </text>
                <text
                  x={c.x}
                  y={progH - 6}
                  textAnchor="middle"
                  className="fill-neutral-500 dark:fill-neutral-400 print:fill-neutral-600 text-[9px] font-mono"
                >
                  {c.point.shortDate}
                </text>
              </g>
            ))}
          </svg>
        </div>

        {/* Chart B: Player Best Comparison Bars */}
        <div className="bg-white dark:bg-neutral-900 print:bg-white border border-neutral-200 dark:border-neutral-800 print:border-neutral-300 rounded-lg p-2.5">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[10px] font-black uppercase tracking-wider text-neutral-600 dark:text-neutral-400 print:text-neutral-700">
              Top Performers ({playerBars.length})
            </span>
            <span className="text-[10px] font-mono text-neutral-500 print:text-neutral-600">
              Best recorded
            </span>
          </div>
          <svg
            viewBox={`0 0 ${barW} ${barH}`}
            className="w-full h-40 print:h-32 select-none"
            role="img"
            aria-label={`${activity.name} player best comparison chart`}
          >
            {[bTop, bTop + bPlotH / 2, bTop + bPlotH].map((yPos, idx) => (
              <g key={idx}>
                <line
                  x1={bLeft}
                  y1={yPos}
                  x2={barW - bRight}
                  y2={yPos}
                  className="stroke-neutral-200 dark:stroke-neutral-800 print:stroke-neutral-300"
                  strokeWidth="1"
                />
                <text
                  x={bLeft - 6}
                  y={yPos + 3}
                  textAnchor="end"
                  className="fill-neutral-500 dark:fill-neutral-400 print:fill-neutral-600 text-[9px] font-mono tabular-nums"
                >
                  {barYTicks[idx]}
                </text>
              </g>
            ))}

            {barBenchY !== null && (
              <line
                x1={bLeft}
                y1={barBenchY}
                x2={barW - bRight}
                y2={barBenchY}
                className="stroke-neutral-500 dark:stroke-neutral-400 print:stroke-neutral-600"
                strokeWidth="1.25"
                strokeDasharray="4 4"
              />
            )}

            {playerBars.map((bar, idx) => {
              const slotW = bPlotW / Math.max(1, playerBars.length);
              const rectW = Math.min(28, Math.max(12, slotW * 0.6));
              const cx = bLeft + idx * slotW + slotW / 2;
              const topY = bToY(bar.chartValue);
              const bottomY = bTop + bPlotH;
              const h = Math.max(4, bottomY - topY);

              return (
                <g key={bar.player.id}>
                  <rect
                    x={cx - rectW / 2}
                    y={topY}
                    width={rectW}
                    height={h}
                    rx="3"
                    className={
                      bar.isHit === false
                        ? 'fill-neutral-400 dark:fill-neutral-600 print:fill-neutral-500'
                        : 'fill-black dark:fill-white print:fill-black'
                    }
                  />
                  <text
                    x={cx}
                    y={Math.max(11, topY - 4)}
                    textAnchor="middle"
                    className="fill-black dark:fill-white print:fill-black text-[8.5px] font-bold font-mono tabular-nums"
                  >
                    {bar.formatted}
                  </text>
                  <text
                    x={cx}
                    y={barH - 6}
                    textAnchor="middle"
                    className="fill-neutral-600 dark:fill-neutral-400 print:fill-neutral-700 text-[8.5px] font-mono"
                  >
                    #{bar.player.shirtNumber}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </div>
  );
};

export const ReportsTab: React.FC<ReportsTabProps> = ({
  sessions,
  players,
  activities,
  coachProfile,
  activeTeam,
  onRestoreBackup,
  onImportCsvData,
}) => {
  const [reportView, setReportView] = useState<'squad' | 'player'>('squad');
  const [positionFilter, setPositionFilter] = useState<PositionFilter>('All Positions');
  const [sortKey, setSortKey] = useState<SquadSortKey>('shirt');
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>('');
  const [showUtilities, setShowUtilities] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const csvFileInputRef = useRef<HTMLInputElement>(null);
  const [restoreStatus, setRestoreStatus] = useState<string | null>(null);
  const [pendingCsvResult, setPendingCsvResult] = useState<CsvImportResult | null>(null);
  const [showImportModal, setShowImportModal] = useState<boolean>(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [acceptanceTargetMode, setAcceptanceTargetMode] =
    useState<AcceptanceTargetMode>('cutoff_percent');
  const [defaultCutoffPercent, setDefaultCutoffPercent] = useState<number>(90);
  const [cutoffPercentByActivity, setCutoffPercentByActivity] = useState<Record<string, number>>({});

  const activeTeamPlayers = useMemo(() => {
    return players
      .filter((p) => {
        if (p.isArchived || p.deletedAt) return false;
        if (activeTeam && activeTeam !== 'All Teams' && p.team !== activeTeam) return false;
        return true;
      })
      .sort((a, b) => (a.shirtNumber || 0) - (b.shirtNumber || 0) || a.name.localeCompare(b.name));
  }, [players, activeTeam]);

  const effectiveSelectedPlayer = useMemo(() => {
    if (activeTeamPlayers.length === 0) return null;
    return activeTeamPlayers.find((p) => p.id === selectedPlayerId) || activeTeamPlayers[0];
  }, [activeTeamPlayers, selectedPlayerId]);

  const squadSummary = useMemo(
    () =>
      computeSquadReportSummary({
        players,
        sessions,
        activities,
        activeTeam,
        positionFilter,
        sortKey,
      }),
    [players, sessions, activities, activeTeam, positionFilter, sortKey]
  );

  const effectiveSortKey: SquadSortKey = useMemo(() => {
    if (
      sortKey.startsWith('activity:') &&
      !squadSummary.activityHighlights.some((h) => `activity:${h.activity.id}` === sortKey)
    ) {
      return 'shirt';
    }
    return sortKey;
  }, [sortKey, squadSummary.activityHighlights]);

  const playerSummary = useMemo(() => {
    if (!effectiveSelectedPlayer) return null;
    return computePlayerReportSummary({
      player: effectiveSelectedPlayer,
      sessions,
      activities,
    });
  }, [effectiveSelectedPlayer, sessions, activities]);

  const squadOverviewCharts = useMemo(
    () =>
      buildSquadOverviewCharts({
        summary: squadSummary,
        sessions,
        activeTeam,
      }),
    [squadSummary, sessions, activeTeam]
  );

  const drillAcceptancePanels = useMemo(
    () =>
      buildDrillAcceptanceTargets({
        summary: squadSummary,
        defaultCutoffPercent,
        cutoffPercentByActivity,
        mode: acceptanceTargetMode,
      }),
    [squadSummary, defaultCutoffPercent, cutoffPercentByActivity, acceptanceTargetMode]
  );

  const drillAcceptancePeriodLabel = useMemo(() => {
    const scoped = sessions.filter((s) => {
      if (s.deletedAt) return false;
      if (activeTeam && activeTeam !== 'All Teams' && s.team !== activeTeam) return false;
      return Array.isArray(s.results) && s.results.some((r) => !r.deletedAt && !r.isInvalid);
    });
    const dates = scoped
      .map((s) => s.date)
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
    if (dates.length === 0) {
      return new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    }
    const fmt = (iso: string, short: boolean) => {
      const [y, m] = iso.split('-').map((n) => parseInt(n, 10));
      return new Date(y, m - 1, 1).toLocaleDateString('en-US', {
        month: short ? 'short' : 'long',
        year: 'numeric',
      });
    };
    const firstYm = dates[0].slice(0, 7);
    const lastYm = dates[dates.length - 1].slice(0, 7);
    if (firstYm === lastYm) {
      return fmt(dates[0], false);
    }
    return `${fmt(dates[0], true)} – ${fmt(dates[dates.length - 1], true)}`;
  }, [sessions, activeTeam]);

  const handleOpenPlayerReport = (playerId: string) => {
    setSelectedPlayerId(playerId);
    setReportView('player');
  };

  const handleStepPlayer = (direction: -1 | 1) => {
    if (activeTeamPlayers.length <= 1 || !effectiveSelectedPlayer) return;
    const idx = activeTeamPlayers.findIndex((p) => p.id === effectiveSelectedPlayer.id);
    const nextIdx = (idx + direction + activeTeamPlayers.length) % activeTeamPlayers.length;
    setSelectedPlayerId(activeTeamPlayers[nextIdx].id);
  };

  const handleDownloadCsv = () => {
    const canonical = prepareCanonicalExportData(sessions, activities);
    const filteredSessions =
      activeTeam && activeTeam !== 'All Teams'
        ? canonical.sessions.filter((s) => s.team === activeTeam)
        : canonical.sessions;
    const csvContent = exportToMachineReadableCsv(filteredSessions, players, canonical.activities);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `touchline_report_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handlePrintPdf = () => {
    window.print();
  };

  const handleDownloadJsonBackup = () => {
    const backupData = {
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      coachProfile,
      players,
      sessions,
      activities,
    };
    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `touchline_backup_${new Date().toISOString().split('T')[0]}.json`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleFileRestore = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      const success = onRestoreBackup(content);
      if (success) {
        setRestoreStatus('Backup restored successfully.');
      } else {
        setRestoreStatus('Failed to restore backup: invalid JSON format.');
      }
      setTimeout(() => setRestoreStatus(null), 5000);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleCsvFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const csvText = event.target?.result as string;
      const result = parseAndImportCsv(csvText, players, sessions, activities, {
        defaultTeam: activeTeam,
      });
      setPendingCsvResult(result);
      setShowImportModal(true);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleConfirmCsvImport = () => {
    if (!pendingCsvResult || !pendingCsvResult.success) return;

    const sanitizedPayload = sanitizeImportPayloadBeforeSave({
      players: pendingCsvResult.updatedPlayers,
      sessions: pendingCsvResult.updatedSessions,
      activities: pendingCsvResult.updatedActivities,
    });

    onImportCsvData({
      players: sanitizedPayload.players,
      sessions: sanitizedPayload.sessions,
      activities: sanitizedPayload.activities,
    });

    const overwriteNote =
      pendingCsvResult.resultsOverwritten > 0
        ? ` (${pendingCsvResult.resultsOverwritten} existing ${pendingCsvResult.resultsOverwritten === 1 ? 'result' : 'results'} overwritten)`
        : '';
    const skippedNote =
      pendingCsvResult.validationReport.rejectedRows > 0
        ? ` · ${pendingCsvResult.validationReport.rejectedRows} invalid row(s) blocked by schema validation`
        : '';
    setImportNotice(
      `Imported ${pendingCsvResult.resultsImported} validated results across ${pendingCsvResult.matchedPlayers} matched / ${pendingCsvResult.playersImported} new players${overwriteNote}${skippedNote}.`
    );
    setShowImportModal(false);
    setPendingCsvResult(null);
    setTimeout(() => setImportNotice(null), 6000);
  };

  const teamLabel = activeTeam === 'All Teams' ? coachProfile.activeTeam || 'All Teams' : activeTeam;
  const todayLabel = new Date().toISOString().split('T')[0];
  const headerMetaParts = [
    coachProfile.club,
    teamLabel,
    `Coach ${coachProfile.name}`,
    todayLabel,
  ].filter(
    (part, index, arr) =>
      Boolean(part) &&
      arr.findIndex((other) => other.trim().toLowerCase() === part.trim().toLowerCase()) === index
  );

  return (
    <div className="flex-1 flex flex-col p-4 sm:p-5 max-w-5xl mx-auto w-full pb-8 print:p-0 print:max-w-none print:pb-0 print:block">
      {/* Header & Primary Export Actions */}
      <div className="print:hidden flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-neutral-200 dark:border-neutral-800">
        <div>
          <h2 className="text-xl font-black uppercase tracking-tight text-black dark:text-white flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-neutral-500" />
            Reports
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
            Squad benchmarks, attendance, and player progression dossiers
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowUtilities((prev) => !prev)}
            aria-expanded={showUtilities}
            className="min-h-[44px] px-3 py-2 bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-800 text-black dark:text-white rounded-xl text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            Data &amp; Backup
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${showUtilities ? 'rotate-180' : ''}`}
            />
          </button>

          <button
            type="button"
            onClick={handleDownloadCsv}
            className="min-h-[44px] px-3.5 py-2 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-black dark:text-white rounded-xl text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>

          <button
            type="button"
            onClick={handlePrintPdf}
            className="min-h-[44px] px-4 py-2 bg-black dark:bg-white text-white dark:text-black hover:opacity-90 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 transition-opacity cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / PDF
          </button>
        </div>
      </div>

      {/* Collapsible Data & Backup Tray */}
      <AnimatePresence initial={false}>
        {showUtilities && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className="print:hidden overflow-hidden"
          >
            <div className="mt-3 p-3.5 bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-neutral-600 dark:text-neutral-400">
                <span className="font-bold text-black dark:text-white">Import &amp; Backup:</span>{' '}
                Merge field CSV spreadsheets or export a full squad JSON snapshot.
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => csvFileInputRef.current?.click()}
                  className="min-h-[44px] px-3 py-2 bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800 text-black dark:text-white rounded-xl text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  Import CSV
                </button>
                <input
                  type="file"
                  ref={csvFileInputRef}
                  onChange={handleCsvFileSelect}
                  accept=".csv,text/csv"
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={handleDownloadJsonBackup}
                  className="min-h-[44px] px-3 py-2 bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800 text-black dark:text-white rounded-xl text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Backup JSON
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[44px] px-3 py-2 bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800 text-black dark:text-white rounded-xl text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Restore JSON
                </button>
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileRestore}
                  accept=".json"
                  className="hidden"
                />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Feedback Banners */}
      {(restoreStatus || importNotice) && (
        <div className="print:hidden mt-3 p-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-xs font-semibold text-black dark:text-white flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{importNotice || restoreStatus}</span>
        </div>
      )}

      {/* View Switcher & Context Filters */}
      <div className="print:hidden mt-4 mb-5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div
          className="inline-flex bg-neutral-100 dark:bg-neutral-900 p-1 rounded-xl border border-neutral-200 dark:border-neutral-800 self-start"
          role="tablist"
          aria-label="Report view mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={reportView === 'squad'}
            onClick={() => setReportView('squad')}
            className={`min-h-[40px] px-4 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition-colors cursor-pointer ${
              reportView === 'squad'
                ? 'bg-black dark:bg-white text-white dark:text-black shadow-xs'
                : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
            }`}
          >
            Squad Overview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={reportView === 'player'}
            onClick={() => setReportView('player')}
            className={`min-h-[40px] px-4 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition-colors cursor-pointer ${
              reportView === 'player'
                ? 'bg-black dark:bg-white text-white dark:text-black shadow-xs'
                : 'text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
            }`}
          >
            Player Report
          </button>
        </div>

        {reportView === 'squad' ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400">
              <span className="font-bold uppercase tracking-wider text-[10px]">Position</span>
              <select
                value={positionFilter}
                onChange={(e) => setPositionFilter(e.target.value as PositionFilter)}
                className="min-h-[44px] bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-xl px-3 py-2 text-xs font-bold text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white cursor-pointer"
              >
                <option value="All Positions">All Positions</option>
                {STANDARD_POSITIONS.map((pos) => (
                  <option key={pos} value={pos}>
                    {pos}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400">
              <span className="font-bold uppercase tracking-wider text-[10px]">Sort</span>
              <select
                value={effectiveSortKey}
                onChange={(e) => setSortKey(e.target.value as SquadSortKey)}
                className="min-h-[44px] bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-xl px-3 py-2 text-xs font-bold text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white cursor-pointer"
              >
                <option value="shirt">Shirt #</option>
                <option value="name">Name</option>
                <option value="attendance">Attendance %</option>
                <option value="tests">Tests Logged</option>
                {squadSummary.activityHighlights.map((h) => (
                  <option key={h.activity.id} value={`activity:${h.activity.id}`}>
                    Best: {h.activity.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleStepPlayer(-1)}
              disabled={activeTeamPlayers.length <= 1}
              aria-label="Previous player"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-xl text-black dark:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <select
              value={effectiveSelectedPlayer?.id || ''}
              onChange={(e) => setSelectedPlayerId(e.target.value)}
              aria-label="Select player"
              className="min-h-[44px] min-w-[210px] max-w-full bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-xl px-3 py-2 text-xs font-bold text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white cursor-pointer"
            >
              {activeTeamPlayers.length === 0 ? (
                <option value="">No active players</option>
              ) : (
                activeTeamPlayers.map((p) => (
                  <option key={p.id} value={p.id}>
                    #{p.shirtNumber} {p.name} · {p.position}
                  </option>
                ))
              )}
            </select>

            <button
              type="button"
              onClick={() => handleStepPlayer(1)}
              disabled={activeTeamPlayers.length <= 1}
              aria-label="Next player"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-xl text-black dark:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Printable Dossier */}
      <div className="bg-white dark:bg-neutral-900 print:bg-white text-black dark:text-white print:text-black border border-neutral-200 dark:border-neutral-800 print:border-0 rounded-2xl print:rounded-none p-4 sm:p-6 print:p-0 space-y-6 print:space-y-4">
        {/* Report Dossier Header */}
        <div className="border-b-2 border-black dark:border-white print:border-black pb-4 print:pb-3 flex flex-col sm:flex-row print:flex-row sm:items-end print:items-end justify-between gap-2">
          <div className="flex items-center gap-3">
            <TouchlineLogo className="w-9 h-9" />
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest text-neutral-500 print:text-neutral-600">
                Touchline Coach Dossier
              </p>
              <h1 className="text-xl sm:text-2xl font-black uppercase tracking-tight text-black dark:text-white print:text-black">
                {reportView === 'squad' ? 'Squad Performance Report' : 'Player Performance Report'}
              </h1>
            </div>
          </div>

          <p className="text-xs font-mono text-neutral-600 dark:text-neutral-400 print:text-neutral-700">
            {headerMetaParts.join(' · ')}
          </p>
        </div>

        {/* =========================================================
            VIEW 1: SQUAD OVERVIEW
           ========================================================= */}
        {reportView === 'squad' && (
          <div className="space-y-6 print:space-y-4">
            {/* 4 Real KPI Cards */}
            <div className="print-avoid-break grid grid-cols-2 lg:grid-cols-4 print:grid-cols-4 gap-3 print:gap-2.5">
              <div className="p-3.5 print:p-3 bg-neutral-50 dark:bg-neutral-950 print:bg-neutral-50 border border-neutral-200 dark:border-neutral-800 print:border-neutral-300 rounded-xl print:text-black">
                <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 print:text-neutral-600 block">
                  Active Squad
                </span>
                <span className="text-2xl print:text-xl font-black font-mono tabular-nums mt-1 block">
                  {squadSummary.activePlayersCount}
                </span>
                <span className="text-[11px] text-neutral-500 print:text-neutral-600 mt-0.5 block">
                  {squadSummary.injuredCount > 0
                    ? `${squadSummary.injuredCount} flagged injured`
                    : 'All cleared'}
                </span>
              </div>

              <div className="p-3.5 print:p-3 bg-neutral-50 dark:bg-neutral-950 print:bg-neutral-50 border border-neutral-200 dark:border-neutral-800 print:border-neutral-300 rounded-xl print:text-black">
                <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 print:text-neutral-600 block">
                  Attendance
                </span>
                <span className="text-2xl print:text-xl font-black font-mono tabular-nums mt-1 block">
                  {squadSummary.attendance.ratePercent !== null
                    ? `${squadSummary.attendance.ratePercent}%`
                    : '—'}
                </span>
                <span className="text-[11px] text-neutral-500 print:text-neutral-600 mt-0.5 block tabular-nums">
                  {squadSummary.attendance.totalMarks > 0
                    ? `${squadSummary.attendance.availableCount}/${squadSummary.attendance.totalMarks} marks`
                    : 'No marks logged'}
                </span>
              </div>

              <div className="p-3.5 print:p-3 bg-neutral-50 dark:bg-neutral-950 print:bg-neutral-50 border border-neutral-200 dark:border-neutral-800 print:border-neutral-300 rounded-xl print:text-black">
                <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 print:text-neutral-600 block">
                  Tests Logged
                </span>
                <span className="text-2xl print:text-xl font-black font-mono tabular-nums mt-1 block">
                  {squadSummary.totalTestsLogged}
                </span>
                <span className="text-[11px] text-neutral-500 print:text-neutral-600 mt-0.5 block tabular-nums">
                  {squadSummary.sessionsCount} sessions · {squadSummary.activityHighlights.length}{' '}
                  drills
                </span>
              </div>

              <div className="p-3.5 print:p-3 bg-neutral-50 dark:bg-neutral-950 print:bg-neutral-50 border border-neutral-200 dark:border-neutral-800 print:border-neutral-300 rounded-xl print:text-black">
                <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 print:text-neutral-600 block">
                  Match Record
                </span>
                <span className="text-2xl print:text-xl font-black font-mono tabular-nums mt-1 block">
                  {squadSummary.matchRecord.played > 0
                    ? `${squadSummary.matchRecord.wins}W-${squadSummary.matchRecord.draws}D-${squadSummary.matchRecord.losses}L`
                    : '—'}
                </span>
                <span className="text-[11px] text-neutral-500 print:text-neutral-600 mt-0.5 block tabular-nums">
                  {squadSummary.matchRecord.played > 0
                    ? `${squadSummary.matchRecord.goalsFor}:${squadSummary.matchRecord.goalsAgainst} GF:GA`
                    : squadSummary.matchRecord.scheduledMatches > 0
                    ? `${squadSummary.matchRecord.scheduledMatches} scheduled`
                    : 'No matches logged'}
                </span>
              </div>
            </div>

            {/* Activity Highlights & Benchmarks */}
            <section className="space-y-3 print:space-y-2.5">
              <div className="flex items-baseline justify-between border-b border-neutral-200 dark:border-neutral-800 print:border-neutral-300 pb-2">
                <h3 className="text-xs font-black uppercase tracking-wider print:text-black">
                  Activity Benchmarks
                </h3>
                <span className="text-[11px] text-neutral-500 print:text-neutral-600 print:hidden">
                  {squadSummary.activityHighlights.length > 0
                    ? 'Recorded activities listed in Sessions · Click a drill card to sort'
                    : 'Record session results for listed drills to generate summaries'}
                </span>
              </div>

              {squadSummary.activityHighlights.length === 0 ? (
                <div className="p-6 rounded-xl bg-neutral-50 dark:bg-neutral-950 print:bg-neutral-50 border border-dashed border-neutral-300 dark:border-neutral-800 print:border-neutral-300 text-center">
                  <p className="text-xs font-bold text-black dark:text-white print:text-black">
                    No test results recorded for this filter yet
                  </p>
                  <p className="text-[11px] text-neutral-500 print:text-neutral-600 mt-1">
                    Log scores in Live Timer or Sessions to populate squad averages and leaders.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 print:grid-cols-3 gap-3 print:gap-2.5">
                  {squadSummary.activityHighlights.map((highlight) => {
                    const isSortedByThis = sortKey === `activity:${highlight.activity.id}`;
                    return (
                      <button
                        key={highlight.activity.id}
                        type="button"
                        onClick={() =>
                          setSortKey(
                            isSortedByThis ? 'shirt' : `activity:${highlight.activity.id}`
                          )
                        }
                        className={`print-avoid-break text-left p-4 print:p-3 rounded-xl border transition-colors cursor-pointer print:text-black ${
                          isSortedByThis
                            ? 'bg-neutral-100 dark:bg-neutral-950 print:bg-neutral-50 border-black dark:border-white print:border-neutral-400'
                            : 'bg-neutral-50 dark:bg-neutral-950 print:bg-white border-neutral-200 dark:border-neutral-800 print:border-neutral-300 hover:border-neutral-400 dark:hover:border-neutral-600'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2 mb-3 print:mb-2">
                          <div>
                            <h4 className="text-sm print:text-xs font-black tracking-tight text-black dark:text-white print:text-black">
                              {highlight.activity.name}
                            </h4>
                            <p className="text-[11px] print:text-[10px] text-neutral-500 print:text-neutral-600">
                              {highlight.activity.winningRule === 'lower_is_better'
                                ? 'Lower is better'
                                : 'Higher is better'}{' '}
                              · {highlight.measuredPlayersCount} tested
                            </p>
                          </div>
                          {highlight.benchmarkTargetFormatted && (
                            <span className="text-[10px] font-mono font-bold text-neutral-600 dark:text-neutral-300 print:text-neutral-700">
                              Target {highlight.benchmarkTargetFormatted}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-3 gap-2 pt-2.5 print:pt-2 border-t border-neutral-200 dark:border-neutral-800 print:border-neutral-300">
                          <div className="min-w-0">
                            <span className="text-[10px] uppercase tracking-wider text-neutral-500 print:text-neutral-600 block">
                              Squad Avg
                            </span>
                            <span className="text-sm print:text-xs font-black font-mono tabular-nums truncate block">
                              {highlight.squadAverageFormatted}
                            </span>
                          </div>

                          <div className="min-w-0">
                            <span className="text-[10px] uppercase tracking-wider text-neutral-500 print:text-neutral-600 block">
                              Leader
                            </span>
                            <span className="text-sm print:text-xs font-black font-mono tabular-nums truncate block">
                              {highlight.leaderFormatted || '—'}
                            </span>
                            {highlight.leaderPlayer && (
                              <span className="text-[10px] text-neutral-500 print:text-neutral-600 truncate block">
                                #{highlight.leaderPlayer.shirtNumber}{' '}
                                {highlight.leaderPlayer.name.split(' ')[0]}
                              </span>
                            )}
                          </div>

                          <div className="text-right">
                            <span className="text-[10px] uppercase tracking-wider text-neutral-500 print:text-neutral-600 block">
                              On Target
                            </span>
                            <span className="text-sm print:text-xs font-black font-mono tabular-nums block">
                              {highlight.benchmarkHitRate !== null
                                ? `${highlight.benchmarkHitRate}%`
                                : '—'}
                            </span>
                            {highlight.benchmarkEvaluatedCount > 0 && (
                              <span className="text-[10px] text-neutral-500 print:text-neutral-600 tabular-nums">
                                {highlight.benchmarkHitCount}/{highlight.benchmarkEvaluatedCount}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Drill Acceptance Targets Ranked Horizontal Charts */}
            {drillAcceptancePanels.length > 0 && (
              <DrillAcceptanceTargetsCard
                teamLabel={teamLabel}
                periodLabel={drillAcceptancePeriodLabel}
                panels={drillAcceptancePanels}
                targetMode={acceptanceTargetMode}
                defaultCutoffPercent={defaultCutoffPercent}
                cutoffPercentByActivity={cutoffPercentByActivity}
                onChangeTargetMode={setAcceptanceTargetMode}
                onChangeDefaultCutoff={(pct) => {
                  setDefaultCutoffPercent(pct);
                  setCutoffPercentByActivity({});
                }}
                onChangeActivityCutoff={(activityId, pct) =>
                  setCutoffPercentByActivity((prev) => ({
                    ...prev,
                    [activityId]: pct,
                  }))
                }
                onSelectPlayer={handleOpenPlayerReport}
              />
            )}

            {/* Printable Performance Charts (Squad Overview PDF) */}
            {squadOverviewCharts.length > 0 && (
              <section className="space-y-3 print:space-y-2.5" data-testid="squad-overview-charts">
                <div className="flex items-baseline justify-between border-b border-neutral-200 dark:border-neutral-800 print:border-neutral-300 pb-2">
                  <h3 className="text-xs font-black uppercase tracking-wider print:text-black">
                    Performance Charts ({squadOverviewCharts.length})
                  </h3>
                  <span className="text-[11px] text-neutral-500 print:text-neutral-600">
                    Squad progression &amp; ranked benchmarks included in Print / PDF
                  </span>
                </div>

                <div className="space-y-3">
                  {squadOverviewCharts.map((chart) => (
                    <SquadActivityChartsCard key={chart.activity.id} chart={chart} />
                  ))}
                </div>
              </section>
            )}

            {/* Squad Roster Breakdown Table */}
            <section className="space-y-3 print:space-y-2">
              <div className="flex items-baseline justify-between border-b border-neutral-200 dark:border-neutral-800 print:border-neutral-300 pb-2">
                <h3 className="text-xs font-black uppercase tracking-wider print:text-black">
                  Squad Roster ({squadSummary.playerRows.length})
                </h3>
                <span className="text-[11px] text-neutral-500 print:hidden">
                  Select any player to open their progression dossier
                </span>
              </div>

              {squadSummary.playerRows.length === 0 ? (
                <div className="p-6 rounded-xl bg-neutral-50 dark:bg-neutral-950 print:bg-neutral-50 border border-neutral-200 dark:border-neutral-800 print:border-neutral-300 text-center text-xs text-neutral-500 print:text-neutral-600">
                  No active players match the selected team or position filter.
                </div>
              ) : (
                <div className="border border-neutral-200 dark:border-neutral-800 print:border-neutral-300 rounded-xl print:rounded-lg overflow-x-auto print:overflow-visible">
                  <table className="w-full text-left border-collapse text-xs print:text-[10px]">
                    <thead>
                      <tr className="bg-neutral-100 dark:bg-neutral-950 print:bg-neutral-100 border-b border-neutral-200 dark:border-neutral-800 print:border-neutral-300 text-[10px] print:text-[9px] font-black uppercase tracking-wider text-neutral-600 dark:text-neutral-400 print:text-neutral-700">
                        <th className="py-2.5 px-3 print:py-1.5 print:px-2">Player</th>
                        <th className="py-2.5 px-3 print:py-1.5 print:px-2 text-right">Attendance</th>
                        <th className="py-2.5 px-3 print:py-1.5 print:px-2 text-right">Tests</th>
                        {squadSummary.tableActivities.map((actSummary) => (
                          <th key={actSummary.activity.id} className="py-2.5 px-3 print:py-1.5 print:px-2 text-right">
                            {actSummary.activity.name}
                          </th>
                        ))}
                        <th className="py-2.5 px-3 text-right print:hidden">Report</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800 print:divide-neutral-200">
                      {squadSummary.playerRows.map((row) => (
                        <tr
                          key={row.player.id}
                          onClick={() => handleOpenPlayerReport(row.player.id)}
                          className="hover:bg-neutral-50 dark:hover:bg-neutral-950 print:bg-white transition-colors cursor-pointer"
                        >
                          <td className="py-2.5 px-3 print:py-1.5 print:px-2">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-[11px] print:text-[10px] font-bold text-neutral-500 print:text-neutral-600 w-6">
                                #{row.player.shirtNumber}
                              </span>
                              <div>
                                <div className="font-bold text-black dark:text-white print:text-black">
                                  {row.player.name}
                                </div>
                                <div className="text-[11px] print:text-[9px] text-neutral-500 print:text-neutral-600">
                                  {row.player.position}
                                  {row.player.isInjured ? ' · Injured' : ''}
                                  {row.matchAppearances > 0
                                    ? ` · ${row.matchAppearances}M ${row.matchGoals}G ${row.matchAssists}A`
                                    : ''}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="py-2.5 px-3 print:py-1.5 print:px-2 text-right font-mono tabular-nums print:text-black">
                            {row.attendanceRate !== null ? (
                              <div>
                                <span className="font-bold">{row.attendanceRate}%</span>
                                <span className="block text-[10px] print:text-[9px] text-neutral-500 print:text-neutral-600">
                                  {row.sessionsAttended}/{row.sessionsMarked}
                                </span>
                              </div>
                            ) : (
                              <span className="text-neutral-400 print:text-neutral-500">—</span>
                            )}
                          </td>

                          <td className="py-2.5 px-3 print:py-1.5 print:px-2 text-right font-mono tabular-nums font-bold print:text-black">
                            {row.testsLogged > 0 ? row.testsLogged : '—'}
                          </td>

                          {squadSummary.tableActivities.map((actSummary) => {
                            const cell = row.bestByActivityId[actSummary.activity.id];
                            return (
                              <td
                                key={actSummary.activity.id}
                                className="py-2.5 px-3 print:py-1.5 print:px-2 text-right font-mono tabular-nums print:text-black"
                              >
                                {cell ? (
                                  <div className="inline-flex flex-col items-end">
                                    <span className="font-black text-black dark:text-white print:text-black inline-flex items-center gap-1">
                                      {cell.isHit && (
                                        <Check
                                          className="w-3 h-3 text-black dark:text-white print:text-black"
                                          aria-label="Target Hit"
                                        />
                                      )}
                                      {cell.formatted}
                                    </span>
                                    {cell.deltaFormatted && (
                                      <span className="text-[10px] print:text-[9px] text-neutral-500 print:text-neutral-600">
                                        {cell.deltaFormatted} vs target
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-neutral-400 print:text-neutral-500">—</span>
                                )}
                              </td>
                            );
                          })}

                          <td className="py-2.5 px-3 text-right print:hidden">
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-neutral-600 dark:text-neutral-300">
                              View <ArrowUpRight className="w-3.5 h-3.5" />
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {/* =========================================================
            VIEW 2: PLAYER REPORT
           ========================================================= */}
        {reportView === 'player' && (
          <div className="space-y-6 print:space-y-4">
            {!playerSummary ? (
              <div className="p-8 rounded-xl bg-neutral-50 dark:bg-neutral-950 print:bg-neutral-50 border border-neutral-200 dark:border-neutral-800 print:border-neutral-300 text-center text-xs text-neutral-500 print:text-neutral-600">
                Add at least one active player to generate an individual report.
              </div>
            ) : (
              <>
                {/* Player Profile & Real Summary Metrics */}
                <div className="print-avoid-break p-4 sm:p-5 print:p-4 bg-neutral-50 dark:bg-neutral-950 print:bg-neutral-50 border border-neutral-200 dark:border-neutral-800 print:border-neutral-300 rounded-xl space-y-4 print:space-y-3 print:text-black">
                  <div className="flex flex-col sm:flex-row print:flex-row sm:items-center print:items-center justify-between gap-3">
                    <div className="flex items-center gap-3.5">
                      <div className="w-12 h-12 rounded-xl bg-black dark:bg-white print:bg-black text-white dark:text-black print:text-white flex items-center justify-center font-black font-mono text-lg shrink-0">
                        #{playerSummary.player.shirtNumber}
                      </div>
                      <div>
                        <h3 className="text-lg font-black uppercase tracking-tight text-black dark:text-white print:text-black">
                          {playerSummary.player.name}
                        </h3>
                        <p className="text-xs text-neutral-500 print:text-neutral-600">
                          {playerSummary.player.team} · {playerSummary.player.position}
                          {playerSummary.player.isInjured ? ' · Flagged Injured' : ''}
                          {playerSummary.player.medicalNote
                            ? ` · Note: ${playerSummary.player.medicalNote}`
                            : ''}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setReportView('squad')}
                      className="print:hidden self-start sm:self-auto min-h-[40px] px-3 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-bold uppercase tracking-wider text-black dark:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                    >
                      Back to Squad
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 print:grid-cols-4 gap-3 pt-3 border-t border-neutral-200 dark:border-neutral-800 print:border-neutral-300">
                    <div>
                      <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 print:text-neutral-600 block">
                        Attendance
                      </span>
                      <span className="text-lg font-black font-mono tabular-nums block">
                        {playerSummary.attendance.ratePercent !== null
                          ? `${playerSummary.attendance.ratePercent}%`
                          : '—'}
                      </span>
                      <span className="text-[11px] text-neutral-500 print:text-neutral-600 tabular-nums">
                        {playerSummary.attendance.totalMarked > 0
                          ? `${playerSummary.attendance.available} avail · ${playerSummary.attendance.absent} abs`
                          : 'No marks logged'}
                      </span>
                    </div>

                    <div>
                      <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 print:text-neutral-600 block">
                        Tests Logged
                      </span>
                      <span className="text-lg font-black font-mono tabular-nums block">
                        {playerSummary.totalTestsLogged}
                      </span>
                      <span className="text-[11px] text-neutral-500 print:text-neutral-600 tabular-nums">
                        Across {playerSummary.activitiesMeasuredCount} drills
                      </span>
                    </div>

                    <div>
                      <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 print:text-neutral-600 block">
                        Targets Hit
                      </span>
                      <span className="text-lg font-black font-mono tabular-nums block">
                        {playerSummary.benchmarksEvaluated > 0
                          ? `${playerSummary.benchmarksHit}/${playerSummary.benchmarksEvaluated}`
                          : '—'}
                      </span>
                      <span className="text-[11px] text-neutral-500 print:text-neutral-600">
                        {playerSummary.benchmarksEvaluated > 0
                          ? 'Benchmarks met (PB)'
                          : 'No benchmarks set'}
                      </span>
                    </div>

                    <div>
                      <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 print:text-neutral-600 block">
                        Match Record
                      </span>
                      <span className="text-lg font-black font-mono tabular-nums block">
                        {playerSummary.matchStats.appearances > 0
                          ? `${playerSummary.matchStats.goals}G · ${playerSummary.matchStats.assists}A`
                          : '—'}
                      </span>
                      <span className="text-[11px] text-neutral-500 print:text-neutral-600 tabular-nums">
                        {playerSummary.matchStats.appearances > 0
                          ? `${playerSummary.matchStats.appearances} apps · ${playerSummary.matchStats.minutes}'${
                              playerSummary.matchStats.avgRating !== null
                                ? ` · ${playerSummary.matchStats.avgRating} avg`
                                : ''
                            }`
                          : 'No match stats'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Per-Activity Progression Charts & Logs */}
                {playerSummary.activityBreakdowns.length === 0 ? (
                  <div className="p-8 rounded-xl bg-neutral-50 dark:bg-neutral-950 print:bg-neutral-50 border border-dashed border-neutral-300 dark:border-neutral-800 print:border-neutral-300 text-center">
                    <p className="text-xs font-bold text-black dark:text-white print:text-black">
                      No drill scores recorded for {playerSummary.player.name} yet
                    </p>
                    <p className="text-[11px] text-neutral-500 print:text-neutral-600 mt-1">
                      Record results in a training session or Live Timer to view progression charts
                      and benchmark comparisons.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 print:grid-cols-2 gap-4 print:gap-3">
                    {playerSummary.activityBreakdowns.map((breakdown) => (
                      <div
                        key={breakdown.activity.id}
                        className="print-avoid-break p-4 print:p-3 bg-neutral-50 dark:bg-neutral-950 print:bg-white border border-neutral-200 dark:border-neutral-800 print:border-neutral-300 rounded-xl space-y-4 print:space-y-2.5 print:text-black"
                      >
                        {/* Drill Header */}
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h4 className="text-sm font-black uppercase tracking-tight text-black dark:text-white print:text-black">
                              {breakdown.activity.name}
                            </h4>
                            <p className="text-[11px] text-neutral-500 print:text-neutral-600">
                              {breakdown.activity.category} ·{' '}
                              {breakdown.activity.winningRule === 'lower_is_better'
                                ? 'Lower is better'
                                : 'Higher is better'}
                            </p>
                          </div>

                          {breakdown.trendFormatted && (
                            <span
                              className={`text-[11px] font-mono font-black px-2 py-0.5 rounded-md whitespace-nowrap shrink-0 ${
                                breakdown.trendDirection === 'improved'
                                  ? 'bg-black text-white dark:bg-white dark:text-black print:bg-black print:text-white'
                                  : 'bg-neutral-200 dark:bg-neutral-800 print:bg-neutral-200 text-neutral-700 dark:text-neutral-300 print:text-black'
                              }`}
                            >
                              {breakdown.trendFormatted} overall
                            </span>
                          )}
                        </div>

                        {/* Best / Latest / Target KPI Row */}
                        <div className="grid grid-cols-3 gap-2 py-2.5 px-3 bg-white dark:bg-neutral-900 print:bg-neutral-50 border border-neutral-200 dark:border-neutral-800 print:border-neutral-300 rounded-lg print:text-black">
                          <div>
                            <span className="text-[10px] uppercase tracking-wider text-neutral-500 print:text-neutral-600 block">
                              Personal Best
                            </span>
                            <span className="text-base font-black font-mono tabular-nums">
                              {breakdown.formattedBest}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] uppercase tracking-wider text-neutral-500 print:text-neutral-600 block">
                              Latest
                            </span>
                            <span className="text-base font-black font-mono tabular-nums">
                              {breakdown.formattedLatest}
                            </span>
                          </div>
                          <div className="text-right">
                            <span className="text-[10px] uppercase tracking-wider text-neutral-500 print:text-neutral-600 block">
                              Target
                            </span>
                            <span className="text-base font-black font-mono tabular-nums">
                              {breakdown.formattedTarget || '—'}
                            </span>
                            {breakdown.benchmarkHit !== null && (
                              <span className="block text-[10px] font-bold text-neutral-600 dark:text-neutral-400 print:text-neutral-700">
                                {breakdown.benchmarkHit ? 'Target hit' : breakdown.benchmarkDeltaFormatted}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Real SVG Chart */}
                        <div className="bg-white dark:bg-neutral-900 print:bg-white border border-neutral-200 dark:border-neutral-800 print:border-neutral-300 rounded-lg p-2">
                          <PlayerProgressionChart breakdown={breakdown} />
                          {breakdown.history.length === 1 && (
                            <p className="text-[10px] text-center text-neutral-500 print:text-neutral-600 pb-1">
                              1 session logged — log a second session to track trend line.
                            </p>
                          )}
                        </div>

                        {/* Chronological Session Log */}
                        <div className="border border-neutral-200 dark:border-neutral-800 print:border-neutral-300 rounded-lg overflow-hidden bg-white dark:bg-neutral-900 print:bg-white">
                          <table className="w-full table-fixed text-left text-[11px] border-collapse">
                            <thead>
                              <tr className="bg-neutral-100 dark:bg-neutral-950 print:bg-neutral-100 border-b border-neutral-200 dark:border-neutral-800 print:border-neutral-300 text-[9px] font-black uppercase tracking-wider text-neutral-500 print:text-neutral-700">
                                <th className="py-1.5 px-2 w-[78px] sm:w-[92px] whitespace-nowrap">Date</th>
                                <th className="py-1.5 px-2">Session</th>
                                <th className="py-1.5 px-2 w-[56px] sm:w-[68px] text-right whitespace-nowrap">Best</th>
                                <th className="py-1.5 px-2 w-[68px] sm:w-[82px] text-right whitespace-nowrap">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800 print:divide-neutral-200 print:text-black">
                              {[...breakdown.history].reverse().map((pt) => (
                                <tr key={pt.sessionId}>
                                  <td className="py-1.5 px-2 font-mono text-[10px] sm:text-[11px] text-neutral-500 print:text-neutral-600 whitespace-nowrap">
                                    {pt.date}
                                  </td>
                                  <td className="py-1.5 px-2 font-semibold truncate print:text-black">
                                    {pt.sessionTitle}
                                  </td>
                                  <td className="py-1.5 px-2 text-right font-mono font-bold tabular-nums whitespace-nowrap print:text-black">
                                    {pt.formattedValue}
                                  </td>
                                  <td className="py-1.5 px-2 text-right font-mono text-[10px] whitespace-nowrap print:text-neutral-700">
                                    {pt.isPB ? 'PB' : ''}
                                    {pt.isPB && pt.targetHit !== null ? ' · ' : ''}
                                    {pt.targetHit === true
                                      ? 'Hit'
                                      : pt.targetHit === false && pt.deltaFormatted
                                      ? pt.deltaFormatted
                                      : !pt.isPB
                                      ? '—'
                                      : ''}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Dossier Footer */}
        <div className="border-t border-neutral-200 dark:border-neutral-800 print:border-neutral-300 pt-4 print:pt-3 flex items-center justify-between text-[11px] text-neutral-500 print:text-neutral-600">
          <span>Touchline Coach Performance Report</span>
          <span>Prepared by {coachProfile.name}</span>
        </div>
      </div>

      {/* CSV Import Preview & Confirmation Modal */}
      <AnimatePresence>
        {showImportModal && pendingCsvResult && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setShowImportModal(false)}
              className="absolute inset-0 bg-black/70 backdrop-blur-xs"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 16 }}
              transition={{ type: 'spring', stiffness: 300, damping: 30 }}
              className="relative z-10 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-3xl p-6 max-w-lg w-full max-h-[90vh] flex flex-col shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 pb-3 mb-4">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-neutral-100 dark:bg-neutral-800 rounded-xl">
                    <FileUp className="w-5 h-5 text-black dark:text-white" />
                  </div>
                  <div>
                    <h3 className="text-base font-black uppercase tracking-tight text-black dark:text-white">
                      CSV Import Preview
                    </h3>
                    <p className="text-xs text-neutral-500">
                      Review records before merging into squad data
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowImportModal(false)}
                  aria-label="Close modal"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center text-neutral-500 hover:text-black dark:hover:text-white font-bold text-sm cursor-pointer"
                >
                  ✕
                </button>
              </div>

              {!pendingCsvResult.success ? (
                <div className="p-4 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-2xl space-y-2 mb-4">
                  <div className="flex items-center gap-2 text-black dark:text-white font-bold text-xs uppercase">
                    <AlertCircle className="w-4 h-4 text-neutral-500" />
                    Import Failed
                  </div>
                  {pendingCsvResult.errors.map((err, i) => (
                    <p key={i} className="text-xs text-neutral-600 dark:text-neutral-400">
                      {err}
                    </p>
                  ))}
                </div>
              ) : (
                <div className="space-y-4 flex-1 overflow-y-auto pr-1">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                    <div className="p-3 bg-neutral-100 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl">
                      <span className="text-[10px] font-black uppercase text-neutral-500 block">
                        Matched Players
                      </span>
                      <span className="text-xl font-black font-mono text-black dark:text-white">
                        {pendingCsvResult.matchedPlayers}
                      </span>
                      {pendingCsvResult.playersImported > 0 && (
                        <span className="text-[10px] font-mono text-neutral-500 block">
                          +{pendingCsvResult.playersImported} new
                        </span>
                      )}
                    </div>

                    <div className="p-3 bg-neutral-100 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl">
                      <span className="text-[10px] font-black uppercase text-neutral-500 block">
                        Sessions
                      </span>
                      <span className="text-xl font-black font-mono text-black dark:text-white">
                        +{pendingCsvResult.sessionsImported}
                      </span>
                    </div>

                    <div className="p-3 bg-neutral-100 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl">
                      <span className="text-[10px] font-black uppercase text-neutral-500 block">
                        Overwritten
                      </span>
                      <span className="text-xl font-black font-mono text-black dark:text-white">
                        {pendingCsvResult.resultsOverwritten}
                      </span>
                    </div>

                    <div className="p-3 bg-neutral-100 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl">
                      <span className="text-[10px] font-black uppercase text-neutral-500 block">
                        Imported
                      </span>
                      <span className="text-xl font-black font-mono text-black dark:text-white">
                        {pendingCsvResult.resultsImported}
                      </span>
                    </div>
                  </div>

                  <div>
                    <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 block mb-2">
                      Sample Rows (First {pendingCsvResult.previewRows.length})
                    </span>
                    <div className="border border-neutral-200 dark:border-neutral-800 rounded-xl overflow-hidden max-h-48 overflow-y-auto">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-neutral-100 dark:bg-neutral-800 text-[9px] font-black uppercase tracking-wider text-neutral-600 dark:text-neutral-400">
                          <tr>
                            <th className="p-2">Player</th>
                            <th className="p-2">Date</th>
                            <th className="p-2">Activity</th>
                            <th className="p-2 text-right">Result</th>
                            <th className="p-2 text-right">Mode</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800 font-mono">
                          {pendingCsvResult.previewRows.map((row, idx) => (
                            <tr key={idx}>
                              <td className="p-2 font-sans font-bold">{row.name}</td>
                              <td className="p-2 text-neutral-500">{row.date}</td>
                              <td className="p-2 text-neutral-500">{row.activity}</td>
                              <td className="p-2 text-right font-black">
                                <span>
                                  {row.formattedResult || formatScoreOutput(row.result, row.unit as ActivityUnit)}
                                  {(row.unit === 'reps' || row.unit === 'points' || row.unit === 'rating_10') ? ` ${row.unit}` : ''}
                                </span>
                                {row.wasSanitized && row.sanitizationNote && (
                                  <span className="block text-[9px] font-normal text-neutral-500">
                                    {row.sanitizationNote}
                                  </span>
                                )}
                              </td>
                              <td className="p-2 text-right">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${
                                    row.action === 'overwrite'
                                      ? 'bg-black text-white dark:bg-white dark:text-black'
                                      : 'bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
                                  }`}
                                >
                                  {row.action === 'overwrite' ? 'Overwrite' : 'New'}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {pendingCsvResult.validationReport.sanitizedRows > 0 && (
                    <div className="px-3 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl text-[11px] text-neutral-700 dark:text-neutral-300 flex items-center justify-between gap-2">
                      <span className="font-bold uppercase tracking-wider text-[10px]">
                        Schema Sanitization
                      </span>
                      <span className="font-mono">
                        {pendingCsvResult.validationReport.sanitizedRows} row(s) normalized to canonical format
                      </span>
                    </div>
                  )}

                  {pendingCsvResult.errors.length > 0 && (
                    <div className="p-3 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl">
                      <span className="text-[10px] font-black uppercase text-neutral-500 block mb-1">
                        Schema Validation Rejections / Warnings ({pendingCsvResult.errors.length})
                      </span>
                      <ul className="text-[11px] text-neutral-600 dark:text-neutral-400 list-disc list-inside space-y-0.5 max-h-28 overflow-y-auto">
                        {pendingCsvResult.errors.slice(0, 8).map((err, idx) => (
                          <li key={idx}>{err}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              <div className="pt-4 border-t border-neutral-200 dark:border-neutral-800 mt-4 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowImportModal(false)}
                  className="min-h-[44px] px-4 py-2 text-xs font-bold uppercase tracking-wider text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                {pendingCsvResult.success && (
                  <button
                    type="button"
                    onClick={handleConfirmCsvImport}
                    className="min-h-[44px] px-5 py-2 bg-black dark:bg-white text-white dark:text-black text-xs font-black uppercase tracking-wider rounded-xl hover:opacity-90 transition-opacity cursor-pointer flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" /> Confirm &amp; Import
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
};
