import { useEffect, useRef, useState, useCallback } from 'react';

export interface WebSocketMessage {
  event_type: 'progress_update' | 'download_complete';
  current_video?: {
    index: number;
    video_id: string;
    title: string;
    status: string;
    percentage: number;
    bytes_downloaded: number;
    total_bytes: number;
    speed_mbps: number;
    eta_seconds: number;
    stage?: string | null;
  };
  overall_status?: string;
  queue_items?: import('../services/types').QueueItemState[];
  queue_summary?: {
    total_requested: number;
    completed: number;
    downloading: number;
    waiting: number;
    failed: number;
    skipped: number;
    cancelled: number;
  };
  summary?: {
    total_requested: number;
    completed: number;
    skipped: number;
    failed: number;
    total_bytes_downloaded: number;
    elapsed_seconds: number;
  };
  failed_items?: Array<{
    index: number;
    video_id: string;
    title: string;
    error: string;
    message: string;
  }>;
}

export function useWebSocket(
  onMessageReceived?: (msg: WebSocketMessage) => void,
  enabled: boolean = true
) {
  const [isConnected, setIsConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<number | undefined>(undefined);
  const unmountedRef = useRef(false);
  const enabledRef = useRef(enabled);
  const connectRef = useRef<() => void>(undefined);

  useEffect(() => {
    enabledRef.current = enabled;
  }, [enabled]);

  // Keep latest callback in a ref so a new callback doesn't tear down the socket
  const onMessageRef = useRef(onMessageReceived);
  useEffect(() => {
    onMessageRef.current = onMessageReceived;
  }, [onMessageReceived]);

  const connect = useCallback(() => {
    try {
      let wsUrl: string;
      const customWs = import.meta.env.VITE_WS_URL?.trim();
      const customApi = (import.meta.env.VITE_API_URL || import.meta.env.VITE_BACKEND_URL)?.trim();

      if (customWs) {
        wsUrl = customWs.endsWith('/ws') ? customWs : `${customWs.replace(/\/+$/, '')}/ws`;
      } else if (customApi) {
        // Derive ws/wss from configured backend HTTP/HTTPS URL
        const cleanApi = customApi.replace(/\/+$/, '').replace(/\/api$/, '');
        const wsProto = cleanApi.startsWith('https://') ? 'wss://' : 'ws://';
        const hostWithoutProto = cleanApi.replace(/^https?:\/\//, '');
        wsUrl = `${wsProto}${hostWithoutProto}/ws`;
      } else {
        // Use current origin host so Vite dev proxy (/ws) and production reverse-proxies both work on any port
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        wsUrl = `${protocol}//${window.location.host}/ws`;
      }

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setIsConnected(true);
      };

      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data);
          onMessageRef.current?.(parsed);
        } catch {
          // Non-JSON message (e.g. pong)
        }
      };

      ws.onclose = () => {
        setIsConnected(false);
        if (unmountedRef.current || !enabledRef.current) return; // don't reconnect after unmount or logout
        // Attempt reconnect after 3 seconds
        reconnectTimeoutRef.current = window.setTimeout(() => {
          connectRef.current?.();
        }, 3000);
      };

      ws.onerror = () => {
        ws.close();
      };
    } catch {
      // Connection setup error; socket remains disconnected
    }
  }, []);

  useEffect(() => {
    connectRef.current = connect;
  }, [connect]);

  useEffect(() => {
    unmountedRef.current = false;
    if (!enabled) {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }

    const initTimer = window.setTimeout(() => {
      if (!unmountedRef.current && enabledRef.current) {
        connect();
      }
    }, 0);
    return () => {
      unmountedRef.current = true;
      clearTimeout(initTimer);
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [connect, enabled]);

  const sendPing = useCallback(() => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send('ping');
    }
  }, []);

  return { isConnected, sendPing };
}
