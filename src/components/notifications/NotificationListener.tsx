import React, { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useApp } from '@/contexts/AppContext';
import {
  getNotificationState, refreshPermission, useNotifications, useNotificationSettings,
} from '@/hooks/useNotifications';
import {
  NotificationThrottle, channelTitle, isTauriRuntime, requestPermission, sanitizeBody, shouldNotifyChannelMessage,
  shouldNotifyDirect, showNotification, type FocusState, type SettingsMap, type ThrottleItem,
} from '@/lib/notifications';

/**
 * Navigation contract relied upon (all from useApp()):
 *  - setSelectedServer(serverId) then setSelectedChannel(channelId) to open a channel
 *    (setSelectedServer resets the channel and switches appView to 'channels');
 *  - setSelectedDMUser(userId) to open a 1:1 DM (switches appView to 'dms');
 *  - appView / selectedServerId / selectedChannelId / selectedDMUserId to know what is on screen.
 * Optional (used only if AppContext ever exposes them, otherwise we fall back to the DM list):
 *  - selectedDMGroupId + setSelectedDMGroup(groupId) for group conversations.
 * Per-conversation mute for DMs / group DMs reuses notification_settings with
 * scope_type 'channel' and scope_id = other user id (DM) or group id (group DM).
 */
type Target =
  | { kind: 'channel'; serverId: string; channelId: string }
  | { kind: 'dm'; userId: string }
  | { kind: 'group'; groupId: string };

interface QueuedItem extends ThrottleItem { tag: string; target: Target }

interface AppSnapshot {
  appView: string;
  selectedServerId: string | null;
  selectedChannelId: string | null;
  selectedDMUserId: string | null;
  selectedDMGroupId: string | null;
}

const FOCUS_NAV_WINDOW_MS = 15_000;
const PROMPT_KEY = 'nexus:notifications:prompted';

const isWindowFocused = () =>
  typeof document !== 'undefined' && document.hasFocus() && document.visibilityState === 'visible';

const NotificationListener: React.FC = () => {
  const { user } = useAuth();
  const app = useApp();
  const { settings } = useNotificationSettings();
  useNotifications(); // keeps permission state fresh

  const userId = user?.id;

  // Latest values for event handlers (so the realtime subscription is not rebuilt on every navigation).
  const settingsRef = useRef<SettingsMap>({});
  settingsRef.current = settings;
  const appRef = useRef(app);
  appRef.current = app;

  const throttle = useRef(new NotificationThrottle<QueuedItem>()).current;
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>()).current;
  const lastShown = useRef<{ target: Target; at: number } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let disposed = false;

    // ---- caches ------------------------------------------------------
    const channels = new Map<string, { name: string; serverId: string } | null>();
    const usernames = new Map<string, string>();
    const groupNames = new Map<string, string>();
    const replyAuthors = new Map<string, string | null>();
    const myRoles = new Map<string, Set<string>>(); // serverId -> role ids
    let promptedThisSession = false;

    const snapshot = (): AppSnapshot => {
      const a = appRef.current as unknown as AppSnapshot;
      return {
        appView: a.appView,
        selectedServerId: a.selectedServerId,
        selectedChannelId: a.selectedChannelId,
        selectedDMUserId: a.selectedDMUserId,
        selectedDMGroupId: a.selectedDMGroupId ?? null,
      };
    };

    const navigate = (t: Target) => {
      const a = appRef.current as unknown as {
        setSelectedServer: (id: string | null) => void;
        setSelectedChannel: (id: string | null) => void;
        setSelectedDMUser: (id: string | null) => void;
        setAppView: (v: 'channels' | 'friends' | 'dms') => void;
        setSelectedDMGroup?: (id: string | null) => void;
      };
      if (t.kind === 'channel') {
        a.setSelectedServer(t.serverId);
        a.setSelectedChannel(t.channelId);
      } else if (t.kind === 'dm') {
        a.setSelectedDMUser(t.userId);
      } else if (a.setSelectedDMGroup) {
        a.setSelectedDMGroup(t.groupId);
        a.setAppView('dms');
      } else {
        a.setAppView('dms');
      }
    };

    const loadUsername = async (id: string): Promise<string> => {
      const hit = usernames.get(id);
      if (hit) return hit;
      const { data } = await supabase.from('profiles').select('username').eq('id', id).maybeSingle();
      const name = (data as { username?: string } | null)?.username ?? 'Someone';
      usernames.set(id, name);
      return name;
    };

    const loadChannel = async (id: string) => {
      if (channels.has(id)) return channels.get(id) ?? null;
      const { data } = await supabase.from('channels').select('name, server_id').eq('id', id).maybeSingle();
      const row = data as { name: string; server_id: string } | null;
      const v = row ? { name: row.name, serverId: row.server_id } : null;
      channels.set(id, v);
      return v;
    };

    const loadReplyAuthor = async (id: string) => {
      if (replyAuthors.has(id)) return replyAuthors.get(id) ?? null;
      const { data } = await supabase.from('messages').select('user_id').eq('id', id).maybeSingle();
      const a = (data as { user_id?: string } | null)?.user_id ?? null;
      replyAuthors.set(id, a);
      return a;
    };

    const loadGroupName = async (id: string) => {
      const hit = groupNames.get(id);
      if (hit !== undefined) return hit;
      const { data } = await supabase.from('dm_groups').select('name').eq('id', id).maybeSingle();
      const n = (data as { name?: string | null } | null)?.name || 'group chat';
      groupNames.set(id, n);
      return n;
    };

    const loadMyRoles = async () => {
      const { data, error } = await supabase.from('member_roles').select('server_id, role_id').eq('user_id', userId);
      if (error || disposed) return;
      myRoles.clear();
      for (const r of (data ?? []) as { server_id: string; role_id: string }[]) {
        if (!myRoles.has(r.server_id)) myRoles.set(r.server_id, new Set());
        myRoles.get(r.server_id)!.add(r.role_id);
      }
    };

    // ---- delivery ----------------------------------------------------
    const deliver = async (item: QueuedItem) => {
      const st = getNotificationState();
      if (st.permission === 'unknown') await refreshPermission();
      const perm = getNotificationState().permission;

      if (perm === 'default') {
        promptFriendly();
        return;
      }
      if (perm !== 'granted') return;

      const ok = await showNotification(item, () => navigate(item.target));
      if (ok) lastShown.current = { target: item.target, at: Date.now() };
    };

    /** In-app, one-time, user-initiated permission request (never at startup). */
    const promptFriendly = () => {
      if (promptedThisSession) return;
      try { if (window.localStorage.getItem(PROMPT_KEY) === 'dismissed') return; } catch { /* ignore */ }
      promptedThisSession = true;
      toast('Get notified about new messages?', {
        description: 'Enable desktop notifications for mentions and direct messages. You can change this anytime in Settings.',
        duration: 15000,
        action: {
          label: 'Enable',
          onClick: () => { void requestPermission().then(() => refreshPermission()); },
        },
        cancel: {
          label: 'Not now',
          onClick: () => { try { window.localStorage.setItem(PROMPT_KEY, 'dismissed'); } catch { /* ignore */ } },
        },
      });
    };

    const push = (key: string, item: QueuedItem) => {
      const now = Date.now();
      const res = throttle.submit(key, item, now);
      if (res.kind === 'show') {
        void deliver(item);
        return;
      }
      if (!timers.has(key)) {
        timers.set(key, setTimeout(() => {
          timers.delete(key);
          const flushed = throttle.flush(key, Date.now());
          if (flushed && !disposed) void deliver(flushed.item);
        }, Math.max(0, res.flushAt - now)));
      }
    };

    // ---- handlers ----------------------------------------------------
    type MsgRow = {
      id: string; channel_id: string; user_id: string; content: string; reply_to?: string | null;
      mentioned_user_ids?: string[] | null; mentioned_role_ids?: string[] | null; mention_everyone?: boolean | null;
    };

    const onChannelMessage = async (m: MsgRow) => {
      if (m.user_id === userId) return;
      if (!getNotificationState().enabled) return;

      const ch = await loadChannel(m.channel_id);
      if (!ch || disposed) return; // not visible to us / unknown

      const snap = snapshot();
      const focus: FocusState = {
        windowFocused: isWindowFocused(),
        conversationOpen: snap.appView === 'channels' && snap.selectedChannelId === m.channel_id,
      };
      const roles = myRoles.get(ch.serverId) ?? new Set<string>();
      const base = {
        myId: userId, myRoleIds: roles, settings: settingsRef.current, serverId: ch.serverId,
        channelId: m.channel_id, now: Date.now(), globalEnabled: getNotificationState().enabled, focus,
      };
      const msg = {
        authorId: m.user_id,
        mentionedUserIds: m.mentioned_user_ids,
        mentionedRoleIds: m.mentioned_role_ids,
        mentionEveryone: m.mention_everyone,
      };

      let ok = shouldNotifyChannelMessage({ ...base, msg });
      if (!ok && m.reply_to) {
        // Reply to one of my messages counts as a mention (needs one lookup).
        const replyAuthorId = await loadReplyAuthor(m.reply_to);
        if (disposed) return;
        ok = shouldNotifyChannelMessage({ ...base, now: Date.now(), msg: { ...msg, replyToAuthorId: replyAuthorId } });
      }
      if (!ok) return;

      const username = await loadUsername(m.user_id);
      if (disposed) return;
      push(`channel:${m.channel_id}`, {
        title: channelTitle(username, ch.name),
        body: sanitizeBody(m.content),
        tag: `channel:${m.channel_id}`,
        target: { kind: 'channel', serverId: ch.serverId, channelId: m.channel_id },
      });
    };

    const onDirectMessage = async (m: { sender_id: string; receiver_id: string; content: string }) => {
      if (m.receiver_id !== userId || m.sender_id === userId) return;
      const snap = snapshot();
      const focus: FocusState = {
        windowFocused: isWindowFocused(),
        conversationOpen: snap.appView === 'dms' && snap.selectedDMUserId === m.sender_id && !snap.selectedDMGroupId,
      };
      if (!shouldNotifyDirect({
        senderId: m.sender_id, myId: userId, conversationId: m.sender_id, settings: settingsRef.current,
        now: Date.now(), globalEnabled: getNotificationState().enabled, focus,
      })) return;
      const username = await loadUsername(m.sender_id);
      if (disposed) return;
      push(`dm:${m.sender_id}`, {
        title: username,
        body: sanitizeBody(m.content),
        tag: `dm:${m.sender_id}`,
        target: { kind: 'dm', userId: m.sender_id },
      });
    };

    const onGroupMessage = async (m: { group_id: string; sender_id: string; content: string }) => {
      if (m.sender_id === userId) return;
      const snap = snapshot();
      const focus: FocusState = {
        windowFocused: isWindowFocused(),
        conversationOpen: snap.appView === 'dms' && snap.selectedDMGroupId === m.group_id,
      };
      if (!shouldNotifyDirect({
        senderId: m.sender_id, myId: userId, conversationId: m.group_id, settings: settingsRef.current,
        now: Date.now(), globalEnabled: getNotificationState().enabled, focus,
      })) return;
      const [username, groupName] = await Promise.all([loadUsername(m.sender_id), loadGroupName(m.group_id)]);
      if (disposed) return;
      push(`group:${m.group_id}`, {
        title: `${username} in ${groupName}`,
        body: sanitizeBody(m.content),
        tag: `group:${m.group_id}`,
        target: { kind: 'group', groupId: m.group_id },
      });
    };

    // ---- subscriptions ----------------------------------------------
    void loadMyRoles();
    const topic = `notif-listener-${userId}-${Math.random().toString(36).slice(2, 8)}`;
    const ch = supabase
      .channel(topic)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' },
        p => { void onChannelMessage(p.new as MsgRow).catch(() => undefined); })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'direct_messages', filter: `receiver_id=eq.${userId}` },
        p => { void onDirectMessage(p.new as never).catch(() => undefined); })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_messages' },
        p => { void onGroupMessage(p.new as never).catch(() => undefined); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'member_roles', filter: `user_id=eq.${userId}` },
        () => { void loadMyRoles(); })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'channels' },
        p => { const id = (p.old as { id?: string }).id; if (id) channels.delete(id); })
      .subscribe();

    // Tauri v2 desktop notifications expose no click event: when the window regains
    // focus shortly after a toast was shown, assume the user clicked it.
    const onWindowFocus = () => {
      const last = lastShown.current;
      if (!last || Date.now() - last.at > FOCUS_NAV_WINDOW_MS) return;
      lastShown.current = null;
      navigate(last.target);
    };
    if (isTauriRuntime()) window.addEventListener('focus', onWindowFocus);

    return () => {
      disposed = true;
      window.removeEventListener('focus', onWindowFocus);
      void supabase.removeChannel(ch);
      timers.forEach(t => clearTimeout(t));
      timers.clear();
      throttle.clear();
    };
  }, [userId, throttle, timers]);

  return null;
};

export default NotificationListener;
export { NotificationListener };
