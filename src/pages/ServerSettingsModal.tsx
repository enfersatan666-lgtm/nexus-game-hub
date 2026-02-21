import React, { useState, useEffect, useCallback, useRef } from 'react';
import { X, Settings, Hash, Users, Link2, Trash2, Save, Camera, Copy, Check, AlertTriangle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useApp } from '@/contexts/AppContext';
import { useChannels } from '@/hooks/useChannels';
import { useServers } from '@/hooks/useServers';
import { getInitials, getAvatarColor } from '@/data/mockData';
import { toast } from 'sonner';
import { format } from 'date-fns';
import type { Profile, ServerRow } from '@/types/database';

type Tab = 'overview' | 'channels' | 'members' | 'invites' | 'delete';

const tabs: { id: Tab; label: string; icon: React.ReactNode; danger?: boolean }[] = [
  { id: 'overview', label: 'Overview', icon: <Settings className="w-4 h-4" /> },
  { id: 'channels', label: 'Channels', icon: <Hash className="w-4 h-4" /> },
  { id: 'members', label: 'Members', icon: <Users className="w-4 h-4" /> },
  { id: 'invites', label: 'Invites', icon: <Link2 className="w-4 h-4" /> },
  { id: 'delete', label: 'Delete Server', icon: <Trash2 className="w-4 h-4" />, danger: true },
];

interface ServerSettingsModalProps {
  open: boolean;
  onClose: () => void;
  serverId: string;
}

interface ServerMemberWithProfile {
  id: string;
  user_id: string;
  role: string;
  joined_at: string;
  profiles: Pick<Profile, 'username' | 'discriminator' | 'avatar_url' | 'status'> | null;
}

interface InviteRow {
  id: string;
  server_id: string;
  code: string;
  creator_id: string;
  expires_at: string | null;
  max_uses: number | null;
  uses: number;
  created_at: string;
}

const ServerSettingsModal: React.FC<ServerSettingsModalProps> = ({ open, onClose, serverId }) => {
  const { user } = useAuth();
  const { setSelectedServer } = useApp();
  const { channels, deleteChannel } = useChannels(serverId);
  const { deleteServer, servers } = useServers();
  const server = servers.find(s => s.id === serverId);

  const [tab, setTab] = useState<Tab>('overview');
  const [serverName, setServerName] = useState('');
  const [saving, setSaving] = useState(false);
  const [members, setMembers] = useState<ServerMemberWithProfile[]>([]);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [channelDeleteConfirm, setChannelDeleteConfirm] = useState<string | null>(null);
  const [channelDeleteInput, setChannelDeleteInput] = useState('');

  // Invite creation state
  const [showCreateInvite, setShowCreateInvite] = useState(false);
  const [inviteExpiry, setInviteExpiry] = useState<string>('86400000'); // 1 day
  const [inviteMaxUses, setInviteMaxUses] = useState<string>('0'); // no limit
  const [copiedInvite, setCopiedInvite] = useState<string | null>(null);

  const isOwner = server?.owner_id === user?.id;

  useEffect(() => {
    if (server) setServerName(server.name);
  }, [server]);

  const fetchMembers = useCallback(async () => {
    const { data } = await supabase
      .from('server_members')
      .select('id, user_id, role, joined_at, profiles:user_id(username, discriminator, avatar_url, status)')
      .eq('server_id', serverId);
    setMembers((data ?? []) as unknown as ServerMemberWithProfile[]);
  }, [serverId]);

  const fetchInvites = useCallback(async () => {
    const { data } = await supabase
      .from('server_invites')
      .select('*')
      .eq('server_id', serverId)
      .order('created_at', { ascending: false });
    setInvites((data ?? []) as InviteRow[]);
  }, [serverId]);

  useEffect(() => {
    if (!open) return;
    fetchMembers();
    fetchInvites();
  }, [open, fetchMembers, fetchInvites]);

  if (!open || !server) return null;

  const handleSaveOverview = async () => {
    setSaving(true);
    try {
      const { error } = await supabase
        .from('servers')
        .update({ name: serverName.trim() })
        .eq('id', serverId);
      if (error) throw error;
      toast.success('Server updated!');
    } catch {
      toast.error('Failed to update server');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteChannel = async (channelId: string) => {
    await deleteChannel(channelId);
    setChannelDeleteConfirm(null);
    setChannelDeleteInput('');
    toast.success('Channel deleted');
  };

  const handleKickMember = async (memberId: string) => {
    try {
      await supabase.from('server_members').delete().eq('id', memberId);
      toast.success('Member removed');
      fetchMembers();
    } catch {
      toast.error('Failed to remove member');
    }
  };

  const handleCreateInvite = async () => {
    const code = Math.random().toString(36).substring(2, 10);
    const expiresMs = parseInt(inviteExpiry);
    const expiresAt = expiresMs === 0 ? null : new Date(Date.now() + expiresMs).toISOString();
    const maxUses = parseInt(inviteMaxUses);

    try {
      const { error } = await supabase
        .from('server_invites')
        .insert({
          server_id: serverId,
          code,
          creator_id: user!.id,
          expires_at: expiresAt,
          max_uses: maxUses || null,
          uses: 0,
        });
      if (error) throw error;

      const url = `${window.location.origin}/invite/${code}`;
      await navigator.clipboard.writeText(url);
      setCopiedInvite(code);
      setTimeout(() => setCopiedInvite(null), 2000);
      toast.success('Invite link copied to clipboard!');
      setShowCreateInvite(false);
      fetchInvites();
    } catch {
      toast.error('Failed to create invite');
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    try {
      await supabase.from('server_invites').delete().eq('id', inviteId);
      toast.success('Invite revoked');
      fetchInvites();
    } catch {
      toast.error('Failed to revoke invite');
    }
  };

  const handleDeleteServer = async () => {
    if (deleteConfirm !== server.name) return;
    await deleteServer(serverId);
    toast.success('Server deleted');
    setSelectedServer(null);
    onClose();
  };

  const copyInviteLink = async (code: string) => {
    const url = `${window.location.origin}/invite/${code}`;
    await navigator.clipboard.writeText(url);
    setCopiedInvite(code);
    setTimeout(() => setCopiedInvite(null), 2000);
    toast.success('Copied!');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/70" onClick={onClose} />
      <div className="relative z-10 w-full max-w-4xl h-[80vh] bg-nexus-darker border border-border rounded-lg flex overflow-hidden shadow-2xl">
        {/* Sidebar */}
        <div className="w-56 flex-shrink-0 bg-nexus-darkest py-6 px-2 flex flex-col gap-0.5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground px-3 mb-2">Server Settings</p>
          {tabs.map(t => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-2.5 w-full px-3 py-2 rounded-md text-sm transition-colors text-left ${
                tab === t.id
                  ? t.danger ? 'bg-destructive/20 text-destructive font-medium' : 'bg-nexus-light/30 text-foreground font-medium'
                  : t.danger ? 'text-destructive/70 hover:bg-destructive/10 hover:text-destructive' : 'text-muted-foreground hover:bg-nexus-light/20 hover:text-foreground'
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-8">
          <button onClick={onClose} className="absolute top-4 right-4 w-8 h-8 rounded-full bg-nexus-light/30 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-nexus-light/50 transition-colors">
            <X className="w-4 h-4" />
          </button>

          {/* Overview */}
          {tab === 'overview' && (
            <div>
              <h2 className="text-xl font-bold text-foreground mb-6">Server Overview</h2>
              <div className="flex gap-6">
                <div className="flex flex-col items-center gap-2">
                  <div className="w-24 h-24 rounded-full flex items-center justify-center text-2xl font-bold text-primary-foreground" style={{ background: getAvatarColor(serverId) }}>
                    {server.icon_url ? (
                      <img src={server.icon_url} alt={server.name} className="w-full h-full rounded-full object-cover" />
                    ) : (
                      getInitials(server.name)
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">Server Icon</p>
                </div>
                <div className="flex-1 space-y-4">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Server Name</label>
                    <input
                      value={serverName}
                      onChange={e => setServerName(e.target.value)}
                      disabled={!isOwner}
                      className="w-full bg-nexus-darkest border border-border rounded-md px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 disabled:opacity-50"
                    />
                  </div>
                  {isOwner && (
                    <button
                      onClick={handleSaveOverview}
                      disabled={saving || serverName.trim() === server.name}
                      className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors"
                    >
                      <Save className="w-4 h-4" />
                      {saving ? 'Saving…' : 'Save Changes'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Channels */}
          {tab === 'channels' && (
            <div>
              <h2 className="text-xl font-bold text-foreground mb-6">Channels</h2>
              <div className="space-y-1">
                {channels.map(ch => (
                  <div key={ch.id} className="flex items-center gap-3 p-3 rounded-lg bg-nexus-darkest hover:bg-nexus-light/10 transition-colors">
                    <Hash className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground">{ch.name}</p>
                      {ch.topic && <p className="text-xs text-muted-foreground truncate">{ch.topic}</p>}
                    </div>
                    <span className="text-[10px] text-muted-foreground uppercase px-2 py-0.5 bg-nexus-light/30 rounded">{ch.type}</span>
                    {isOwner && (
                      channelDeleteConfirm === ch.id ? (
                        <div className="flex items-center gap-2">
                          <input
                            value={channelDeleteInput}
                            onChange={e => setChannelDeleteInput(e.target.value)}
                            placeholder={`Type "${ch.name}"`}
                            className="bg-nexus-darker border border-destructive/50 rounded px-2 py-1 text-xs text-foreground w-32 focus:outline-none"
                            autoFocus
                          />
                          <button
                            onClick={() => handleDeleteChannel(ch.id)}
                            disabled={channelDeleteInput !== ch.name}
                            className="text-xs text-destructive hover:text-destructive/80 disabled:opacity-30 font-medium"
                          >
                            Confirm
                          </button>
                          <button onClick={() => { setChannelDeleteConfirm(null); setChannelDeleteInput(''); }} className="text-xs text-muted-foreground">Cancel</button>
                        </div>
                      ) : (
                        <button onClick={() => setChannelDeleteConfirm(ch.id)} className="text-muted-foreground hover:text-destructive transition-colors">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Members */}
          {tab === 'members' && (
            <div>
              <h2 className="text-xl font-bold text-foreground mb-1">Members</h2>
              <p className="text-sm text-muted-foreground mb-6">{members.length} member{members.length !== 1 ? 's' : ''}</p>
              <div className="space-y-1">
                {members.map(m => (
                  <div key={m.id} className="flex items-center gap-3 p-3 rounded-lg bg-nexus-darkest hover:bg-nexus-light/10 transition-colors">
                    <div className="relative flex-shrink-0">
                      {m.profiles?.avatar_url ? (
                        <img src={m.profiles.avatar_url} alt="" className="w-9 h-9 rounded-full object-cover" />
                      ) : (
                        <div className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold text-primary-foreground" style={{ background: getAvatarColor(m.user_id) }}>
                          {getInitials(m.profiles?.username ?? '?')}
                        </div>
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground">{m.profiles?.username ?? 'Unknown'}<span className="text-muted-foreground text-xs ml-1">#{m.profiles?.discriminator ?? '0000'}</span></p>
                      <p className="text-[10px] text-muted-foreground">Joined {format(new Date(m.joined_at), 'MMM d, yyyy')}</p>
                    </div>
                    <span className={`text-[10px] uppercase font-semibold px-2 py-0.5 rounded ${m.role === 'owner' ? 'bg-nexus-yellow/20 text-nexus-yellow' : 'bg-nexus-light/30 text-muted-foreground'}`}>
                      {m.role}
                    </span>
                    {isOwner && m.user_id !== user?.id && (
                      <button onClick={() => handleKickMember(m.id)} className="text-muted-foreground hover:text-destructive transition-colors text-xs">
                        Kick
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Invites */}
          {tab === 'invites' && (
            <div>
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-xl font-bold text-foreground">Invites</h2>
                <button
                  onClick={() => setShowCreateInvite(true)}
                  className="px-3 py-1.5 bg-primary text-primary-foreground rounded-md text-sm font-medium hover:bg-primary/90 transition-colors"
                >
                  Create Invite
                </button>
              </div>

              {showCreateInvite && (
                <div className="mb-6 p-4 bg-nexus-darkest border border-border rounded-lg space-y-3">
                  <p className="text-sm font-semibold text-foreground">Create Invite Link</p>
                  <div className="flex gap-4">
                    <div className="flex-1">
                      <label className="block text-xs text-muted-foreground mb-1">Expire After</label>
                      <select
                        value={inviteExpiry}
                        onChange={e => setInviteExpiry(e.target.value)}
                        className="w-full bg-nexus-darker border border-border rounded-md px-2 py-1.5 text-sm text-foreground focus:outline-none"
                      >
                        <option value="1800000">30 minutes</option>
                        <option value="3600000">1 hour</option>
                        <option value="21600000">6 hours</option>
                        <option value="43200000">12 hours</option>
                        <option value="86400000">1 day</option>
                        <option value="604800000">7 days</option>
                        <option value="0">Never</option>
                      </select>
                    </div>
                    <div className="flex-1">
                      <label className="block text-xs text-muted-foreground mb-1">Max Uses</label>
                      <select
                        value={inviteMaxUses}
                        onChange={e => setInviteMaxUses(e.target.value)}
                        className="w-full bg-nexus-darker border border-border rounded-md px-2 py-1.5 text-sm text-foreground focus:outline-none"
                      >
                        <option value="0">No limit</option>
                        <option value="1">1 use</option>
                        <option value="5">5 uses</option>
                        <option value="10">10 uses</option>
                        <option value="25">25 uses</option>
                        <option value="50">50 uses</option>
                        <option value="100">100 uses</option>
                      </select>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={handleCreateInvite} className="px-3 py-1.5 bg-primary text-primary-foreground rounded-md text-sm font-medium hover:bg-primary/90 transition-colors">
                      Generate & Copy Link
                    </button>
                    <button onClick={() => setShowCreateInvite(false)} className="px-3 py-1.5 text-muted-foreground text-sm hover:text-foreground transition-colors">
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {invites.length === 0 ? (
                <div className="text-center py-12">
                  <Link2 className="w-12 h-12 text-muted-foreground/20 mx-auto mb-3" />
                  <p className="text-muted-foreground">No active invites</p>
                </div>
              ) : (
                <div className="space-y-1">
                  {invites.map(inv => {
                    const expired = inv.expires_at && new Date(inv.expires_at) < new Date();
                    const maxed = inv.max_uses && inv.uses >= inv.max_uses;
                    return (
                      <div key={inv.id} className={`flex items-center gap-3 p-3 rounded-lg bg-nexus-darkest ${expired || maxed ? 'opacity-50' : ''}`}>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-mono text-foreground">{inv.code}</p>
                          <p className="text-[10px] text-muted-foreground">
                            {inv.uses}{inv.max_uses ? `/${inv.max_uses}` : ''} uses
                            {inv.expires_at && ` · Expires ${format(new Date(inv.expires_at), 'MMM d, h:mm a')}`}
                            {expired && ' · Expired'}
                            {maxed && ' · Max uses reached'}
                          </p>
                        </div>
                        <button
                          onClick={() => copyInviteLink(inv.code)}
                          className="text-muted-foreground hover:text-foreground transition-colors"
                          title="Copy link"
                        >
                          {copiedInvite === inv.code ? <Check className="w-4 h-4 text-nexus-green" /> : <Copy className="w-4 h-4" />}
                        </button>
                        <button
                          onClick={() => handleRevokeInvite(inv.id)}
                          className="text-muted-foreground hover:text-destructive transition-colors text-xs"
                        >
                          Revoke
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Delete Server */}
          {tab === 'delete' && (
            <div>
              <h2 className="text-xl font-bold text-destructive mb-2">Delete Server</h2>
              {!isOwner ? (
                <p className="text-sm text-muted-foreground">Only the server owner can delete this server.</p>
              ) : (
                <div className="space-y-4">
                  <div className="p-4 bg-destructive/10 border border-destructive/30 rounded-lg flex gap-3">
                    <AlertTriangle className="w-5 h-5 text-destructive flex-shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-destructive">This action is irreversible</p>
                      <p className="text-xs text-muted-foreground mt-1">Deleting this server will permanently remove all channels, messages, and members. This cannot be undone.</p>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                      Type "{server.name}" to confirm
                    </label>
                    <input
                      value={deleteConfirm}
                      onChange={e => setDeleteConfirm(e.target.value)}
                      placeholder={server.name}
                      className="w-full bg-nexus-darkest border border-destructive/30 rounded-md px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-destructive/50"
                    />
                  </div>
                  <button
                    onClick={handleDeleteServer}
                    disabled={deleteConfirm !== server.name}
                    className="px-4 py-2 bg-destructive text-destructive-foreground rounded-md text-sm font-medium hover:bg-destructive/90 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                  >
                    Delete Server
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ServerSettingsModal;
