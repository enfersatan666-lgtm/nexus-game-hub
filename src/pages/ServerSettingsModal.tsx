import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X, Settings, Users, Link2, Trash2, Camera, Copy, Check, AlertTriangle, Undo2, Loader2, AlertCircle,
  Plus, Search, UserMinus, Shield, Smile, Gavel, Flag, ScrollText, Clock,
} from 'lucide-react';
import { toast } from 'sonner';
import { format, formatDistanceToNowStrict } from 'date-fns';
import { supabase } from '@/lib/supabase';
import { useAuth, uploadPublicImage, removePublicImage } from '@/contexts/AuthContext';
import { useApp } from '@/contexts/AppContext';
import { useMembers, canChangeRole, canKick, assignableRoles, ROLE_BADGE_CLASSES } from '@/hooks/useMembers';
import { friendlyError, validateImageFile, IMAGE_ACCEPT } from '@/lib/errors';
import { OUTPUT_PRESETS, croppedFileName } from '@/lib/imageCrop';
import ImageCropDialog from '@/components/imageCrop/ImageCropDialog';
import { getInitials, getAvatarColor } from '@/data/mockData';
import { useRoles } from '@/hooks/useRoles';
import RolesTab from '@/components/roles/RolesTab';
import { EmojiSettings } from '@/components/settings/EmojiSettings';
import { MemberRoleChips, MemberRolesPopover } from '@/components/roles/MemberRolesControls';
import { useServerPermissions } from '@/hooks/usePermissions';
import { PERM } from '@/lib/permissionBits';
import { useOpenReportCount, useTimeouts } from '@/hooks/useModeration';
import AuditLogTab from '@/components/moderation/AuditLogTab';
import BansTab from '@/components/moderation/BansTab';
import ReportsTab from '@/components/moderation/ReportsTab';
import BanMemberDialog from '@/components/moderation/BanMemberDialog';
import { TimeoutDropdown } from '@/components/moderation/TimeoutMenus';
import { canModerateTarget, timeoutRemainingLabel } from '@/components/moderation/moderationUtils';
import type { MemberRole, ServerInvite, ServerRow as BaseServerRow } from '@/types/database';

/** servers row incl. the welcome columns added by migration 0004. */
type ServerRow = BaseServerRow & { welcome_title?: string | null; welcome_message?: string | null };

const WELCOME_TITLE_MAX = 100;
const WELCOME_MESSAGE_MAX = 1000;

type Tab = 'overview' | 'roles' | 'emojis' | 'members' | 'invites' | 'bans' | 'reports' | 'audit' | 'delete';

const ROLE_NAMES: Record<MemberRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  moderator: 'Moderator',
  member: 'Member',
};

const ROLE_DESCRIPTIONS: Record<MemberRole, string> = {
  owner: 'Full control of the server. Cannot be changed or removed.',
  admin: 'Manages the server, invites and lower roles, and can remove members.',
  moderator: 'Creates invites, deletes messages and removes regular members.',
  member: 'Can read and write in channels.',
};

const EXPIRY_OPTIONS: { label: string; ms: number }[] = [
  { label: '30 minutes', ms: 30 * 60 * 1000 },
  { label: '1 hour', ms: 60 * 60 * 1000 },
  { label: '6 hours', ms: 6 * 60 * 60 * 1000 },
  { label: '12 hours', ms: 12 * 60 * 60 * 1000 },
  { label: '1 day', ms: 24 * 60 * 60 * 1000 },
  { label: '7 days', ms: 7 * 24 * 60 * 60 * 1000 },
  { label: 'Never', ms: 0 },
];

const MAX_USES_OPTIONS = [0, 1, 5, 10, 25, 50, 100];

const inputCls =
  'w-full bg-nexus-darkest border border-border rounded-md px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground/60 ' +
  'focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/60 transition-colors disabled:opacity-60 disabled:cursor-not-allowed';
const labelCls = 'block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5';

function useObjectUrl(file: File | null): string | null {
  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  return url;
}

function generateInviteCode(): string {
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789'; // 32 chars: no ambiguous 0/o/1/l
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), n => alphabet[n % 32]).join('');
}

const inviteUrl = (code: string) => `${window.location.origin}/invite/${code}`;

type InviteState = 'active' | 'expired' | 'exhausted';
function inviteState(inv: ServerInvite): InviteState {
  if (inv.expires_at && new Date(inv.expires_at).getTime() <= Date.now()) return 'expired';
  if (inv.max_uses !== null && inv.uses >= inv.max_uses) return 'exhausted';
  return 'active';
}

interface ServerSettingsModalProps {
  open: boolean;
  onClose: () => void;
  serverId: string;
}

const ServerSettingsModal: React.FC<ServerSettingsModalProps> = ({ open, onClose, serverId }) => {
  const { user } = useAuth();
  const { setSelectedServer, notifyServersChanged } = useApp();
  const { members, loading: membersLoading, myRole, changeRole, kickMember } = useMembers(open ? serverId : null);
  const rolesApi = useRoles(open ? serverId : null);
  const perms = useServerPermissions(open ? serverId : null);
  const { untilByUser, now: timeoutNow } = useTimeouts(open ? serverId : null);

  const [tab, setTab] = useState<Tab>('overview');
  const [server, setServer] = useState<ServerRow | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  // Overview draft
  const [name, setName] = useState('');
  const [welcomeTitle, setWelcomeTitle] = useState('');
  const [welcomeMessage, setWelcomeMessage] = useState('');
  const [iconFile, setIconFile] = useState<File | null>(null);
  const [iconRemoved, setIconRemoved] = useState(false);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const iconInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const iconPreview = useObjectUrl(iconFile);

  // Members
  const [memberQuery, setMemberQuery] = useState('');
  const [kickTarget, setKickTarget] = useState<string | null>(null);
  const [banTarget, setBanTarget] = useState<{ userId: string; name: string } | null>(null);

  // Invites
  const [invites, setInvites] = useState<ServerInvite[]>([]);
  const [invitesLoading, setInvitesLoading] = useState(false);
  const [invitesError, setInvitesError] = useState<string | null>(null);
  const [expiryMs, setExpiryMs] = useState<number>(EXPIRY_OPTIONS[4].ms);
  const [maxUses, setMaxUses] = useState<number>(0);
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Delete
  const [deleteInput, setDeleteInput] = useState('');
  const [deleting, setDeleting] = useState(false);

  const isOwner = !!server && server.owner_id === user?.id;
  const canEditServer = myRole === 'owner' || myRole === 'admin';
  const canManageInvites = myRole === 'owner' || myRole === 'admin' || myRole === 'moderator';
  const canKickPerm = perms.can(PERM.KICK_MEMBERS);
  const canSeeAudit = perms.can(PERM.MANAGE_SERVER) || myRole === 'owner' || myRole === 'admin';
  const canSeeBans = canKickPerm;
  const canSeeReports = canKickPerm || perms.can(PERM.MANAGE_MESSAGES);
  const openReports = useOpenReportCount(open ? serverId : null, canSeeReports);

  const topPositionOf = (userId: string) => rolesApi.rolesOfMember(userId).reduce((m, r) => Math.max(m, r.position), 0);
  const canModerateUser = (userId: string): boolean => {
    const m = members.find(x => x.user_id === userId);
    if (!m) return false;
    return canModerateTarget({
      canKickPerm, isSelf: userId === user?.id, myRole, targetRole: m.role,
      myTopPosition: rolesApi.myTopPosition, targetTopPosition: topPositionOf(userId),
    });
  };

  const resetOverviewDraft = useCallback((s: ServerRow | null) => {
    setName(s?.name ?? '');
    setWelcomeTitle(s?.welcome_title ?? '');
    setWelcomeMessage(s?.welcome_message ?? '');
    setIconFile(null);
    setIconRemoved(false);
    setCropFile(null);
    setFormError(null);
    setConfirmDiscard(false);
  }, []);

  // Load the server row each time the modal opens (the list in useServers can be stale).
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setTab('overview');
    setServerError(null);
    setDeleteInput('');
    setKickTarget(null);
    setBanTarget(null);
    setRevokeTarget(null);
    setMemberQuery('');
    (async () => {
      const { data, error } = await supabase.from('servers').select('*').eq('id', serverId).maybeSingle();
      if (cancelled) return;
      if (error || !data) {
        setServerError(error ? friendlyError(error) : 'This server could not be found or you no longer have access to it.');
        return;
      }
      setServer(data as ServerRow);
      resetOverviewDraft(data as ServerRow);
    })();
    requestAnimationFrame(() => dialogRef.current?.focus());
    return () => { cancelled = true; };
  }, [open, serverId, resetOverviewDraft]);

  const fetchInvites = useCallback(async () => {
    setInvitesLoading(true);
    setInvitesError(null);
    const { data, error } = await supabase
      .from('server_invites')
      .select('*')
      .eq('server_id', serverId)
      .order('created_at', { ascending: false });
    if (error) setInvitesError(friendlyError(error));
    else setInvites((data ?? []) as ServerInvite[]);
    setInvitesLoading(false);
  }, [serverId]);

  useEffect(() => {
    if (open && tab === 'invites' && canManageInvites) fetchInvites();
  }, [open, tab, canManageInvites, fetchInvites]);

  const dirty = !!server && (
    name.trim() !== server.name || !!iconFile || iconRemoved
    || welcomeTitle.trim() !== (server.welcome_title ?? '')
    || welcomeMessage.trim() !== (server.welcome_message ?? '')
  );

  const requestClose = useCallback(() => {
    if (saving || deleting) return;
    if (dirty) { setConfirmDiscard(true); return; }
    onClose();
  }, [dirty, saving, deleting, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || cropFile || e.defaultPrevented) return;
      // A nested Radix dialog (ban, report...) handles Escape itself.
      if (document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"][data-state="open"]')) return;
      requestClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, requestClose, cropFile]);

  if (!open) return null;

  // ---------------------------------------------------------- handlers

  const handleIconPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const problem = validateImageFile(file);
    if (problem) { setFormError(problem); return; }
    setFormError(null);
    setCropFile(file); // crop first; the icon draft is set when the cropper is applied
  };

  const handleIconCropped = (blob: Blob, previewUrl: string) => {
    URL.revokeObjectURL(previewUrl); // the draft builds its own preview URL from the File
    const name = croppedFileName(cropFile?.name ?? 'icon', blob.type, 'icon');
    setIconFile(new File([blob], name, { type: blob.type }));
    setIconRemoved(false);
    setCropFile(null);
  };

  const handleSaveOverview = async () => {
    if (!server || !user || !dirty || saving) return;
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > 100) {
      setFormError('Server name must be between 1 and 100 characters.');
      return;
    }
    setSaving(true);
    setFormError(null);
    setConfirmDiscard(false);
    try {
      const patch: { name?: string; icon_url?: string | null; welcome_title?: string | null; welcome_message?: string | null } = {};
      if (trimmed !== server.name) patch.name = trimmed;
      const wt = welcomeTitle.trim();
      const wm = welcomeMessage.trim();
      if (wt !== (server.welcome_title ?? '')) patch.welcome_title = wt || null;
      if (wm !== (server.welcome_message ?? '')) patch.welcome_message = wm || null;
      if (iconFile) {
        try { patch.icon_url = await uploadPublicImage(user.id, `server-${serverId}`, iconFile); }
        catch (e) { throw new Error('Icon upload failed. ' + friendlyError(e)); }
      } else if (iconRemoved) {
        patch.icon_url = null;
      }
      const { data, error } = await supabase.from('servers').update(patch).eq('id', serverId).select('*').maybeSingle();
      if (error) throw error;
      if (!data) throw new Error('You do not have permission to edit this server.');
      if (iconRemoved && !iconFile) void removePublicImage(user.id, `server-${serverId}`);
      setServer(data as ServerRow);
      resetOverviewDraft(data as ServerRow);
      notifyServersChanged();
      toast.success('Server updated');
    } catch (err) {
      const msg = friendlyError(err);
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleCancelOverview = () => resetOverviewDraft(server);

  const handleCreateInvite = async () => {
    if (!user || creatingInvite) return;
    setCreatingInvite(true);
    try {
      const code = generateInviteCode();
      const { data, error } = await supabase
        .from('server_invites')
        .insert({
          server_id: serverId,
          code,
          creator_id: user.id,
          expires_at: expiryMs === 0 ? null : new Date(Date.now() + expiryMs).toISOString(),
          max_uses: maxUses === 0 ? null : maxUses,
          uses: 0,
        })
        .select('*')
        .single();
      if (error) throw error;
      setInvites(prev => [data as ServerInvite, ...prev]);
      await copyLink(code, true);
    } catch (err) {
      toast.error('Could not create the invite. ' + friendlyError(err));
    } finally {
      setCreatingInvite(false);
    }
  };

  async function copyLink(code: string, created = false) {
    try {
      await navigator.clipboard.writeText(inviteUrl(code));
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(c => (c === code ? null : c)), 2000);
      toast.success(created ? 'Invite created and link copied' : 'Invite link copied');
    } catch {
      toast.error(created ? 'Invite created, but the link could not be copied automatically.' : 'Could not copy the link.');
    }
  }

  const handleRevokeInvite = async (id: string) => {
    const { data, error } = await supabase.from('server_invites').delete().eq('id', id).select('id');
    setRevokeTarget(null);
    if (error || !data?.length) {
      toast.error('Could not revoke the invite. ' + (error ? friendlyError(error) : 'Permission denied.'));
      return;
    }
    setInvites(prev => prev.filter(i => i.id !== id));
    toast.success('Invite revoked');
  };

  const handleKick = async (memberId: string) => {
    setKickTarget(null);
    await kickMember(memberId);
  };

  const handleDeleteServer = async () => {
    if (!server || !isOwner || deleteInput !== server.name || deleting) return;
    setDeleting(true);
    try {
      const { data, error } = await supabase.from('servers').delete().eq('id', serverId).select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('Only the server owner can delete this server.');
      toast.success(`"${server.name}" was deleted`);
      notifyServersChanged();
      setSelectedServer(null);
      onClose();
    } catch (err) {
      toast.error('Could not delete the server. ' + friendlyError(err));
      setDeleting(false);
    }
  };

  // ---------------------------------------------------------- render

  const iconUrl = iconRemoved ? null : iconPreview ?? server?.icon_url ?? null;
  const shownName = name.trim() || server?.name || 'Server';

  const tabs: { id: Tab; label: string; icon: React.ReactNode; danger?: boolean; badge?: number }[] = [
    { id: 'overview', label: 'Overview', icon: <Settings className="w-4 h-4" /> },
    { id: 'roles', label: 'Roles', icon: <Shield className="w-4 h-4" /> },
    { id: 'emojis', label: 'Emojis', icon: <Smile className="w-4 h-4" /> },
    { id: 'members', label: 'Members', icon: <Users className="w-4 h-4" /> },
    { id: 'invites', label: 'Invites', icon: <Link2 className="w-4 h-4" /> },
    ...(canSeeBans ? [{ id: 'bans' as Tab, label: 'Bans', icon: <Gavel className="w-4 h-4" /> }] : []),
    ...(canSeeReports ? [{ id: 'reports' as Tab, label: 'Reports', icon: <Flag className="w-4 h-4" />, badge: openReports }] : []),
    ...(canSeeAudit ? [{ id: 'audit' as Tab, label: 'Audit log', icon: <ScrollText className="w-4 h-4" /> }] : []),
    ...(isOwner ? [{ id: 'delete' as Tab, label: 'Delete server', icon: <Trash2 className="w-4 h-4" />, danger: true }] : []),
  ];

  const filteredMembers = members.filter(m => {
    const q = memberQuery.trim().toLowerCase();
    if (!q) return true;
    return (m.profiles?.username ?? '').toLowerCase().includes(q);
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center sm:p-4">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={requestClose} aria-hidden />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="server-settings-title"
        tabIndex={-1}
        className="relative z-10 w-full max-w-4xl h-full sm:h-[85vh] bg-nexus-darker sm:border border-border sm:rounded-xl flex flex-col md:flex-row overflow-hidden shadow-[0_0_0_1px_hsl(var(--primary)/0.15),0_0_40px_hsl(var(--primary)/0.12)] focus:outline-none"
      >
        {/* Sidebar */}
        <nav aria-label="Server settings" className="md:w-60 flex-shrink-0 bg-nexus-darkest border-b md:border-b-0 md:border-r border-border p-2 md:py-6 flex md:flex-col gap-1 overflow-x-auto">
          <div className="hidden md:block px-3 mb-2">
            <h2 id="server-settings-title" className="text-[10px] font-semibold uppercase tracking-widest text-primary">Server settings</h2>
            <p className="text-sm font-semibold text-foreground truncate mt-0.5">{server?.name ?? '...'}</p>
            {myRole && <p className="text-[11px] text-muted-foreground">Your role: {ROLE_NAMES[myRole]}</p>}
          </div>
          <div role="tablist" aria-orientation="vertical" className="flex md:flex-col gap-1">
            {tabs.map(t => (
              <button
                key={t.id}
                role="tab"
                id={`stab-${t.id}`}
                aria-selected={tab === t.id}
                aria-controls={`spanel-${t.id}`}
                onClick={() => setTab(t.id)}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-md text-sm text-left whitespace-nowrap transition-colors border-l-2 ${
                  tab === t.id
                    ? t.danger
                      ? 'bg-nexus-red/10 text-nexus-red border-nexus-red font-medium'
                      : 'bg-primary/10 text-primary border-primary font-medium'
                    : t.danger
                      ? 'border-transparent text-nexus-red/80 hover:bg-nexus-red/10'
                      : 'border-transparent text-muted-foreground hover:bg-nexus-light/20 hover:text-foreground'
                }`}
              >
                {t.icon}
                {t.label}
                {!!t.badge && t.badge > 0 && (
                  <span
                    aria-label={`${t.badge} open`}
                    className="ml-auto min-w-[1.25rem] px-1.5 py-0.5 rounded-full bg-nexus-red text-white text-[10px] font-semibold text-center tabular-nums"
                  >
                    {t.badge > 99 ? '99+' : t.badge}
                  </span>
                )}
              </button>
            ))}
          </div>
        </nav>

        {/* Content */}
        <div className="flex-1 min-w-0 flex flex-col relative">
          <button
            onClick={requestClose}
            aria-label="Close settings"
            className="absolute top-3 right-3 z-10 w-8 h-8 rounded-full border border-border flex items-center justify-center text-muted-foreground hover:text-foreground hover:border-primary/60 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex-1 overflow-y-auto p-5 sm:p-8">
            {serverError && (
              <div className="flex items-start gap-2 text-sm text-nexus-red" role="alert">
                <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" /> {serverError}
              </div>
            )}
            {!server && !serverError && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading server...
              </div>
            )}

            {/* ------------------------------------------------ OVERVIEW */}
            {server && tab === 'overview' && (
              <section role="tabpanel" id="spanel-overview" aria-labelledby="stab-overview" className="space-y-7 max-w-xl">
                <header>
                  <h3 className="text-xl font-bold text-foreground">Overview</h3>
                  <p className="text-sm text-muted-foreground">
                    {canEditServer ? 'Name, icon and welcome message of your server.' : 'Only admins and the owner can edit these settings.'}
                  </p>
                </header>

                <div>
                  <p className={labelCls}>Server icon</p>
                  <div className="flex items-center gap-4">
                    <button
                      type="button"
                      disabled={!canEditServer}
                      onClick={() => iconInputRef.current?.click()}
                      aria-label="Change server icon"
                      className="group relative w-24 h-24 rounded-2xl overflow-hidden border border-border bg-nexus-darkest flex-shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-default"
                    >
                      {iconUrl ? (
                        <img src={iconUrl} alt="" className="w-full h-full object-cover" />
                      ) : (
                        <span className="w-full h-full flex items-center justify-center text-2xl font-bold text-primary-foreground" style={{ background: getAvatarColor(serverId) }}>
                          {getInitials(shownName)}
                        </span>
                      )}
                      {canEditServer && (
                        <span className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity flex items-center justify-center">
                          <Camera className="w-6 h-6 text-white" />
                        </span>
                      )}
                    </button>
                    <div className="space-y-2 min-w-0">
                      <p className="text-xs text-muted-foreground">PNG, JPEG, WebP or GIF, up to 5 MB. You will crop it to a square before saving.</p>
                      {canEditServer && (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => iconInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-primary/50 text-primary hover:bg-primary/10 transition-colors"
                          >
                            <Camera className="w-3.5 h-3.5" /> {iconUrl ? 'Change icon' : 'Upload icon'}
                          </button>
                          {(iconFile || (server.icon_url && !iconRemoved)) && (
                            <button
                              type="button"
                              onClick={() => { setIconFile(null); setIconRemoved(true); }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-border text-muted-foreground hover:text-nexus-red hover:border-nexus-red/50 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Remove icon
                            </button>
                          )}
                          {(iconFile || iconRemoved) && (
                            <button
                              type="button"
                              onClick={() => { setIconFile(null); setIconRemoved(false); }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
                            >
                              <Undo2 className="w-3.5 h-3.5" /> Undo
                            </button>
                          )}
                        </div>
                      )}
                      {iconFile && <p className="text-[11px] text-nexus-neon truncate">New icon: {iconFile.name}</p>}
                    </div>
                  </div>
                  <input ref={iconInputRef} type="file" accept={IMAGE_ACCEPT} className="hidden" onChange={handleIconPick} />
                  {cropFile && (
                    <ImageCropDialog
                      file={cropFile}
                      aspect={1}
                      outputWidth={OUTPUT_PRESETS.serverIcon.w}
                      outputHeight={OUTPUT_PRESETS.serverIcon.h}
                      shape="rect"
                      title="Crop server icon"
                      onConfirm={handleIconCropped}
                      onCancel={() => setCropFile(null)}
                    />
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="ss-name" className={labelCls}>Server name</label>
                    <span className="text-[11px] tabular-nums text-muted-foreground">{name.length}/100</span>
                  </div>
                  <input
                    id="ss-name"
                    value={name}
                    disabled={!canEditServer}
                    onChange={e => setName(e.target.value.slice(0, 100))}
                    className={inputCls}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="ss-welcome-title" className={labelCls}>Welcome title</label>
                    <span className="text-[11px] tabular-nums text-muted-foreground">{welcomeTitle.length}/{WELCOME_TITLE_MAX}</span>
                  </div>
                  <input
                    id="ss-welcome-title"
                    value={welcomeTitle}
                    disabled={!canEditServer}
                    placeholder="Welcome to the server!"
                    onChange={e => setWelcomeTitle(e.target.value.slice(0, WELCOME_TITLE_MAX))}
                    className={inputCls}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="ss-welcome-message" className={labelCls}>Welcome message</label>
                    <span className="text-[11px] tabular-nums text-muted-foreground">{welcomeMessage.length}/{WELCOME_MESSAGE_MAX}</span>
                  </div>
                  <textarea
                    id="ss-welcome-message"
                    value={welcomeMessage}
                    disabled={!canEditServer}
                    rows={5}
                    placeholder="Tell new members what this server is about and where to start."
                    onChange={e => setWelcomeMessage(e.target.value.slice(0, WELCOME_MESSAGE_MAX))}
                    className={`${inputCls} resize-y`}
                  />
                  <p className="mt-1 text-[11px] text-muted-foreground">Shown to people who join this server.</p>
                </div>

                <dl className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <dt className={labelCls}>Created</dt>
                    <dd className="text-foreground">{format(new Date(server.created_at), 'MMM d, yyyy')}</dd>
                  </div>
                  <div>
                    <dt className={labelCls}>Members</dt>
                    <dd className="text-foreground">{members.length}</dd>
                  </div>
                </dl>
              </section>
            )}

            {/* ------------------------------------------------ ROLES */}
            {server && tab === 'roles' && <RolesTab serverId={serverId} />}
            {server && tab === 'emojis' && <EmojiSettings serverId={serverId} />}

            {/* ------------------------------------------------ MEMBERS */}
            {server && tab === 'members' && (
              <section role="tabpanel" id="spanel-members" aria-labelledby="stab-members" className="space-y-6">
                <header>
                  <h3 className="text-xl font-bold text-foreground">Members</h3>
                  <p className="text-sm text-muted-foreground">{members.length} member{members.length !== 1 ? 's' : ''} in this server.</p>
                </header>

                <ul className="grid sm:grid-cols-2 gap-2">
                  {(['owner', 'admin', 'moderator', 'member'] as MemberRole[]).map(role => {
                    const count = members.filter(m => m.role === role).length;
                    return (
                      <li key={role} className="flex items-start gap-3 p-3 rounded-lg border border-border bg-nexus-darkest/60">
                        <span className={`mt-0.5 text-[10px] uppercase font-semibold px-2 py-0.5 rounded ${ROLE_BADGE_CLASSES[role]}`}>{ROLE_NAMES[role]}</span>
                        <span className="flex-1 text-xs text-muted-foreground">{ROLE_DESCRIPTIONS[role]}</span>
                        <span className="text-xs text-foreground tabular-nums">{count}</span>
                      </li>
                    );
                  })}
                </ul>

                <div className="relative">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    value={memberQuery}
                    onChange={e => setMemberQuery(e.target.value)}
                    placeholder="Search members"
                    aria-label="Search members"
                    className={`${inputCls} pl-9`}
                  />
                </div>

                {membersLoading && members.length === 0 ? (
                  <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                    <Loader2 className="w-4 h-4 animate-spin" /> Loading members...
                  </div>
                ) : filteredMembers.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-6 text-center">No member matches "{memberQuery}".</p>
                ) : (
                  <ul className="space-y-1">
                    {filteredMembers.map(m => {
                      const isSelf = m.user_id === user?.id;
                      const roleChoices = !isSelf && canChangeRole(myRole, m.role) ? assignableRoles(myRole) : [];
                      const kickable = !isSelf && canKick(myRole, m.role);
                      const moderable = canModerateUser(m.user_id);
                      const timedUntil = untilByUser.get(m.user_id);
                      const mname = m.profiles?.username ?? 'Unknown user';
                      return (
                        <li key={m.id} className="flex flex-wrap items-center gap-3 p-3 rounded-lg hover:bg-nexus-light/10 transition-colors">
                          {m.profiles?.avatar_url ? (
                            <img src={m.profiles.avatar_url} alt="" className="w-9 h-9 rounded-full object-cover flex-shrink-0" />
                          ) : (
                            <span className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold text-primary-foreground flex-shrink-0" style={{ background: getAvatarColor(m.user_id) }}>
                              {getInitials(mname)}
                            </span>
                          )}
                          <div className="flex-1 min-w-[8rem]">
                            <p className="text-sm font-medium text-foreground truncate" style={{ color: rolesApi.rolesOfMember(m.user_id).find(r => r.color)?.color ?? undefined }}>
                              {mname}
                              <span className="text-muted-foreground text-xs ml-1">#{m.profiles?.discriminator ?? '0000'}</span>
                              {isSelf && <span className="ml-2 text-[10px] text-primary">(you)</span>}
                            </p>
                            <p className="text-[11px] text-muted-foreground">Joined {format(new Date(m.joined_at), 'MMM d, yyyy')}</p>
                            {timedUntil && (
                              <p className="inline-flex items-center gap-1 text-[11px] text-nexus-yellow">
                                <Clock className="w-3 h-3" /> Timed out ({timeoutRemainingLabel(timedUntil, timeoutNow)} left)
                              </p>
                            )}
                            <MemberRoleChips api={rolesApi} userId={m.user_id} />
                          </div>
                          <MemberRolesPopover api={rolesApi} userId={m.user_id} username={mname} />

                          {roleChoices.length > 0 ? (
                            <select
                              aria-label={`Role of ${mname}`}
                              value={m.role}
                              onChange={e => changeRole(m.id, e.target.value as MemberRole)}
                              className="bg-nexus-darkest border border-border rounded-md px-2 py-1 text-xs text-foreground focus:outline-none focus:border-primary"
                            >
                              {[m.role, ...roleChoices.filter(r => r !== m.role)].map(r => (
                                <option key={r} value={r}>{ROLE_NAMES[r]}</option>
                              ))}
                            </select>
                          ) : (
                            <span className={`text-[10px] uppercase font-semibold px-2 py-0.5 rounded ${ROLE_BADGE_CLASSES[m.role]}`}>{ROLE_NAMES[m.role]}</span>
                          )}

                          {moderable && (
                            <>
                              <TimeoutDropdown serverId={serverId} userId={m.user_id} username={mname} timedOut={!!timedUntil} />
                              <button
                                onClick={() => setBanTarget({ userId: m.user_id, name: mname })}
                                aria-label={`Ban ${mname}`}
                                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-nexus-red transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
                              >
                                <Gavel className="w-3.5 h-3.5" /> Ban
                              </button>
                            </>
                          )}

                          {kickable && (kickTarget === m.id ? (
                            <span className="flex items-center gap-2 text-xs">
                              <button onClick={() => handleKick(m.id)} className="px-2 py-1 rounded bg-nexus-red/90 text-white font-medium hover:bg-nexus-red">Remove</button>
                              <button onClick={() => setKickTarget(null)} className="text-muted-foreground hover:text-foreground">Cancel</button>
                            </span>
                          ) : (
                            <button
                              onClick={() => setKickTarget(m.id)}
                              aria-label={`Remove ${mname} from the server`}
                              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-nexus-red transition-colors"
                            >
                              <UserMinus className="w-3.5 h-3.5" /> Remove
                            </button>
                          ))}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            )}

            {/* ------------------------------------------------ INVITES */}
            {server && tab === 'invites' && (
              <section role="tabpanel" id="spanel-invites" aria-labelledby="stab-invites" className="space-y-6">
                <header>
                  <h3 className="text-xl font-bold text-foreground">Invites</h3>
                  <p className="text-sm text-muted-foreground">Share a link so people can join this server.</p>
                </header>

                {!canManageInvites ? (
                  <p className="text-sm text-muted-foreground">Only moderators, admins and the owner can manage invites.</p>
                ) : (
                  <>
                    <div className="p-4 rounded-lg border border-border bg-nexus-darkest/60">
                      <div className="grid sm:grid-cols-[1fr_1fr_auto] gap-3 items-end">
                        <div>
                          <label htmlFor="inv-exp" className={labelCls}>Expires after</label>
                          <select id="inv-exp" value={expiryMs} onChange={e => setExpiryMs(Number(e.target.value))} className={inputCls}>
                            {EXPIRY_OPTIONS.map(o => <option key={o.ms} value={o.ms}>{o.label}</option>)}
                          </select>
                        </div>
                        <div>
                          <label htmlFor="inv-max" className={labelCls}>Max uses</label>
                          <select id="inv-max" value={maxUses} onChange={e => setMaxUses(Number(e.target.value))} className={inputCls}>
                            {MAX_USES_OPTIONS.map(n => <option key={n} value={n}>{n === 0 ? 'No limit' : `${n} use${n > 1 ? 's' : ''}`}</option>)}
                          </select>
                        </div>
                        <button
                          onClick={handleCreateInvite}
                          disabled={creatingInvite}
                          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md text-sm font-semibold bg-primary text-primary-foreground hover:bg-primary/90 shadow-[0_0_14px_hsl(var(--primary)/0.3)] disabled:opacity-50 transition-all"
                        >
                          {creatingInvite ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                          Create invite
                        </button>
                      </div>
                      <p className="mt-2 text-[11px] text-muted-foreground">The link is copied to your clipboard when it is created.</p>
                    </div>

                    {invitesError && (
                      <div className="flex items-center gap-2 text-sm text-nexus-red" role="alert">
                        <AlertCircle className="w-4 h-4" /> {invitesError}
                        <button onClick={fetchInvites} className="underline ml-1">Retry</button>
                      </div>
                    )}

                    {invitesLoading && invites.length === 0 ? (
                      <div className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                        <Loader2 className="w-4 h-4 animate-spin" /> Loading invites...
                      </div>
                    ) : invites.length === 0 && !invitesError ? (
                      <div className="text-center py-10 border border-dashed border-border rounded-lg">
                        <Link2 className="w-8 h-8 mx-auto text-muted-foreground/50 mb-2" />
                        <p className="text-sm font-medium text-foreground">No active invites</p>
                        <p className="text-xs text-muted-foreground">Create your first invite link above.</p>
                      </div>
                    ) : (
                      <ul className="space-y-2">
                        {invites.map(inv => {
                          const state = inviteState(inv);
                          return (
                            <li key={inv.id} className={`flex flex-wrap items-center gap-3 p-3 rounded-lg border border-border ${state === 'active' ? 'bg-nexus-darkest/60' : 'opacity-60'}`}>
                              <div className="flex-1 min-w-[10rem]">
                                <p className="text-sm font-mono text-foreground truncate">{inviteUrl(inv.code)}</p>
                                <p className="text-[11px] text-muted-foreground">
                                  {inv.uses}{inv.max_uses !== null ? ` / ${inv.max_uses}` : ''} use{inv.uses !== 1 ? 's' : ''}
                                  {' - '}
                                  {state === 'expired'
                                    ? 'Expired'
                                    : state === 'exhausted'
                                      ? 'Max uses reached'
                                      : inv.expires_at
                                        ? `Expires in ${formatDistanceToNowStrict(new Date(inv.expires_at))}`
                                        : 'Never expires'}
                                </p>
                              </div>
                              {state === 'active' && (
                                <button
                                  onClick={() => copyLink(inv.code)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-primary/50 text-primary hover:bg-primary/10 transition-colors"
                                >
                                  {copiedCode === inv.code ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                                  {copiedCode === inv.code ? 'Copied' : 'Copy link'}
                                </button>
                              )}
                              {revokeTarget === inv.id ? (
                                <span className="flex items-center gap-2 text-xs">
                                  <button onClick={() => handleRevokeInvite(inv.id)} className="px-2 py-1 rounded bg-nexus-red/90 text-white font-medium hover:bg-nexus-red">Revoke</button>
                                  <button onClick={() => setRevokeTarget(null)} className="text-muted-foreground hover:text-foreground">Cancel</button>
                                </span>
                              ) : (
                                <button
                                  onClick={() => setRevokeTarget(inv.id)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-border text-muted-foreground hover:text-nexus-red hover:border-nexus-red/50 transition-colors"
                                >
                                  <Trash2 className="w-3.5 h-3.5" /> {state === 'active' ? 'Revoke' : 'Delete'}
                                </button>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </>
                )}
              </section>
            )}

            {/* ------------------------------------------------ BANS / REPORTS / AUDIT */}
            {server && tab === 'bans' && canSeeBans && <BansTab serverId={serverId} />}
            {server && tab === 'reports' && canSeeReports && (
              <ReportsTab
                serverId={serverId}
                myUserId={user?.id}
                canDeleteMessages={perms.can(PERM.MANAGE_MESSAGES)}
                canModerateUser={canModerateUser}
              />
            )}
            {server && tab === 'audit' && canSeeAudit && <AuditLogTab serverId={serverId} rolesApi={rolesApi} />}

            {banTarget && (
              <BanMemberDialog
                open
                onOpenChange={o => { if (!o) setBanTarget(null); }}
                serverId={serverId}
                userId={banTarget.userId}
                username={banTarget.name}
              />
            )}

            {/* ------------------------------------------------ DELETE */}
            {server && tab === 'delete' && isOwner && (
              <section role="tabpanel" id="spanel-delete" aria-labelledby="stab-delete" className="space-y-5 max-w-xl">
                <header>
                  <h3 className="text-xl font-bold text-nexus-red">Delete server</h3>
                  <p className="text-sm text-muted-foreground">This action is permanent and cannot be undone.</p>
                </header>
                <div className="flex gap-3 p-4 rounded-lg border border-nexus-red/40 bg-nexus-red/5">
                  <AlertTriangle className="w-5 h-5 text-nexus-red flex-shrink-0 mt-0.5" />
                  <p className="text-sm text-foreground/90">
                    Deleting <strong>{server.name}</strong> permanently removes all of its channels, messages, invites and memberships for all {members.length} member{members.length !== 1 ? 's' : ''}.
                  </p>
                </div>
                <div>
                  <label htmlFor="ss-delete" className={labelCls}>Type the server name to confirm</label>
                  <input
                    id="ss-delete"
                    value={deleteInput}
                    onChange={e => setDeleteInput(e.target.value)}
                    placeholder={server.name}
                    autoComplete="off"
                    className={inputCls}
                  />
                </div>
                <button
                  onClick={handleDeleteServer}
                  disabled={deleteInput !== server.name || deleting}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-semibold bg-nexus-red text-white hover:bg-nexus-red/90 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                  Delete this server
                </button>
              </section>
            )}
          </div>

          {/* Save bar (overview only: every other tab applies its changes immediately) */}
          {server && tab === 'overview' && canEditServer && (
            <div className={`flex-shrink-0 border-t px-5 sm:px-8 py-3 flex flex-wrap items-center gap-3 transition-colors ${dirty ? 'border-primary/40 bg-nexus-darkest' : 'border-border bg-nexus-darker'}`}>
              <div className="flex-1 min-w-[10rem] text-sm" role="status" aria-live="polite">
                {formError ? (
                  <span className="flex items-start gap-1.5 text-nexus-red"><AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" /><span>{formError}</span></span>
                ) : confirmDiscard ? (
                  <span className="text-nexus-yellow">You have unsaved changes. Discard them?</span>
                ) : dirty ? (
                  <span className="text-foreground">You have unsaved changes</span>
                ) : (
                  <span className="text-muted-foreground">All changes saved</span>
                )}
              </div>
              {confirmDiscard ? (
                <>
                  <button onClick={() => setConfirmDiscard(false)} className="px-3 py-2 rounded-md text-sm text-foreground border border-border hover:border-primary/50 transition-colors">Keep editing</button>
                  <button onClick={() => { handleCancelOverview(); onClose(); }} className="px-3 py-2 rounded-md text-sm font-medium bg-nexus-red/90 text-white hover:bg-nexus-red transition-colors">Discard and close</button>
                </>
              ) : (
                <>
                  <button onClick={handleCancelOverview} disabled={!dirty || saving} className="px-3 py-2 rounded-md text-sm text-muted-foreground hover:text-foreground disabled:opacity-40 disabled:cursor-not-allowed transition-colors">Cancel</button>
                  <button
                    onClick={handleSaveOverview}
                    disabled={!dirty || saving}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-semibold bg-primary text-primary-foreground hover:bg-primary/90 shadow-[0_0_16px_hsl(var(--primary)/0.35)] disabled:opacity-40 disabled:shadow-none disabled:cursor-not-allowed transition-all"
                  >
                    {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                    {saving ? 'Saving...' : 'Save changes'}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ServerSettingsModal;
