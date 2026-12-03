import React from 'react';
import { Download, Clock, Zap, Film } from 'lucide-react';
import type { QueueItemState, QueueProgress, QueueSummary } from '../services/types';
import { formatBytes, formatTimeRemaining } from '../services/utils';

interface ProgressBarProps {
  currentTitle: string;
  currentIndex: number;
  totalVideos: number;
  currentProgress: QueueProgress;
  summary: QueueSummary;
  overallStatus: string;
  elapsedSeconds: number;
  items?: QueueItemState[];
}

const DONE_STATUSES = new Set(['completed', 'skipped', 'failed', 'cancelled']);

function getFriendlyStatusLabel(
  overallStatus: string,
  isComplete: boolean,
  allFailed: boolean,
  isMerging: boolean
): string {
  if (isComplete) {
    if (allFailed) return 'Failed';
    if (overallStatus === 'cancelled') return 'Cancelled';
    return 'Completed';
  }
  if (isMerging && overallStatus === 'downloading') return 'Merging';
  switch (overallStatus) {
    case 'downloading':
      return 'Downloading';
    case 'paused':
      return 'Paused';
    case 'completed':
      return 'Completed';
    case 'cancelled':
      return 'Cancelled';
    case 'idle':
      return 'Idle';
    default:
      return overallStatus;
  }
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  currentTitle,
  currentIndex,
  totalVideos,
  currentProgress,
  summary,
  overallStatus,
  elapsedSeconds,
  items = [],
}) => {
  const cancelledCount = summary.cancelled ?? 0;
  const isComplete =
    overallStatus === 'completed' ||
    overallStatus === 'cancelled' ||
    (totalVideos > 0 &&
      summary.completed + summary.skipped + summary.failed + cancelledCount >= totalVideos);

  const isPaused = !isComplete && overallStatus === 'paused';
  const allFailed = isComplete && totalVideos > 0 && summary.failed === totalVideos;
  const isCancelled = isComplete && overallStatus === 'cancelled';
  const isMerging = !isComplete && !isPaused && currentProgress.stage === 'merging';
  const isIndeterminate =
    !isComplete &&
    !isMerging &&
    overallStatus === 'downloading' &&
    (currentProgress.total_bytes || 0) === 0;

  // Compute progress units from queue items to prevent double-counting finished videos
  const unitsDone =
    items.length > 0
      ? items.reduce((acc, item) => {
          if (DONE_STATUSES.has(item.status)) return acc + 1;
          if (item.status === 'downloading') {
            return acc + Math.min(1, Math.max(0, (item.progress?.percentage || 0) / 100));
          }
          return acc;
        }, 0)
      : summary.completed + summary.skipped + summary.failed + cancelledCount;

  const doneCount = isComplete
    ? totalVideos
    : items.length > 0
      ? items.filter((item) => DONE_STATUSES.has(item.status)).length
      : summary.completed + summary.skipped + summary.failed + cancelledCount;

  const overallPercentage = isComplete
    ? 100
    : totalVideos > 0
      ? Math.min(100, Math.round((unitsDone / totalVideos) * 100))
      : 0;

  const displayCurrentPercentage = isComplete
    ? allFailed || isCancelled
      ? 0
      : 100
    : currentProgress.percentage || 0;

  // Remaining-time estimate from fractional progress units
  const remainingUnits = Math.max(0, totalVideos - unitsDone);
  const estRemainingSeconds = isComplete
    ? 0
    : unitsDone > 0 && elapsedSeconds > 0
      ? Math.round((elapsedSeconds / unitsDone) * remainingUnits)
      : currentProgress.eta_seconds || 0;

  const statusLabel = getFriendlyStatusLabel(overallStatus, isComplete, allFailed, isMerging);
  const videoNumber = currentIndex > 0 ? currentIndex : 1;

  const headerText = isComplete
    ? allFailed
      ? `DOWNLOAD BATCH FAILED (${totalVideos} OF ${totalVideos})`
      : `DOWNLOAD BATCH FINISHED (${totalVideos} OF ${totalVideos})`
    : isPaused
      ? `PAUSED - VIDEO ${videoNumber} OF ${totalVideos}`
      : isMerging
        ? `MERGING VIDEO ${videoNumber} OF ${totalVideos}`
        : `DOWNLOADING VIDEO ${videoNumber} OF ${totalVideos}`;

  const dotClass = allFailed
    ? 'bg-[#FF3366]'
    : isPaused
      ? 'bg-[#FFE600]'
      : isComplete
        ? 'bg-[#00FF66]'
        : 'bg-[#00FF66] animate-ping';

  return (
    <div className="space-y-6">
      {/* Level 1: Current Video Progress */}
      <div className="bg-theme-card border-4 border-black shadow-brutal p-6 relative overflow-hidden transition-colors duration-200">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <span className={`w-2.5 h-2.5 rounded-full ${dotClass}`} />
            <span className="font-mono text-xs font-black text-theme-text tracking-wider uppercase">
              {headerText}
            </span>
          </div>
          <span className="font-mono text-xs text-theme-secondary bg-theme-surface px-2.5 py-1 border border-black font-bold">
            STATUS: <span className="text-theme-text font-black">{statusLabel}</span>
          </span>
        </div>

        {/* Video Title */}
        <h4 className="font-mono font-black text-xl text-theme-text mb-4 truncate flex items-center gap-2" title={currentTitle}>
          <Film
            className={`w-5 h-5 p-0.5 border border-black flex-shrink-0 ${
              allFailed ? 'text-white bg-[#FF3366]' : 'text-black bg-[#00FF66]'
            }`}
          />
          <span className="truncate">
            {isComplete
              ? overallStatus === 'cancelled'
                ? 'Download batch cancelled.'
                : summary.failed > 0
                  ? `Batch finished with ${summary.failed} failed item(s).`
                  : 'All downloads finalized successfully.'
              : isMerging
                ? `${currentTitle || 'Video'} — Merging streams...`
                : currentTitle || 'Preparing download stream...'}
          </span>
        </h4>

        {/* Progress Track */}
        <div
          className="w-full bg-theme-surface border-3 border-black h-8 relative shadow-inner mb-3 overflow-hidden"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={isIndeterminate ? undefined : Math.round(displayCurrentPercentage)}
          aria-valuetext={isIndeterminate ? 'Downloading, file size unknown' : undefined}
          aria-label={`Current video progress: ${currentTitle || 'Preparing download'}`}
        >
          {isIndeterminate ? (
            <div className="bg-[#00FF66]/80 h-full w-full animate-pulse flex items-center justify-center text-black font-mono font-black text-xs">
              DOWNLOADING...
            </div>
          ) : (
            <div
              className={`h-full transition-all duration-300 flex items-center justify-end pr-2 font-mono font-black text-xs border-r-2 border-black ${
                allFailed ? 'bg-[#FF3366] text-white' : 'bg-[#00FF66] text-black'
              } ${isMerging ? 'animate-pulse' : ''}`}
              style={{ width: `${displayCurrentPercentage}%` }}
            >
              {isMerging
                ? 'MERGING...'
                : displayCurrentPercentage > 10 && `${displayCurrentPercentage}%`}
            </div>
          )}
        </div>

        {/* Stats Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs pt-2 border-t border-theme-subtle">
          <div className="bg-theme-surface p-2.5 border border-black">
            <span className="text-theme-muted font-bold block text-[10px]">PROGRESS</span>
            <span className="font-black text-theme-text text-sm">
              {isMerging
                ? 'Merging...'
                : isIndeterminate
                  ? '...'
                  : `${displayCurrentPercentage}%`}
            </span>
          </div>
          <div className="bg-theme-surface p-2.5 border border-black">
            <span className="text-theme-muted font-bold block text-[10px]">SPEED</span>
            <span className="font-black text-black bg-[#00FF66] px-1 border border-black text-xs inline-flex items-center gap-1 mt-0.5">
              <Zap className="w-3 h-3 fill-black" />
              {currentProgress.speed_mbps || 0} MB/s
            </span>
          </div>
          <div className="bg-theme-surface p-2.5 border border-black">
            <span className="text-theme-muted font-bold block text-[10px]">DOWNLOADED</span>
            <span className="font-black text-theme-text text-sm">
              {formatBytes(currentProgress.bytes_downloaded)} /{' '}
              {currentProgress.total_bytes > 0 ? formatBytes(currentProgress.total_bytes) : 'Unknown'}
            </span>
          </div>
          <div className="bg-theme-surface p-2.5 border border-black">
            <span className="text-theme-muted font-bold block text-[10px]">REMAINING</span>
            <span className="font-black text-theme-text text-sm flex items-center gap-1">
              <Clock className="w-3 h-3 text-theme-muted" />
              {currentProgress.eta_seconds > 0 ? formatTimeRemaining(currentProgress.eta_seconds) : '--:--'}
            </span>
          </div>
        </div>
      </div>

      {/* Level 2: Overall Queue Progress */}
      <div className="bg-theme-card border-3 border-black shadow-brutal p-6 transition-colors duration-200">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Download className="w-4 h-4 text-theme-text" />
            <h5 className="font-mono font-black text-sm text-theme-text uppercase tracking-wider">
              OVERALL QUEUE PROGRESS
            </h5>
          </div>
          <div className="font-mono text-xs text-theme-text font-bold">
            COMPLETED:{' '}
            <span
              className={`font-black px-1 border border-black ${
                allFailed ? 'text-white bg-[#FF3366]' : 'text-black bg-[#00FF66]'
              }`}
            >
              {doneCount}
            </span>{' '}
            / {totalVideos}
          </div>
        </div>

        {/* Overall Progress Bar */}
        <div
          className="w-full bg-theme-surface border-2 border-black h-6 relative mb-3 overflow-hidden"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(overallPercentage)}
          aria-label={`Overall queue progress: ${doneCount} of ${totalVideos} videos`}
        >
          <div
            className={`h-full transition-all duration-300 flex items-center justify-end pr-2 font-mono font-bold text-xs ${
              allFailed ? 'bg-[#FF3366] text-white' : 'bg-black text-[#00FF66]'
            }`}
            style={{ width: `${overallPercentage}%` }}
          >
            {overallPercentage > 8 && `${overallPercentage}%`}
          </div>
        </div>

        {/* Queue Stats Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 font-mono text-xs text-theme-secondary">
          <div className="flex items-center gap-3">
            <span>
              ELAPSED: <strong className="text-theme-text">{formatTimeRemaining(elapsedSeconds)}</strong>
            </span>
            <span>•</span>
            <span>
              TOTAL REMAINING: <strong className="text-theme-text">{formatTimeRemaining(estRemainingSeconds)}</strong>
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs font-bold">
            <span className="text-black bg-[#00FF66] px-1 border border-black">{summary.completed} done</span>
            {summary.skipped > 0 && <span className="text-black bg-[#FFE600] px-1 border border-black">{summary.skipped} skipped</span>}
            {summary.failed > 0 && <span className="text-white bg-[#FF3366] px-1 border border-black">{summary.failed} failed</span>}
          </div>
        </div>
      </div>
    </div>
  );
};
