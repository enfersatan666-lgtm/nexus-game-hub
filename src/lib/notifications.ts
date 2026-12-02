/**
 * Pure notification logic (no React, no Supabase): decision rules, text
 * sanitisation, throttling and mute windows. Browser / Tauri APIs are injected
 * so everything here is unit-testable.
 */

export type NotificationLevel = 'all' | 'mentions' | 'none';
export type NotificationScopeType = 'server' | 'channel';

/** Row of notification_settings (schema-0004). */
export interface NotificationSetting {
  scope_type: NotificationScopeType;
  scope_id: string;
  level: NotificationLevel;
  muted_until: string | null;
}

/** Default level when no row exists for a server. */
export const DEFAULT_LEVEL: NotificationLevel = 'mentions';
/** Sentinel stored in muted_until for "until I unmute". */
export const MUTE_FOREVER_ISO = '9999-12-31T00:00:00.000Z';
export const BODY_MAX_CHARS = 100;
/** Raw characters examined to build a body (markdown can shrink the text, a message holds at most 4000). */
export const BODY_INPUT_MAX = 1000;
export const THROTTLE_WINDOW_MS = 5000;
export const GLOBAL_ENABLED_KEY = 'nexus:notifications:enabled';

export const settingKey = (type: NotificationScopeType, id: string) => `${type}:${id}`;
export type SettingsMap = Record<string, NotificationSetting>;

/* ------------------------------------------------------------------ */
/* Mute windows                                                        */
/* ------------------------------------------------------------------ */

export function isMuted(setting: Pick<NotificationSetting, 'muted_until'> | undefined | null, now: number): boolean {
  if (!setting?.muted_until) return false;
  const t = Date.parse(setting.muted_until);
  return Number.isFinite(t) && t > now;
}

export function isMutedForever(setting: Pick<NotificationSetting, 'muted_until'> | undefined | null, now: number): boolean {
  if (!isMuted(setting, now)) return false;
  return Date.parse(setting!.muted_until as string) >= Date.parse('9000-01-01T00:00:00Z');
}

export type MuteDuration = '1h' | '8h' | '24h' | 'forever' | 'off';

/** ISO value to store in muted_until for a mute choice ('off' => null). */
export function muteUntil(duration: MuteDuration, now: number): string | null {
  switch (duration) {
    case '1h': return new Date(now + 3_600_000).toISOString();
    case '8h': return new Date(now + 8 * 3_600_000).toISOString();
    case '24h': return new Date(now + 24 * 3_600_000).toISOString();
    case 'forever': return MUTE_FOREVER_ISO;
    default: return null;
  }
}

/** Human label such as "Muted until 14:30" / "Muted until you unmute". */
export function muteLabel(setting: Pick<NotificationSetting, 'muted_until'> | undefined | null, now: number): string | null {
  if (!isMuted(setting, now)) return null;
  if (isMutedForever(setting, now)) return 'Muted until you unmute';
  const d = new Date(setting!.muted_until as string);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `Muted until ${hh}:${mm}`;
}

/* ------------------------------------------------------------------ */
/* Level resolution                                                    */
/* ------------------------------------------------------------------ */

/**
 * A channel row fully overrides the server row (its level AND its mute window).
 * Without a channel row the server row applies; without either: 'mentions'.
 * A muted scope resolves to 'none'.
 */
export function resolveLevel(
  settings: SettingsMap,
  serverId: string,
  channelId: string,
  now: number,
): NotificationLevel {
  const ch = settings[settingKey('channel', channelId)];
  if (ch) return isMuted(ch, now) ? 'none' : ch.level;
  const sv = settings[settingKey('server', serverId)];
  if (sv) return isMuted(sv, now) ? 'none' : sv.level;
  return DEFAULT_LEVEL;
}

/* ------------------------------------------------------------------ */
/* Text sanitisation                                                   */
/* ------------------------------------------------------------------ */

/** Replaces <@id> / <@!id> / <@&id> tokens with '@someone'. */
export function replaceMentionTokens(text: string): string {
  return text.replace(/<@[!&]?[0-9a-zA-Z-]+>/g, '@someone');
}

/** Removes the markdown rendered by lib/markdown.tsx (and a few common extras). */
export function stripMarkdown(text: string): string {
  let t = text;
  t = t.replace(/```[a-zA-Z0-9_+-]*\n?([\s\S]*?)```/g, '$1');
  t = t.replace(/`([^`]*)`/g, '$1');
  t = t.replace(/\*\*([^*]+)\*\*/g, '$1');
  t = t.replace(/__([^_]+)__/g, '$1');
  t = t.replace(/\*([^*\n]+)\*/g, '$1');
  t = t.replace(/(^|\s)_([^_\n]+)_(?=\s|$)/g, '$1$2');
  t = t.replace(/~~([^~]+)~~/g, '$1');
  t = t.replace(/^\s{0,3}(#{1,6}|>)\s+/gm, '');
  t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1');
  return t;
}

/** Notification body: mentions neutralised, markdown stripped, whitespace collapsed, max 100 chars. */
export function sanitizeBody(content: string, max = BODY_MAX_CHARS): string {
  // Only the first characters can reach the notification: bound the work done by the (non-trivial) regexes
  const clean = stripMarkdown(replaceMentionTokens(content.slice(0, BODY_INPUT_MAX))).replace(/\s+/g, ' ').trim();
  const chars = Array.from(clean);
  if (chars.length <= max) return clean;
  return chars.slice(0, max).join('').trimEnd() + '…';
}

/** '<username> in #<channel>' */
export function channelTitle(username: string, channelName: string): string {
  return `${username} in #${channelName}`;
}

/* ------------------------------------------------------------------ */
/* Decisions                                                           */
/* ------------------------------------------------------------------ */

export interface FocusState {
  /** document.hasFocus() && visible */
  windowFocused: boolean;
  /** True when the conversation this event belongs to is the one on screen. */
  conversationOpen: boolean;
}

export const suppressedByFocus = (f: FocusState) => f.windowFocused && f.conversationOpen;

export interface ChannelMessageInput {
  authorId: string;
  mentionedUserIds?: string[] | null;
  mentionedRoleIds?: string[] | null;
  mentionEveryone?: boolean | null;
  /** Author of the message this one replies to (null if unknown / not a reply). */
  replyToAuthorId?: string | null;
}

export function isMentionOfMe(msg: ChannelMessageInput, myId: string, myRoleIds: ReadonlySet<string> | readonly string[]): boolean {
  if (msg.mentionEveryone) return true;
  if (msg.mentionedUserIds?.includes(myId)) return true;
  const roles = msg.mentionedRoleIds ?? [];
  if (roles.length) {
    const has = (id: string) => (myRoleIds instanceof Set ? myRoleIds.has(id) : (myRoleIds as readonly string[]).includes(id));
    if (roles.some(has)) return true;
  }
  return msg.replyToAuthorId === myId;
}

export interface ChannelDecisionInput {
  msg: ChannelMessageInput;
  myId: string;
  myRoleIds: ReadonlySet<string> | readonly string[];
  settings: SettingsMap;
  serverId: string;
  channelId: string;
  now: number;
  globalEnabled: boolean;
  focus: FocusState;
}

export function shouldNotifyChannelMessage(i: ChannelDecisionInput): boolean {
  if (!i.globalEnabled) return false;
  if (i.msg.authorId === i.myId) return false;
  if (suppressedByFocus(i.focus)) return false;
  const level = resolveLevel(i.settings, i.serverId, i.channelId, i.now);
  if (level === 'none') return false;
  if (level === 'all') return true;
  return isMentionOfMe(i.msg, i.myId, i.myRoleIds);
}

export interface DmDecisionInput {
  senderId: string;
  myId: string;
  /** Id of the DM conversation (other user id, or group id) for per-conversation mute. */
  conversationId: string;
  settings: SettingsMap;
  now: number;
  globalEnabled: boolean;
  focus: FocusState;
}

/** DMs and group DMs always notify unless globally off, muted, or set to 'none'. */
export function shouldNotifyDirect(i: DmDecisionInput): boolean {
  if (!i.globalEnabled) return false;
  if (i.senderId === i.myId) return false;
  if (suppressedByFocus(i.focus)) return false;
  const row = i.settings[settingKey('channel', i.conversationId)];
  if (row && (isMuted(row, i.now) || row.level === 'none')) return false;
  return true;
}

/* ------------------------------------------------------------------ */
/* Throttle / burst collapsing                                         */
/* ------------------------------------------------------------------ */

export interface ThrottleItem {
  title: string;
  body: string;
}

export type ThrottleResult<T extends ThrottleItem> =
  | { kind: 'show'; item: T }
  | { kind: 'queued'; flushAt: number };

export interface FlushResult<T extends ThrottleItem> {
  /** Single message => its own text; several => "N new messages". */
  item: T;
  count: number;
}

/**
 * At most one notification per key per window. The first event shows at once;
 * events inside the window are counted and released by flush() as a single
 * "N new messages" notification once the window has elapsed.
 */
export class NotificationThrottle<T extends ThrottleItem> {
  private readonly lastShown = new Map<string, number>();
  private readonly pending = new Map<string, { count: number; last: T }>();

  constructor(private readonly windowMs = THROTTLE_WINDOW_MS) {}

  submit(key: string, item: T, now: number): ThrottleResult<T> {
    const last = this.lastShown.get(key);
    const p = this.pending.get(key);
    if (p || (last !== undefined && now - last < this.windowMs)) {
      this.pending.set(key, { count: (p?.count ?? 0) + 1, last: item });
      return { kind: 'queued', flushAt: (last ?? now) + this.windowMs };
    }
    this.lastShown.set(key, now);
    return { kind: 'show', item };
  }

  flush(key: string, now: number): FlushResult<T> | null {
    const p = this.pending.get(key);
    if (!p) return null;
    this.pending.delete(key);
    this.lastShown.set(key, now);
    const item: T =
      p.count === 1 ? p.last : { ...p.last, body: `${p.count} new messages` };
    return { item, count: p.count };
  }

  hasPending(key: string): boolean {
    return this.pending.has(key);
  }

  clear() {
    this.lastShown.clear();
    this.pending.clear();
  }
}

/* ------------------------------------------------------------------ */
/* Delivery (Tauri plugin with Web Notification fallback)              */
/* ------------------------------------------------------------------ */

export type PermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

export interface TauriNotificationApi {
  isPermissionGranted(): Promise<boolean>;
  requestPermission(): Promise<'granted' | 'denied' | 'default'>;
  sendNotification(options: { title: string; body?: string }): void | Promise<void>;
}

export interface WebNotificationLike {
  permission: NotificationPermission;
  new (title: string, options?: { body?: string; tag?: string }): { onclick: ((ev: unknown) => void) | null; close(): void };
  requestPermission(): Promise<NotificationPermission>;
}

export interface NotifierDeps {
  isTauri: () => boolean;
  loadTauri: () => Promise<TauriNotificationApi>;
  getWebNotification: () => WebNotificationLike | undefined;
}

/** Privacy: when on, notifications never show who wrote or what (lock screen / screen sharing safe). */
export const HIDE_CONTENT_KEY = 'nexus:notifications:hide-content';
export const HIDDEN_TITLE = 'Nexus';
export const HIDDEN_BODY = 'You have a new message';

export function readHideContent(storage?: Pick<Storage, 'getItem'>): boolean {
  try {
    return (storage ?? window.localStorage).getItem(HIDE_CONTENT_KEY) === 'true';
  } catch {
    return false;
  }
}

export function writeHideContent(value: boolean, storage?: Pick<Storage, 'setItem'>): void {
  try {
    (storage ?? window.localStorage).setItem(HIDE_CONTENT_KEY, value ? 'true' : 'false');
  } catch { /* ignore */ }
}

/** Generic notification text: no sender, no channel / conversation name, no message excerpt. */
export function redactNotification<T extends ThrottleItem>(item: T): T {
  return { ...item, title: HIDDEN_TITLE, body: HIDDEN_BODY };
}

export function isTauriRuntime(w: { __TAURI_INTERNALS__?: unknown } | undefined = typeof window === 'undefined' ? undefined : (window as never)): boolean {
  return !!w && typeof w.__TAURI_INTERNALS__ !== 'undefined';
}

export const defaultNotifierDeps: NotifierDeps = {
  isTauri: () => isTauriRuntime(),
  loadTauri: () => import('@tauri-apps/plugin-notification') as Promise<TauriNotificationApi>,
  getWebNotification: () => (typeof Notification === 'undefined' ? undefined : (Notification as unknown as WebNotificationLike)),
};

export async function getPermissionState(deps: NotifierDeps = defaultNotifierDeps): Promise<PermissionState> {
  try {
    if (deps.isTauri()) {
      const api = await deps.loadTauri();
      return (await api.isPermissionGranted()) ? 'granted' : 'default';
    }
    const N = deps.getWebNotification();
    return N ? (N.permission as PermissionState) : 'unsupported';
  } catch {
    return 'unsupported';
  }
}

/** Must be called from a user gesture (browsers require it). */
export async function requestPermission(deps: NotifierDeps = defaultNotifierDeps): Promise<PermissionState> {
  try {
    if (deps.isTauri()) {
      const api = await deps.loadTauri();
      return await api.requestPermission();
    }
    const N = deps.getWebNotification();
    if (!N) return 'unsupported';
    return (await N.requestPermission()) as PermissionState;
  } catch {
    return 'unsupported';
  }
}

/**
 * Shows a notification if permission is already granted (never prompts).
 * Returns true when a notification was dispatched. `onClick` only fires for
 * the Web Notification path (the Tauri v2 desktop plugin exposes no click event).
 */
export async function showNotification(
  item: ThrottleItem & { tag?: string },
  onClick?: () => void,
  deps: NotifierDeps = defaultNotifierDeps,
  hideContent: boolean = item.tag === 'nexus-test' ? false : readHideContent(),
): Promise<boolean> {
  if (hideContent) item = redactNotification(item);
  try {
    if (deps.isTauri()) {
      const api = await deps.loadTauri();
      if (!(await api.isPermissionGranted())) return false;
      await api.sendNotification({ title: item.title, body: item.body });
      return true;
    }
    const N = deps.getWebNotification();
    if (!N || N.permission !== 'granted') return false;
    const n = new N(item.title, { body: item.body, tag: item.tag });
    n.onclick = () => {
      try { window.focus(); } catch { /* ignore */ }
      onClick?.();
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Global on/off (localStorage, always guarded)                        */
/* ------------------------------------------------------------------ */

export function readGlobalEnabled(storage?: Pick<Storage, 'getItem'>): boolean {
  try {
    const s = storage ?? window.localStorage;
    return s.getItem(GLOBAL_ENABLED_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function writeGlobalEnabled(value: boolean, storage?: Pick<Storage, 'setItem'>): void {
  try {
    (storage ?? window.localStorage).setItem(GLOBAL_ENABLED_KEY, value ? 'true' : 'false');
  } catch { /* ignore */ }
}
