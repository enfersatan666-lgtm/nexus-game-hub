import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import type { Profile, DmGroup, GroupMessage } from '@/types/database';

export const MAX_GROUP_OTHERS = 9;
export const MIN_GROUP_OTHERS = 2;
export const GROUP_NAME_MAX = 60;

export interface GroupMember {
  user_id: string;
  joined_at: string;
  profile: Profile | null;
}

export interface GroupConversation extends DmGroup {
  members: GroupMember[];
  lastMessage: string;
  lastMessageAt: string;
  unread: number;
}

export interface GroupChatMessage extends GroupMessage {
  sender?: Pick<Profile, 'username' | 'discriminator' | 'avatar_url'> | null;
}

/** Name shown everywhere: the custom name, else the other members' usernames. */
export function groupDisplayName(g: Pick<GroupConversation, 'name' | 'members'>, selfId: string): string {
  if (g.name?.trim()) return g.name.trim();
  const names = g.members.filter(m => m.user_id !== selfId).map(m => m.profile?.username).filter((n): n is string => !!n);
  return names.length ? names.join(', ') : 'Group';
}

// ------------------------------------------------------------------ "seen" bookkeeping (no server-side read state for groups)

const seenKey = (uid: string) => `nexus.groupSeen.${uid}`;
function readSeen(uid: string): Record<string, string> {
  try {
    const raw = localStorage.getItem(seenKey(uid));
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, string>) : {};
  } catch { return {}; }
}
function writeSeen(uid: string, seen: Record<string, string>) {
  try { localStorage.setItem(seenKey(uid), JSON.stringify(seen)); } catch { /* storage unavailable: unread just resets */ }
}

// ------------------------------------------------------------------ shared store (one fetch + one realtime channel for the whole app)

interface StoreState { groups: GroupConversation[]; loading: boolean }
let state: StoreState = { groups: [], loading: true };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
const setState = (s: StoreState) => { state = s; emit(); };

let refs = 0;
let activeUser = '';
let channel: ReturnType<typeof supabase.channel> | null = null;
let refetchTimer: ReturnType<typeof setTimeout> | null = null;
let fetchSeq = 0;

interface MemberRow { group_id: string; group: DmGroup | null }
interface AllMemberRow { group_id: string; user_id: string; joined_at: string; profile: Profile | null }
interface LastMsgRow { group_id: string; sender_id: string; content: string; created_at: string }

async function fetchGroups(uid: string) {
  const seq = ++fetchSeq;
  try {
    const { data: mine, error } = await supabase
      .from('dm_group_members')
      .select('group_id, group:group_id (id, name, owner_id, created_at)')
      .eq('user_id', uid);
    if (error) throw error;
    const rows = ((mine ?? []) as unknown as MemberRow[]).filter(r => r.group);
    const ids = rows.map(r => r.group_id);
    if (ids.length === 0) { if (seq === fetchSeq) setState({ groups: [], loading: false }); return; }

    const [{ data: all }, { data: msgs }] = await Promise.all([
      supabase.from('dm_group_members').select('group_id, user_id, joined_at, profile:user_id (*)').in('group_id', ids),
      supabase.from('group_messages').select('group_id, sender_id, content, created_at').in('group_id', ids)
        .order('created_at', { ascending: false }).limit(400),
    ]);
    if (seq !== fetchSeq || uid !== activeUser) return;

    const members = new Map<string, GroupMember[]>();
    for (const m of (all ?? []) as unknown as AllMemberRow[]) {
      const list = members.get(m.group_id) ?? [];
      list.push({ user_id: m.user_id, joined_at: m.joined_at, profile: m.profile });
      members.set(m.group_id, list);
    }
    const seen = readSeen(uid);
    const last = new Map<string, LastMsgRow>();
    const unread = new Map<string, number>();
    for (const m of (msgs ?? []) as LastMsgRow[]) {
      if (!last.has(m.group_id)) last.set(m.group_id, m);
      const joinedAt = members.get(m.group_id)?.find(x => x.user_id === uid)?.joined_at ?? '';
      const since = seen[m.group_id] ?? joinedAt;
      if (m.sender_id !== uid && m.created_at > since) unread.set(m.group_id, Math.min(99, (unread.get(m.group_id) ?? 0) + 1));
    }

    const groups: GroupConversation[] = rows.map(r => {
      const g = r.group as DmGroup;
      const l = last.get(g.id);
      return {
        ...g,
        members: (members.get(g.id) ?? []).sort((a, b) => a.joined_at.localeCompare(b.joined_at)),
        lastMessage: l?.content ?? '',
        lastMessageAt: l?.created_at ?? '',
        unread: unread.get(g.id) ?? 0,
      };
    });
    setState({ groups, loading: false });
  } catch {
    if (seq === fetchSeq) setState({ ...state, loading: false });
  }
}

const scheduleRefetch = () => {
  if (!activeUser) return;
  if (refetchTimer) clearTimeout(refetchTimer);
  refetchTimer = setTimeout(() => { refetchTimer = null; void fetchGroups(activeUser); }, 250);
};
const onVisible = () => { if (document.visibilityState === 'visible') scheduleRefetch(); };

function start(uid: string) {
  activeUser = uid;
  setState({ groups: [], loading: true });
  void fetchGroups(uid);
  channel = supabase
    .channel(`group_dms_${uid}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'group_messages' }, scheduleRefetch)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'dm_group_members' }, scheduleRefetch)
    .subscribe();
  document.addEventListener('visibilitychange', onVisible);
}

function stop() {
  if (channel) { void supabase.removeChannel(channel); channel = null; }
  if (refetchTimer) { clearTimeout(refetchTimer); refetchTimer = null; }
  document.removeEventListener('visibilitychange', onVisible);
  activeUser = '';
  fetchSeq++;
  setState({ groups: [], loading: false });
}

function retain(uid: string) {
  refs++;
  if (!uid) return;
  if (activeUser && activeUser !== uid) stop();
  if (!activeUser) start(uid);
}
function release() {
  refs = Math.max(0, refs - 1);
  if (refs === 0) stop();
}

export const refetchGroups = (): Promise<void> => (activeUser ? fetchGroups(activeUser) : Promise.resolve());

/** Marks a group as read (up to now) and updates the badge immediately. */
export function markGroupSeen(groupId: string) {
  if (!activeUser) return;
  const seen = readSeen(activeUser);
  seen[groupId] = new Date().toISOString();
  writeSeen(activeUser, seen);
  if (state.groups.some(g => g.id === groupId && g.unread > 0)) {
    setState({ ...state, groups: state.groups.map(g => (g.id === groupId ? { ...g, unread: 0 } : g)) });
  }
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const getState = () => state;

/** Group conversations of the current user (shared across every component using it). */
export function useGroupConversations() {
  const { user } = useAuth();
  const uid = user?.id ?? '';
  useEffect(() => {
    retain(uid);
    return release;
  }, [uid]);
  const s = useSyncExternalStore(subscribe, getState);
  const totalUnread = s.groups.reduce((n, g) => n + g.unread, 0);
  return { groups: s.groups, loading: s.loading, totalUnread, refetch: refetchGroups, markSeen: markGroupSeen };
}

// ------------------------------------------------------------------ actions

export async function createGroup(memberIds: string[], name: string): Promise<string | null> {
  const ids = Array.from(new Set(memberIds));
  if (ids.length < MIN_GROUP_OTHERS || ids.length > MAX_GROUP_OTHERS) {
    toast.error(`Pick between ${MIN_GROUP_OTHERS} and ${MAX_GROUP_OTHERS} friends.`);
    return null;
  }
  const { data, error } = await supabase.rpc('create_dm_group', { member_ids: ids, group_name: name.trim().slice(0, GROUP_NAME_MAX) || null });
  if (error || !data) {
    toast.error(error?.message ? `Could not create the group. ${error.message}` : 'Could not create the group.');
    return null;
  }
  await refetchGroups();
  return data as string;
}

export async function renameGroup(groupId: string, name: string): Promise<boolean> {
  const clean = name.trim().slice(0, GROUP_NAME_MAX) || null;
  const { error } = await supabase.from('dm_groups').update({ name: clean }).eq('id', groupId);
  if (error) { toast.error('Could not rename the group. Only the owner can do that.'); return false; }
  await refetchGroups();
  return true;
}

export async function addGroupMember(groupId: string, userId: string): Promise<boolean> {
  const { error } = await supabase.rpc('add_dm_group_member', { gid: groupId, uid: userId });
  if (error) { toast.error(error.message ? `Could not add this person. ${error.message}` : 'Could not add this person.'); return false; }
  await refetchGroups();
  return true;
}

export async function leaveGroup(groupId: string, selfId: string): Promise<boolean> {
  const { error } = await supabase.from('dm_group_members').delete().eq('group_id', groupId).eq('user_id', selfId);
  if (error) { toast.error('Could not leave the group.'); return false; }
  await refetchGroups();
  return true;
}

// ------------------------------------------------------------------ messages of one group

const HISTORY_LIMIT = 300;

export function useGroupMessages(groupId: string | null, memberProfiles: Map<string, Profile | null>) {
  const { user } = useAuth();
  const currentUserId = user?.id ?? '';
  const instanceId = useRef(Math.random().toString(36).slice(2, 8)).current;
  const profilesRef = useRef(memberProfiles);
  profilesRef.current = memberProfiles;

  const [messages, setMessages] = useState<GroupChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);

  const senderOf = useCallback((id: string): GroupChatMessage['sender'] => {
    const p = profilesRef.current.get(id);
    if (id === currentUserId) return { username: user?.username ?? p?.username ?? 'You', discriminator: p?.discriminator ?? '0000', avatar_url: user?.avatarUrl ?? p?.avatar_url ?? null };
    return p ? { username: p.username, discriminator: p.discriminator, avatar_url: p.avatar_url } : null;
  }, [currentUserId, user?.username, user?.avatarUrl]);

  useEffect(() => {
    setMessages([]);
    if (!groupId || !currentUserId) return;
    let cancelled = false;
    setLoading(true);
    supabase
      .from('group_messages')
      .select('*, sender:sender_id (username, discriminator, avatar_url)')
      .eq('group_id', groupId)
      .order('created_at', { ascending: false })
      .limit(HISTORY_LIMIT)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) toast.error('Failed to load messages.');
        else setMessages(((data ?? []) as GroupChatMessage[]).reverse());
        setLoading(false);
      });
    return () => { cancelled = true; };
  }, [groupId, currentUserId]);

  useEffect(() => {
    if (!groupId || !currentUserId) return;
    const sub = supabase
      .channel(`group_rt_${groupId}_${instanceId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'group_messages', filter: `group_id=eq.${groupId}` }, async payload => {
        const msg = payload.new as GroupChatMessage;
        let sender = senderOf(msg.sender_id);
        if (!sender) {
          const { data } = await supabase.from('profiles').select('username, discriminator, avatar_url').eq('id', msg.sender_id).maybeSingle();
          sender = data;
        }
        setMessages(prev => (prev.some(m => m.id === msg.id) ? prev : [...prev, { ...msg, sender }]));
      })
      .subscribe();
    return () => { void supabase.removeChannel(sub); };
  }, [groupId, currentUserId, instanceId, senderOf]);

  const sendMessage = useCallback(async (content: string): Promise<boolean> => {
    const text = content.trim();
    if (!groupId || !currentUserId || !text) return false;
    setSending(true);
    const tempId = `temp_${Date.now()}`;
    setMessages(prev => [...prev, { id: tempId, group_id: groupId, sender_id: currentUserId, content: text, created_at: new Date().toISOString(), sender: senderOf(currentUserId) }]);
    try {
      const { data, error } = await supabase
        .from('group_messages')
        .insert({ group_id: groupId, sender_id: currentUserId, content: text })
        .select('*, sender:sender_id (username, discriminator, avatar_url)')
        .single();
      if (error) throw error;
      const real = data as GroupChatMessage;
      setMessages(prev => (prev.some(m => m.id === real.id) ? prev.filter(m => m.id !== tempId) : prev.map(m => (m.id === tempId ? real : m))));
      return true;
    } catch {
      setMessages(prev => prev.filter(m => m.id !== tempId));
      toast.error('Message not sent. You may no longer be in this group, or the connection dropped.');
      return false;
    } finally {
      setSending(false);
    }
  }, [groupId, currentUserId, senderOf]);

  return { messages, loading, sending, sendMessage };
}
