import axios from 'axios';
import type {
  AnalyzeResponse,
  AuthResponse,
  AuthUser,
  StartDownloadRequest,
  StartDownloadResponse,
  QueueStatusResponse,
  FolderSelectResponse,
  HealthResponse,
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

const apiClient = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
});

let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const requestUrl: string = error?.config?.url || '';
    const isAuthRoute = requestUrl.includes('/auth/');
    if (status === 401 && !isAuthRoute && unauthorizedHandler) {
      unauthorizedHandler();
    }
    return Promise.reject(error);
  }
);

export const api = {
  async getHealth(): Promise<HealthResponse> {
    const res = await apiClient.get<HealthResponse>('/health');
    return res.data;
  },

  async signup(email: string, password: string): Promise<AuthUser> {
    const res = await apiClient.post<AuthResponse>('/auth/signup', { email, password });
    return res.data.user;
  },

  async login(email: string, password: string): Promise<AuthUser> {
    const res = await apiClient.post<AuthResponse>('/auth/login', { email, password });
    return res.data.user;
  },

  async logout(): Promise<void> {
    await apiClient.post('/auth/logout');
  },

  async getMe(): Promise<AuthUser> {
    const res = await apiClient.get<AuthResponse>('/auth/me');
    return res.data.user;
  },

  async analyzeUrl(url: string): Promise<AnalyzeResponse> {
    const res = await apiClient.post<AnalyzeResponse>('/analyze', { url });
    return res.data;
  },

  async startDownload(payload: StartDownloadRequest): Promise<StartDownloadResponse> {
    const res = await apiClient.post<StartDownloadResponse>('/download/start', payload);
    return res.data;
  },

  async getDownloadStatus(): Promise<QueueStatusResponse> {
    const res = await apiClient.get<QueueStatusResponse>('/download/status');
    return res.data;
  },

  async pauseDownload(queue_id: string): Promise<{ status: string; message: string }> {
    const res = await apiClient.post('/download/pause', { queue_id });
    return res.data;
  },

  async resumeDownload(queue_id: string): Promise<{ status: string; message: string }> {
    const res = await apiClient.post('/download/resume', { queue_id });
    return res.data;
  },

  async cancelCurrent(queue_id: string): Promise<{ status: string; cancelled_item: string; next_item: string }> {
    const res = await apiClient.post('/download/cancel', { queue_id, scope: 'current' });
    return res.data;
  },

  async cancelAll(queue_id: string): Promise<{ status: string; total_cancelled: number }> {
    const res = await apiClient.post('/download/cancel-all', { queue_id, scope: 'all' });
    return res.data;
  },

  async retryFailed(queue_id: string): Promise<{ status: string; retry_count: number; new_queue_id: string }> {
    const res = await apiClient.post('/download/retry-failed', { queue_id });
    return res.data;
  },

  async selectFolder(title?: string, initial_folder?: string): Promise<FolderSelectResponse> {
    const res = await apiClient.post<FolderSelectResponse>('/folder-select', { title, initial_folder });
    return res.data;
  },

  async validateFolder(folder: string): Promise<FolderSelectResponse> {
    const res = await apiClient.post<FolderSelectResponse>('/folder-validate', { folder });
    return res.data;
  },

  async openFolder(folder: string): Promise<{ success: boolean; folder: string; message?: string }> {
    const res = await apiClient.post('/folder-open', { folder });
    return res.data;
  },

  getDownloadFileUrl(itemId: string): string {
    return `${API_BASE}/download/file/${encodeURIComponent(itemId)}`;
  },
};
