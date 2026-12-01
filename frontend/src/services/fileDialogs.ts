/**
 * Browser-native file dialog utilities using progressive enhancement:
 * - File System Access API (showOpenFilePicker, showSaveFilePicker, showDirectoryPicker)
 *   where supported (Chromium browsers: Chrome, Edge)
 * - Standard HTML <input type="file"> and Blob URL <a download> fallbacks
 *   for cross-browser compatibility (Firefox, Safari, etc.)
 */

export interface FileAcceptFilter {
  description?: string;
  accept: Record<string, string[]>;
}

export interface BrowserFileSystemFileHandle {
  kind: 'file';
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<FileSystemWritableFileStream>;
}

export interface BrowserFileSystemDirectoryHandle {
  kind: 'directory';
  name: string;
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  getFileHandle: (name: string, options?: { create?: boolean }) => Promise<BrowserFileSystemFileHandle>;
}

interface PickerWindow {
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    excludeAcceptAllOption?: boolean;
    types?: FileAcceptFilter[];
  }) => Promise<BrowserFileSystemFileHandle[]>;
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    excludeAcceptAllOption?: boolean;
    types?: FileAcceptFilter[];
  }) => Promise<BrowserFileSystemFileHandle>;
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';
  }) => Promise<BrowserFileSystemDirectoryHandle>;
}

function getPickerWindow(): PickerWindow {
  return window as unknown as PickerWindow;
}

export function isAbortError(err: unknown): boolean {
  return (
    err instanceof DOMException
      ? err.name === 'AbortError'
      : typeof err === 'object' && err !== null && (err as { name?: string }).name === 'AbortError'
  );
}

export function supportsOpenFilePicker(): boolean {
  return typeof getPickerWindow().showOpenFilePicker === 'function';
}

export function supportsSaveFilePicker(): boolean {
  return typeof getPickerWindow().showSaveFilePicker === 'function';
}

export function supportsDirectoryPicker(): boolean {
  return typeof getPickerWindow().showDirectoryPicker === 'function';
}

export const COMMON_IMPORT_FILTERS: FileAcceptFilter[] = [
  {
    description: 'URL Lists & Structured Data (.txt, .csv, .json)',
    accept: {
      'text/plain': ['.txt'],
      'text/csv': ['.csv'],
      'application/json': ['.json'],
    },
  },
];

export const VIDEO_MP4_FILTER: FileAcceptFilter[] = [
  {
    description: 'MP4 Video (.mp4)',
    accept: { 'video/mp4': ['.mp4'] },
  },
];

export const REPORT_EXPORT_FILTERS: FileAcceptFilter[] = [
  {
    description: 'Text Report (.txt)',
    accept: { 'text/plain': ['.txt'] },
  },
  {
    description: 'JSON Report (.json)',
    accept: { 'application/json': ['.json'] },
  },
  {
    description: 'CSV Report (.csv)',
    accept: { 'text/csv': ['.csv'] },
  },
];

export interface OpenFilesOptions {
  multiple?: boolean;
  accept?: string;
  types?: FileAcceptFilter[];
}

export interface OpenFilesResult {
  files: File[];
  cancelled: boolean;
  method: 'picker' | 'input';
}

/**
 * Opens native file selection dialog via showOpenFilePicker when available,
 * falling back cleanly to a hidden <input type="file"> element.
 */
export async function openFilesWithNativeDialog(
  options: OpenFilesOptions = {}
): Promise<OpenFilesResult> {
  const { multiple = true, accept = '.txt,.csv,.json', types = COMMON_IMPORT_FILTERS } = options;
  const picker = getPickerWindow().showOpenFilePicker;

  if (typeof picker === 'function') {
    try {
      const handles = await picker({ multiple, types });
      const files = await Promise.all(handles.map((h) => h.getFile()));
      return { files, cancelled: false, method: 'picker' };
    } catch (err) {
      if (isAbortError(err)) {
        return { files: [], cancelled: true, method: 'picker' };
      }
      // Fall through to standard <input type="file"> on non-abort security/browser errors
    }
  }

  return new Promise<OpenFilesResult>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = multiple;
    if (accept) input.accept = accept;
    input.style.display = 'none';

    let settled = false;
    const cleanup = () => {
      window.removeEventListener('focus', onWindowFocus);
      if (input.parentNode) {
        input.parentNode.removeChild(input);
      }
    };

    const finish = (files: File[], cancelled: boolean) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ files, cancelled, method: 'input' });
    };

    input.addEventListener('change', () => {
      const selected = input.files ? Array.from(input.files) : [];
      finish(selected, selected.length === 0);
    });

    input.addEventListener('cancel', () => {
      finish([], true);
    });

    // Fallback cancel detection for older browsers without input 'cancel' event
    const onWindowFocus = () => {
      window.setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) {
          finish([], true);
        }
      }, 350);
    };
    window.addEventListener('focus', onWindowFocus);

    document.body.appendChild(input);
    input.click();
  });
}

export interface SaveFileResult {
  saved: boolean;
  cancelled: boolean;
  method: 'picker' | 'blob-download';
  fileName?: string;
}

/**
 * Triggers a Blob download via temporary Object URL + <a download>.
 */
export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
}

/**
 * Saves a Blob or remote file URL using showSaveFilePicker when supported,
 * with automatic Blob URL + <a download> fallback for Firefox/Safari.
 */
export async function saveFileWithNativeDialog(params: {
  suggestedName: string;
  types?: FileAcceptFilter[];
  blob?: Blob;
  url?: string;
}): Promise<SaveFileResult> {
  const { suggestedName, types, blob, url } = params;
  const savePicker = getPickerWindow().showSaveFilePicker;

  if (typeof savePicker === 'function') {
    try {
      const handle = await savePicker({ suggestedName, types });

      if (blob) {
        const writable = await handle.createWritable();
        await writable.write(blob);
        await writable.close();
      } else if (url) {
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error(`Download failed with status ${response.status}`);
        }
        const writable = await handle.createWritable();
        if (response.body) {
          await response.body.pipeTo(writable);
        } else {
          await writable.write(await response.blob());
          await writable.close();
        }
      }

      return {
        saved: true,
        cancelled: false,
        method: 'picker',
        fileName: handle.name || suggestedName,
      };
    } catch (err) {
      if (isAbortError(err)) {
        return { saved: false, cancelled: true, method: 'picker' };
      }
      // Re-throw fetch/IO errors instead of silently masking server failures
      if (!url || (err instanceof Error && err.message.startsWith('Download failed'))) {
        throw err;
      }
    }
  }

  // Fallback: fetch Blob (if URL given) and trigger standard <a download> via Object URL
  let downloadBlob = blob;
  if (!downloadBlob && url) {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Download failed with status ${response.status}`);
    }
    downloadBlob = await response.blob();
  }

  if (!downloadBlob) {
    throw new Error('No file data provided to save.');
  }

  triggerBlobDownload(downloadBlob, suggestedName);
  return {
    saved: true,
    cancelled: false,
    method: 'blob-download',
    fileName: suggestedName,
  };
}

export interface DirectoryPickerResult {
  handle: BrowserFileSystemDirectoryHandle | null;
  cancelled: boolean;
  supported: boolean;
}

/**
 * Opens native directory picker via window.showDirectoryPicker when supported.
 */
export async function pickDirectoryWithNativeDialog(): Promise<DirectoryPickerResult> {
  const dirPicker = getPickerWindow().showDirectoryPicker;
  if (typeof dirPicker !== 'function') {
    return { handle: null, cancelled: false, supported: false };
  }

  try {
    const handle = await dirPicker({ mode: 'readwrite', startIn: 'downloads' });
    return { handle, cancelled: false, supported: true };
  } catch (err) {
    if (isAbortError(err)) {
      return { handle: null, cancelled: true, supported: true };
    }
    throw err;
  }
}

/**
 * Writes a remote file into a user-granted FileSystemDirectoryHandle,
 * requesting readwrite permission first if needed.
 */
export async function saveUrlToDirectoryHandle(
  dirHandle: BrowserFileSystemDirectoryHandle,
  fileName: string,
  url: string
): Promise<void> {
  if (dirHandle.queryPermission && dirHandle.requestPermission) {
    const current = await dirHandle.queryPermission({ mode: 'readwrite' });
    if (current !== 'granted') {
      const requested = await dirHandle.requestPermission({ mode: 'readwrite' });
      if (requested !== 'granted') {
        throw new Error('Permission to write to the selected folder was denied.');
      }
    }
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${fileName} (HTTP ${response.status}).`);
  }

  const fileHandle = await dirHandle.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  if (response.body) {
    await response.body.pipeTo(writable);
  } else {
    await writable.write(await response.blob());
    await writable.close();
  }
}

const YOUTUBE_URL_PATTERN =
  /https?:\/\/(?:[a-zA-Z0-9_-]+\.)?(?:youtube\.com|youtu\.be)\/[^\s"'<>]+/gi;

/**
 * Extracts unique YouTube URLs from imported .txt, .csv, or .json files.
 */
export async function extractYouTubeUrlsFromFiles(files: File[]): Promise<string[]> {
  const found = new Set<string>();

  for (const file of files) {
    const text = await file.text();
    if (file.name.toLowerCase().endsWith('.json')) {
      try {
        const parsed = JSON.parse(text);
        const rawText = JSON.stringify(parsed);
        for (const m of rawText.matchAll(YOUTUBE_URL_PATTERN)) {
          found.add(m[0].replace(/[),.;]+$/, ''));
        }
        continue;
      } catch {
        // Fall through to plain-text regex scan if JSON is malformed
      }
    }

    for (const m of text.matchAll(YOUTUBE_URL_PATTERN)) {
      found.add(m[0].replace(/[),.;]+$/, ''));
    }
  }

  return Array.from(found);
}
