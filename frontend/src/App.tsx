import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Loader2 } from 'lucide-react';
import { Navbar } from './components/Navbar';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { SignupPage } from './pages/SignupPage';
import { UrlInputPage } from './pages/UrlInputPage';
import { VideoListPage } from './pages/VideoListPage';
import { QualitySelectPage } from './pages/QualitySelectPage';
import { DownloadPage } from './pages/DownloadPage';
import { CompletionPage } from './pages/CompletionPage';
import { useWebSocket } from './hooks/useWebSocket';
import type { WebSocketMessage } from './hooks/useWebSocket';
import { api, setUnauthorizedHandler } from './services/api';
import type {
  AnalyzeResponse,
  AuthUser,
  AuthView,
  HealthResponse,
  QueueStatusResponse,
} from './services/types';
import {
  pickSaveFileHandle,
  pickDirectoryWithNativeDialog,
  writeUrlToFileHandle,
  saveUrlToDirectoryHandle,
  supportsSaveFilePicker,
  supportsDirectoryPicker,
  VIDEO_MP4_FILTER,
  type BrowserFileSystemFileHandle,
  type BrowserFileSystemDirectoryHandle,
} from './services/fileDialogs';
import { generateFilenamePreview } from './services/utils';

export const App: React.FC = () => {
  // Theme State: 'dark' (default) or 'light' (off-white brutalist)
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    return (localStorage.getItem('yt_theme') as 'dark' | 'light') || 'dark';
  });

  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      localStorage.setItem('yt_theme', next);
      return next;
    });
  };

  useEffect(() => {
    if (theme === 'light') {
      document.body.classList.add('light-theme');
    } else {
      document.body.classList.remove('light-theme');
    }
  }, [theme]);

  // Auth State
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [authView, setAuthView] = useState<AuthView>('landing');
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [isLoggingOut, setIsLoggingOut] = useState<boolean>(false);

  // Wizard Step: 1 = URL, 2 = List, 3 = Config, 4 = Download, 5 = Complete
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [health, setHealth] = useState<HealthResponse | null>(null);

  // Analysis & Video Data
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [metadata, setMetadata] = useState<AnalyzeResponse | null>(null);
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);

  // Configuration Settings (downloadFolder stays empty by default; never force Downloads)
  const [selectedQuality, setSelectedQuality] = useState<string>('Best Available');
  const [downloadFolder, setDownloadFolder] = useState<string>('');
  const [freeSpaceMb, setFreeSpaceMb] = useState<number>(500000);
  const [namingMode, setNamingMode] = useState<'index_title' | 'title_only' | 'index_only' | 'custom'>('index_title');
  const [customTemplate, setCustomTemplate] = useState<string>('%(playlist_index)03d - %(title)s.%(ext)s');
  const [filePolicy, setFilePolicy] = useState<'skip' | 'overwrite' | 'ask'>('skip');

  // Active Queue State
  const [queueStatus, setQueueStatus] = useState<QueueStatusResponse>({
    queue_id: '',
    overall_status: 'idle',
    current_video_index: 0,
    current_video_id: '',
    current_video_title: '',
    current_video_progress: {
      percentage: 0,
      bytes_downloaded: 0,
      total_bytes: 0,
      speed_mbps: 0,
      eta_seconds: 0,
    },
    queue_items: [],
    summary: {
      total_requested: 0,
      completed: 0,
      downloading: 0,
      waiting: 0,
      failed: 0,
      skipped: 0,
      cancelled: 0,
    },
  });

  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [startError, setStartError] = useState<string | null>(null);
  const [pendingFileHandle, setPendingFileHandle] = useState<BrowserFileSystemFileHandle | null>(null);
  const [directoryHandle, setDirectoryHandle] = useState<BrowserFileSystemDirectoryHandle | null>(null);
  const [isAutoSaving, setIsAutoSaving] = useState(false);
  const [autoSaveNotice, setAutoSaveNotice] = useState<string | null>(null);
  const [autoSaveError, setAutoSaveError] = useState<string | null>(null);

  const timerRef = useRef<number | undefined>(undefined);
  const pendingFileHandleRef = useRef<BrowserFileSystemFileHandle | null>(null);
  const directoryHandleRef = useRef<BrowserFileSystemDirectoryHandle | null>(null);
  const finalizedQueueIdRef = useRef<string | null>(null);

  const updatePendingFileHandle = (handle: BrowserFileSystemFileHandle | null) => {
    pendingFileHandleRef.current = handle;
    setPendingFileHandle(handle);
  };

  const updateDirectoryHandle = (handle: BrowserFileSystemDirectoryHandle | null) => {
    directoryHandleRef.current = handle;
    setDirectoryHandle(handle);
  };

  // Persist finished downloads to user-picked Save As / Directory Handle exactly once
  const finalizeAndShowCompletion = useCallback(async (status: QueueStatusResponse) => {
    setQueueStatus(status);
    if (typeof status.elapsed_seconds === 'number') {
      setElapsedSeconds(status.elapsed_seconds);
    }
    setCurrentStep(5);

    if (!status.queue_id || finalizedQueueIdRef.current === status.queue_id) {
      return;
    }
    finalizedQueueIdRef.current = status.queue_id;

    const fileHandle = pendingFileHandleRef.current;
    const dirHandle = directoryHandleRef.current;
    pendingFileHandleRef.current = null;
    setPendingFileHandle(null);

    const completedItems = status.queue_items.filter(
      (i) => i.status === 'completed' || i.status === 'skipped'
    );
    if (completedItems.length === 0) return;

    if (fileHandle) {
      setIsAutoSaving(true);
      setAutoSaveError(null);
      try {
        await writeUrlToFileHandle(fileHandle, api.getDownloadFileUrl(completedItems[0].id));
        setAutoSaveNotice(`Saved file directly to your chosen Save As destination: "${fileHandle.name}"`);
      } catch (err: any) {
        setAutoSaveError(err?.message || `Failed writing file to "${fileHandle.name}". You can retry using SAVE AS... below.`);
      } finally {
        setIsAutoSaving(false);
      }
      return;
    }

    if (dirHandle) {
      setIsAutoSaving(true);
      setAutoSaveError(null);
      try {
        let count = 0;
        for (const item of completedItems) {
          const name = item.filename || `${item.title}.mp4`;
          await saveUrlToDirectoryHandle(dirHandle, name, api.getDownloadFileUrl(item.id));
          count += 1;
        }
        setAutoSaveNotice(`Saved ${count} file(s) directly into your chosen folder "${dirHandle.name}".`);
      } catch (err: any) {
        setAutoSaveError(err?.message || `Failed writing files to "${dirHandle.name}". You can save each file individually below.`);
      } finally {
        setIsAutoSaving(false);
      }
    }
  }, []);

  // Initial Health Check, Session Restore, & Crash-Recovery Queue Check
  useEffect(() => {
    let active = true;
    const fetchStartupState = async () => {
      try {
        const h = await api.getHealth();
        if (!active) return;
        setHealth(h);
        if (typeof h.free_space_mb === 'number') {
          setFreeSpaceMb(h.free_space_mb);
        }
      } catch (err) {
        console.error('Backend health check error:', err);
      }

      try {
        const currentUser = await api.getMe();
        if (!active) return;
        setUser(currentUser);

        try {
          const status = await api.getDownloadStatus();
          if (!active) return;
          const hasPending = status.queue_items?.some(
            (i) => i.status === 'waiting' || i.status === 'downloading'
          );
          if (
            status.overall_status === 'downloading' ||
            (status.overall_status === 'paused' && hasPending)
          ) {
            setQueueStatus(status);
            if (typeof status.elapsed_seconds === 'number') {
              setElapsedSeconds(status.elapsed_seconds);
            }
            setCurrentStep(4);
          }
        } catch {
          // Ignore if queue status endpoint is unavailable on startup
        }
      } catch {
        if (!active) return;
        setUser(null);
      } finally {
        if (active) {
          setAuthLoading(false);
        }
      }
    };
    fetchStartupState();
    return () => {
      active = false;
    };
  }, []);

  // Real-time WebSocket Progress Listener
  const handleWebSocketMessage = useCallback((msg: WebSocketMessage) => {
    if (msg.event_type === 'progress_update') {
      setQueueStatus((prev) => {
        const updated = { ...prev };
        if (msg.overall_status) {
          updated.overall_status = msg.overall_status as QueueStatusResponse['overall_status'];
        }
        if (msg.queue_items) {
          updated.queue_items = msg.queue_items;
        }
        if (msg.current_video) {
          updated.current_video_index = msg.current_video.index;
          updated.current_video_id = msg.current_video.video_id;
          updated.current_video_title = msg.current_video.title;
          updated.current_video_progress = {
            percentage: msg.current_video.percentage,
            bytes_downloaded: msg.current_video.bytes_downloaded,
            total_bytes: msg.current_video.total_bytes,
            speed_mbps: msg.current_video.speed_mbps,
            eta_seconds: msg.current_video.eta_seconds,
            stage: msg.current_video.stage,
          };
        }
        if (msg.queue_summary) {
          updated.summary = msg.queue_summary;
        }
        return updated;
      });

      if (msg.overall_status === 'completed' || msg.overall_status === 'cancelled') {
        api.getDownloadStatus().then((status) => {
          finalizeAndShowCompletion(status);
        });
      }
    } else if (msg.event_type === 'download_complete') {
      api.getDownloadStatus().then((status) => {
        finalizeAndShowCompletion(status);
      });
    }
  }, [finalizeAndShowCompletion]);

  useWebSocket(handleWebSocketMessage, Boolean(user));

  // Polling fallback during download step
  useEffect(() => {
    if (currentStep === 4) {
      let pollInFlight = false;
      let disposed = false;
      const pollInterval = window.setInterval(async () => {
        if (pollInFlight || disposed) return;
        pollInFlight = true;
        try {
          const status = await api.getDownloadStatus();
          if (disposed) return;
          setQueueStatus(status);
          const allItemsFinished =
            status.queue_items.length > 0 &&
            status.queue_items.every((i) =>
              ['completed', 'skipped', 'failed', 'cancelled'].includes(i.status)
            );
          if (
            status.overall_status === 'completed' ||
            status.overall_status === 'cancelled' ||
            allItemsFinished
          ) {
            finalizeAndShowCompletion(status);
          }
        } catch {
          // Ignore transient errors; WebSocket remains the primary update channel.
        } finally {
          pollInFlight = false;
        }
      }, 1000);

      return () => {
        disposed = true;
        clearInterval(pollInterval);
      };
    }
  }, [currentStep, finalizeAndShowCompletion]);

  // Elapsed timer (ticks only while actively downloading, not when paused)
  useEffect(() => {
    if (currentStep !== 4 || queueStatus.overall_status !== 'downloading') {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = undefined;
      }
      return;
    }

    timerRef.current = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = undefined;
      }
    };
  }, [currentStep, queueStatus.overall_status]);

  // Actions
  const handleAnalyzeUrl = async (url: string) => {
    setIsAnalyzing(true);
    setAnalysisError(null);
    try {
      const res = await api.analyzeUrl(url);
      setMetadata(res);
      setSelectedIndices(res.videos.map((v) => v.index));
      setCurrentStep(2);
    } catch (err: any) {
      const msg =
        err.response?.data?.detail?.message ||
        err.response?.data?.message ||
        'Unable to extract YouTube information. Ensure URL is public and valid.';
      setAnalysisError(msg);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleStartDownload = async () => {
    if (!metadata || selectedIndices.length === 0) return;

    setStartError(null);
    setAutoSaveNotice(null);
    setAutoSaveError(null);
    finalizedQueueIdRef.current = null;

    const selectedVideos = metadata.videos.filter((v) => selectedIndices.includes(v.index));
    const requestVideos = selectedVideos.map((v) => {
      const filename = generateFilenamePreview(v.title, v.index, namingMode, customTemplate);
      return {
        video_id: v.video_id,
        index: v.index,
        quality: selectedQuality,
        filename,
        title: v.title,
        url: v.url,
      };
    });

    const explicitServerPath = downloadFolder.trim();

    // Unless user explicitly entered a custom local server path, prompt via native browser Save As / Directory Picker
    if (!explicitServerPath) {
      if (requestVideos.length === 1) {
        if (!pendingFileHandleRef.current && supportsSaveFilePicker()) {
          try {
            const pick = await pickSaveFileHandle({
              suggestedName: requestVideos[0].filename,
              types: VIDEO_MP4_FILTER,
            });
            if (pick.cancelled || !pick.handle) {
              // User cancelled Save As dialog -> abort without downloading anything
              return;
            }
            updatePendingFileHandle(pick.handle);
          } catch (err: any) {
            setStartError(err?.message || 'Could not open Save As dialog.');
            return;
          }
        }
      } else if (!directoryHandleRef.current && supportsDirectoryPicker()) {
        try {
          const dir = await pickDirectoryWithNativeDialog();
          if (dir.cancelled || !dir.handle) {
            // User cancelled folder picker -> abort without downloading anything
            return;
          }
          updateDirectoryHandle(dir.handle);
        } catch (err: any) {
          setStartError(err?.message || 'Could not open folder selection dialog.');
          return;
        }
      }
    }

    try {
      setElapsedSeconds(0);
      await api.startDownload({
        videos: requestVideos,
        download_folder: explicitServerPath || undefined,
        existing_file_policy: filePolicy,
      });

      const initialStatus = await api.getDownloadStatus();
      setQueueStatus(initialStatus);
      setCurrentStep(4);
    } catch (err: any) {
      const msg = err.response?.data?.detail?.message || 'Failed to start download queue.';
      setStartError(msg);
    }
  };

  const handlePause = async () => {
    if (queueStatus.queue_id) {
      await api.pauseDownload(queueStatus.queue_id);
      const updated = await api.getDownloadStatus();
      setQueueStatus(updated);
    }
  };

  const handleResume = async () => {
    if (queueStatus.queue_id) {
      await api.resumeDownload(queueStatus.queue_id);
      const updated = await api.getDownloadStatus();
      setQueueStatus(updated);
    }
  };

  const handleCancelCurrent = async () => {
    if (queueStatus.queue_id) {
      await api.cancelCurrent(queueStatus.queue_id);
      const updated = await api.getDownloadStatus();
      setQueueStatus(updated);
    }
  };

  const handleCancelAll = async () => {
    if (window.confirm('Are you sure you want to cancel the entire queue?')) {
      if (queueStatus.queue_id) {
        await api.cancelAll(queueStatus.queue_id);
        const updated = await api.getDownloadStatus();
        finalizeAndShowCompletion(updated);
      }
    }
  };

  const handleRetryFailed = async () => {
    if (queueStatus.queue_id) {
      finalizedQueueIdRef.current = null;
      await api.retryFailed(queueStatus.queue_id);
      const updated = await api.getDownloadStatus();
      setQueueStatus(updated);
      setCurrentStep(4);
    }
  };

  const handleReset = useCallback(() => {
    setMetadata(null);
    setSelectedIndices([]);
    setAnalysisError(null);
    setStartError(null);
    updatePendingFileHandle(null);
    updateDirectoryHandle(null);
    setAutoSaveNotice(null);
    setAutoSaveError(null);
    finalizedQueueIdRef.current = null;
    setQueueStatus({
      queue_id: '',
      overall_status: 'idle',
      current_video_index: 0,
      current_video_id: '',
      current_video_title: '',
      current_video_progress: {
        percentage: 0,
        bytes_downloaded: 0,
        total_bytes: 0,
        speed_mbps: 0,
        eta_seconds: 0,
      },
      queue_items: [],
      summary: {
        total_requested: 0,
        completed: 0,
        downloading: 0,
        waiting: 0,
        failed: 0,
        skipped: 0,
        cancelled: 0,
      },
    });
    setElapsedSeconds(0);
    setCurrentStep(1);
  }, []);

  // Global 401 handler: return to login view when a protected request fails with 401
  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      handleReset();
      setAuthNotice('Your session expired or you are not logged in. Please sign in to continue.');
      setAuthView('login');
    });
    return () => setUnauthorizedHandler(null);
  }, [handleReset]);

  const handleAuthSuccess = (authenticatedUser: AuthUser) => {
    setAuthNotice(null);
    setUser(authenticatedUser);
    handleReset();
  };

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await api.logout();
    } catch {
      // Clear local session state even if logout request fails
    } finally {
      setUser(null);
      handleReset();
      setAuthNotice(null);
      setAuthView('landing');
      setIsLoggingOut(false);
    }
  };

  // Calculate total estimated MB for selected videos
  const totalEstimatedMb = (metadata?.videos || [])
    .filter((v) => selectedIndices.includes(v.index))
    .reduce((acc, v) => {
      const size =
        v.quality_sizes?.[selectedQuality] ||
        (selectedQuality === 'Best Available' ? v.quality_sizes?.['best'] : undefined) ||
        v.quality_sizes?.['1080p'] ||
        v.quality_sizes?.['720p'] ||
        v.estimated_size_mb ||
        25;
      return acc + size;
    }, 0);

  return (
    <div className={`min-h-screen bg-theme-bg text-theme-text flex flex-col selection:bg-[#00FF66] selection:text-black ${theme === 'light' ? 'light-theme' : ''}`}>
      <Navbar
        health={health}
        currentStep={currentStep}
        theme={theme}
        onToggleTheme={toggleTheme}
        user={user}
        authView={authView}
        onNavigateAuth={(view) => {
          setAuthNotice(null);
          setAuthView(view);
        }}
        onLogout={handleLogout}
        isLoggingOut={isLoggingOut}
      />

      <main className="flex-1">
        {authLoading ? (
          <div className="max-w-md mx-auto py-20 px-4 font-mono">
            <div className="bg-theme-card border-4 border-black shadow-brutal p-8 text-center">
              <Loader2 className="w-8 h-8 animate-spin mx-auto mb-3 text-[#00FF66]" />
              <p className="text-sm font-black uppercase text-theme-text">
                CHECKING SESSION...
              </p>
            </div>
          </div>
        ) : !user ? (
          <>
            {authView === 'landing' && (
              <LandingPage
                onGetStarted={() => {
                  setAuthNotice(null);
                  setAuthView('signup');
                }}
                onLogin={() => {
                  setAuthNotice(null);
                  setAuthView('login');
                }}
              />
            )}

            {authView === 'login' && (
              <LoginPage
                onSuccess={handleAuthSuccess}
                onSwitchToSignup={() => {
                  setAuthNotice(null);
                  setAuthView('signup');
                }}
                onBackToLanding={() => {
                  setAuthNotice(null);
                  setAuthView('landing');
                }}
                notice={authNotice}
              />
            )}

            {authView === 'signup' && (
              <SignupPage
                onSuccess={handleAuthSuccess}
                onSwitchToLogin={() => {
                  setAuthNotice(null);
                  setAuthView('login');
                }}
                onBackToLanding={() => {
                  setAuthNotice(null);
                  setAuthView('landing');
                }}
              />
            )}
          </>
        ) : (
          <>
            {currentStep === 1 && (
              <UrlInputPage
                onAnalyze={handleAnalyzeUrl}
                isLoading={isAnalyzing}
                error={analysisError}
              />
            )}

            {currentStep === 2 && metadata && (
              <VideoListPage
                metadata={metadata}
                selectedIndices={selectedIndices}
                onSelectionChange={setSelectedIndices}
                onProceed={() => setCurrentStep(3)}
                onBack={() => setCurrentStep(1)}
                selectedQuality={selectedQuality}
              />
            )}

            {currentStep === 3 && metadata && (
              <QualitySelectPage
                selectedQuality={selectedQuality}
                onSelectQuality={setSelectedQuality}
                selectedCount={selectedIndices.length}
                totalEstimatedMb={totalEstimatedMb}
                downloadFolder={downloadFolder}
                onFolderChange={setDownloadFolder}
                freeSpaceMb={freeSpaceMb}
                onFreeSpaceChange={setFreeSpaceMb}
                namingMode={namingMode}
                onNamingModeChange={setNamingMode}
                customTemplate={customTemplate}
                onCustomTemplateChange={setCustomTemplate}
                filePolicy={filePolicy}
                onFilePolicyChange={setFilePolicy}
                onStartDownload={handleStartDownload}
                onBack={() => setCurrentStep(2)}
                sampleVideoTitle={metadata.videos[0]?.title || ''}
                pendingFileHandle={pendingFileHandle}
                onPendingFileHandleChange={updatePendingFileHandle}
                directoryHandle={directoryHandle}
                onDirectoryHandleChange={updateDirectoryHandle}
                startError={startError}
              />
            )}

            {currentStep === 4 && (
              <DownloadPage
                queueStatus={queueStatus}
                elapsedSeconds={elapsedSeconds}
                onPause={handlePause}
                onResume={handleResume}
                onCancelCurrent={handleCancelCurrent}
                onCancelAll={handleCancelAll}
                onViewReport={() => setCurrentStep(5)}
              />
            )}

            {currentStep === 5 && (
              <CompletionPage
                queueStatus={queueStatus}
                downloadFolder={downloadFolder}
                directoryHandle={directoryHandle}
                elapsedSeconds={elapsedSeconds}
                isAutoSaving={isAutoSaving}
                autoSaveNotice={autoSaveNotice}
                autoSaveError={autoSaveError}
                onRetryFailed={handleRetryFailed}
                onReset={handleReset}
              />
            )}
          </>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t-3 border-black bg-theme-navbarBg py-4 text-center font-mono text-xs text-theme-muted transition-colors duration-200">
        <div>YT RIPPER PRO // WINDOWS NATIVE PYTHON ENGINE // FFMPEG MERGED</div>
      </footer>
    </div>
  );
};

export default App;
