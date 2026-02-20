import React, { useState } from 'react';
import { UserPlus, Users, Clock, Shield, Wifi, Search, MessageCircle, MoreHorizontal, Check, X } from 'lucide-react';
import { useFriends } from '@/hooks/useFriends';
import { getInitials, getAvatarColor } from '@/data/mockData';
import { useApp } from '@/contexts/AppContext';
import type { Profile } from '@/types/database';

type Tab = 'online' | 'all' | 'pending' | 'blocked' | 'add';

const statusColors: Record<string, string> = {
  online: 'bg-nexus-green',
  idle: 'bg-nexus-yellow',
  dnd: 'bg-nexus-red',
  offline: 'bg-muted-foreground',
};
const statusLabels: Record<string, string> = {
  online: 'Online', idle: 'Idle', dnd: 'Do Not Disturb', offline: 'Offline',
};

const Avatar: React.FC<{ profile: Profile | null; size?: number }> = ({ profile, size = 10 }) => {
  if (!profile) return null;
  const cls = `w-${size} h-${size} rounded-full object-cover`;
  if (profile.avatar_url) return <img src={profile.avatar_url} alt={profile.username} className={cls} />;
  return (
    <div
      className={`w-${size} h-${size} rounded-full flex items-center justify-center text-xs font-bold text-primary-foreground`}
      style={{ background: getAvatarColor(profile.id) }}
    >
      {getInitials(profile.username)}
    </div>
  );
};

const FriendsPage: React.FC = () => {
  const [tab, setTab] = useState<Tab>('online');
  const [search, setSearch] = useState('');
  const [addInput, setAddInput] = useState('');
  const [addLoading, setAddLoading] = useState(false);
  const { friends, pendingRequests, blockedUsers, loading, sendFriendRequest, acceptFriendRequest, declineFriendRequest, removeFriend, blockUser, unblockUser } = useFriends();
  const { setSelectedDMUser } = useApp();

  const filteredFriends = friends.filter(f =>
    !search || f.friend?.username?.toLowerCase().includes(search.toLowerCase())
  );
  const onlineFriends = filteredFriends.filter(f => f.friend?.status === 'online');

  const handleAdd = async () => {
    if (!addInput.trim()) return;
    setAddLoading(true);
    await sendFriendRequest(addInput.trim());
    setAddInput('');
    setAddLoading(false);
  };

  const tabs: { id: Tab; label: string; icon: React.ReactNode; count?: number }[] = [
    { id: 'online', label: 'Online', icon: <Wifi className="w-4 h-4" />, count: onlineFriends.length },
    { id: 'all', label: 'All', icon: <Users className="w-4 h-4" />, count: friends.length },
    { id: 'pending', label: 'Pending', icon: <Clock className="w-4 h-4" />, count: pendingRequests.incoming.length },
    { id: 'blocked', label: 'Blocked', icon: <Shield className="w-4 h-4" /> },
    { id: 'add', label: 'Add Friend', icon: <UserPlus className="w-4 h-4" /> },
  ];

  return (
    <div className="flex-1 flex flex-col bg-background min-w-0 min-h-0">
      {/* Header */}
      <div className="h-12 min-h-[48px] px-4 flex items-center gap-4 border-b border-border/50 shadow-sm flex-shrink-0">
        <Users className="w-5 h-5 text-muted-foreground" />
        <span className="font-semibold text-foreground text-sm">Friends</span>
        <div className="w-px h-5 bg-border" />
        <div className="flex items-center gap-1">
          {tabs.map(t => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-md text-sm font-medium transition-colors ${
                tab === t.id
                  ? t.id === 'add'
                    ? 'bg-nexus-green/20 text-nexus-green'
                    : 'bg-nexus-light/30 text-foreground'
                  : 'text-muted-foreground hover:bg-nexus-light/20 hover:text-foreground'
              }`}
            >
              {t.label}
              {t.count !== undefined && t.count > 0 && (
                <span className="bg-nexus-light/50 text-foreground text-[10px] px-1.5 py-0.5 rounded-full">
                  {t.count}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {/* Search (non-add tabs) */}
        {tab !== 'add' && (
          <div className="relative mb-4">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search"
              className="w-full bg-nexus-darkest border border-border rounded-md pl-9 pr-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary/50"
            />
          </div>
        )}

        {/* Online Tab */}
        {tab === 'online' && (
          <FriendList
            title={`Online — ${onlineFriends.length}`}
            entries={onlineFriends}
            onMessage={id => setSelectedDMUser(id)}
            onRemove={removeFriend}
            onBlock={blockUser}
          />
        )}

        {/* All Tab */}
        {tab === 'all' && (
          <FriendList
            title={`All Friends — ${filteredFriends.length}`}
            entries={filteredFriends}
            onMessage={id => setSelectedDMUser(id)}
            onRemove={removeFriend}
            onBlock={blockUser}
          />
        )}

        {/* Pending Tab */}
        {tab === 'pending' && (
          <div className="space-y-4">
            {pendingRequests.incoming.length > 0 && (
              <div>
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                  Incoming — {pendingRequests.incoming.length}
                </h3>
                <div className="space-y-2">
                  {pendingRequests.incoming.map(req => (
                    <div key={req.id} className="flex items-center gap-3 p-3 rounded-lg bg-nexus-darker hover:bg-nexus-light/10 transition-colors">
                      <div className="relative">
                        <Avatar profile={req.requester as Profile} />
                        <div className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-nexus-darker ${statusColors[(req.requester as any)?.status ?? 'offline']}`} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground">{(req.requester as any)?.username}</p>
                        <p className="text-xs text-muted-foreground">Incoming Friend Request</p>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          onClick={() => acceptFriendRequest(req.id, req.user_id)}
                          className="w-8 h-8 rounded-full bg-nexus-green/20 text-nexus-green hover:bg-nexus-green hover:text-white flex items-center justify-center transition-colors"
                          title="Accept"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => declineFriendRequest(req.id)}
                          className="w-8 h-8 rounded-full bg-nexus-red/20 text-nexus-red hover:bg-nexus-red hover:text-white flex items-center justify-center transition-colors"
                          title="Decline"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {pendingRequests.outgoing.length > 0 && (
              <div>
                <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                  Outgoing — {pendingRequests.outgoing.length}
                </h3>
                <div className="space-y-2">
                  {pendingRequests.outgoing.map(req => (
                    <div key={req.id} className="flex items-center gap-3 p-3 rounded-lg bg-nexus-darker hover:bg-nexus-light/10 transition-colors">
                      <Avatar profile={req.recipient as Profile} />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground">{(req.recipient as any)?.username}</p>
                        <p className="text-xs text-muted-foreground">Outgoing Friend Request</p>
                      </div>
                      <button
                        onClick={() => declineFriendRequest(req.id)}
                        className="w-8 h-8 rounded-full bg-nexus-light/30 text-muted-foreground hover:bg-nexus-red/20 hover:text-nexus-red flex items-center justify-center transition-colors"
                        title="Cancel"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {pendingRequests.incoming.length === 0 && pendingRequests.outgoing.length === 0 && (
              <EmptyState icon={<Clock className="w-12 h-12" />} message="No pending friend requests" sub="When someone sends you a friend request, it will appear here." />
            )}
          </div>
        )}

        {/* Blocked Tab */}
        {tab === 'blocked' && (
          <div>
            <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-3">
              Blocked — {blockedUsers.length}
            </h3>
            {blockedUsers.length === 0 ? (
              <EmptyState icon={<Shield className="w-12 h-12" />} message="No blocked users" sub="Blocked users can't send you friend requests." />
            ) : (
              <div className="space-y-2">
                {blockedUsers.map(entry => (
                  <div key={entry.id} className="flex items-center gap-3 p-3 rounded-lg bg-nexus-darker">
                    <Avatar profile={entry.friend} />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground">{entry.friend?.username}</p>
                      <p className="text-xs text-muted-foreground">Blocked</p>
                    </div>
                    <button
                      onClick={() => unblockUser(entry.id)}
                      className="px-3 py-1 rounded-md bg-nexus-light/30 text-sm text-foreground hover:bg-nexus-red/20 hover:text-nexus-red transition-colors"
                    >
                      Unblock
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Add Friend Tab */}
        {tab === 'add' && (
          <div>
            <h2 className="text-lg font-semibold text-foreground mb-1">Add Friend</h2>
            <p className="text-sm text-muted-foreground mb-4">You can add friends using their Nexus username.</p>
            <div className="flex gap-2">
              <input
                value={addInput}
                onChange={e => setAddInput(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleAdd()}
                placeholder="Enter a username, e.g. User#1234"
                className="flex-1 bg-nexus-darkest border border-border rounded-md px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-2 focus:ring-primary/50"
              />
              <button
                onClick={handleAdd}
                disabled={!addInput.trim() || addLoading}
                className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              >
                {addLoading ? 'Sending…' : 'Send Request'}
              </button>
            </div>
            <p className="text-xs text-muted-foreground mt-2">Nexus is more fun with friends. Add some!</p>
          </div>
        )}
      </div>
    </div>
  );
};

const FriendList: React.FC<{
  title: string;
  entries: import('@/hooks/useFriends').FriendEntry[];
  onMessage: (userId: string) => void;
  onRemove: (id: string, friendId: string) => void;
  onBlock: (userId: string) => void;
}> = ({ title, entries, onMessage, onRemove, onBlock }) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  if (entries.length === 0) {
    return <EmptyState icon={<Users className="w-12 h-12" />} message="No friends here yet" sub="Get started by adding some friends!" />;
  }

  return (
    <div>
      <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-3">{title}</h3>
      <div className="space-y-0.5">
        {entries.map(entry => {
          const profile = entry.friend;
          if (!profile) return null;
          return (
            <div
              key={entry.id}
              className="flex items-center gap-3 p-3 rounded-lg hover:bg-nexus-light/10 transition-colors cursor-default border-t border-border/30 first:border-t-0"
              onMouseEnter={() => setHoveredId(entry.id)}
              onMouseLeave={() => setHoveredId(null)}
            >
              <div className="relative flex-shrink-0">
                {profile.avatar_url ? (
                  <img src={profile.avatar_url} alt={profile.username} className="w-10 h-10 rounded-full object-cover" />
                ) : (
                  <div
                    className="w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold text-primary-foreground"
                    style={{ background: getAvatarColor(profile.id) }}
                  >
                    {getInitials(profile.username)}
                  </div>
                )}
                <div className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-background ${statusColors[profile.status ?? 'offline']}`} />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-foreground">{profile.username}</p>
                <p className="text-xs text-muted-foreground">
                  {profile.custom_status || statusLabels[profile.status ?? 'offline']}
                </p>
              </div>
              {hoveredId === entry.id && (
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => onMessage(profile.id)}
                    className="w-9 h-9 rounded-full bg-nexus-darker flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-nexus-light/40 transition-colors"
                    title="Message"
                  >
                    <MessageCircle className="w-4 h-4" />
                  </button>
                  <div className="relative group/menu">
                    <button
                      className="w-9 h-9 rounded-full bg-nexus-darker flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-nexus-light/40 transition-colors"
                      title="More"
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>
                    <div className="absolute right-0 top-full mt-1 w-40 bg-nexus-darkest border border-border rounded-md shadow-xl z-20 hidden group-hover/menu:block">
                      <button
                        onClick={() => onRemove(entry.id, profile.id)}
                        className="w-full text-left px-3 py-2 text-sm text-nexus-red hover:bg-nexus-red/10 transition-colors"
                      >
                        Remove Friend
                      </button>
                      <button
                        onClick={() => onBlock(profile.id)}
                        className="w-full text-left px-3 py-2 text-sm text-muted-foreground hover:bg-nexus-light/20 transition-colors"
                      >
                        Block
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

const EmptyState: React.FC<{ icon: React.ReactNode; message: string; sub: string }> = ({ icon, message, sub }) => (
  <div className="flex flex-col items-center justify-center py-16 text-center">
    <div className="text-muted-foreground/30 mb-4">{icon}</div>
    <p className="text-foreground font-semibold text-lg mb-1">{message}</p>
    <p className="text-sm text-muted-foreground max-w-xs">{sub}</p>
  </div>
);

export default FriendsPage;
