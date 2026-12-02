import { describe, it, expect, vi } from 'vitest';
import {
  isMuted, isMutedForever, muteUntil, muteLabel, resolveLevel, settingKey, sanitizeBody, stripMarkdown,
  replaceMentionTokens, channelTitle, isMentionOfMe, shouldNotifyChannelMessage, shouldNotifyDirect,
  NotificationThrottle, getPermissionState, requestPermission, showNotification, isTauriRuntime,
  readGlobalEnabled, writeGlobalEnabled, MUTE_FOREVER_ISO, HIDDEN_BODY, HIDDEN_TITLE, readHideContent, redactNotification, writeHideContent,
  type SettingsMap, type NotifierDeps, type NotificationSetting,
} from './notifications';

const NOW = Date.parse('2026-01-01T12:00:00Z');
const row = (type: 'server' | 'channel', id: string, level: NotificationSetting['level'], muted: string | null = null): [string, NotificationSetting] =>
  [settingKey(type, id), { scope_type: type, scope_id: id, level, muted_until: muted }];
const map = (...rows: [string, NotificationSetting][]): SettingsMap => Object.fromEntries(rows);
const FOCUS_OFF = { windowFocused: false, conversationOpen: false };

describe('mute windows', () => {
  it('detects active, expired and absent mutes', () => {
    expect(isMuted(undefined, NOW)).toBe(false);
    expect(isMuted({ muted_until: null }, NOW)).toBe(false);
    expect(isMuted({ muted_until: new Date(NOW + 1000).toISOString() }, NOW)).toBe(true);
    expect(isMuted({ muted_until: new Date(NOW - 1000).toISOString() }, NOW)).toBe(false);
    expect(isMuted({ muted_until: 'garbage' }, NOW)).toBe(false);
  });
  it('computes durations', () => {
    expect(muteUntil('1h', NOW)).toBe(new Date(NOW + 3_600_000).toISOString());
    expect(muteUntil('8h', NOW)).toBe(new Date(NOW + 8 * 3_600_000).toISOString());
    expect(muteUntil('24h', NOW)).toBe(new Date(NOW + 86_400_000).toISOString());
    expect(muteUntil('forever', NOW)).toBe(MUTE_FOREVER_ISO);
    expect(muteUntil('off', NOW)).toBeNull();
  });
  it('knows forever and labels', () => {
    expect(isMutedForever({ muted_until: MUTE_FOREVER_ISO }, NOW)).toBe(true);
    expect(isMutedForever({ muted_until: muteUntil('1h', NOW) }, NOW)).toBe(false);
    expect(muteLabel({ muted_until: MUTE_FOREVER_ISO }, NOW)).toBe('Muted until you unmute');
    expect(muteLabel({ muted_until: muteUntil('1h', NOW) }, NOW)).toMatch(/^Muted until \d\d:\d\d$/);
    expect(muteLabel({ muted_until: null }, NOW)).toBeNull();
  });
});

describe('resolveLevel', () => {
  it('defaults to mentions', () => expect(resolveLevel({}, 's', 'c', NOW)).toBe('mentions'));
  it('uses the server row', () => expect(resolveLevel(map(row('server', 's', 'all')), 's', 'c', NOW)).toBe('all'));
  it('channel overrides server, including un-muting', () => {
    const future = new Date(NOW + 1e6).toISOString();
    const s = map(row('server', 's', 'none', future), row('channel', 'c', 'all'));
    expect(resolveLevel(s, 's', 'c', NOW)).toBe('all');
    expect(resolveLevel(s, 's', 'other', NOW)).toBe('none');
  });
  it('muted scope resolves to none, expired mute is ignored', () => {
    expect(resolveLevel(map(row('server', 's', 'all', new Date(NOW + 1e6).toISOString())), 's', 'c', NOW)).toBe('none');
    expect(resolveLevel(map(row('server', 's', 'all', new Date(NOW - 1e6).toISOString())), 's', 'c', NOW)).toBe('all');
  });
});

describe('text sanitisation', () => {
  it('replaces mention tokens', () => {
    expect(replaceMentionTokens('hi <@123e4567-e89b-12d3-a456-426614174000> and <@&abc-1> <@!x1>')).toBe('hi @someone and @someone @someone');
  });
  it('strips markdown', () => {
    expect(stripMarkdown('**bold** *it* `code` ~~s~~')).toBe('bold it code s');
    expect(stripMarkdown('```js\nlet a=1\n```')).toBe('let a=1\n');
    expect(stripMarkdown('[site](https://x.io) # not')).toBe('site # not');
    expect(stripMarkdown('## Title')).toBe('Title');
  });
  it('truncates to 100 chars and collapses whitespace', () => {
    const out = sanitizeBody('a'.repeat(300));
    expect(Array.from(out).length).toBe(101);
    expect(out.endsWith('\u2026')).toBe(true);
    expect(sanitizeBody('a\n\n  b')).toBe('a b');
    expect(sanitizeBody('short')).toBe('short');
  });
  it('does not split emoji and never leaks ids', () => {
    expect(Array.from(sanitizeBody('😀'.repeat(150))).length).toBe(101);
    expect(sanitizeBody('<@abc-123> hello')).not.toContain('abc-123');
  });
  it('formats channel title', () => expect(channelTitle('Ann', 'general')).toBe('Ann in #general'));
});

describe('mentions', () => {
  const base = { authorId: 'a' };
  it('user, role, everyone, reply', () => {
    expect(isMentionOfMe({ ...base, mentionedUserIds: ['me'] }, 'me', [])).toBe(true);
    expect(isMentionOfMe({ ...base, mentionedRoleIds: ['r1'] }, 'me', new Set(['r1']))).toBe(true);
    expect(isMentionOfMe({ ...base, mentionedRoleIds: ['r2'] }, 'me', ['r1'])).toBe(false);
    expect(isMentionOfMe({ ...base, mentionEveryone: true }, 'me', [])).toBe(true);
    expect(isMentionOfMe({ ...base, replyToAuthorId: 'me' }, 'me', [])).toBe(true);
    expect(isMentionOfMe(base, 'me', [])).toBe(false);
  });
});

describe('shouldNotifyChannelMessage', () => {
  const mk = (over: Partial<Parameters<typeof shouldNotifyChannelMessage>[0]> = {}) => ({
    msg: { authorId: 'other' }, myId: 'me', myRoleIds: new Set<string>(), settings: {} as SettingsMap,
    serverId: 's', channelId: 'c', now: NOW, globalEnabled: true, focus: FOCUS_OFF, ...over,
  });
  it('default: only mentions', () => {
    expect(shouldNotifyChannelMessage(mk())).toBe(false);
    expect(shouldNotifyChannelMessage(mk({ msg: { authorId: 'o', mentionedUserIds: ['me'] } }))).toBe(true);
  });
  it('level all notifies everything, none nothing', () => {
    expect(shouldNotifyChannelMessage(mk({ settings: map(row('server', 's', 'all')) }))).toBe(true);
    expect(shouldNotifyChannelMessage(mk({ settings: map(row('channel', 'c', 'none')), msg: { authorId: 'o', mentionEveryone: true } }))).toBe(false);
  });
  it('never for own messages', () => {
    expect(shouldNotifyChannelMessage(mk({ msg: { authorId: 'me', mentionedUserIds: ['me'] }, settings: map(row('server', 's', 'all')) }))).toBe(false);
  });
  it('global off blocks', () => {
    expect(shouldNotifyChannelMessage(mk({ globalEnabled: false, settings: map(row('server', 's', 'all')) }))).toBe(false);
  });
  it('focused + open conversation is suppressed, focused elsewhere is not', () => {
    const s = map(row('server', 's', 'all'));
    expect(shouldNotifyChannelMessage(mk({ settings: s, focus: { windowFocused: true, conversationOpen: true } }))).toBe(false);
    expect(shouldNotifyChannelMessage(mk({ settings: s, focus: { windowFocused: true, conversationOpen: false } }))).toBe(true);
    expect(shouldNotifyChannelMessage(mk({ settings: s, focus: { windowFocused: false, conversationOpen: true } }))).toBe(true);
  });
  it('mute blocks even mentions', () => {
    const s = map(row('server', 's', 'all', new Date(NOW + 1e6).toISOString()));
    expect(shouldNotifyChannelMessage(mk({ settings: s, msg: { authorId: 'o', mentionEveryone: true } }))).toBe(false);
  });
});

describe('shouldNotifyDirect', () => {
  const mk = (over: Partial<Parameters<typeof shouldNotifyDirect>[0]> = {}) => ({
    senderId: 'o', myId: 'me', conversationId: 'o', settings: {} as SettingsMap, now: NOW, globalEnabled: true, focus: FOCUS_OFF, ...over,
  });
  it('always notifies by default', () => expect(shouldNotifyDirect(mk())).toBe(true));
  it('respects mute, none, own, global, focus', () => {
    expect(shouldNotifyDirect(mk({ settings: map(row('channel', 'o', 'all', new Date(NOW + 1e6).toISOString())) }))).toBe(false);
    expect(shouldNotifyDirect(mk({ settings: map(row('channel', 'o', 'none')) }))).toBe(false);
    expect(shouldNotifyDirect(mk({ senderId: 'me' }))).toBe(false);
    expect(shouldNotifyDirect(mk({ globalEnabled: false }))).toBe(false);
    expect(shouldNotifyDirect(mk({ focus: { windowFocused: true, conversationOpen: true } }))).toBe(false);
  });
});

describe('NotificationThrottle', () => {
  const item = (body: string) => ({ title: 'T', body });
  it('shows first, queues within window, collapses burst', () => {
    const t = new NotificationThrottle(5000);
    expect(t.submit('k', item('1'), 0)).toEqual({ kind: 'show', item: item('1') });
    expect(t.submit('k', item('2'), 1000)).toEqual({ kind: 'queued', flushAt: 5000 });
    t.submit('k', item('3'), 2000);
    const f = t.flush('k', 5000)!;
    expect(f.count).toBe(2);
    expect(f.item.body).toBe('2 new messages');
    expect(t.flush('k', 5000)).toBeNull();
  });
  it('single queued message keeps its own text', () => {
    const t = new NotificationThrottle(5000);
    t.submit('k', item('1'), 0);
    t.submit('k', item('2'), 100);
    expect(t.flush('k', 5000)!.item.body).toBe('2');
  });
  it('flush starts a new window; afterwards events queue again', () => {
    const t = new NotificationThrottle(5000);
    t.submit('k', item('1'), 0);
    t.submit('k', item('2'), 100);
    t.flush('k', 5000);
    expect(t.submit('k', item('3'), 6000).kind).toBe('queued');
    expect(t.submit('k', item('4'), 20000).kind).toBe('queued'); // pending still unflushed
    t.flush('k', 20000);
    expect(t.submit('k', item('5'), 30000).kind).toBe('show');
  });
  it('keys are independent', () => {
    const t = new NotificationThrottle(5000);
    t.submit('a', item('1'), 0);
    expect(t.submit('b', item('1'), 10).kind).toBe('show');
  });
});

describe('delivery', () => {
  const tauriApi = () => ({
    isPermissionGranted: vi.fn().mockResolvedValue(true),
    requestPermission: vi.fn().mockResolvedValue('granted' as const),
    sendNotification: vi.fn(),
  });
  class FakeNotif {
    static permission: NotificationPermission = 'granted';
    static requestPermission = vi.fn().mockResolvedValue('granted');
    static instances: FakeNotif[] = [];
    onclick: ((ev: unknown) => void) | null = null;
    close = vi.fn();
    constructor(public title: string, public opts?: unknown) { FakeNotif.instances.push(this); }
  }
  const webDeps = (): NotifierDeps => ({
    isTauri: () => false,
    loadTauri: () => Promise.reject(new Error('no')),
    getWebNotification: () => FakeNotif as never,
  });

  it('detects Tauri runtime', () => {
    expect(isTauriRuntime({})).toBe(false);
    expect(isTauriRuntime({ __TAURI_INTERNALS__: {} })).toBe(true);
  });
  it('uses the Tauri plugin inside Tauri', async () => {
    const api = tauriApi();
    const deps: NotifierDeps = { isTauri: () => true, loadTauri: async () => api, getWebNotification: () => undefined };
    expect(await getPermissionState(deps)).toBe('granted');
    expect(await requestPermission(deps)).toBe('granted');
    expect(await showNotification({ title: 'a', body: 'b' }, undefined, deps)).toBe(true);
    expect(api.sendNotification).toHaveBeenCalledWith({ title: 'a', body: 'b' });
  });
  it('does not send in Tauri without permission', async () => {
    const api = tauriApi();
    api.isPermissionGranted.mockResolvedValue(false);
    const deps: NotifierDeps = { isTauri: () => true, loadTauri: async () => api, getWebNotification: () => undefined };
    expect(await getPermissionState(deps)).toBe('default');
    expect(await showNotification({ title: 'a', body: 'b' }, undefined, deps)).toBe(false);
  });
  it('falls back to Web Notification and wires click', async () => {
    FakeNotif.instances = [];
    FakeNotif.permission = 'granted';
    const onClick = vi.fn();
    vi.spyOn(window, 'focus').mockImplementation(() => undefined);
    expect(await showNotification({ title: 'a', body: 'b' }, onClick, webDeps())).toBe(true);
    FakeNotif.instances[0].onclick?.({});
    expect(onClick).toHaveBeenCalled();
    expect(FakeNotif.instances[0].close).toHaveBeenCalled();
  });
  it('web: no permission => nothing shown; unsupported reported', async () => {
    FakeNotif.instances = [];
    FakeNotif.permission = 'default';
    expect(await showNotification({ title: 'a', body: 'b' }, undefined, webDeps())).toBe(false);
    expect(FakeNotif.instances).toHaveLength(0);
    expect(await getPermissionState(webDeps())).toBe('default');
    expect(await getPermissionState({ ...webDeps(), getWebNotification: () => undefined })).toBe('unsupported');
    expect(await requestPermission({ ...webDeps(), getWebNotification: () => undefined })).toBe('unsupported');
  });
  it('plugin load failure is swallowed', async () => {
    const deps: NotifierDeps = { isTauri: () => true, loadTauri: () => Promise.reject(new Error('x')), getWebNotification: () => undefined };
    expect(await showNotification({ title: 'a', body: 'b' }, undefined, deps)).toBe(false);
    expect(await getPermissionState(deps)).toBe('unsupported');
  });
});

describe('global enabled flag', () => {
  it('defaults to true and round-trips', () => {
    const store = new Map<string, string>();
    const s = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(readGlobalEnabled(s)).toBe(true);
    writeGlobalEnabled(false, s);
    expect(readGlobalEnabled(s)).toBe(false);
    writeGlobalEnabled(true, s);
    expect(readGlobalEnabled(s)).toBe(true);
  });
  it('survives a throwing storage', () => {
    const bad = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
    expect(readGlobalEnabled(bad)).toBe(true);
    expect(() => writeGlobalEnabled(false, bad)).not.toThrow();
  });
});

describe('hide content (lock screen privacy)', () => {
  const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };
  it('is off by default and persisted', () => {
    const st = store();
    expect(readHideContent(st)).toBe(false);
    writeHideContent(true, st);
    expect(readHideContent(st)).toBe(true);
  });
  it('replaces sender, channel and text by a generic notice', () => {
    expect(redactNotification({ title: 'alice in #secret-project', body: 'the password is hunter2' })).toEqual({ title: HIDDEN_TITLE, body: HIDDEN_BODY });
  });
  it('showNotification hands the system only the generic text when hidden', async () => {
    const sendNotification = vi.fn();
    const deps: NotifierDeps = {
      isTauri: () => true, getWebNotification: () => undefined,
      loadTauri: async () => ({ isPermissionGranted: async () => true, requestPermission: async () => 'granted' as const, sendNotification }),
    };
    await showNotification({ title: 'alice in #secret', body: 'meet at 9, door code 4242' }, undefined, deps, true);
    expect(sendNotification).toHaveBeenCalledWith({ title: HIDDEN_TITLE, body: HIDDEN_BODY });
    await showNotification({ title: 'alice in #secret', body: 'hello' }, undefined, deps, false);
    expect(sendNotification).toHaveBeenLastCalledWith({ title: 'alice in #secret', body: 'hello' });
  });
  it('bounds the work done on a huge message', () => {
    const t = performance.now();
    expect(sanitizeBody('['.repeat(200_000)).length).toBeLessThanOrEqual(101);
    expect(performance.now() - t).toBeLessThan(1000);
  });
});
