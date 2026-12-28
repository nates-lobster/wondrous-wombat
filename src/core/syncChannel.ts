export type SyncChannelMessage =
  | {
      type: 'workspaces_updated';
      scope: 'guest' | 'cloud';
      tabId: string;
      updatedAt: string;
    }
  | {
      type: 'mutations_updated';
      tabId: string;
      count: number;
    }
  | {
      type: 'sync_completed';
      tabId: string;
      latestSeq: number;
      syncedAt: string;
    };

const CHANNEL_NAME = 'osmosis-sync-v1';
const STORAGE_PING_KEY = 'osmosis-sync-ping-v1';

export function createTabId(): string {
  return `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export class SyncChannel {
  readonly tabId: string;
  private bc: BroadcastChannel | null = null;
  private handlers = new Set<(msg: SyncChannelMessage) => void>();
  private onStorage: ((e: StorageEvent) => void) | null = null;

  constructor(tabId = createTabId()) {
    this.tabId = tabId;
    if (typeof window === 'undefined') return;

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.bc = new BroadcastChannel(CHANNEL_NAME);
        this.bc.onmessage = (event: MessageEvent<SyncChannelMessage>) => {
          const msg = event.data;
          if (!msg || msg.tabId === this.tabId) return;
          this.dispatch(msg);
        };
      } catch {
        this.bc = null;
      }
    }

    // Fallback for environments without BroadcastChannel (e.g. older WebViews)
    this.onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_PING_KEY || !e.newValue) return;
      try {
        const msg = JSON.parse(e.newValue) as SyncChannelMessage;
        if (!msg || msg.tabId === this.tabId) return;
        this.dispatch(msg);
      } catch {
        // ignore malformed event
      }
    };
    window.addEventListener('storage', this.onStorage);
  }

  private dispatch(msg: SyncChannelMessage): void {
    for (const handler of this.handlers) {
      handler(msg);
    }
  }

  subscribe(handler: (msg: SyncChannelMessage) => void): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  broadcast(msg: SyncChannelMessage): void {
    if (this.bc) {
      try {
        this.bc.postMessage(msg);
      } catch {
        // ignore closed channel
      }
    }
    try {
      localStorage.setItem(STORAGE_PING_KEY, JSON.stringify({ ...msg, _nonce: Math.random() }));
    } catch {
      // ignore quota/private-mode errors
    }
  }

  close(): void {
    if (this.bc) {
      try {
        this.bc.close();
      } catch {
        // ignore
      }
      this.bc = null;
    }
    if (this.onStorage && typeof window !== 'undefined') {
      window.removeEventListener('storage', this.onStorage);
      this.onStorage = null;
    }
    this.handlers.clear();
  }
}
