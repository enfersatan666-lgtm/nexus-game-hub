import React, { useEffect, useMemo, useState } from 'react';
import { Hash, Loader2, Lock, Megaphone, Plus, Search, Trash2, Users, Volume2, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/errors';
import { useApp } from '@/contexts/AppContext';
import { useAuth } from '@/contexts/AuthContext';
import { useRoles } from '@/hooks/useRoles';
import { PERM, PERM_LABELS, type PermName } from '@/lib/permissionBits';
import { isPrivateChannel, setTriState, triStateOf, type TriState } from '@/lib/permissionCompute';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Switch } from '@/components/ui/switch';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { ChannelRow } from '@/types/database';
import RoleDot from './RoleDot';
import TriStateToggle from './TriStateToggle';
import { inputCls, labelCls, primaryBtn, ghostBtn } from './styles';

const TEXT_PERMS: PermName[] = ['VIEW_CHANNELS', 'SEND_MESSAGES', 'ADD_REACTIONS', 'MANAGE_MESSAGES'];
const VOICE_PERMS: PermName[] = ['VIEW_CHANNELS', 'CONNECT', 'SPEAK', 'VIDEO'];

interface MemberLite { user_id: string; username: string }
type Target = { type: 'role' | 'member'; id: string };
type TargetItem = Target & { label: string; color?: string | null };

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channel: ChannelRow;
  serverId: string;
}

const TypeIcon: React.FC<{ type: ChannelRow['type']; className?: string }> = ({ type, className = 'w-4 h-4' }) =>
  type === 'voice' ? <Volume2 className={className} /> : type === 'announcement' ? <Megaphone className={className} /> : <Hash className={className} />;

const ChannelSettingsDialog: React.FC<Props> = ({ open, onOpenChange, channel, serverId }) => {
  const { setSelectedChannel, selectedChannelId } = useApp();
  const { user } = useAuth();
  const api = useRoles(open ? serverId : null);

  // ── Overview ──
  const [name, setName] = useState(channel.name);
  const [topic, setTopic] = useState(channel.topic ?? '');
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (open) { setName(channel.name); setTopic(channel.topic ?? ''); }
  }, [open, channel.id, channel.name, channel.topic]);

  const cleanName = channel.type === 'voice' ? name.trim() : name.trim().toLowerCase().replace(/\s+/g, '-');
  const overviewDirty = cleanName !== channel.name || topic.trim() !== (channel.topic ?? '');

  const saveOverview = async () => {
    if (!cleanName || saving) return;
    setSaving(true);
    const patch: { name: string; topic?: string | null } = { name: cleanName };
    if (channel.type !== 'voice') patch.topic = topic.trim() || null;
    const { data, error } = await supabase.from('channels').update(patch).eq('id', channel.id).select('id').maybeSingle();
    setSaving(false);
    if (error || !data) { toast.error('Could not save the channel. ' + (error ? friendlyError(error) : 'Permission denied.')); return; }
    toast.success('Channel updated');
  };

  const deleteChannel = async () => {
    setDeleting(true);
    const { data, error } = await supabase.from('channels').delete().eq('id', channel.id).select('id');
    setDeleting(false);
    setConfirmDelete(false);
    if (error || !data?.length) { toast.error('Could not delete the channel. ' + (error ? friendlyError(error) : 'Permission denied.')); return; }
    if (selectedChannelId === channel.id) setSelectedChannel(null);
    toast.success(`#${channel.name} deleted`);
    onOpenChange(false);
  };

  // ── Permissions ──
  const [members, setMembers] = useState<MemberLite[]>([]);
  const [target, setTarget] = useState<Target | null>(null);
  const [pending, setPending] = useState(false);
  const [picker, setPicker] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    supabase.from('server_members').select('user_id, profiles:user_id(username)').eq('server_id', serverId).then(({ data }) => {
      if (cancelled || !data) return;
      setMembers((data as unknown as { user_id: string; profiles: { username: string } | null }[])
        .map(m => ({ user_id: m.user_id, username: m.profiles?.username ?? 'Unknown member' })));
    });
    return () => { cancelled = true; };
  }, [open, serverId]);

  const overwrites = api.overwritesFor(channel.id);
  const everyone = api.everyoneRole;
  const isPrivate = isPrivateChannel(overwrites, everyone?.id, channel.id);
  const perms = channel.type === 'voice' ? VOICE_PERMS : TEXT_PERMS;

  const owOf = (t: Target) => overwrites.find(o => o.target_type === t.type && o.target_id === t.id);

  // Targets: @everyone always first, then roles with an overwrite, then members with an overwrite.
  const targets = useMemo<TargetItem[]>(() => {
    const list: TargetItem[] = [];
    if (everyone) list.push({ type: 'role', id: everyone.id, label: '@everyone' });
    for (const r of api.customRoles) {
      if (overwrites.some(o => o.target_type === 'role' && o.target_id === r.id)) list.push({ type: 'role', id: r.id, label: r.name, color: r.color });
    }
    for (const o of overwrites) {
      if (o.target_type === 'member') list.push({ type: 'member', id: o.target_id, label: members.find(m => m.user_id === o.target_id)?.username ?? 'Unknown member' });
    }
    return list;
  }, [everyone, api.customRoles, overwrites, members]);

  const activeTarget: Target | null = target && targets.some(t => t.type === target.type && t.id === target.id)
    ? target : targets[0] ?? null;

  const write = async (t: Target, bit: number, state: TriState) => {
    const next = setTriState(owOf(t), bit, state);
    setPending(true);
    await api.saveOverwrite(channel.id, t.type, t.id, next.allow, next.deny);
    setPending(false);
  };

  const togglePrivate = async (on: boolean) => {
    if (!everyone || pending) return;
    setPending(true);
    try {
      const ev = overwrites.find(o => o.target_type === 'role' && o.target_id === everyone.id);
      const next = setTriState(ev, PERM.VIEW_CHANNELS, on ? 'deny' : 'inherit');
      // Do not lock the current user out: keep their own access explicit when they are not an administrator.
      if (on && user && !api.isAdmin) {
        const mine = overwrites.find(o => o.target_type === 'member' && o.target_id === user.id);
        const m = setTriState(mine, PERM.VIEW_CHANNELS, 'allow');
        await api.saveOverwrite(channel.id, 'member', user.id, m.allow, m.deny);
      }
      await api.saveOverwrite(channel.id, 'role', everyone.id, next.allow, next.deny);
    } finally {
      setPending(false);
    }
  };

  const pickerRoles = api.customRoles.filter(r =>
    !overwrites.some(o => o.target_type === 'role' && o.target_id === r.id) && r.name.toLowerCase().includes(pickerQuery.trim().toLowerCase()));
  const pickerMembers = members.filter(m =>
    !overwrites.some(o => o.target_type === 'member' && o.target_id === m.user_id) && m.username.toLowerCase().includes(pickerQuery.trim().toLowerCase())).slice(0, 30);

  const addTarget = (t: Target) => {
    setTarget(t);
    setPicker(false);
    setPickerQuery('');
    // An overwrite row only exists once a bit is set; show the target right away through a local entry.
    setLocalExtra(prev => (prev.some(p => p.type === t.type && p.id === t.id) ? prev : [...prev, t]));
  };
  const [localExtra, setLocalExtra] = useState<Target[]>([]);
  useEffect(() => { if (!open) setLocalExtra([]); }, [open]);

  const shownTargets = useMemo<TargetItem[]>(() => {
    const extra: TargetItem[] = localExtra
      .filter(t => !targets.some(x => x.type === t.type && x.id === t.id))
      .map(t => t.type === 'role'
        ? { ...t, label: api.customRoles.find(r => r.id === t.id)?.name ?? 'Role', color: api.customRoles.find(r => r.id === t.id)?.color }
        : { ...t, label: members.find(m => m.user_id === t.id)?.username ?? 'Unknown member' });
    return [...targets, ...extra];
  }, [targets, localExtra, api.customRoles, members]);

  const selectedTarget = target && shownTargets.some(t => t.type === target.type && t.id === target.id) ? target : activeTarget;

  const resetTarget = async (t: Target) => {
    setPending(true);
    await api.saveOverwrite(channel.id, t.type, t.id, 0, 0);
    setLocalExtra(prev => prev.filter(p => !(p.type === t.type && p.id === t.id)));
    setPending(false);
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="nexus-hairline bg-popover/95 backdrop-blur-xl border-border rounded-2xl max-w-3xl max-h-[88vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-display text-foreground text-lg font-bold flex items-center gap-2">
              <TypeIcon type={channel.type} className="w-5 h-5 text-primary" /> {channel.name}
            </DialogTitle>
            <DialogDescription>Channel settings</DialogDescription>
          </DialogHeader>

          <Tabs defaultValue="overview">
            <TabsList className="bg-nexus-darkest">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="permissions">Permissions</TabsTrigger>
            </TabsList>

            <TabsContent value="overview" className="space-y-5 pt-3">
              <div>
                <label htmlFor="cs-name" className={labelCls}>Channel name</label>
                <input id="cs-name" value={name} maxLength={60} onChange={e => setName(e.target.value)} className={inputCls} />
                {channel.type !== 'voice' && cleanName !== name.trim() && (
                  <p className="mt-1 text-[11px] text-muted-foreground">Will be saved as <span className="font-mono">{cleanName}</span></p>
                )}
              </div>
              {channel.type !== 'voice' && (
                <div>
                  <label htmlFor="cs-topic" className={labelCls}>Topic</label>
                  <input id="cs-topic" value={topic} maxLength={200} onChange={e => setTopic(e.target.value)} placeholder="What is this channel about?" className={inputCls} />
                </div>
              )}
              <div>
                <p className={labelCls}>Type</p>
                <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md border border-border bg-nexus-darkest text-sm text-foreground capitalize">
                  <TypeIcon type={channel.type} /> {channel.type}
                </span>
                <p className="mt-1 text-[11px] text-muted-foreground">The channel type cannot be changed after creation.</p>
              </div>
              <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-border">
                <button
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-sm font-medium border border-border text-muted-foreground hover:text-nexus-red hover:border-nexus-red/50 transition-colors"
                >
                  <Trash2 className="w-4 h-4" /> Delete channel
                </button>
                <span className="flex-1" />
                <button onClick={() => { setName(channel.name); setTopic(channel.topic ?? ''); }} disabled={!overviewDirty || saving} className={ghostBtn}>Reset</button>
                <button onClick={saveOverview} disabled={!overviewDirty || !cleanName || saving} className={primaryBtn}>
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />} Save changes
                </button>
              </div>
            </TabsContent>

            <TabsContent value="permissions" className="space-y-5 pt-3">
              {api.loading ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="w-4 h-4 animate-spin" /> Loading...</div>
              ) : api.unavailable || !everyone ? (
                <p className="text-sm text-nexus-red" role="alert">Channel permissions are not available on this server yet.</p>
              ) : (
                <>
                  <div className="flex items-start gap-3 p-3 rounded-lg border border-border bg-nexus-darkest/60">
                    <Lock className={`w-4 h-4 mt-1 ${isPrivate ? 'text-primary' : 'text-muted-foreground'}`} />
                    <div className="flex-1">
                      <label htmlFor="cs-private" className="text-sm font-medium text-foreground">Private channel</label>
                      <p className="text-xs text-muted-foreground">
                        Hides this channel from @everyone. Only administrators and the roles or members you allow below can see it.
                      </p>
                    </div>
                    <Switch id="cs-private" checked={isPrivate} disabled={pending} onCheckedChange={togglePrivate} />
                  </div>

                  {isPrivate && api.customRoles.length > 0 && (
                    <fieldset className="space-y-1">
                      <legend className={labelCls}>Roles that can view this channel</legend>
                      <div className="flex flex-wrap gap-2">
                        {api.customRoles.map(r => {
                          const ow = overwrites.find(o => o.target_type === 'role' && o.target_id === r.id);
                          const on = triStateOf(ow, PERM.VIEW_CHANNELS) === 'allow';
                          return (
                            <button
                              key={r.id}
                              role="checkbox"
                              aria-checked={on}
                              disabled={pending}
                              onClick={() => write({ type: 'role', id: r.id }, PERM.VIEW_CHANNELS, on ? 'inherit' : 'allow')}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs transition-colors disabled:opacity-50 ${on ? 'border-primary bg-primary/15 text-foreground' : 'border-border text-muted-foreground hover:border-primary/50'}`}
                            >
                              <RoleDot color={r.color} className="w-2.5 h-2.5" />{r.name}
                            </button>
                          );
                        })}
                      </div>
                    </fieldset>
                  )}

                  <div className="grid md:grid-cols-[14rem_1fr] gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <p className={labelCls + ' !mb-0'}>Roles and members</p>
                        <Popover open={picker} onOpenChange={setPicker}>
                          <PopoverTrigger asChild>
                            <button aria-label="Add a role or member" title="Add a role or member" className="w-6 h-6 rounded-md flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-primary/10">
                              <Plus className="w-4 h-4" />
                            </button>
                          </PopoverTrigger>
                          <PopoverContent align="start" className="w-64 p-2 bg-nexus-darkest border-border">
                            <label className="flex items-center gap-2 px-2 h-8 rounded-md border border-border mb-2">
                              <Search className="w-3.5 h-3.5 text-muted-foreground" />
                              <input
                                value={pickerQuery}
                                onChange={e => setPickerQuery(e.target.value)}
                                placeholder="Search roles or members"
                                aria-label="Search roles or members"
                                className="flex-1 min-w-0 bg-transparent text-xs outline-none"
                              />
                            </label>
                            <div className="max-h-56 overflow-y-auto space-y-0.5">
                              {pickerRoles.length > 0 && <p className="px-2 pt-1 text-[10px] uppercase tracking-wider text-muted-foreground">Roles</p>}
                              {pickerRoles.map(r => (
                                <button key={r.id} onClick={() => addTarget({ type: 'role', id: r.id })} className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-sm text-left hover:bg-primary/10">
                                  <RoleDot color={r.color} /><span className="truncate">{r.name}</span>
                                </button>
                              ))}
                              {pickerMembers.length > 0 && <p className="px-2 pt-1 text-[10px] uppercase tracking-wider text-muted-foreground">Members</p>}
                              {pickerMembers.map(m => (
                                <button key={m.user_id} onClick={() => addTarget({ type: 'member', id: m.user_id })} className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-sm text-left hover:bg-primary/10">
                                  <Users className="w-3.5 h-3.5 text-muted-foreground" /><span className="truncate">{m.username}</span>
                                </button>
                              ))}
                              {pickerRoles.length === 0 && pickerMembers.length === 0 && (
                                <p className="px-2 py-3 text-xs text-muted-foreground text-center">Nothing to add.</p>
                              )}
                            </div>
                          </PopoverContent>
                        </Popover>
                      </div>
                      <ul aria-label="Overwrite targets" className="space-y-0.5">
                        {shownTargets.map(t => {
                          const active = selectedTarget?.type === t.type && selectedTarget.id === t.id;
                          return (
                            <li key={`${t.type}:${t.id}`}>
                              <button
                                onClick={() => setTarget({ type: t.type, id: t.id })}
                                aria-current={active ? 'true' : undefined}
                                className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-sm text-left transition-colors ${active ? 'bg-primary/10 text-foreground border border-primary/50' : 'border border-transparent text-muted-foreground hover:bg-nexus-light/10'}`}
                              >
                                {t.type === 'role' ? <RoleDot color={t.color} /> : <Users className="w-3.5 h-3.5" />}
                                <span className="truncate">{t.label}</span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>

                    <div className="min-w-0">
                      {selectedTarget ? (
                        <>
                          <div className="flex items-center gap-2 mb-2">
                            <p className="flex-1 text-sm font-semibold text-foreground truncate">
                              {shownTargets.find(t => t.type === selectedTarget.type && t.id === selectedTarget.id)?.label}
                            </p>
                            {selectedTarget.id !== everyone.id || owOf(selectedTarget) ? (
                              <button
                                onClick={() => resetTarget(selectedTarget)}
                                disabled={pending}
                                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-nexus-red disabled:opacity-50"
                                title="Remove every override of this target"
                              >
                                <X className="w-3.5 h-3.5" /> {selectedTarget.id === everyone.id ? 'Reset' : 'Remove'}
                              </button>
                            ) : null}
                          </div>
                          <ul className="divide-y divide-border/50 rounded-lg border border-border bg-nexus-darkest/40">
                            {perms.map(p => {
                              const bit = PERM[p];
                              const state = triStateOf(owOf(selectedTarget), bit);
                              return (
                                <li key={p} className="flex items-center gap-3 px-3 py-2">
                                  <div className="flex-1 min-w-0">
                                    <p className="text-sm text-foreground">{PERM_LABELS[p].label}</p>
                                    <p className="text-[11px] text-muted-foreground truncate">{PERM_LABELS[p].description}</p>
                                  </div>
                                  <TriStateToggle value={state} label={PERM_LABELS[p].label} disabled={pending} onChange={v => write(selectedTarget, bit, v)} />
                                </li>
                              );
                            })}
                          </ul>
                          <p className="mt-2 text-[11px] text-muted-foreground">
                            Allow grants it, Deny removes it, Inherit uses the role permissions. Administrators ignore overrides.
                          </p>
                        </>
                      ) : (
                        <p className="text-sm text-muted-foreground">Add a role or a member to customize its access.</p>
                      )}
                    </div>
                  </div>
                </>
              )}
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {channel.name}?</AlertDialogTitle>
            <AlertDialogDescription>This permanently deletes the channel and all of its messages. This cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={e => { e.preventDefault(); void deleteChannel(); }} disabled={deleting} className="bg-nexus-red text-white hover:bg-nexus-red/90">
              {deleting ? 'Deleting...' : 'Delete channel'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};

export default ChannelSettingsDialog;
