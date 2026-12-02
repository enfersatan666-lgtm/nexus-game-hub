import React, { useEffect, useMemo, useState } from 'react';
import { Check, Loader2, Search, Users } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import UserAvatar from '@/components/UserAvatar';
import { useFriends } from '@/hooks/useFriends';
import { GROUP_NAME_MAX, MAX_GROUP_OTHERS, MIN_GROUP_OTHERS, createGroup } from '@/hooks/useGroupDMs';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (groupId: string) => void;
}

export const NewGroupDialog: React.FC<Props> = ({ open, onOpenChange, onCreated }) => {
  const { friends, loading } = useFriends();
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState('');
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (open) { setPicked([]); setName(''); setSearch(''); setCreating(false); }
  }, [open]);

  const q = search.trim().toLowerCase();
  const candidates = useMemo(
    () => friends.filter(f => f.friend && (!q || f.friend.username.toLowerCase().includes(q))),
    [friends, q],
  );
  const atMax = picked.length >= MAX_GROUP_OTHERS;
  const canCreate = picked.length >= MIN_GROUP_OTHERS && picked.length <= MAX_GROUP_OTHERS && !creating;

  const toggle = (id: string) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : p.length >= MAX_GROUP_OTHERS ? p : [...p, id]));

  const submit = async () => {
    if (!canCreate) return;
    setCreating(true);
    const id = await createGroup(picked, name);
    setCreating(false);
    if (id) { onOpenChange(false); onCreated(id); }
  };

  return (
    <Dialog open={open} onOpenChange={o => { if (!creating) onOpenChange(o); }}>
      <DialogContent className="max-w-md bg-nexus-darker border-border">
        <DialogHeader>
          <DialogTitle className="font-display">New group</DialogTitle>
          <DialogDescription>Pick {MIN_GROUP_OTHERS} to {MAX_GROUP_OTHERS} friends to chat and call together.</DialogDescription>
        </DialogHeader>

        <div>
          <label htmlFor="group-name" className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Group name (optional)</label>
          <input
            id="group-name"
            value={name}
            onChange={e => setName(e.target.value.slice(0, GROUP_NAME_MAX))}
            placeholder="e.g. Friday squad"
            className="w-full bg-nexus-darkest border border-border rounded-md px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/60"
          />
        </div>

        <div>
          <div className="relative mb-2">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search friends"
              aria-label="Search friends"
              className="w-full bg-nexus-darkest border border-border rounded-md pl-8 pr-2 py-1.5 text-xs text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary/60"
            />
          </div>
          <div role="group" aria-label="Friends" className="max-h-64 overflow-y-auto space-y-0.5 pr-1">
            {loading ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground py-6 justify-center" role="status"><Loader2 className="w-4 h-4 animate-spin" />Loading friends...</div>
            ) : candidates.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-6">
                {friends.length === 0 ? 'Add some friends first, then you can group them here.' : 'No friend matches your search.'}
              </p>
            ) : candidates.map(({ id, friend }) => {
              if (!friend) return null;
              const on = picked.includes(friend.id);
              const disabled = !on && atMax;
              return (
                <button
                  key={id}
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  disabled={disabled}
                  onClick={() => toggle(friend.id)}
                  className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-md border text-left transition-colors disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    on ? 'border-primary/50 bg-primary/10' : 'border-transparent hover:bg-nexus-light/20'
                  }`}
                >
                  <UserAvatar profile={friend} size={30} showStatus ringClass="border-nexus-darker" />
                  <span className="flex-1 min-w-0 text-sm text-foreground truncate">{friend.username}<span className="font-mono text-[10px] text-muted-foreground/70">#{friend.discriminator}</span></span>
                  <span className={`w-5 h-5 rounded border flex items-center justify-center flex-shrink-0 ${on ? 'bg-primary border-primary text-primary-foreground' : 'border-border'}`} aria-hidden>
                    {on && <Check className="w-3.5 h-3.5" />}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <p className="text-xs text-muted-foreground flex-1" role="status" aria-live="polite">
            <Users className="w-3.5 h-3.5 inline -mt-0.5 mr-1" />
            {picked.length} selected{picked.length < MIN_GROUP_OTHERS ? `, pick ${MIN_GROUP_OTHERS - picked.length} more` : atMax ? ' (maximum)' : ''}
          </p>
          <button type="button" onClick={() => onOpenChange(false)} disabled={creating} className="px-3 py-2 rounded-md text-sm text-muted-foreground hover:text-foreground transition-colors">Cancel</button>
          <button
            type="button"
            onClick={() => void submit()}
            disabled={!canCreate}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-semibold bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
          >
            {creating && <Loader2 className="w-4 h-4 animate-spin" />}
            Create group
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
