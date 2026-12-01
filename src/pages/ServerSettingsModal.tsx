import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  X, Settings, Hash, Users, Link2, Trash2, Save, Camera, Copy, Check, AlertTriangle,
  Shield, Smile, Sticker, Lock, FileText, UserX, Plug, FolderPlus, Rocket, Volume2,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useApp } from '@/contexts/AppContext';
import { useChannels } from '@/hooks/useChannels';
import { useServers } from '@/hooks/useServers';
import { getInitials, getAvatarColor } from '@/data/mockData';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { useMembers, canChangeRole, canKick, assignableRoles, ROLE_LABELS, ROLE_BADGE_CLASSES } from '@/hooks/useMembers';
import type { MemberRole } from '@/types/database';

type Tab =
  | 'overview' | 'emoji' | 'stickers' | 'soundboard'
  | 'members' | 'roles' | 'invites' | 'access'
  | 'integrations' | 'security' | 'audit' | 'bans'
  | 'automod' | 'community' | 'template' | 'delete';

interface SidebarSection {
  header?: string;
  items: { id: Tab; label: string; icon: React.ReactNode; danger?: boolean }[];
}

interface ServerSettingsModalProps {
  open: boolean;
  onClose: () => void;
  serverId: string;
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
  const { members, myRole, changeRole, kickMember } = useMembers(open ? serverId : null);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [channelDeleteConfirm, setChannelDeleteConfirm] = useState<string | null>(null);
  const [channelDeleteInput, setChannelDeleteInput] = useState('');
  const [showCreateInvite, setShowCreateInvite] = useState(false);
  const [inviteExpiry, setInviteExpiry] = useState<string>('86400000');
  const [inviteMaxUses, setInviteMaxUses] = useState<string>('0');
  const [copiedInvite, setCopiedInvite] = useState<string | null>(null);

  const isOwner = server?.owner_id === user?.id;

  const sidebarSections: SidebarSection[] = [
    {
      header: server?.name?.toUpperCase() ?? 'SERVER',
      items: [
        { id: 'overview', label: 'Profil du serveur', icon: <Settings className="w-4 h-4" /> },
      ],
    },
    {
      header: 'EXPRESSION',
      items: [
        { id: 'emoji', label: 'Emoji', icon: <Smile className="w-4 h-4" /> },
        { id: 'stickers', label: 'Autocollants', icon: <Sticker className="w-4 h-4" /> },
        { id: 'soundboard', label: 'Soundboard', icon: <Volume2 className="w-4 h-4" /> },
      ],
    },
    {
      header: 'PERSONNES',
      items: [
        { id: 'members', label: 'Membres', icon: <Users className="w-4 h-4" /> },
        { id: 'roles', label: 'Rôles', icon: <Shield className="w-4 h-4" /> },
        { id: 'invites', label: 'Invitations', icon: <Link2 className="w-4 h-4" /> },
        { id: 'access', label: 'Accès', icon: <Lock className="w-4 h-4" /> },
      ],
    },
    {
      header: 'APPLICATIONS',
      items: [
        { id: 'integrations', label: 'Intégrations', icon: <Plug className="w-4 h-4" /> },
      ],
    },
    {
      header: 'MODÉRATION',
      items: [
        { id: 'security', label: 'Configuration de Sécurité', icon: <Lock className="w-4 h-4" /> },
        { id: 'audit', label: 'Logs du serveur', icon: <FileText className="w-4 h-4" /> },
        { id: 'bans', label: 'Bannissements', icon: <UserX className="w-4 h-4" /> },
        { id: 'automod', label: 'AutoMod', icon: <Shield className="w-4 h-4" /> },
      ],
    },
    {
      items: [
        { id: 'community', label: 'Activer la communauté', icon: <Users className="w-4 h-4" /> },
        { id: 'template', label: 'Modèle de serveur', icon: <Copy className="w-4 h-4" /> },
      ],
    },
    {
      items: [
        { id: 'delete', label: 'Supprimer le serveur', icon: <Trash2 className="w-4 h-4" />, danger: true },
      ],
    },
  ];

  useEffect(() => { if (server) setServerName(server.name); }, [server]);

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
    fetchInvites();
  }, [open, fetchInvites]);

  if (!open || !server) return null;

  const handleSaveOverview = async () => {
    setSaving(true);
    try {
      const { error } = await supabase.from('servers').update({ name: serverName.trim() }).eq('id', serverId);
      if (error) throw error;
      toast.success('Modifications enregistrées !');
    } catch { toast.error('Échec de la mise à jour'); }
    finally { setSaving(false); }
  };

  const handleDeleteChannel = async (channelId: string) => {
    await deleteChannel(channelId);
    setChannelDeleteConfirm(null);
    setChannelDeleteInput('');
    toast.success('Salon supprimé');
  };

  const handleCreateInvite = async () => {
    const code = Array.from(crypto.getRandomValues(new Uint8Array(10)), (n) => 'abcdefghijkmnpqrstuvwxyz23456789'[n % 32]).join('');
    const expiresMs = parseInt(inviteExpiry);
    const expiresAt = expiresMs === 0 ? null : new Date(Date.now() + expiresMs).toISOString();
    const maxUses = parseInt(inviteMaxUses);
    try {
      const { error } = await supabase.from('server_invites').insert({
        server_id: serverId, code, creator_id: user!.id,
        expires_at: expiresAt, max_uses: maxUses || null, uses: 0,
      });
      if (error) throw error;
      const url = `${window.location.origin}/invite/${code}`;
      await navigator.clipboard.writeText(url);
      setCopiedInvite(code);
      setTimeout(() => setCopiedInvite(null), 2000);
      toast.success('Lien d\'invitation copié !');
      setShowCreateInvite(false);
      fetchInvites();
    } catch { toast.error('Échec de la création'); }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    try {
      await supabase.from('server_invites').delete().eq('id', inviteId);
      toast.success('Invitation révoquée');
      fetchInvites();
    } catch { toast.error('Erreur'); }
  };

  const handleDeleteServer = async () => {
    if (deleteConfirm !== server.name) return;
    await deleteServer(serverId);
    toast.success('Serveur supprimé');
    setSelectedServer(null);
    onClose();
  };

  const copyInviteLink = async (code: string) => {
    const url = `${window.location.origin}/invite/${code}`;
    await navigator.clipboard.writeText(url);
    setCopiedInvite(code);
    setTimeout(() => setCopiedInvite(null), 2000);
    toast.success('Copié !');
  };

  // Placeholder content for unimplemented tabs
  const PlaceholderTab: React.FC<{ title: string }> = ({ title }) => (
    <div className="flex flex-col items-center justify-center py-20 text-center">
      <div className="w-16 h-16 rounded-full bg-nexus-light/20 flex items-center justify-center mb-4">
        <Settings className="w-8 h-8 text-muted-foreground/30" />
      </div>
      <h3 className="text-lg font-semibold text-foreground mb-1">{title}</h3>
      <p className="text-sm text-muted-foreground">Bientôt disponible</p>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex">
      {/* Full-screen overlay */}
      <div className="absolute inset-0 bg-black/85" onClick={onClose} />

      <div className="relative z-10 flex w-full h-full">
        {/* Sidebar */}
        <div className="w-[218px] flex-shrink-0 bg-nexus-darker overflow-y-auto py-6 flex flex-col ml-auto">
          {sidebarSections.map((section, si) => (
            <div key={si} className="mb-1">
              {section.header && (
                <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground px-4 pt-3 pb-1">
                  {section.header}
                </p>
              )}
              {section.items.map(item => (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-2.5 w-full px-4 py-1.5 text-[14px] transition-colors text-left rounded-sm mx-1 ${
                    tab === item.id
                      ? item.danger
                        ? 'bg-destructive/20 text-destructive font-medium'
                        : 'bg-nexus-light/40 text-foreground font-medium'
                      : item.danger
                        ? 'text-destructive/70 hover:bg-destructive/10 hover:text-destructive'
                        : 'text-muted-foreground hover:bg-nexus-light/20 hover:text-foreground'
                  }`}
                >
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </button>
              ))}
              {si < sidebarSections.length - 1 && (
                <div className="h-px bg-border/30 mx-3 my-1" />
              )}
            </div>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 max-w-[740px] overflow-y-auto px-10 py-8 bg-background">
          {/* Close button */}
          <div className="fixed top-4 right-4 flex items-center gap-2 z-20">
            <button
              onClick={onClose}
              className="w-9 h-9 rounded-full border-2 border-muted-foreground/40 flex items-center justify-center text-muted-foreground hover:text-foreground hover:border-foreground/60 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
            <span className="text-[13px] text-muted-foreground font-medium">ESC</span>
          </div>

          {/* Overview / Profil du serveur */}
          {tab === 'overview' && (
            <div>
              <h2 className="text-xl font-bold text-foreground mb-1">Profil du serveur</h2>
              <p className="text-sm text-muted-foreground mb-8">
                Personnalise la façon dont ton serveur apparaît dans les liens d'invitation.
              </p>

              <div className="flex gap-8">
                {/* Left: form */}
                <div className="flex-1 space-y-6">
                  {/* Server Name */}
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
                      Nom
                    </label>
                    <input
                      value={serverName}
                      onChange={e => setServerName(e.target.value.slice(0, 100))}
                      disabled={!isOwner}
                      className="w-full bg-nexus-darkest border border-border rounded px-3 py-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 disabled:opacity-50"
                    />
                    <p className="text-[11px] text-muted-foreground mt-1 text-right">{serverName.length}/100</p>
                  </div>

                  {/* Server Icon */}
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
                      Icône
                    </label>
                    <p className="text-xs text-muted-foreground mb-3">
                      Nous recommandons une taille d'image d'au moins 512 × 512.
                    </p>
                    <button className="px-4 py-2 bg-primary text-primary-foreground rounded text-sm font-medium hover:bg-primary/90 transition-colors">
                      Changer l'icône du serveur
                    </button>
                  </div>

                  {/* Banner color picker */}
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
                      Bannière
                    </label>
                    <div className="grid grid-cols-5 gap-2">
                      {[
                        'hsl(220, 8%, 40%)', 'hsl(340, 60%, 55%)', 'hsl(0, 70%, 50%)',
                        'hsl(30, 90%, 50%)', 'hsl(50, 90%, 55%)',
                        'hsl(270, 60%, 55%)', 'hsl(225, 70%, 55%)', 'hsl(185, 70%, 50%)',
                        'hsl(140, 50%, 45%)', 'hsl(220, 8%, 25%)',
                      ].map((color, i) => (
                        <div
                          key={i}
                          className="h-12 rounded-lg cursor-pointer border-2 border-transparent hover:border-foreground/40 transition-colors"
                          style={{ background: color }}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Description */}
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
                      Description
                    </label>
                    <textarea
                      placeholder="Comment ton serveur a-t-il commencé ? Pourquoi les gens devraient-ils rejoindre ?"
                      rows={4}
                      className="w-full bg-nexus-darkest border border-border rounded px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/40 focus:outline-none focus:ring-2 focus:ring-primary/50 resize-none"
                    />
                  </div>

                  {isOwner && (
                    <button
                      onClick={handleSaveOverview}
                      disabled={saving || serverName.trim() === server.name}
                      className="px-4 py-2 bg-nexus-green text-white rounded text-sm font-medium hover:bg-nexus-green/90 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                    >
                      {saving ? 'Enregistrement…' : 'Enregistrer les modifications'}
                    </button>
                  )}
                </div>

                {/* Right: preview card */}
                <div className="w-[200px] flex-shrink-0">
                  <div className="bg-nexus-darker rounded-lg overflow-hidden border border-border/50">
                    <div className="h-16 bg-gradient-to-r from-primary/60 to-nexus-neon/40" />
                    <div className="px-3 pb-3 -mt-5">
                      <div
                        className="w-12 h-12 rounded-full border-4 border-nexus-darker flex items-center justify-center text-sm font-bold text-primary-foreground"
                        style={{ background: getAvatarColor(serverId) }}
                      >
                        {server.icon_url ? (
                          <img src={server.icon_url} alt="" className="w-full h-full rounded-full object-cover" />
                        ) : getInitials(server.name)}
                      </div>
                      <p className="font-bold text-sm text-foreground mt-1">{serverName || server.name}</p>
                      <p className="text-[10px] text-muted-foreground mt-0.5">
                        ● {members.length} membre{members.length !== 1 ? 's' : ''}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Members */}
          {tab === 'members' && (
            <div>
              <h2 className="text-xl font-bold text-foreground mb-1">Membres</h2>
              <p className="text-sm text-muted-foreground mb-6">{members.length} membre{members.length !== 1 ? 's' : ''}</p>
              <div className="space-y-1">
                {members.map(m => {
                  const isSelf = m.user_id === user?.id;
                  const roleChoices = !isSelf && canChangeRole(myRole, m.role)
                    ? assignableRoles(myRole) : [];
                  return (
                    <div key={m.id} className="flex items-center gap-3 p-3 rounded-lg hover:bg-nexus-light/10 transition-colors">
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
                        <p className="text-sm font-medium text-foreground">
                          {m.profiles?.username ?? 'Inconnu'}
                          <span className="text-muted-foreground text-xs ml-1">#{m.profiles?.discriminator ?? '0000'}</span>
                        </p>
                        <p className="text-[10px] text-muted-foreground">Rejoint {format(new Date(m.joined_at), 'dd MMM yyyy')}</p>
                      </div>
                      {roleChoices.length > 0 ? (
                        <select
                          value={m.role}
                          onChange={e => changeRole(m.id, e.target.value as MemberRole)}
                          className="bg-nexus-darkest border border-border/50 rounded-md px-2 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary/50"
                        >
                          {[m.role, ...roleChoices.filter(r => r !== m.role)].map(r => (
                            <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                          ))}
                        </select>
                      ) : (
                        <span className={`text-[10px] uppercase font-semibold px-2 py-0.5 rounded ${ROLE_BADGE_CLASSES[m.role]}`}>
                          {ROLE_LABELS[m.role]}
                        </span>
                      )}
                      {!isSelf && canKick(myRole, m.role) && (
                        <button onClick={() => kickMember(m.id)} className="text-muted-foreground hover:text-destructive transition-colors text-xs">
                          Expulser
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Roles */}
          {tab === 'roles' && (
            <div>
              <h2 className="text-xl font-bold text-foreground mb-1">Rôles</h2>
              <p className="text-sm text-muted-foreground mb-6">Hiérarchie des rôles du serveur et permissions associées.</p>
              <div className="space-y-2">
                {([
                  ['owner', 'Contrôle total du serveur. Ne peut être ni modifié ni expulsé.'],
                  ['admin', 'Gère les salons, les invitations, les rôles inférieurs et expulse les membres.'],
                  ['moderator', 'Supprime les messages et expulse les membres.'],
                  ['member', 'Peut lire et écrire dans les salons.'],
                ] as [MemberRole, string][]).map(([role, desc]) => (
                  <div key={role} className="flex items-center gap-3 p-3 rounded-lg bg-nexus-light/10">
                    <span className={`text-[10px] uppercase font-semibold px-2 py-0.5 rounded ${ROLE_BADGE_CLASSES[role]}`}>
                      {ROLE_LABELS[role]}
                    </span>
                    <p className="flex-1 text-xs text-muted-foreground">{desc}</p>
                    <span className="text-xs text-muted-foreground">
                      {members.filter(m => m.role === role).length} membre{members.filter(m => m.role === role).length !== 1 ? 's' : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Invites */}
          {tab === 'invites' && (
            <div>
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-xl font-bold text-foreground">Invitations</h2>
                <button onClick={() => setShowCreateInvite(true)} className="px-3 py-1.5 bg-primary text-primary-foreground rounded text-sm font-medium hover:bg-primary/90 transition-colors">
                  Créer une invitation
                </button>
              </div>

              {showCreateInvite && (
                <div className="mb-6 p-4 bg-nexus-darker border border-border rounded-lg space-y-3">
                  <p className="text-sm font-semibold text-foreground">Créer un lien d'invitation</p>
                  <div className="flex gap-4">
                    <div className="flex-1">
                      <label className="block text-xs text-muted-foreground mb-1">Expire après</label>
                      <select value={inviteExpiry} onChange={e => setInviteExpiry(e.target.value)} className="w-full bg-nexus-darkest border border-border rounded px-2 py-1.5 text-sm text-foreground focus:outline-none">
                        <option value="1800000">30 minutes</option>
                        <option value="3600000">1 heure</option>
                        <option value="21600000">6 heures</option>
                        <option value="43200000">12 heures</option>
                        <option value="86400000">1 jour</option>
                        <option value="604800000">7 jours</option>
                        <option value="0">Jamais</option>
                      </select>
                    </div>
                    <div className="flex-1">
                      <label className="block text-xs text-muted-foreground mb-1">Utilisations max</label>
                      <select value={inviteMaxUses} onChange={e => setInviteMaxUses(e.target.value)} className="w-full bg-nexus-darkest border border-border rounded px-2 py-1.5 text-sm text-foreground focus:outline-none">
                        <option value="0">Sans limite</option>
                        <option value="1">1</option>
                        <option value="5">5</option>
                        <option value="10">10</option>
                        <option value="25">25</option>
                        <option value="50">50</option>
                        <option value="100">100</option>
                      </select>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={handleCreateInvite} className="px-3 py-1.5 bg-primary text-primary-foreground rounded text-sm font-medium hover:bg-primary/90 transition-colors">
                      Générer & Copier
                    </button>
                    <button onClick={() => setShowCreateInvite(false)} className="px-3 py-1.5 text-muted-foreground text-sm hover:text-foreground transition-colors">
                      Annuler
                    </button>
                  </div>
                </div>
              )}

              {invites.length === 0 ? (
                <div className="text-center py-12">
                  <Link2 className="w-12 h-12 text-muted-foreground/20 mx-auto mb-3" />
                  <p className="text-muted-foreground">Aucune invitation active</p>
                </div>
              ) : (
                <div className="space-y-1">
                  {invites.map(inv => {
                    const expired = inv.expires_at && new Date(inv.expires_at) < new Date();
                    const maxed = inv.max_uses && inv.uses >= inv.max_uses;
                    return (
                      <div key={inv.id} className={`flex items-center gap-3 p-3 rounded-lg bg-nexus-darker ${expired || maxed ? 'opacity-50' : ''}`}>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-mono text-foreground">{inv.code}</p>
                          <p className="text-[10px] text-muted-foreground">
                            {inv.uses}{inv.max_uses ? `/${inv.max_uses}` : ''} utilisations
                            {inv.expires_at && ` · Expire ${format(new Date(inv.expires_at), 'dd MMM, HH:mm')}`}
                            {expired && ' · Expiré'}
                            {maxed && ' · Limite atteinte'}
                          </p>
                        </div>
                        <button onClick={() => copyInviteLink(inv.code)} className="text-muted-foreground hover:text-foreground transition-colors" title="Copier">
                          {copiedInvite === inv.code ? <Check className="w-4 h-4 text-nexus-green" /> : <Copy className="w-4 h-4" />}
                        </button>
                        <button onClick={() => handleRevokeInvite(inv.id)} className="text-muted-foreground hover:text-destructive transition-colors text-xs">
                          Révoquer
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
              <h2 className="text-xl font-bold text-destructive mb-2">Supprimer le serveur</h2>
              {!isOwner ? (
                <p className="text-sm text-muted-foreground">Seul le propriétaire peut supprimer ce serveur.</p>
              ) : (
                <div className="space-y-4">
                  <div className="p-4 bg-destructive/10 border border-destructive/30 rounded-lg flex gap-3">
                    <AlertTriangle className="w-5 h-5 text-destructive flex-shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-destructive">Cette action est irréversible</p>
                      <p className="text-xs text-muted-foreground mt-1">
                        Supprimer ce serveur supprimera définitivement tous les salons, messages et membres.
                      </p>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                      Tape « {server.name} » pour confirmer
                    </label>
                    <input
                      value={deleteConfirm}
                      onChange={e => setDeleteConfirm(e.target.value)}
                      placeholder={server.name}
                      className="w-full bg-nexus-darkest border border-destructive/30 rounded px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-destructive/50"
                    />
                  </div>
                  <button
                    onClick={handleDeleteServer}
                    disabled={deleteConfirm !== server.name}
                    className="px-4 py-2 bg-destructive text-destructive-foreground rounded text-sm font-medium hover:bg-destructive/90 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                  >
                    Supprimer le serveur
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Placeholder tabs */}
          {tab === 'emoji' && <PlaceholderTab title="Emoji" />}
          {tab === 'stickers' && <PlaceholderTab title="Autocollants" />}
          {tab === 'soundboard' && <PlaceholderTab title="Soundboard" />}
          {tab === 'access' && <PlaceholderTab title="Accès" />}
          {tab === 'integrations' && <PlaceholderTab title="Intégrations" />}
          {tab === 'security' && <PlaceholderTab title="Configuration de Sécurité" />}
          {tab === 'audit' && <PlaceholderTab title="Logs du serveur" />}
          {tab === 'bans' && <PlaceholderTab title="Bannissements" />}
          {tab === 'automod' && <PlaceholderTab title="AutoMod" />}
          {tab === 'community' && <PlaceholderTab title="Activer la communauté" />}
          {tab === 'template' && <PlaceholderTab title="Modèle de serveur" />}
        </div>

        {/* Empty right space */}
        <div className="flex-1" />
      </div>
    </div>
  );
};

export default ServerSettingsModal;
