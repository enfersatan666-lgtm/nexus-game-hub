import RetryPanel from '@/components/system/RetryPanel';
import React, { useEffect, useMemo, useState } from 'react';
import { MessageCircle, Search, Users, UsersRound } from 'lucide-react';
import { format, isToday, isYesterday } from 'date-fns';
import { useDirectMessages, useDMConversations, useDMProfile, type DMConversation } from '@/hooks/useDirectMessages';
import { groupDisplayName, useGroupConversations, useGroupMessages, type GroupConversation } from '@/hooks/useGroupDMs';
import { useApp } from '@/contexts/AppContext';
import { useAuth } from '@/contexts/AuthContext';
import UserAvatar from '@/components/UserAvatar';
import { Skeleton } from '@/components/ui/skeleton';
import { CallButton } from '@/components/dm/CallButton';
import { ConversationPane } from '@/components/dm/ConversationPane';
import { DMCallPanel } from '@/components/dm/DMCallPanel';
import { GroupAvatar } from '@/components/dm/GroupAvatar';
import { GroupMembersPopover } from '@/components/dm/GroupMembersPopover';
import { NewGroupDialog } from '@/components/dm/NewGroupDialog';
import { ActivityLine } from '@/components/dm/ProfileExtras';
import { dmCallTarget, groupCallTarget } from '@/components/dm/callActions';
import { groupSelectionId, pairConversationId, parseSelection } from '@/lib/webrtc/dmCall';
import type { Profile } from '@/types/database';

function shortAgo(ts: string) {
  const d = new Date(ts);
  if (isToday(d)) return format(d, 'h:mm a');
  if (isYesterday(d)) return 'Yesterday';
  return format(d, 'MM/dd/yy');
}

const activityOf = (p: Profile | null | undefined) => (p as { activity?: string | null } | null | undefined)?.activity ?? null;

// ── Conversation list ─────────────────────────────────────────────────────────
type Item =
  | { kind: 'dm'; key: string; at: string; conv: DMConversation }
  | { kind: 'group'; key: string; at: string; group: GroupConversation };

const UnreadBadge: React.FC<{ n: number }> = ({ n }) => (
  <span aria-label={`${n} unread`} className="bg-nexus-red text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center flex-shrink-0">
    {n > 99 ? '99+' : n}
  </span>
);

const ConversationList: React.FC<{ draftProfile: Profile | null; onNewGroup: () => void }> = ({ draftProfile, onNewGroup }) => {
  const { user } = useAuth();
  const selfId = user?.id ?? '';
  const { selectedDMUserId, setSelectedDMUser, setAppView } = useApp();
  const { conversations, loading, error: dmError, refetch: refetchDMs } = useDMConversations();
  const { groups, loading: groupsLoading } = useGroupConversations();
  const [search, setSearch] = useState('');

  // A selected user without any message yet (e.g. just opened from the Friends page) still gets a row.
  const items: Item[] = useMemo(() => {
    const dms: DMConversation[] = draftProfile && !conversations.some(c => c.userId === draftProfile.id)
      ? [{ userId: draftProfile.id, profile: draftProfile, lastMessage: '', lastMessageAt: '', unread: 0 }, ...conversations]
      : conversations;
    const all: Item[] = [
      ...dms.map((conv): Item => ({ kind: 'dm', key: conv.userId, at: conv.lastMessageAt, conv })),
      ...groups.map((group): Item => ({ kind: 'group', key: groupSelectionId(group.id), at: group.lastMessageAt || group.created_at, group })),
    ];
    // Drafts (no message yet) first, then newest activity first
    const rank = (i: Item) => (i.kind === 'dm' && !i.at ? '\uffff' : i.at);
    return all.sort((a, b) => rank(b).localeCompare(rank(a)));
  }, [conversations, groups, draftProfile]);

  const q = search.trim().toLowerCase();
  const filtered = items.filter(it => {
    if (!q) return true;
    if (it.kind === 'dm') return it.conv.profile.username.toLowerCase().includes(q);
    return groupDisplayName(it.group, selfId).toLowerCase().includes(q) ||
      it.group.members.some(m => m.profile?.username.toLowerCase().includes(q));
  });
  const busy = (loading || groupsLoading) && items.length === 0;

  return (
    <div className="w-64 min-w-[256px] bg-nexus-darker border-r border-border flex flex-col">
      <div className="px-3 pt-4 pb-3 border-b border-border/60">
        <div className="flex items-center justify-between px-1 mb-2.5">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Direct messages</p>
          <button
            type="button"
            onClick={onNewGroup}
            aria-label="New group"
            title="New group"
            className="w-7 h-7 rounded-md border border-border flex items-center justify-center text-muted-foreground hover:text-primary hover:border-primary/50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <UsersRound className="w-4 h-4" />
          </button>
        </div>
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search conversations"
            aria-label="Search conversations"
            className="w-full bg-nexus-darkest border border-border rounded-md pl-8 pr-2 py-1.5 text-xs text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-2">
        {busy ? (
          Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex items-center gap-2.5 px-2 py-2">
              <Skeleton className="w-9 h-9 rounded-full" />
              <div className="flex-1 space-y-1.5"><Skeleton className="h-3 w-24" /><Skeleton className="h-2.5 w-32" /></div>
            </div>
          ))
        ) : dmError && items.length === 0 ? (
          <RetryPanel compact message="We could not load your conversations." onRetry={() => { void refetchDMs(); }} />
        ) : filtered.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <p className="text-sm text-muted-foreground">{q ? 'No conversation matches your search.' : 'No conversations yet.'}</p>
            {!q && (
              <button onClick={() => setAppView('friends')} className="mt-3 text-xs text-primary hover:underline">
                Find a friend to message
              </button>
            )}
          </div>
        ) : (
          filtered.map(it => {
            const selected = selectedDMUserId === it.key;
            const isGroup = it.kind === 'group';
            const raw = it.kind === 'dm' ? it.conv.unread : it.group.unread;
            const unread = selected ? 0 : raw;
            const title = it.kind === 'dm' ? it.conv.profile.username : groupDisplayName(it.group, selfId);
            const last = it.kind === 'dm' ? it.conv.lastMessage : it.group.lastMessage;
            const activity = it.kind === 'dm' ? activityOf(it.conv.profile) : null;
            return (
              <button
                key={it.key}
                onClick={() => setSelectedDMUser(it.key)}
                aria-current={selected ? 'true' : undefined}
                className={`w-full flex items-center gap-2.5 px-2 py-2 rounded-md transition-colors mb-0.5 text-left border focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  selected ? 'bg-primary/10 border-primary/30 text-foreground' : 'border-transparent text-muted-foreground hover:bg-nexus-light/20 hover:text-foreground'
                }`}
              >
                {it.kind === 'dm'
                  ? <UserAvatar profile={it.conv.profile} size={36} showStatus ringClass="border-nexus-darker" />
                  : <GroupAvatar members={it.group.members} selfId={selfId} size={36} />}
                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className={`text-sm truncate ${unread > 0 ? 'font-bold text-foreground' : 'font-medium'}`}>{title}</p>
                    {it.at && (it.kind === 'group' ? it.group.lastMessageAt : it.conv.lastMessageAt) && (
                      <span className="text-[10px] text-muted-foreground/70 flex-shrink-0">{shortAgo(it.at)}</span>
                    )}
                  </div>
                  <ActivityLine activity={activity} />
                  <p className={`text-[11px] truncate ${unread > 0 ? 'text-foreground/80' : 'text-muted-foreground'}`}>
                    {last || (isGroup ? `${it.kind === 'group' ? it.group.members.length : 0} members` : 'Say hello 👋')}
                  </p>
                </div>
                {unread > 0 && <UnreadBadge n={unread} />}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};

// ── 1:1 chat ──────────────────────────────────────────────────────────────────
const DMChatView: React.FC<{ otherUserId: string }> = ({ otherUserId }) => {
  const { user } = useAuth();
  const { conversations } = useDMConversations();
  const { messages, loading, sending, sendDM } = useDirectMessages(otherUserId);
  const convProfile = conversations.find(c => c.userId === otherUserId)?.profile;
  const fetchedProfile = useDMProfile(convProfile ? null : otherUserId);
  const otherProfile = convProfile ?? fetchedProfile;
  const currentUserId = user?.id ?? '';
  const activity = activityOf(otherProfile);

  const header = otherProfile ? (
    <>
      <UserAvatar profile={otherProfile} size={28} showStatus />
      <span className="font-display font-semibold text-foreground text-sm">{otherProfile.username}</span>
      <span className="font-mono text-xs text-muted-foreground/60 -ml-1.5">#{otherProfile.discriminator}</span>
      {(activity || otherProfile.custom_status) && (
        <>
          <div className="w-px h-4 bg-border" />
          <span className="text-xs text-muted-foreground truncate min-w-0">{activity ?? otherProfile.custom_status}</span>
        </>
      )}
      <div className="ml-auto flex-shrink-0">
        <CallButton target={dmCallTarget(currentUserId, otherUserId)} />
      </div>
    </>
  ) : <Skeleton className="h-4 w-32" />;

  return (
    <ConversationPane
      conversationKey={otherUserId}
      header={header}
      callPanel={currentUserId && otherProfile ? (
        <DMCallPanel conversationId={pairConversationId(currentUserId, otherUserId)} title={otherProfile.username} selfId={currentUserId} />
      ) : null}
      intro={otherProfile && (
        <div className="mb-6 pb-4 border-b border-border/40">
          <UserAvatar profile={otherProfile} size={64} />
          <h2 className="font-display text-2xl font-bold text-foreground mt-3">{otherProfile.username}</h2>
          <p className="text-sm text-muted-foreground mt-1">
            {messages.length === 0
              ? <>This is the start of your conversation with <strong className="text-foreground">{otherProfile.username}</strong>. Say hello!</>
              : <>This is the beginning of your direct message history with <strong className="text-foreground">{otherProfile.username}</strong>.</>}
          </p>
        </div>
      )}
      messages={messages}
      loading={loading}
      sending={sending}
      onSend={sendDM}
      placeholder={otherProfile ? `Message @${otherProfile.username}` : 'Write a message…'}
      currentUserId={currentUserId}
      fallbackName={id => (id === currentUserId ? user?.username : otherProfile?.username) ?? 'Unknown'}
    />
  );
};

// ── Group chat ────────────────────────────────────────────────────────────────
const GroupChatView: React.FC<{ groupId: string }> = ({ groupId }) => {
  const { user } = useAuth();
  const { setSelectedDMUser } = useApp();
  const { groups, loading: groupsLoading, markSeen } = useGroupConversations();
  const group = groups.find(g => g.id === groupId) ?? null;
  const currentUserId = user?.id ?? '';
  const profiles = useMemo(() => new Map((group?.members ?? []).map(m => [m.user_id, m.profile] as const)), [group?.members]);
  const { messages, loading, sending, sendMessage } = useGroupMessages(group ? groupId : null, profiles);

  // Opening (or receiving into) the visible group clears its badge
  useEffect(() => {
    if (!group) return;
    const mark = () => { if (document.visibilityState === 'visible') markSeen(groupId); };
    mark();
    window.addEventListener('focus', mark);
    document.addEventListener('visibilitychange', mark);
    return () => { window.removeEventListener('focus', mark); document.removeEventListener('visibilitychange', mark); };
  }, [group, groupId, messages.length, markSeen]);

  if (!group) {
    return groupsLoading ? (
      <div className="flex-1 flex items-center justify-center bg-background" role="status" aria-label="Loading group"><Skeleton className="h-4 w-40" /></div>
    ) : (
      <div className="flex-1 flex flex-col items-center justify-center text-center gap-3 bg-background px-6">
        <p className="font-display text-lg font-semibold text-foreground">This group is no longer available</p>
        <p className="text-sm text-muted-foreground max-w-xs">You may have left it, or it was deleted.</p>
        <button onClick={() => setSelectedDMUser(null)} className="mt-2 px-4 py-2 rounded-lg border border-border text-sm text-foreground hover:border-primary/50 hover:text-primary transition-colors">Back to conversations</button>
      </div>
    );
  }

  const title = groupDisplayName(group, currentUserId);
  const header = (
    <>
      <GroupAvatar members={group.members} selfId={currentUserId} size={30} />
      <span className="font-display font-semibold text-foreground text-sm truncate min-w-0">{title}</span>
      <span className="text-xs text-muted-foreground flex-shrink-0">{group.members.length} members</span>
      <div className="ml-auto flex items-center gap-2 flex-shrink-0">
        <CallButton target={groupCallTarget(group.id, group.name, group.members.map(m => m.user_id), currentUserId)} />
        <GroupMembersPopover group={group} selfId={currentUserId} onLeft={() => setSelectedDMUser(null)} />
      </div>
    </>
  );

  return (
    <ConversationPane
      conversationKey={groupSelectionId(groupId)}
      header={header}
      callPanel={<DMCallPanel conversationId={group.id} title={title} selfId={currentUserId} />}
      intro={(
        <div className="mb-6 pb-4 border-b border-border/40">
          <GroupAvatar members={group.members} selfId={currentUserId} size={64} />
          <h2 className="font-display text-2xl font-bold text-foreground mt-3 break-words">{title}</h2>
          <p className="text-sm text-muted-foreground mt-1">
            {messages.length === 0 ? 'This is the start of your group. Say hello!' : 'This is the beginning of your group history.'}
            {' '}{group.members.length} members.
          </p>
        </div>
      )}
      messages={messages}
      loading={loading}
      sending={sending}
      onSend={sendMessage}
      placeholder={`Message ${title}`}
      currentUserId={currentUserId}
      fallbackName={id => profiles.get(id)?.username ?? 'Unknown'}
    />
  );
};

// ── No conversation selected ──────────────────────────────────────────────────
const NoDMSelected: React.FC<{ onNewGroup: () => void }> = ({ onNewGroup }) => {
  const { setAppView } = useApp();
  return (
    <div className="flex-1 flex flex-col items-center justify-center text-center gap-3 bg-background px-6">
      <div className="w-16 h-16 rounded-2xl border border-border bg-nexus-darker flex items-center justify-center text-muted-foreground/60">
        <MessageCircle className="w-7 h-7" />
      </div>
      <p className="font-display text-lg font-semibold text-foreground">No conversation selected</p>
      <p className="text-sm text-muted-foreground max-w-xs">Pick a conversation on the left, or open one from your friends list.</p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <button onClick={() => setAppView('friends')} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border text-sm text-foreground hover:border-primary/50 hover:text-primary transition-colors">
          <Users className="w-4 h-4" /> Open friends
        </button>
        <button onClick={onNewGroup} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border text-sm text-foreground hover:border-primary/50 hover:text-primary transition-colors">
          <UsersRound className="w-4 h-4" /> New group
        </button>
      </div>
    </div>
  );
};

// ── Page ──────────────────────────────────────────────────────────────────────
const DirectMessagesPage: React.FC = () => {
  const { selectedDMUserId, setSelectedDMUser } = useApp();
  const { conversations } = useDMConversations();
  const [groupDialog, setGroupDialog] = useState(false);
  const selection = parseSelection(selectedDMUserId);
  const dmUserId = selection?.kind === 'dm' ? selection.userId : null;
  const known = !!dmUserId && conversations.some(c => c.userId === dmUserId);
  const draftProfile = useDMProfile(dmUserId && !known ? dmUserId : null);

  return (
    <div className="flex-1 flex min-w-0 min-h-0">
      <ConversationList draftProfile={draftProfile} onNewGroup={() => setGroupDialog(true)} />
      {selection?.kind === 'dm' ? <DMChatView otherUserId={selection.userId} />
        : selection?.kind === 'group' ? <GroupChatView groupId={selection.groupId} />
        : <NoDMSelected onNewGroup={() => setGroupDialog(true)} />}
      <NewGroupDialog open={groupDialog} onOpenChange={setGroupDialog} onCreated={id => setSelectedDMUser(groupSelectionId(id))} />
    </div>
  );
};

export default DirectMessagesPage;
