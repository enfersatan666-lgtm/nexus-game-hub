import React, { useState } from 'react';
import { Crown, LogOut, Pencil, Users } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import UserAvatar from '@/components/UserAvatar';
import { useFriends } from '@/hooks/useFriends';
import { GROUP_NAME_MAX, addGroupMember, leaveGroup, renameGroup, type GroupConversation } from '@/hooks/useGroupDMs';
import { ActivityLine } from './ProfileExtras';

const MAX_MEMBERS = 10;

interface Props {
  group: GroupConversation;
  selfId: string;
  onLeft: () => void;
}

const Body: React.FC<Props> = ({ group, selfId, onLeft }) => {
  const isOwner = group.owner_id === selfId;
  const { friends } = useFriends();
  const [name, setName] = useState(group.name ?? '');
  const [busy, setBusy] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const memberIds = new Set(group.members.map(m => m.user_id));
  const addable = friends.filter(f => f.friend && !memberIds.has(f.friend.id));
  const full = group.members.length >= MAX_MEMBERS;

  const saveName = async () => {
    if (busy || name.trim() === (group.name ?? '')) return;
    setBusy(true);
    await renameGroup(group.id, name);
    setBusy(false);
  };
  const add = async (uid: string) => { setBusy(true); await addGroupMember(group.id, uid); setBusy(false); };
  const leave = async () => { setBusy(true); const ok = await leaveGroup(group.id, selfId); setBusy(false); if (ok) onLeft(); };

  return (
    <div className="space-y-3">
      <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">Members, {group.members.length}/{MAX_MEMBERS}</p>
      <ul className="max-h-56 overflow-y-auto space-y-1">
        {group.members.map(m => (
          <li key={m.user_id} className="flex items-center gap-2.5 px-1 py-1">
            <UserAvatar profile={m.profile ?? { id: m.user_id, username: '?' }} size={30} showStatus ringClass="border-popover" />
            <div className="min-w-0 flex-1">
              <p className="text-sm text-foreground truncate">
                {m.profile?.username ?? 'Unknown'}{m.user_id === selfId && <span className="text-muted-foreground"> (you)</span>}
              </p>
              <ActivityLine activity={(m.profile as { activity?: string | null } | null)?.activity} />
            </div>
            {m.user_id === group.owner_id && <Crown className="w-3.5 h-3.5 text-nexus-yellow flex-shrink-0" aria-label="Group owner" />}
          </li>
        ))}
      </ul>

      {isOwner && (
        <div>
          <label htmlFor="rename-group" className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">Rename group</label>
          <div className="flex gap-2">
            <input
              id="rename-group"
              value={name}
              onChange={e => setName(e.target.value.slice(0, GROUP_NAME_MAX))}
              onKeyDown={e => { if (e.key === 'Enter') void saveName(); }}
              placeholder="Group name"
              className="flex-1 min-w-0 bg-nexus-darkest border border-border rounded-md px-2.5 py-1.5 text-sm text-foreground focus:outline-none focus:border-primary"
            />
            <button type="button" onClick={() => void saveName()} disabled={busy || name.trim() === (group.name ?? '')} className="px-3 rounded-md border border-primary/50 text-primary text-xs font-medium hover:bg-primary/10 disabled:opacity-40 transition-colors">
              Save
            </button>
          </div>
        </div>
      )}

      {isOwner && !full && (
        <div>
          <p className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1">Add a friend</p>
          {addable.length === 0 ? (
            <p className="text-xs text-muted-foreground">All your friends are already here.</p>
          ) : (
            <ul className="max-h-32 overflow-y-auto space-y-0.5">
              {addable.map(({ id, friend }) => friend && (
                <li key={id}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void add(friend.id)}
                    aria-label={`Add ${friend.username} to the group`}
                    className="w-full flex items-center gap-2 px-1 py-1 rounded-md hover:bg-nexus-light/20 text-left disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <UserAvatar profile={friend} size={24} />
                    <span className="flex-1 min-w-0 text-sm truncate">{friend.username}</span>
                    <span className="text-[11px] text-primary">Add</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="pt-2 border-t border-border">
        {confirmLeave ? (
          <div className="flex items-center gap-2">
            <span className="text-xs text-nexus-yellow flex-1">Leave this group?</span>
            <button type="button" onClick={() => setConfirmLeave(false)} className="px-2.5 py-1.5 rounded-md border border-border text-xs hover:border-primary/50 transition-colors">Stay</button>
            <button type="button" onClick={() => void leave()} disabled={busy} className="px-2.5 py-1.5 rounded-md bg-nexus-red/90 text-white text-xs font-medium hover:bg-nexus-red transition-colors disabled:opacity-50">Leave</button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmLeave(true)} className="inline-flex items-center gap-1.5 text-xs text-nexus-red hover:underline">
            <LogOut className="w-3.5 h-3.5" /> Leave group
          </button>
        )}
      </div>
    </div>
  );
};

export const GroupMembersPopover: React.FC<Props> = props => (
  <Popover>
    <PopoverTrigger asChild>
      <button
        type="button"
        aria-label={`Members of ${props.group.name ?? 'this group'}`}
        className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-border text-xs text-muted-foreground hover:text-primary hover:border-primary/50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {props.group.owner_id === props.selfId ? <Pencil className="w-3.5 h-3.5" /> : <Users className="w-3.5 h-3.5" />}
        {props.group.members.length}
      </button>
    </PopoverTrigger>
    <PopoverContent align="end" className="w-80 bg-popover border-border">
      <Body {...props} />
    </PopoverContent>
  </Popover>
);
