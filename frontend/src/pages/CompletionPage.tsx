import React, { useState } from 'react';
import {
  AlertTriangle,
  FolderOpen,
  RotateCcw,
  Plus,
  Copy,
  Check,
  FileText,
  Download,
  FileDown,
  X,
} from 'lucide-react';
import type { QueueStatusResponse, QueueItemState } from '../services/types';
import { formatBytes, formatTimeRemaining } from '../services/utils';
import { api } from '../services/api';
import {
  saveFileWithNativeDialog,
  saveUrlToDirectoryHandle,
  triggerExplicitUserConfirmedDownload,
  getBrowserSaveSettingsInstructions,
  VIDEO_MP4_FILTER,
  REPORT_EXPORT_FILTERS,
  type BrowserFileSystemDirectoryHandle,
} from '../services/fileDialogs';
import { ErrorModal } from '../components/ErrorModal';

interface CompletionPageProps {
  queueStatus: QueueStatusResponse;
  downloadFolder: string;
  directoryHandle?: BrowserFileSystemDirectoryHandle | null;
  elapsedSeconds: number;
  isAutoSaving?: boolean;
  autoSaveNotice?: string | null;
  autoSaveError?: string | null;
  onRetryFailed: () => void;
  onReset: () => void;
}

interface PendingManualFallback {
  fileName: string;
  url?: string;
  blob?: Blob;
}

export const CompletionPage: React.FC<CompletionPageProps> = ({
  queueStatus,
  downloadFolder,
  directoryHandle,
  elapsedSeconds,
  isAutoSaving = false,
  autoSaveNotice,
  autoSaveError,
  onRetryFailed,
  onReset,
}) => {
  const [copied, setCopied] = useState(false);
  const [selectedFailedItem, setSelectedFailedItem] = useState<QueueItemState | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savingItemId, setSavingItemId] = useState<string | null>(null);
  const [isSavingAllToDir, setIsSavingAllToDir] = useState(false);
  const [isExportingReport, setIsExportingReport] = useState(false);
  const [exportFormat, setExportFormat] = useState<'txt' | 'json' | 'csv'>('txt');
  const [unsupportedFallback, setUnsupportedFallback] = useState<PendingManualFallback | null>(null);
  const [isConfirmingFallback, setIsConfirmingFallback] = useState(false);

  const summary = queueStatus.summary;
  const totalBytes = queueStatus.queue_items.reduce(
    (acc, item) => acc + (item.progress.bytes_downloaded || 0),
    0
  );

  const avgSpeed =
    elapsedSeconds > 0 && totalBytes > 0
      ? ((totalBytes / (1024 * 1024)) / elapsedSeconds).toFixed(1)
      : '0.0';

  const failedItems = queueStatus.queue_items.filter((i) => i.status === 'failed');
  const completedItems = queueStatus.queue_items.filter(
    (i) => i.status === 'completed' || i.status === 'skipped'
  );

  const compatInfo = getBrowserSaveSettingsInstructions();

  const showSuccessToast = (msg: string) => {
    setErrorMessage(null);
    setStatusMessage(msg);
    setTimeout(() => setStatusMessage(null), 5000);
  };

  // Strict native Save As via window.showSaveFilePicker(); never silently downloads to Downloads
  const handleSaveCopy = async (item: QueueItemState) => {
    if (savingItemId === item.id) return;
    const fileName = item.filename || `${item.title}.mp4`;
    const fileUrl = api.getDownloadFileUrl(item.id);

    setSavingItemId(item.id);
    setErrorMessage(null);
    try {
      const res = await saveFileWithNativeDialog({
        suggestedName: fileName,
        types: VIDEO_MP4_FILTER,
        url: fileUrl,
      });
      if (res.cancelled) return;
      if (res.unsupported) {
        setUnsupportedFallback({ fileName, url: fileUrl });
        return;
      }
      showSuccessToast(`Saved to chosen destination: ${res.fileName}`);
    } catch (err: any) {
      setErrorMessage(err?.message || `Could not save "${fileName}".`);
    } finally {
      setSavingItemId(null);
    }
  };

  const handleSaveAllToSelectedDirectory = async () => {
    if (!directoryHandle || isSavingAllToDir || completedItems.length === 0) return;
    setIsSavingAllToDir(true);
    setErrorMessage(null);
    try {
      let savedCount = 0;
      for (const item of completedItems) {
        const name = item.filename || `${item.title}.mp4`;
        await saveUrlToDirectoryHandle(directoryHandle, name, api.getDownloadFileUrl(item.id));
        savedCount += 1;
      }
      showSuccessToast(`Saved ${savedCount} file(s) to chosen folder "${directoryHandle.name}".`);
    } catch (err: any) {
      setErrorMessage(err?.message || `Failed saving files to "${directoryHandle.name}".`);
    } finally {
      setIsSavingAllToDir(false);
    }
  };

  const buildReportText = () =>
    `=========================================
      YOUTUBE DOWNLOAD COMPLETE REPORT
=========================================
Requested:    ${summary.total_requested} videos
Downloaded:   ${summary.completed} videos
Skipped:      ${summary.skipped} videos
Failed:       ${summary.failed} videos

Total Size:   ${formatBytes(totalBytes)}
Elapsed Time: ${formatTimeRemaining(elapsedSeconds)}
Avg Speed:    ${avgSpeed} MB/s
Destination:  ${downloadFolder.trim() || directoryHandle?.name || 'User-selected via Save As'}
=========================================`;

  const buildReportBlob = (fmt: 'txt' | 'json' | 'csv'): { blob: Blob; filename: string } => {
    const queueId = queueStatus.queue_id || 'batch';
    if (fmt === 'json') {
      const payload = {
        queue_id: queueStatus.queue_id,
        overall_status: queueStatus.overall_status,
        summary,
        total_bytes: totalBytes,
        elapsed_seconds: elapsedSeconds,
        average_speed_mbps: avgSpeed,
        destination: downloadFolder.trim() || directoryHandle?.name || 'Save As dialog',
        items: queueStatus.queue_items.map((i) => ({
          index: i.playlist_index,
          video_id: i.video_id,
          title: i.title,
          filename: i.filename,
          quality: i.quality,
          status: i.status,
          bytes_downloaded: i.progress.bytes_downloaded,
          error: i.error || null,
        })),
      };
      return {
        blob: new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
        filename: `yt-report-${queueId}.json`,
      };
    }

    if (fmt === 'csv') {
      const escapeCsv = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
      const header = ['Index', 'Video ID', 'Title', 'Filename', 'Quality', 'Status', 'Bytes', 'Error'].join(',');
      const rows = queueStatus.queue_items.map((i) =>
        [
          i.playlist_index,
          i.video_id,
          i.title,
          i.filename,
          i.quality,
          i.status,
          i.progress.bytes_downloaded,
          i.error || '',
        ]
          .map(escapeCsv)
          .join(',')
      );
      return {
        blob: new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8' }),
        filename: `yt-report-${queueId}.csv`,
      };
    }

    return {
      blob: new Blob([buildReportText()], { type: 'text/plain;charset=utf-8' }),
      filename: `yt-report-${queueId}.txt`,
    };
  };

  const handleExportReport = async () => {
    if (isExportingReport) return;
    setIsExportingReport(true);
    setErrorMessage(null);
    try {
      const { blob, filename } = buildReportBlob(exportFormat);
      const res = await saveFileWithNativeDialog({
        suggestedName: filename,
        types: REPORT_EXPORT_FILTERS,
        blob,
      });
      if (res.cancelled) return;
      if (res.unsupported) {
        setUnsupportedFallback({ fileName: filename, blob });
        return;
      }
      showSuccessToast(`Exported report to: ${res.fileName || filename}`);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to export execution report.');
    } finally {
      setIsExportingReport(false);
    }
  };

  const handleConfirmUnsupportedFallback = async () => {
    if (!unsupportedFallback || isConfirmingFallback) return;
    setIsConfirmingFallback(true);
    setErrorMessage(null);
    try {
      await triggerExplicitUserConfirmedDownload(unsupportedFallback);
      const name = unsupportedFallback.fileName;
      setUnsupportedFallback(null);
      showSuccessToast(`Browser prompt download triggered for "${name}".`);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to download file.');
    } finally {
      setIsConfirmingFallback(false);
    }
  };

  const handleOpenFolder = async () => {
    if (!downloadFolder.trim()) return;
    try {
      setStatusMessage(`Opening system folder for ${downloadFolder}...`);
      const res = await api.openFolder(downloadFolder);
      if (res.success) {
        showSuccessToast(`Opened folder: ${downloadFolder}`);
      } else {
        setErrorMessage('Could not open folder in system file manager.');
      }
    } catch {
      setErrorMessage('Failed to open local folder in system file manager.');
    }
  };

  const handleCopyReport = () => {
    navigator.clipboard.writeText(buildReportText());
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="max-w-4xl mx-auto py-10 px-4 font-mono">
      {/* Neo-Brutalist Completion Header Card */}
      <div className="bg-[#00FF66] text-black border-4 border-black shadow-brutal-lg p-8 mb-8 text-center relative overflow-hidden">
        <div className="inline-block bg-black text-white font-black text-xs px-3 py-1 mb-3 border border-black">
          SESSION COMPLETE
        </div>
        <h2 className="text-3xl sm:text-5xl font-black uppercase tracking-tight mb-2">
          DOWNLOAD BATCH FINISHED
        </h2>
        <p className="text-neutral-900 font-black text-sm max-w-lg mx-auto">
          Choose your exact destination drive, folder, and filename using Save As below.
        </p>
      </div>

      {/* Auto-save feedback from pre-selected Save As / Directory Picker */}
      {isAutoSaving && (
        <div className="mb-6 p-4 bg-[#FFE600] text-black font-bold text-xs border-3 border-black shadow-brutal">
          Writing downloaded media to your selected Save As destination...
        </div>
      )}
      {autoSaveNotice && (
        <div className="mb-6 p-4 bg-[#00FF66] text-black font-bold text-xs border-3 border-black shadow-brutal flex items-center gap-2">
          <Check className="w-4 h-4 flex-shrink-0" />
          <span>{autoSaveNotice}</span>
        </div>
      )}
      {autoSaveError && (
        <div className="mb-6 p-4 bg-[#FF3366] text-white font-bold text-xs border-3 border-black shadow-brutal flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          <span>{autoSaveError}</span>
        </div>
      )}

      {/* Summary Matrix */}
      <div className="bg-theme-card border-4 border-black shadow-brutal p-6 mb-8 text-theme-text transition-colors duration-200">
        <h3 className="font-black text-lg text-theme-text uppercase tracking-wider mb-4 border-b border-theme-subtle pb-2 flex items-center gap-2">
          <FileText className="w-5 h-5 text-[#00FF66]" />
          EXECUTION SUMMARY
        </h3>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
          <div className="bg-theme-surface p-4 border-2 border-black">
            <span className="text-theme-muted text-xs font-bold block mb-1">TOTAL REQUESTED</span>
            <span className="text-2xl font-black text-theme-text">{summary.total_requested}</span>
          </div>
          <div className="bg-theme-surface p-4 border-2 border-black">
            <span className="text-theme-muted text-xs font-bold block mb-1">DOWNLOADED</span>
            <span className="text-2xl font-black text-[#00FF66]">{summary.completed}</span>
          </div>
          <div className="bg-theme-surface p-4 border-2 border-black">
            <span className="text-theme-muted text-xs font-bold block mb-1">SKIPPED (EXISTED)</span>
            <span className="text-2xl font-black text-[#FFE600]">{summary.skipped}</span>
          </div>
          <div className="bg-theme-surface p-4 border-2 border-black">
            <span className="text-theme-muted text-xs font-bold block mb-1">FAILED</span>
            <span className="text-2xl font-black text-[#FF3366]">{summary.failed}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-theme-subtle text-xs text-theme-secondary font-bold">
          <div>
            TOTAL DATA: <strong className="text-theme-text">{formatBytes(totalBytes)}</strong>
          </div>
          <div>
            ELAPSED TIME: <strong className="text-theme-text">{formatTimeRemaining(elapsedSeconds)}</strong>
          </div>
          <div>
            AVERAGE SPEED: <strong className="text-theme-text">{avgSpeed} MB/s</strong>
          </div>
        </div>
      </div>

      {/* Saved Files (Strict Native Save As per file) */}
      {completedItems.length > 0 && (
        <div className="bg-theme-card border-3 border-black shadow-brutal p-6 mb-8">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4 border-b border-theme-subtle pb-2">
            <h4 className="font-black text-base text-theme-text uppercase flex items-center gap-2">
              <Download className="w-4 h-4 text-[#00FF66]" />
              <span>READY TO SAVE ({completedItems.length})</span>
            </h4>
            <div className="flex items-center gap-2">
              {directoryHandle && (
                <button
                  type="button"
                  onClick={handleSaveAllToSelectedDirectory}
                  disabled={isSavingAllToDir}
                  className="neo-btn neo-btn-green text-[11px] px-3 py-1.5 disabled:opacity-50"
                >
                  {isSavingAllToDir
                    ? 'SAVING TO FOLDER...'
                    : `SAVE ALL TO "${directoryHandle.name}"`}
                </button>
              )}
              <span className="text-[11px] text-theme-muted font-bold">
                CHOOSE DESTINATION VIA SAVE AS
              </span>
            </div>
          </div>

          <div className="divide-y divide-theme-subtle max-h-64 overflow-y-auto text-xs">
            {completedItems.map((item) => (
              <div
                key={item.id}
                className="py-2.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2"
              >
                <div className="truncate max-w-xl">
                  <span className="font-bold text-theme-text block truncate">
                    #{item.playlist_index} — {item.filename || item.title}
                  </span>
                  <span className="text-[11px] text-theme-secondary">
                    {formatBytes(item.progress.bytes_downloaded)} • {item.quality}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleSaveCopy(item)}
                  disabled={savingItemId === item.id}
                  className="neo-btn neo-btn-green text-[11px] px-3 py-1.5 flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{savingItemId === item.id ? 'SAVING...' : 'SAVE AS...'}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Failed Downloads Section */}
      {failedItems.length > 0 && (
        <div className="bg-theme-card border-3 border-[#FF3366] shadow-brutal p-6 mb-8">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-[#FF3366]" />
              <h4 className="font-black text-base text-theme-text uppercase">
                FAILED DOWNLOADS ({failedItems.length})
              </h4>
            </div>
            <button
              onClick={onRetryFailed}
              className="neo-btn neo-btn-green text-xs"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              RETRY ALL FAILED
            </button>
          </div>

          <div className="divide-y divide-theme-subtle text-xs">
            {failedItems.map((item) => (
              <div
                key={item.id}
                className="py-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2"
              >
                <div>
                  <span className="font-bold text-theme-text block">
                    #{item.playlist_index} — {item.title}
                  </span>
                  <span className="text-[#FF3366] text-[11px] block mt-0.5">
                    {item.error || 'Video stream could not be acquired.'}
                  </span>
                </div>
                <button
                  onClick={() => setSelectedFailedItem(item)}
                  className="neo-btn neo-btn-dark text-[10px] px-3 py-1"
                >
                  VIEW ERROR DETAILS
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Toast Feedback */}
      {statusMessage && (
        <div className="mb-4 p-3 bg-[#00FF66] text-black font-bold text-xs border-3 border-black shadow-brutal flex items-center gap-2 animate-in fade-in">
          <Check className="w-4 h-4 flex-shrink-0" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="mb-4 p-3 bg-[#FF3366] text-white font-bold text-xs border-3 border-black shadow-brutal flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 flex-shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Final Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-4 p-6 bg-theme-card border-4 border-black shadow-brutal transition-colors duration-200">
        <div className="flex flex-wrap items-center gap-3">
          {downloadFolder.trim() && (
            <button
              onClick={handleOpenFolder}
              className="neo-btn neo-btn-green text-sm px-5 py-3 flex items-center gap-2"
              title="Open custom local folder in system file manager"
            >
              <FolderOpen className="w-4 h-4" />
              <span>OPEN LOCAL FOLDER</span>
            </button>
          )}

          {failedItems.length > 0 && (
            <button
              onClick={onRetryFailed}
              className="neo-btn neo-btn-yellow text-sm px-5 py-3 flex items-center gap-2"
            >
              <RotateCcw className="w-4 h-4" />
              <span>RETRY FAILED ({failedItems.length})</span>
            </button>
          )}

          <button
            onClick={handleCopyReport}
            className="neo-btn neo-btn-white text-sm px-4 py-3 flex items-center gap-2"
          >
            {copied ? <Check className="w-4 h-4 text-green-600" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'COPIED!' : 'COPY REPORT'}</span>
          </button>

          <div className="flex items-stretch">
            <select
              id="report-export-format"
              name="report_format"
              aria-label="Report export format"
              value={exportFormat}
              onChange={(e) => setExportFormat(e.target.value as 'txt' | 'json' | 'csv')}
              className="neo-input py-2 px-2.5 text-xs font-bold border-r-0"
            >
              <option value="txt">.TXT</option>
              <option value="json">.JSON</option>
              <option value="csv">.CSV</option>
            </select>
            <button
              type="button"
              onClick={handleExportReport}
              disabled={isExportingReport}
              className="neo-btn neo-btn-yellow text-sm px-4 py-3 flex items-center gap-2 disabled:opacity-50"
              title="Export execution report using native Save As dialog"
            >
              <FileDown className="w-4 h-4" />
              <span>{isExportingReport ? 'EXPORTING...' : 'EXPORT REPORT'}</span>
            </button>
          </div>
        </div>

        <button
          onClick={onReset}
          className="neo-btn neo-btn-dark text-sm px-5 py-3 flex items-center gap-2"
        >
          <Plus className="w-4 h-4 text-[#00FF66]" />
          <span>NEW DOWNLOAD</span>
        </button>
      </div>

      {/* Unsupported Browser Save As Instructions Modal (never silently drops into Downloads) */}
      {unsupportedFallback && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-theme-card border-4 border-black shadow-brutal-lg max-w-lg w-full text-theme-text p-6 relative">
            <button
              type="button"
              onClick={() => setUnsupportedFallback(null)}
              aria-label="Close compatibility notice"
              className="absolute top-4 right-4 p-1.5 bg-theme-surface border-2 border-black"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-3 mb-4">
              <div className="w-10 h-10 bg-[#FFE600] text-black border-2 border-black flex items-center justify-center">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div>
                <span className="text-xs font-bold uppercase text-[#FF3366]">
                  NATIVE SAVE AS DIALOG UNSUPPORTED
                </span>
                <h3 className="text-lg font-black">{compatInfo.browserName}</h3>
              </div>
            </div>

            <p className="text-xs text-theme-secondary mb-3">
              Your browser does not support <code>window.showSaveFilePicker()</code>. To avoid silently saving{' '}
              <strong>{unsupportedFallback.fileName}</strong> into your default Downloads folder, enable manual save prompting first:
            </p>

            <ol className="list-decimal list-inside bg-theme-surface border-2 border-black p-3 text-xs space-y-1.5 mb-5 font-bold">
              {compatInfo.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>

            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setUnsupportedFallback(null)}
                className="neo-btn neo-btn-dark text-xs"
              >
                CANCEL (DO NOT DOWNLOAD)
              </button>
              <button
                type="button"
                onClick={handleConfirmUnsupportedFallback}
                disabled={isConfirmingFallback}
                className="neo-btn neo-btn-green text-xs disabled:opacity-50"
              >
                {isConfirmingFallback
                  ? 'STARTING...'
                  : 'I ENABLED "ASK ALWAYS" — SAVE NOW'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Error Details Modal */}
      {selectedFailedItem && (
        <ErrorModal
          isOpen={!!selectedFailedItem}
          title={selectedFailedItem.title}
          errorType={selectedFailedItem.error_type || 'DownloadError'}
          message={selectedFailedItem.error || 'The download engine could not process this video.'}
          technicalDetails={selectedFailedItem.error_details || undefined}
          onClose={() => setSelectedFailedItem(null)}
          onRetry={() => {
            setSelectedFailedItem(null);
            onRetryFailed();
          }}
        />
      )}
    </div>
  );
};
