export type WsConnectionStatus = 'connecting' | 'connected' | 'reconnecting';

export interface ReconnectingWsOptions {
  onOpen: (ws: WebSocket) => void;
  onMessage: (data: Record<string, unknown>) => void;
  onStatusChange: (status: WsConnectionStatus) => void;
}

export class ReconnectingWsClient {
  private ws: WebSocket | null = null;
  private closedByUser = false;
  private retryAttempt = 0;
  private retryTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private readonly options: ReconnectingWsOptions;

  constructor(options: ReconnectingWsOptions) {
    this.options = options;
    this.handleVisibilityOrOnline = this.handleVisibilityOrOnline.bind(this);
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleVisibilityOrOnline);
      document.addEventListener('visibilitychange', this.handleVisibilityOrOnline);
    }
    this.connect();
  }

  private getWsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  private handleVisibilityOrOnline(): void {
    if (this.closedByUser) return;
    if (document.visibilityState === 'visible' && (!this.ws || this.ws.readyState !== WebSocket.OPEN)) {
      this.reconnectNow();
    }
  }

  public reconnectNow(): void {
    if (this.closedByUser) return;
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.connect();
  }

  private connect(): void {
    if (this.closedByUser) return;
    this.options.onStatusChange(this.retryAttempt === 0 ? 'connecting' : 'reconnecting');

    const socket = new WebSocket(this.getWsUrl());
    this.ws = socket;

    socket.onopen = () => {
      if (this.closedByUser || this.ws !== socket) return;
      this.retryAttempt = 0;
      this.options.onStatusChange('connected');
      this.options.onOpen(socket);

      if (this.heartbeatTimer !== null) {
        window.clearInterval(this.heartbeatTimer);
      }
      this.heartbeatTimer = window.setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'ping' }));
        }
      }, 25000);
    };

    socket.onmessage = (event) => {
      try {
        const parsed = JSON.parse(String(event.data)) as Record<string, unknown>;
        this.options.onMessage(parsed);
      } catch {
        // ignore malformed packets
      }
    };

    socket.onclose = () => {
      if (this.heartbeatTimer !== null) {
        window.clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
      }
      if (this.closedByUser) return;
      this.options.onStatusChange('reconnecting');
      const delay = Math.min(3000, 350 * Math.pow(2, this.retryAttempt));
      this.retryAttempt += 1;
      this.retryTimer = window.setTimeout(() => {
        this.connect();
      }, delay);
    };

    socket.onerror = () => {
      socket.close();
    };
  }

  public send(payload: unknown): boolean {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  public dispose(): void {
    this.closedByUser = true;
    if (this.retryTimer !== null) {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleVisibilityOrOnline);
      document.removeEventListener('visibilitychange', this.handleVisibilityOrOnline);
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
