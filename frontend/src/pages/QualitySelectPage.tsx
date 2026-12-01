import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  Play,
  Folder,
  FolderOpen,
  FileText,
  Settings2,
  ExternalLink,
  Check,
  AlertCircle,
  AlertTriangle,
} from 'lucide-react';
import { QualitySelector } from '../components/QualitySelector';
import { FileEstimate } from '../components/FileEstimate';
import { generateFilenamePreview } from '../services/utils';
import { api } from '../services/api';
import {
  pickSaveFileHandle,
  pickDirectoryWithNativeDialog,
  supportsSaveFilePicker,
  getBrowserSaveSettingsInstructions,
  VIDEO_MP4_FILTER,
  type BrowserFileSystemFileHandle,
  type BrowserFileSystemDirectoryHandle,
} from '../services/fileDialogs';

interface QualitySelectPageProps {
  selectedQuality: string;
  onSelectQuality: (quality: string) => void;
  selectedCount: number;
  totalEstimatedMb: number;
  downloadFolder: string;
  onFolderChange: (folder: string) => void;
  freeSpaceMb?: number;
  onFreeSpaceChange: (freeMb: number) => void;
  namingMode: 'index_title' | 'title_only' | 'index_only' | 'custom';
  onNamingModeChange: (mode: 'index_title' | 'title_only' | 'index_only' | 'custom') => void;
  customTemplate: string;
  onCustomTemplateChange: (tpl: string) => void;
  filePolicy: 'skip' | 'overwrite' | 'ask';
  onFilePolicyChange: (policy: 'skip' | 'overwrite' | 'ask') => void;
  onStartDownload: () => void;
  onBack: () => void;
  sampleVideoTitle: string;
  pendingFileHandle?: BrowserFileSystemFileHandle | null;
  onPendingFileHandleChange?: (handle: BrowserFileSystemFileHandle | null) => void;
  directoryHandle?: BrowserFileSystemDirectoryHandle | null;
  onDirectoryHandleChange?: (handle: BrowserFileSystemDirectoryHandle | null) => void;
  startError?: string | null;
}

export const QualitySelectPage: React.FC<QualitySelectPageProps> = ({
  selectedQuality,
  onSelectQuality,
  selectedCount,
  totalEstimatedMb,
  downloadFolder,
  onFolderChange,
  freeSpaceMb,
  onFreeSpaceChange,
  namingMode,
  onNamingModeChange,
  customTemplate,
  onCustomTemplateChange,
  filePolicy,
  onFilePolicyChange,
  onStartDownload,
  onBack,
  sampleVideoTitle,
  pendingFileHandle,
  onPendingFileHandleChange,
  directoryHandle,
  onDirectoryHandleChange,
  startError,
}) => {
  const [isBrowsingNative, setIsBrowsingNative] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);
  const [folderSuccess, setFolderSuccess] = useState<string | null>(null);
  const [folderInfo, setFolderInfo] = useState<string | null>(null);
  const [showAdvancedPath, setShowAdvancedPath] = useState(Boolean(downloadFolder.trim()));
  const validateTimerRef = useRef<number | undefined>(undefined);

  const hasSavePicker = supportsSaveFilePicker();
  const compatInfo = !hasSavePicker ? getBrowserSaveSettingsInstructions() : null;

  useEffect(() => {
    return () => {
      if (validateTimerRef.current) {
        clearTimeout(validateTimerRef.current);
      }
    };
  }, []);

  const previewName = generateFilenamePreview(
    sampleVideoTitle || 'Introduction to Python',
    1,
    namingMode,
    customTemplate
  );

  // Open browser-native Save As dialog (single file) or Directory Picker (multi-video batch)
  const handleChooseSaveLocation = async () => {
    if (isBrowsingNative) return;
    setIsBrowsingNative(true);
    setFolderError(null);
    setFolderSuccess(null);
    setFolderInfo(null);

    try {
      if (selectedCount === 1) {
        const res = await pickSaveFileHandle({
          suggestedName: previewName,
          types: VIDEO_MP4_FILTER,
        });
        if (!res.supported) {
          setFolderInfo(
            'Your browser does not support window.showSaveFilePicker(). See the browser settings instructions below so you are prompted where to save.'
          );
          return;
        }
        if (res.cancelled || !res.handle) return;
        onPendingFileHandleChange?.(res.handle);
        setFolderSuccess(`Save As destination selected: "${res.handle.name}".`);
        setTimeout(() => setFolderSuccess(null), 5000);
      } else {
        const res = await pickDirectoryWithNativeDialog();
        if (!res.supported) {
          setFolderInfo(
            'Your browser does not support directory picking (File System Access API). See the browser settings instructions below to choose locations per download.'
          );
          return;
        }
        if (res.cancelled || !res.handle) return;
        onDirectoryHandleChange?.(res.handle);
        setFolderSuccess(`Destination folder selected: "${res.handle.name}".`);
        setTimeout(() => setFolderSuccess(null), 5000);
      }
    } catch (err: any) {
      setFolderError(err?.message || 'Permission to access the selected save location was denied.');
    } finally {
      setIsBrowsingNative(false);
    }
  };

  const handleManualPathInput = (newPath: string) => {
    onFolderChange(newPath);
    if (validateTimerRef.current) {
      clearTimeout(validateTimerRef.current);
    }
    const trimmed = newPath.trim();
    if (!trimmed) {
      setFolderError(null);
      return;
    }
    validateTimerRef.current = window.setTimeout(async () => {
      try {
        const val = await api.validateFolder(trimmed);
        if (val.writable) {
          setFolderError(null);
          onFreeSpaceChange(val.free_space_mb);
        }
      } catch (err: any) {
        const msg = err.response?.data?.detail?.message;
        if (msg) setFolderError(msg);
      }
    }, 350);
  };

  const handleOpenExplorer = async () => {
    if (!downloadFolder.trim()) return;
    try {
      setFolderSuccess(`Opening system folder for ${downloadFolder}...`);
      const res = await api.openFolder(downloadFolder);
      if (res.success) {
        setTimeout(() => setFolderSuccess(null), 4000);
      } else {
        setFolderError('Could not open system folder for this path.');
      }
    } catch {
      setFolderError('Could not open system folder for this path.');
    }
  };

  return (
    <div className="max-w-5xl mx-auto py-8 px-4 font-mono">
      {/* Header */}
      <div className="flex items-center justify-between gap-4 mb-6 pb-4 border-b-2 border-theme-subtle">
        <div>
          <h2 className="text-2xl sm:text-3xl font-black text-theme-text">
            DOWNLOAD CONFIGURATION
          </h2>
          <p className="text-xs text-theme-secondary">
            Define container quality, file naming templates, and choose your exact Save As destination.
          </p>
        </div>
        <button onClick={onBack} className="neo-btn neo-btn-dark text-xs">
          <ArrowLeft className="w-3.5 h-3.5" />
          CHANGE SELECTION
        </button>
      </div>

      {/* 1. Quality Selector */}
      <QualitySelector
        selectedQuality={selectedQuality}
        onSelectQuality={onSelectQuality}
      />

      {/* 2. File Naming Rules */}
      <div className="bg-theme-card border-3 border-black shadow-brutal p-6 mb-6 transition-colors duration-200">
        <div className="flex items-center gap-2 mb-4">
          <FileText className="w-5 h-5 text-[#00FF66]" />
          <h3 className="font-black text-lg text-theme-text">FILE NAMING SCHEME</h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mb-4">
          {[
            { id: 'index_title', label: '001 - Title.mp4', desc: 'Playlist position prefix' },
            { id: 'title_only', label: 'Title.mp4', desc: 'Original clean video title' },
            { id: 'index_only', label: '001.mp4', desc: 'Sequence number only' },
            { id: 'custom', label: 'Custom Template', desc: '%(playlist_index)03d - %(title)s' },
          ].map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => onNamingModeChange(m.id as any)}
              className={`p-3 border-3 text-left transition-all ${
                namingMode === m.id
                  ? 'bg-[#00FF66] text-black border-black shadow-brutal font-black'
                  : 'bg-theme-surface text-theme-text border-black hover:bg-theme-card'
              }`}
            >
              <div className="font-black text-sm">{m.label}</div>
              <div className={`text-xs ${namingMode === m.id ? 'text-neutral-900 font-bold' : 'text-theme-secondary'}`}>
                {m.desc}
              </div>
            </button>
          ))}
        </div>

        {namingMode === 'custom' && (
          <div className="mb-4">
            <label htmlFor="custom-template-input" className="text-xs text-theme-secondary font-bold block mb-1">
              CUSTOM PATTERN
            </label>
            <input
              id="custom-template-input"
              name="custom_template"
              type="text"
              value={customTemplate}
              onChange={(e) => onCustomTemplateChange(e.target.value)}
              placeholder="%(playlist_index)03d - %(title)s.%(ext)s"
              className="neo-input w-full text-sm py-2"
            />
          </div>
        )}

        {/* Live Preview */}
        <div className="bg-theme-surface border-2 border-black p-3 text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
          <span className="text-theme-muted font-bold">SUGGESTED FILENAME:</span>
          <span className="text-black bg-[#00FF66] px-1.5 py-0.5 border border-black font-black truncate">{previewName}</span>
        </div>
      </div>

      {/* 3. Existing File Handling Policy */}
      <div className="bg-theme-card border-3 border-black shadow-brutal p-6 mb-6 transition-colors duration-200">
        <div className="flex items-center gap-2 mb-4">
          <Settings2 className="w-5 h-5 text-[#FFE600]" />
          <h3 className="font-black text-lg text-theme-text">EXISTING FILE CONFLICT POLICY</h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            {
              id: 'skip',
              label: 'SKIP EXISTING (RECOMMENDED)',
              desc: 'If file already exists at a custom path, mark as skipped without re-downloading.',
            },
            {
              id: 'overwrite',
              label: 'OVERWRITE FILES',
              desc: 'Force fresh download and replace any conflicting files.',
            },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onFilePolicyChange(p.id as any)}
              className={`p-3 border-3 text-left transition-all ${
                filePolicy === p.id
                  ? 'bg-white text-black border-black shadow-brutal font-black'
                  : 'bg-theme-surface text-theme-text border-black hover:bg-theme-card'
              }`}
            >
              <div className="font-black text-xs">{p.label}</div>
              <div className={`text-xs mt-1 ${filePolicy === p.id ? 'text-neutral-800 font-bold' : 'text-theme-secondary'}`}>
                {p.desc}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* 4. Save Location (Strict Native Save As / User-Selected Destination) */}
      <div className="bg-theme-card border-3 border-black shadow-brutal p-6 mb-6 transition-colors duration-200">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <Folder className="w-5 h-5 text-[#00FF66]" />
            <h3 className="font-black text-lg text-theme-text">SAVE LOCATION (USER CHOICE)</h3>
          </div>
          <span className="text-xs text-theme-secondary font-bold">
            NO AUTOMATIC DOWNLOADS FOLDER
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3 mb-4">
          <button
            type="button"
            onClick={handleChooseSaveLocation}
            disabled={isBrowsingNative}
            className="neo-btn neo-btn-green py-3 px-5 text-sm font-black flex items-center justify-center gap-2 shadow-brutal hover:translate-x-0.5 hover:translate-y-0.5 transition-all disabled:opacity-50"
            title={
              selectedCount === 1
                ? 'Open native Save As dialog to choose drive, folder, and filename'
                : 'Open native directory picker to choose batch save folder'
            }
          >
            <FolderOpen className="w-4 h-4 fill-black" />
            <span>
              {isBrowsingNative
                ? 'OPENING DIALOG...'
                : selectedCount === 1
                ? 'CHOOSE SAVE AS LOCATION...'
                : 'CHOOSE DESTINATION FOLDER...'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowAdvancedPath((prev) => !prev)}
            className="neo-btn neo-btn-white py-3 px-4 text-xs font-black"
          >
            {showAdvancedPath ? 'HIDE MANUAL PATH' : 'ENTER LOCAL PATH (OPTIONAL)'}
          </button>
        </div>

        {pendingFileHandle && selectedCount === 1 && (
          <div className="mb-4 p-2.5 bg-[#00FF66]/20 border-2 border-black flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-theme-text">
              SAVE AS TARGET: <strong className="bg-[#00FF66] text-black px-1.5 py-0.5 border border-black">{pendingFileHandle.name}</strong>
            </span>
            <button
              type="button"
              onClick={() => onPendingFileHandleChange?.(null)}
              className="text-[11px] font-black underline text-theme-secondary hover:text-theme-text"
            >
              CLEAR (CHOOSE AGAIN ON START)
            </button>
          </div>
        )}

        {directoryHandle && selectedCount > 1 && (
          <div className="mb-4 p-2.5 bg-[#00FF66]/20 border-2 border-black flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-theme-text">
              SELECTED FOLDER: <strong className="bg-[#00FF66] text-black px-1.5 py-0.5 border border-black">{directoryHandle.name}</strong>
            </span>
            <button
              type="button"
              onClick={() => onDirectoryHandleChange?.(null)}
              className="text-[11px] font-black underline text-theme-secondary hover:text-theme-text"
            >
              CLEAR (CHOOSE AGAIN ON START)
            </button>
          </div>
        )}

        {compatInfo && (
          <div className="mb-4 p-4 bg-[#FFE600] text-black border-3 border-black text-xs space-y-2">
            <div className="font-black flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>
                NATIVE SAVE AS PICKER NOT SUPPORTED IN {compatInfo.browserName.toUpperCase()}
              </span>
            </div>
            <p className="font-bold">
              To avoid silently saving into your default Downloads folder, enable manual save prompting in your browser settings before saving in Step 5:
            </p>
            <ol className="list-decimal list-inside space-y-1 font-bold">
              {compatInfo.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </div>
        )}

        {showAdvancedPath && (
          <div className="flex flex-col sm:flex-row items-stretch gap-2 mb-3">
            <div className="relative flex-1">
              <input
                id="destination-folder-input"
                name="download_folder"
                aria-label="Optional local folder path"
                type="text"
                value={downloadFolder}
                onChange={(e) => handleManualPathInput(e.target.value)}
                placeholder="Optional: leave blank to use native Save As dialog, or paste e.g. D:\Videos"
                className="w-full neo-input text-sm py-2.5 px-4 font-bold pr-24"
              />
              <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2 pointer-events-none">
                <span
                  className={`text-[10px] px-2 py-0.5 border border-black font-bold ${
                    folderError
                      ? 'bg-[#FF3366] text-white'
                      : downloadFolder.trim()
                      ? 'bg-[#00FF66] text-black'
                      : 'bg-theme-surface text-theme-muted'
                  }`}
                >
                  {folderError ? 'INVALID' : downloadFolder.trim() ? 'PATH SET' : 'SAVE AS'}
                </span>
              </div>
            </div>

            {downloadFolder.trim() && (
              <button
                type="button"
                onClick={handleOpenExplorer}
                className="neo-btn neo-btn-white text-xs py-2 px-4 flex items-center justify-center gap-1.5 whitespace-nowrap"
                title="Open this local folder in your system file manager"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>OPEN FOLDER</span>
              </button>
            )}
          </div>
        )}

        <p className="text-[11px] text-theme-muted">
          {selectedCount === 1
            ? 'Clicking START DOWNLOAD QUEUE will open the native Save As dialog so you can choose the drive, folder, and filename (cancelling the dialog cancels the download). Nothing is auto-saved to Downloads.'
            : 'Clicking START DOWNLOAD QUEUE will prompt you to choose a destination folder for this batch, and Step 5 also provides individual Save As dialogs for every video.'}
        </p>

        {folderInfo && (
          <div className="mt-2 text-xs text-black bg-[#FFE600] p-2 border-2 border-black font-bold flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" />
            <span>{folderInfo}</span>
          </div>
        )}

        {folderSuccess && (
          <div className="mt-2 text-xs text-black bg-[#00FF66] p-2 border-2 border-black font-bold flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5" />
            <span>{folderSuccess}</span>
          </div>
        )}

        {folderError && (
          <div className="mt-2 text-xs text-white bg-[#FF3366] p-2 border-2 border-black font-bold flex items-center gap-1.5">
            <AlertCircle className="w-3.5 h-3.5" />
            <span>{folderError}</span>
          </div>
        )}
      </div>

      {/* 5. Storage Estimate & Disk Space Warning */}
      <FileEstimate
        selectedCount={selectedCount}
        totalEstimatedMb={totalEstimatedMb}
        availableFreeMb={freeSpaceMb}
      />

      {/* 6. Start Download Action Button */}
      {startError && (
        <div className="mb-4 text-xs text-white bg-[#FF3366] p-3 border-3 border-black shadow-brutal font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          <span>{startError}</span>
        </div>
      )}

      <div className="flex items-center justify-between p-6 bg-theme-card border-4 border-black shadow-brutal-lg transition-colors duration-200">
        <div>
          <div className="text-sm font-bold text-theme-text">
            READY TO START QUEUE
          </div>
          <div className="text-xs text-theme-secondary">
            {selectedCount} video(s) selected in {selectedQuality}.
          </div>
        </div>

        <button
          type="button"
          onClick={onStartDownload}
          disabled={selectedCount === 0 || !!folderError}
          className="neo-btn neo-btn-green text-base px-8 py-4 shadow-brutal active:translate-x-1 active:translate-y-1 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Play className="w-5 h-5 fill-black" />
          <span>START DOWNLOAD QUEUE</span>
        </button>
      </div>
    </div>
  );
};
