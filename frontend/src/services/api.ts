import axios from 'axios';
import type {
  AnalyzeResponse,
  StartDownloadRequest,
  StartDownloadResponse,
  QueueStatusResponse,
  FolderSelectResponse,
  HealthResponse,
  QuickPathItem,
  SystemDriveItem,
  DirectoryListResponse,
  CreateFolderResponse,
} from './types';

function getApiBase(): string {
  const envUrl = (import.meta.env.VITE_API_URL || import.meta.env.VITE_BACKEND_URL)?.trim();
  if (!envUrl) {
    return '/api';
  }
  const clean = envUrl.replace(/\/+$/, '');
  return clean.endsWith('/api') ? clean : `${clean}/api`;
}

const API_BASE = getApiBase();

export const api = {
  async getHealth(): Promise<HealthResponse> {
    const res = await axios.get<HealthResponse>(`${API_BASE}/health`);
    return res.data;
  },

  async analyzeUrl(url: string): Promise<AnalyzeResponse> {
    const res = await axios.post<AnalyzeResponse>(`${API_BASE}/analyze`, { url });
    return res.data;
  },

  async startDownload(payload: StartDownloadRequest): Promise<StartDownloadResponse> {
    const res = await axios.post<StartDownloadResponse>(`${API_BASE}/download/start`, payload);
    return res.data;
  },

  async getDownloadStatus(): Promise<QueueStatusResponse> {
    const res = await axios.get<QueueStatusResponse>(`${API_BASE}/download/status`);
    return res.data;
  },

  async pauseDownload(queue_id: string): Promise<{ status: string; message: string }> {
    const res = await axios.post(`${API_BASE}/download/pause`, { queue_id });
    return res.data;
  },

  async resumeDownload(queue_id: string): Promise<{ status: string; message: string }> {
    const res = await axios.post(`${API_BASE}/download/resume`, { queue_id });
    return res.data;
  },

  async cancelCurrent(queue_id: string): Promise<{ status: string; cancelled_item: string; next_item: string }> {
    const res = await axios.post(`${API_BASE}/download/cancel`, { queue_id, scope: 'current' });
    return res.data;
  },

  async cancelAll(queue_id: string): Promise<{ status: string; total_cancelled: number }> {
    const res = await axios.post(`${API_BASE}/download/cancel-all`, { queue_id, scope: 'all' });
    return res.data;
  },

  async retryFailed(queue_id: string): Promise<{ status: string; retry_count: number; new_queue_id: string }> {
    const res = await axios.post(`${API_BASE}/download/retry-failed`, { queue_id });
    return res.data;
  },

  async selectFolder(title?: string, initial_folder?: string): Promise<FolderSelectResponse> {
    const res = await axios.post<FolderSelectResponse>(`${API_BASE}/folder-select`, { title, initial_folder });
    return res.data;
  },

  async validateFolder(folder: string): Promise<FolderSelectResponse> {
    const res = await axios.post<FolderSelectResponse>(`${API_BASE}/folder-validate`, { folder });
    return res.data;
  },

  async openFolder(folder: string): Promise<{ success: boolean; folder: string; message?: string }> {
    const res = await axios.post(`${API_BASE}/folder-open`, { folder });
    return res.data;
  },

  async getDrives(): Promise<SystemDriveItem[]> {
    const res = await axios.get<SystemDriveItem[]>(`${API_BASE}/filesystem/drives`);
    return res.data;
  },

  async getQuickPaths(): Promise<QuickPathItem[]> {
    const res = await axios.get<QuickPathItem[]>(`${API_BASE}/filesystem/quick-paths`);
    return res.data;
  },

  async listDirectory(path?: string): Promise<DirectoryListResponse> {
    const res = await axios.post<DirectoryListResponse>(`${API_BASE}/filesystem/list`, { path });
    return res.data;
  },

  async createFolder(parent_path: string, folder_name: string): Promise<CreateFolderResponse> {
    const res = await axios.post<CreateFolderResponse>(`${API_BASE}/filesystem/create-folder`, {
      parent_path,
      folder_name,
    });
    return res.data;
  },
};
