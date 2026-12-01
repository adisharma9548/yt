import React, { useState, useEffect, useCallback } from 'react';
import {
  X,
  Folder,
  FolderPlus,
  ArrowUp,
  HardDrive,
  ExternalLink,
  Check,
  Search,
  RefreshCw,
  FolderOpen,
  ChevronRight,
  AlertCircle,
  Laptop,
} from 'lucide-react';
import { api } from '../services/api';
import type {
  DirectoryFolderItem,
  BreadcrumbItem,
  SystemDriveItem,
  QuickPathItem,
} from '../services/types';

interface FolderExplorerModalProps {
  isOpen: boolean;
  initialPath: string;
  onSelect: (folderPath: string, freeSpaceMb: number) => void;
  onClose: () => void;
  onOpenNativeDialog?: () => void;
}

export const FolderExplorerModal: React.FC<FolderExplorerModalProps> = ({
  isOpen,
  initialPath,
  onSelect,
  onClose,
  onOpenNativeDialog,
}) => {
  const [currentPath, setCurrentPath] = useState<string>(initialPath || '');
  const [selectedPath, setSelectedPath] = useState<string>(initialPath || '');
  const [folders, setFolders] = useState<DirectoryFolderItem[]>([]);
  const [breadcrumbs, setBreadcrumbs] = useState<BreadcrumbItem[]>([]);
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [freeSpaceMb, setFreeSpaceMb] = useState<number>(0);
  const [totalSpaceMb, setTotalSpaceMb] = useState<number>(0);

  const [drives, setDrives] = useState<SystemDriveItem[]>([]);
  const [quickPaths, setQuickPaths] = useState<QuickPathItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // New folder creation state
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creationError, setCreationError] = useState<string | null>(null);

  // Load drives and quick access shortcuts once
  useEffect(() => {
    if (!isOpen) return;

    const loadMeta = async () => {
      try {
        const [drivesData, quickData] = await Promise.all([
          api.getDrives(),
          api.getQuickPaths(),
        ]);
        setDrives(drivesData);
        setQuickPaths(quickData);
      } catch (err) {
        console.error('Failed to load drive metadata:', err);
      }
    };

    loadMeta();
  }, [isOpen]);

  // Navigate to target directory
  const navigateTo = useCallback(async (targetPath?: string) => {
    setIsLoading(true);
    setErrorMessage(null);
    setCreationError(null);
    setIsCreatingFolder(false);
    setNewFolderName('');

    try {
      const res = await api.listDirectory(targetPath);
      if (res.success) {
        setCurrentPath(res.current_path);
        setSelectedPath(res.current_path);
        setFolders(res.folders);
        setBreadcrumbs(res.breadcrumbs);
        setParentPath(res.parent_path || null);
        setFreeSpaceMb(res.free_space_mb);
        setTotalSpaceMb(res.total_space_mb);
      } else {
        setErrorMessage(res.error || 'Failed to read directory.');
      }
    } catch (err: any) {
      setErrorMessage(err.response?.data?.detail?.message || 'Error accessing filesystem.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Initial load when modal opens
  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      navigateTo(initialPath || undefined);
    }, 0);
    return () => clearTimeout(timer);
  }, [isOpen, initialPath, navigateTo]);

  // Handle folder double click to enter
  const handleFolderDoubleClick = (folderPath: string) => {
    navigateTo(folderPath);
  };

  // Handle single click to highlight/select
  const handleFolderClick = (folderPath: string) => {
    setSelectedPath(folderPath);
  };

  // Create new folder
  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim()) return;

    try {
      const res = await api.createFolder(currentPath, newFolderName.trim());
      if (res.success && res.path) {
        setIsCreatingFolder(false);
        setNewFolderName('');
        await navigateTo(res.path);
      } else {
        setCreationError(res.error || 'Failed to create folder.');
      }
    } catch (err: any) {
      setCreationError(err.response?.data?.detail?.message || 'Error creating folder.');
    }
  };

  // Open currently viewed path in Windows Explorer
  const handleOpenCurrentInExplorer = async () => {
    try {
      await api.openFolder(selectedPath || currentPath);
    } catch (err) {
      console.error('Failed to open explorer:', err);
    }
  };

  // Confirm selection
  const handleConfirm = () => {
    if (selectedPath) {
      onSelect(selectedPath, freeSpaceMb);
      onClose();
    }
  };

  if (!isOpen) return null;

  const filteredFolders = folders.filter((f) =>
    f.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const freeGb = (freeSpaceMb / 1024).toFixed(1);
  const totalGb = (totalSpaceMb / 1024).toFixed(1);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-sm font-mono animate-in fade-in duration-200">
      <div className="bg-theme-card border-4 border-black shadow-brutal-lg w-full max-w-4xl max-h-[90vh] flex flex-col text-theme-text overflow-hidden transition-colors duration-200">
        {/* Header */}
        <div className="bg-[#00FF66] text-black px-4 py-3 border-b-4 border-black flex items-center justify-between select-none">
          <div className="flex items-center gap-2">
            <FolderOpen className="w-5 h-5 fill-black" />
            <h3 className="font-black text-sm sm:text-base tracking-wide uppercase">
              FILE EXPLORER // SELECT DESTINATION FOLDER
            </h3>
          </div>
          <button
            onClick={onClose}
            className="p-1 hover:bg-black hover:text-[#00FF66] transition-colors border-2 border-transparent hover:border-black"
            title="Close Explorer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Quick Access & Drives Bar */}
        <div className="p-3 bg-theme-surface border-b-2 border-black flex flex-wrap items-center gap-2 text-xs">
          {/* Drives */}
          <div className="flex items-center gap-1.5 mr-2">
            <HardDrive className="w-4 h-4 text-theme-muted" />
            <span className="font-black text-theme-muted">DRIVES:</span>
            {drives.map((d) => (
              <button
                key={d.path}
                type="button"
                onClick={() => navigateTo(d.path)}
                className={`px-2 py-1 font-bold border-2 border-black transition-all ${
                  currentPath.toUpperCase().startsWith(d.path.toUpperCase())
                    ? 'bg-[#00FF66] text-black shadow-brutal-sm font-black'
                    : 'bg-theme-card text-theme-text hover:bg-theme-cardHover'
                }`}
              >
                {d.name.includes('(') ? d.name.match(/\((.*?)\)/)?.[1] || d.path : d.name}
              </button>
            ))}
          </div>

          {/* Quick Shortcuts */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-black text-theme-muted ml-1">QUICK ACCESS:</span>
            {quickPaths.map((qp) => (
              <button
                key={qp.name}
                type="button"
                onClick={() => navigateTo(qp.path)}
                className={`px-2 py-1 font-bold border-2 border-black transition-all ${
                  currentPath.toLowerCase() === qp.path.toLowerCase()
                    ? 'bg-black text-[#00FF66] font-black'
                    : 'bg-theme-card text-theme-text hover:bg-theme-cardHover'
                }`}
              >
                {qp.name}
              </button>
            ))}
          </div>
        </div>

        {/* Navigation & Breadcrumb Toolbar */}
        <div className="p-3 bg-theme-card border-b-2 border-black flex flex-wrap items-center justify-between gap-2">
          {/* Back/Up button + Breadcrumbs */}
          <div className="flex items-center gap-1.5 flex-1 min-w-[280px] overflow-hidden">
            <button
              type="button"
              onClick={() => parentPath && navigateTo(parentPath)}
              disabled={!parentPath || isLoading}
              className="p-1.5 neo-btn neo-btn-white text-xs disabled:opacity-40"
              title="Go Up One Directory"
            >
              <ArrowUp className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => navigateTo(currentPath)}
              disabled={isLoading}
              className="p-1.5 neo-btn neo-btn-white text-xs"
              title="Refresh Current Directory"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </button>

            {/* Breadcrumb Trail */}
            <div className="flex items-center gap-1 overflow-x-auto whitespace-nowrap px-2 py-1 bg-theme-surface border-2 border-black flex-1 text-xs">
              <Laptop className="w-3.5 h-3.5 text-theme-muted shrink-0 mr-1" />
              {breadcrumbs.map((b, idx) => (
                <React.Fragment key={b.path}>
                  <button
                    type="button"
                    onClick={() => navigateTo(b.path)}
                    className={`hover:underline font-bold ${
                      idx === breadcrumbs.length - 1
                        ? 'font-black text-[#00FF66] bg-black px-1.5 py-0.5'
                        : 'text-theme-text'
                    }`}
                  >
                    {b.name || b.path}
                  </button>
                  {idx < breadcrumbs.length - 1 && (
                    <ChevronRight className="w-3 h-3 text-theme-muted shrink-0" />
                  )}
                </React.Fragment>
              ))}
            </div>
          </div>

          {/* Action buttons on toolbar */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsCreatingFolder(!isCreatingFolder)}
              className="neo-btn neo-btn-white text-xs py-1.5 px-3 flex items-center gap-1.5"
            >
              <FolderPlus className="w-3.5 h-3.5 text-[#00FF66]" />
              <span>NEW FOLDER</span>
            </button>

            {onOpenNativeDialog && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenNativeDialog();
                }}
                className="neo-btn neo-btn-white text-xs py-1.5 px-3 flex items-center gap-1.5"
                title="Launch Windows System Dialog"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>NATIVE DIALOG</span>
              </button>
            )}
          </div>
        </div>

        {/* Inline New Folder Form */}
        {isCreatingFolder && (
          <form
            onSubmit={handleCreateFolder}
            className="p-3 bg-[#FFE600] border-b-2 border-black flex items-center gap-2 text-black"
          >
            <FolderPlus className="w-4 h-4 shrink-0" />
            <span className="text-xs font-black shrink-0">NEW FOLDER NAME:</span>
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="e.g. YouTube Downloads"
              autoFocus
              className="neo-input flex-1 py-1 px-2 text-xs bg-white text-black font-bold"
            />
            <button type="submit" className="neo-btn neo-btn-dark text-xs py-1 px-3">
              CREATE
            </button>
            <button
              type="button"
              onClick={() => {
                setIsCreatingFolder(false);
                setNewFolderName('');
              }}
              className="neo-btn neo-btn-white text-xs py-1 px-3"
            >
              CANCEL
            </button>
            {creationError && (
              <span className="text-xs text-red-700 font-bold ml-2">{creationError}</span>
            )}
          </form>
        )}

        {/* Filter Input */}
        <div className="px-3 py-2 bg-theme-surface border-b-2 border-black flex items-center gap-2 text-xs">
          <Search className="w-3.5 h-3.5 text-theme-muted shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Type to filter folders in current view..."
            className="w-full bg-transparent border-none outline-none text-theme-text text-xs placeholder:text-theme-muted"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="text-xs font-bold text-theme-muted hover:text-theme-text"
            >
              CLEAR
            </button>
          )}
        </div>

        {/* Directory Contents List */}
        <div className="flex-1 overflow-y-auto p-3 min-h-[260px] max-h-[400px] bg-theme-card">
          {errorMessage && (
            <div className="p-4 bg-[#FF3366] text-white font-bold text-xs border-2 border-black flex items-center gap-2 mb-3">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-12 gap-3 text-theme-muted">
              <RefreshCw className="w-6 h-6 animate-spin text-[#00FF66]" />
              <span className="text-xs font-bold">Scanning filesystem directories...</span>
            </div>
          ) : filteredFolders.length === 0 ? (
            <div className="text-center py-12 text-theme-muted text-xs">
              <Folder className="w-10 h-10 mx-auto mb-2 opacity-30 text-[#00FF66]" />
              <p className="font-bold">No subdirectories found.</p>
              <p className="text-[11px] mt-1 text-theme-secondary">
                You can save files directly in this directory or click <strong>NEW FOLDER</strong> above to create one.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
              {filteredFolders.map((folder) => {
                const isSelected = selectedPath.toLowerCase() === folder.path.toLowerCase();
                return (
                  <div
                    key={folder.path}
                    onClick={() => handleFolderClick(folder.path)}
                    onDoubleClick={() => handleFolderDoubleClick(folder.path)}
                    className={`p-2.5 border-2 text-left cursor-pointer transition-all flex items-center justify-between gap-2 select-none ${
                      isSelected
                        ? 'bg-[#00FF66] text-black border-black font-black shadow-brutal-sm'
                        : 'bg-theme-surface hover:bg-theme-cardHover text-theme-text border-black'
                    }`}
                  >
                    <div className="flex items-center gap-2 overflow-hidden">
                      <Folder
                        className={`w-4 h-4 shrink-0 ${
                          isSelected ? 'fill-black text-black' : 'text-[#00FF66]'
                        }`}
                      />
                      <span className="text-xs font-bold truncate" title={folder.name}>
                        {folder.name}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleFolderDoubleClick(folder.path);
                      }}
                      className={`text-[10px] px-1.5 py-0.5 border border-black font-bold shrink-0 transition-colors ${
                        isSelected
                          ? 'bg-black text-[#00FF66] hover:bg-neutral-800'
                          : 'bg-theme-card text-theme-text hover:bg-theme-surface'
                      }`}
                      title="Open this folder"
                    >
                      OPEN &rarr;
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Selection & Confirmation Bar */}
        <div className="p-4 bg-theme-surface border-t-4 border-black flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex-1 overflow-hidden">
            <div className="flex items-center gap-2 text-[11px] font-black text-theme-muted mb-1">
              <span>TARGET DIRECTORY:</span>
              {freeSpaceMb > 0 && (
                <span className="text-black bg-[#FFE600] px-1.5 py-0.2 border border-black font-black text-[10px]">
                  {freeGb} GB FREE (OF {totalGb} GB)
                </span>
              )}
            </div>
            <div className="text-xs font-black text-theme-text truncate bg-theme-card px-2 py-1.5 border-2 border-black">
              {selectedPath || currentPath}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleOpenCurrentInExplorer}
              className="neo-btn neo-btn-white text-xs py-2 px-3 flex items-center gap-1.5"
              title="Open currently selected folder in Windows Explorer"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>IN EXPLORER</span>
            </button>

            <button
              type="button"
              onClick={handleConfirm}
              disabled={!selectedPath && !currentPath}
              className="neo-btn neo-btn-green text-xs sm:text-sm py-2 px-5 flex items-center gap-2 shadow-brutal font-black"
            >
              <Check className="w-4 h-4" />
              <span>SELECT THIS FOLDER</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
