export type BackendMode = 'firebase' | 'demo';

export interface SavedSession {
  code: string;
  role: 'host' | 'player';
  playerId?: string;
  displayName?: string;
  mode: BackendMode;
  updatedAt: number;
}

const SESSION_KEY = 'canasta_club_session_v1';
const DEMO_UID_KEY = 'canasta_club_demo_uid_v1';

export function loadSavedSession(): SavedSession | null {
  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedSession;
    if (!parsed.code || !parsed.role || !parsed.mode) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveSession(session: SavedSession): void {
  try {
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function clearSavedSession(): void {
  try {
    window.localStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore
  }
}

/**
 * Generates or retrieves a stable per-tab (sessionStorage) or per-browser UID for Local Demo Mode,
 * allowing two browser tabs on the same computer to act as Host and Player simultaneously!
 */
export function getOrCreateDemoUid(): string {
  try {
    let uid = window.sessionStorage.getItem(DEMO_UID_KEY);
    if (!uid) {
      uid = `demo_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
      window.sessionStorage.setItem(DEMO_UID_KEY, uid);
    }
    return uid;
  } catch {
    return `demo_${Math.random().toString(36).slice(2, 10)}`;
  }
}
