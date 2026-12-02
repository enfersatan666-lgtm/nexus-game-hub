/** localStorage helpers (always guarded: storage can be missing or throw in private windows). */

const collapsedKey = (serverId: string) => `nexus:collapsed-categories:${serverId}`;

export function loadCollapsed(serverId: string): Set<string> {
  try {
    const raw = localStorage.getItem(collapsedKey(serverId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function saveCollapsed(serverId: string, collapsed: ReadonlySet<string>): void {
  try {
    localStorage.setItem(collapsedKey(serverId), JSON.stringify([...collapsed]));
  } catch {
    /* ignore */
  }
}

export const welcomeSeenKey = (serverId: string, userId: string) => `nexus:welcome-seen:${serverId}:${userId}`;

export function hasSeenWelcome(serverId: string, userId: string): boolean {
  try {
    return localStorage.getItem(welcomeSeenKey(serverId, userId)) === '1';
  } catch {
    return false;
  }
}

export function markWelcomeSeen(serverId: string, userId: string): void {
  try {
    localStorage.setItem(welcomeSeenKey(serverId, userId), '1');
  } catch {
    /* ignore */
  }
}
