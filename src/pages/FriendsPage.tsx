import React, { useMemo, useState } from 'react';
import { UserPlus, Users, Clock, Shield, Wifi, Search, MessageCircle, MoreVertical, Check, X, Copy, Ban, UserMinus, Send } from 'lucide-react';
import { toast } from 'sonner';
import { useFriends, type FriendEntry } from '@/hooks/useFriends';
import { useApp } from '@/contexts/AppContext';
import UserAvatar from '@/components/UserAvatar';
import { statusLabel } from '@/components/userAvatarMeta';
import { ActivityLine } from '@/components/dm/ProfileExtras';
import type { RichProfile } from '@/lib/profileLinks';
import { Skeleton } from '@/components/ui/skeleton';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

type Tab = 'all' | 'online' | 'pending' | 'blocked' | 'add';

const iconBtn =
  'w-9 h-9 rounded-lg border border-border bg-nexus-darker flex items-center justify-center text-muted-foreground hover:text-primary hover:border-primary/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50';

const SectionTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.15em] text-muted-foreground mb-2">{children}</h3>
);

const EmptyState: React.FC<{ icon: React.ReactNode; message: string; sub: string; action?: React.ReactNode }> = ({ icon, message, sub, action }) => (
  <div className="flex flex-col items-center justify-center py-16 text-center">
    <div className="w-16 h-16 rounded-2xl border border-border bg-nexus-darker flex items-center justify-center text-muted-foreground/60 mb-4">{icon}</div>
    <p className="font-display text-foreground font-semibold text-lg mb-1">{message}</p>
    <p className="text-sm text-muted-foreground max-w-xs">{sub}</p>
    {action && <div className="mt-5">{action}</div>}
  </div>
);

const Row: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex items-center gap-3 p-3 rounded-lg border border-border/60 bg-nexus-darker/60 hover:border-primary/30 transition-colors">{children}</div>
);

type Confirm = { kind: 'remove' | 'block'; entry: FriendEntry } | null;

const FriendsPage: React.FC = () => {
  const [tab, setTab] = useState<Tab>('all');
  const [search, setSearch] = useState('');
  const [addInput, setAddInput] = useState('');
  const [addLoading, setAddLoading] = useState(false);
  const [addResult, setAddResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const {
    friends, pendingRequests, blockedUsers, loading,
    sendFriendRequest, acceptFriendRequest, declineFriendRequest, cancelFriendRequest, removeFriend, blockUser, unblockUser,
  } = useFriends();
  const { setSelectedDMUser, currentUserProfile } = useApp();

  const q = search.trim().toLowerCase();
  const matches = (p?: { username?: string } | null) => !q || !!p?.username?.toLowerCase().includes(q);

  const filteredFriends = useMemo(() => friends.filter(f => matches(f.friend)), [friends, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const onlineFriends = useMemo(() => filteredFriends.filter(f => f.friend && f.friend.status !== 'offline'), [filteredFriends]);
  const incoming = pendingRequests.incoming.filter(r => matches(r.requester));
  const outgoing = pendingRequests.outgoing.filter(r => matches(r.recipient));
  const blocked = blockedUsers.filter(b => matches(b.friend));

  const handleAdd = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!addInput.trim() || addLoading) return;
    setAddLoading(true);
    setAddResult(null);
    const result = await sendFriendRequest(addInput);
    setAddLoading(false);
    setAddResult(result);
    if (result.ok) {
      setAddInput('');
      toast.success(result.message);
    }
  };

  const myTag = currentUserProfile ? `${currentUserProfile.username}#${currentUserProfile.discriminator}` : null;
  const copyTag = async () => {
    if (!myTag) return;
    try {
      await navigator.clipboard.writeText(myTag);
      toast.success('Your tag was copied.');
    } catch {
      toast.error('Could not copy. Select the tag and copy it manually.');
    }
  };

  const tabs: { id: Tab; label: string; icon: React.ReactNode; count?: number; badge?: boolean }[] = [
    { id: 'all', label: 'All', icon: <Users className="w-4 h-4" />, count: friends.length },
    { id: 'online', label: 'Online', icon: <Wifi className="w-4 h-4" />, count: friends.filter(f => f.friend && f.friend.status !== 'offline').length },
    { id: 'pending', label: 'Pending', icon: <Clock className="w-4 h-4" />, count: pendingRequests.incoming.length + pendingRequests.outgoing.length, badge: pendingRequests.incoming.length > 0 },
    { id: 'blocked', label: 'Blocked', icon: <Shield className="w-4 h-4" /> },
    { id: 'add', label: 'Add Friend', icon: <UserPlus className="w-4 h-4" /> },
  ];

  const confirmName = confirm?.entry.friend?.username ?? 'this user';

  const renderFriends = (entries: FriendEntry[], title: string, emptyMsg: string, emptySub: string) => {
    if (loading && friends.length === 0) return <ListSkeleton />;
    if (entries.length === 0) {
      return (
        <EmptyState
          icon={<Users className="w-7 h-7" />}
          message={q ? 'No results' : emptyMsg}
          sub={q ? `No friend matches "${search.trim()}".` : emptySub}
          action={!q && (
            <button onClick={() => setTab('add')} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg nexus-gradient text-primary-foreground text-sm font-semibold hover:opacity-90 transition-opacity">
              <UserPlus className="w-4 h-4" /> Add a friend
            </button>
          )}
        />
      );
    }
    return (
      <div>
        <SectionTitle>{title}</SectionTitle>
        <div className="space-y-2">
          {entries.map(entry => {
            const profile = entry.friend;
            if (!profile) return null;
            return (
              <Row key={entry.id}>
                <UserAvatar profile={profile} showStatus ringClass="border-nexus-darker" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate">
                    {profile.username}<span className="font-mono text-xs text-muted-foreground/70 font-normal">#{profile.discriminator}</span>
                  </p>
                  <p className="text-xs text-muted-foreground truncate">{profile.custom_status || statusLabel[profile.status ?? 'offline']}</p>
                  <ActivityLine activity={(profile as RichProfile).activity} />
                </div>
                <button className={iconBtn} title="Message" aria-label={`Message ${profile.username}`} onClick={() => setSelectedDMUser(profile.id)}>
                  <MessageCircle className="w-4 h-4" />
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className={iconBtn} title="More" aria-label={`More actions for ${profile.username}`}>
                      <MoreVertical className="w-4 h-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44 bg-nexus-darkest border-border">
                    <DropdownMenuItem onSelect={() => setSelectedDMUser(profile.id)}><MessageCircle className="w-4 h-4 mr-2" />Message</DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setConfirm({ kind: 'remove', entry })}>
                      <UserMinus className="w-4 h-4 mr-2" />Remove friend
                    </DropdownMenuItem>
                    <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setConfirm({ kind: 'block', entry })}>
                      <Ban className="w-4 h-4 mr-2" />Block
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </Row>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col bg-background min-w-0 min-h-0">
      {/* Header */}
      <div className="min-h-[48px] px-4 flex items-center gap-3 border-b border-border flex-shrink-0">
        <Users className="w-5 h-5 text-primary flex-shrink-0" />
        <span className="font-display font-semibold text-foreground text-sm">Friends</span>
        <div className="w-px h-5 bg-border flex-shrink-0" />
        <div className="flex items-center gap-1 overflow-x-auto py-1.5" role="tablist" aria-label="Friends sections">
          {tabs.map(t => {
            const active = tab === t.id;
            const isAdd = t.id === 'add';
            return (
              <button
                key={t.id}
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-sm font-medium whitespace-nowrap transition-colors border ${
                  active
                    ? isAdd ? 'bg-primary/15 text-primary border-primary/40' : 'bg-nexus-light/40 text-foreground border-border'
                    : isAdd ? 'text-primary border-primary/30 hover:bg-primary/10' : 'text-muted-foreground border-transparent hover:bg-nexus-light/20 hover:text-foreground'
                }`}
              >
                {t.label}
                {t.count !== undefined && t.count > 0 && (
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono ${t.badge ? 'bg-nexus-red text-white' : 'bg-nexus-light/60 text-foreground'}`}>{t.count}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="max-w-3xl mx-auto">
          {tab !== 'add' && (
            <div className="relative mb-5">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search friends"
                aria-label="Search friends"
                className="w-full bg-nexus-darkest border border-border rounded-lg pl-9 pr-9 py-2 text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
              />
              {search && (
                <button onClick={() => setSearch('')} aria-label="Clear search" className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          {tab === 'all' && renderFriends(filteredFriends, `All friends — ${filteredFriends.length}`, 'No friends yet', 'Add people by their username and tag to start chatting.')}
          {tab === 'online' && renderFriends(onlineFriends, `Online — ${onlineFriends.length}`, 'Nobody is online', 'Your friends who are online will show up here.')}

          {tab === 'pending' && (
            <div className="space-y-6">
              {incoming.length > 0 && (
                <div>
                  <SectionTitle>Incoming — {incoming.length}</SectionTitle>
                  <div className="space-y-2">
                    {incoming.map(req => (
                      <Row key={req.id}>
                        <UserAvatar profile={req.requester} showStatus ringClass="border-nexus-darker" />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-foreground truncate">
                            {req.requester?.username}<span className="font-mono text-xs text-muted-foreground/70 font-normal">#{req.requester?.discriminator}</span>
                          </p>
                          <p className="text-xs text-muted-foreground">Wants to be your friend</p>
                        </div>
                        <button onClick={() => acceptFriendRequest(req.id, req.user_id)} title="Accept" aria-label="Accept request"
                          className="w-9 h-9 rounded-lg bg-nexus-green/15 text-nexus-green border border-nexus-green/30 hover:bg-nexus-green hover:text-background flex items-center justify-center transition-colors">
                          <Check className="w-4 h-4" />
                        </button>
                        <button onClick={() => declineFriendRequest(req.id)} title="Decline" aria-label="Decline request"
                          className="w-9 h-9 rounded-lg bg-nexus-red/15 text-nexus-red border border-nexus-red/30 hover:bg-nexus-red hover:text-white flex items-center justify-center transition-colors">
                          <X className="w-4 h-4" />
                        </button>
                      </Row>
                    ))}
                  </div>
                </div>
              )}
              {outgoing.length > 0 && (
                <div>
                  <SectionTitle>Sent — {outgoing.length}</SectionTitle>
                  <div className="space-y-2">
                    {outgoing.map(req => (
                      <Row key={req.id}>
                        <UserAvatar profile={req.recipient} showStatus ringClass="border-nexus-darker" />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold text-foreground truncate">
                            {req.recipient?.username}<span className="font-mono text-xs text-muted-foreground/70 font-normal">#{req.recipient?.discriminator}</span>
                          </p>
                          <p className="text-xs text-muted-foreground">Waiting for a response</p>
                        </div>
                        <button onClick={() => cancelFriendRequest(req.id)} title="Cancel request" aria-label="Cancel request"
                          className="px-3 h-9 rounded-lg border border-border text-sm text-muted-foreground hover:text-nexus-red hover:border-nexus-red/40 transition-colors">
                          Cancel
                        </button>
                      </Row>
                    ))}
                  </div>
                </div>
              )}
              {incoming.length === 0 && outgoing.length === 0 && (
                <EmptyState icon={<Clock className="w-7 h-7" />} message={q ? 'No results' : 'No pending requests'} sub={q ? `Nothing matches "${search.trim()}".` : 'Friend requests you send or receive will appear here.'} />
              )}
            </div>
          )}

          {tab === 'blocked' && (
            blocked.length === 0 ? (
              <EmptyState icon={<Shield className="w-7 h-7" />} message={q ? 'No results' : 'No blocked users'} sub={q ? `Nothing matches "${search.trim()}".` : "Blocked users can't message you or send friend requests."} />
            ) : (
              <div>
                <SectionTitle>Blocked — {blocked.length}</SectionTitle>
                <div className="space-y-2">
                  {blocked.map(entry => (
                    <Row key={entry.id}>
                      <UserAvatar profile={entry.friend} />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold text-foreground truncate">{entry.friend?.username}</p>
                        <p className="text-xs text-muted-foreground">Blocked</p>
                      </div>
                      <button onClick={() => unblockUser(entry.id)} className="px-3 h-9 rounded-lg border border-border text-sm text-foreground hover:border-primary/50 hover:text-primary transition-colors">
                        Unblock
                      </button>
                    </Row>
                  ))}
                </div>
              </div>
            )
          )}

          {tab === 'add' && (
            <div className="max-w-xl">
              <h2 className="font-display text-xl font-semibold text-foreground mb-1">Add a friend</h2>
              <p className="text-sm text-muted-foreground mb-5">Enter their username followed by their 4-digit tag, like <span className="font-mono text-foreground">Username#1234</span>.</p>
              <form onSubmit={handleAdd} className="flex flex-col sm:flex-row gap-2">
                <input
                  value={addInput}
                  onChange={e => { setAddInput(e.target.value); setAddResult(null); }}
                  placeholder="Username#0000"
                  aria-label="Username and tag"
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                  className="flex-1 bg-nexus-darkest border border-border rounded-lg px-3 py-2.5 text-sm font-mono text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
                />
                <button type="submit" disabled={!addInput.trim() || addLoading}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg nexus-gradient text-primary-foreground text-sm font-semibold hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity">
                  <Send className="w-4 h-4" />{addLoading ? 'Sending…' : 'Send request'}
                </button>
              </form>
              {addResult && (
                <p role="status" className={`mt-3 text-sm rounded-lg border px-3 py-2 ${addResult.ok ? 'border-nexus-green/30 bg-nexus-green/10 text-nexus-green' : 'border-destructive/30 bg-destructive/10 text-destructive'}`}>
                  {addResult.message}
                </p>
              )}
              {myTag && (
                <div className="mt-8 rounded-lg border border-border bg-nexus-darker/60 p-4">
                  <p className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted-foreground mb-2">Your tag</p>
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-mono text-sm text-foreground truncate">{myTag}</span>
                    <button onClick={copyTag} className="inline-flex items-center gap-1.5 px-3 h-8 rounded-md border border-border text-xs text-muted-foreground hover:text-primary hover:border-primary/50 transition-colors">
                      <Copy className="w-3.5 h-3.5" /> Copy
                    </button>
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">Share it so friends can find you.</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <AlertDialog open={!!confirm} onOpenChange={open => !open && setConfirm(null)}>
        <AlertDialogContent className="bg-nexus-darker border-border">
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.kind === 'block' ? `Block ${confirmName}?` : `Remove ${confirmName}?`}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.kind === 'block'
                ? `${confirmName} will no longer be able to message you or send friend requests. You can unblock them from the Blocked tab.`
                : `${confirmName} will be removed from your friends list. You can send a new request later.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (!confirm?.entry.friend) return;
                if (confirm.kind === 'block') void blockUser(confirm.entry.friend.id);
                else void removeFriend(confirm.entry.id, confirm.entry.friend.id);
              }}
            >
              {confirm?.kind === 'block' ? 'Block' : 'Remove'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

const ListSkeleton: React.FC = () => (
  <div className="space-y-2" aria-label="Loading friends" role="status">
    {Array.from({ length: 5 }).map((_, i) => (
      <div key={i} className="flex items-center gap-3 p-3 rounded-lg border border-border/40">
        <Skeleton className="w-10 h-10 rounded-full" />
        <div className="flex-1 space-y-2"><Skeleton className="h-3 w-32" /><Skeleton className="h-3 w-20" /></div>
      </div>
    ))}
  </div>
);

export default FriendsPage;
