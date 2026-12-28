import { registerSW } from 'virtual:pwa-register';

export interface PWAState {
  supported: boolean;
  registered: boolean;
  offlineReady: boolean;
  needRefresh: boolean;
}

type Listener = (state: PWAState) => void;

const listeners = new Set<Listener>();
let initialized = false;
let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null;

let state: PWAState = {
  supported: typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
  registered: false,
  offlineReady: false,
  needRefresh: false,
};

function emit(patch: Partial<PWAState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) {
    listener(state);
  }
}

export function getPWAState(): PWAState {
  return state;
}

export function subscribePWAState(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function initPWA(callbacks?: {
  onOfflineReady?: () => void;
  onNeedRefresh?: () => void;
}): void {
  if (initialized || typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  initialized = true;

  try {
    updateSWFn = registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        if (registration) {
          emit({ registered: true });
          // Periodically check for updated app shell when back online
          window.addEventListener('online', () => {
            void registration.update().catch(() => {});
          });
        }
      },
      onOfflineReady() {
        emit({ offlineReady: true, registered: true });
        callbacks?.onOfflineReady?.();
      },
      onNeedRefresh() {
        emit({ needRefresh: true, registered: true });
        callbacks?.onNeedRefresh?.();
      },
      onRegisterError() {
        emit({ registered: false });
      },
    });
  } catch {
    emit({ registered: false });
  }
}

export async function applyPWAUpdate(): Promise<void> {
  if (!updateSWFn) return;
  await updateSWFn(true);
}
