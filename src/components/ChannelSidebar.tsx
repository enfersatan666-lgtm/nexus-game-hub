import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  Hash, Volume2, Megaphone, ChevronDown, Plus, Settings, Search, Mic, MicOff, Headphones,
  VolumeX, PhoneOff, MessageSquare, Users, UserPlus, X, Lock, FolderPlus,
} from 'lucide-react';
import { useApp } from '@/contexts/AppContext';
import { useAuth } from '@/contexts/AuthContext';
import { useChannels } from '@/hooks/useChannels';
import RetryPanel from '@/components/system/RetryPanel';
import { useVoicePresenceCounts, leaveVoiceChannel } from '@/hooks/useVoicePresence';
import VoiceParticipants from '@/components/voice/VoiceParticipants';
import { VoiceRowActions } from '@/components/voice/VoiceChannelUi';
import { useVoiceActions } from '@/components/voice/useVoiceActions';
import { getInitials, getAvatarColor } from '@/data/mockData';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import UserProfilePanel from '@/components/UserProfilePanel';
import ChannelSettingsDialog from '@/components/roles/ChannelSettingsDialog';
import { usePermissionResolver } from '@/hooks/usePermissions';
import { useRoles } from '@/hooks/useRoles';
import { PERM } from '@/lib/permissionBits';
import { isPrivateChannel } from '@/lib/permissionCompute';
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSub, ContextMenuSubContent,
  ContextMenuSubTrigger, ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useVoiceControls } from '@/components/JitsiVoicePanel';
import { useCategories } from '@/hooks/useCategories';
import { useUnread } from '@/hooks/useUnread';
import {
  moveChannel, moveChannelByOffset, moveCategory, moveCategoryByOffset,
  type CategoryRow, type ChannelWithCategory,
} from '@/lib/channelOrder';
import ChannelTree from '@/components/server/ChannelTree';
import WelcomeDialog from '@/components/server/WelcomeDialog';
import { CategoryNameDialog, DeleteCategoryDialog } from '@/components/server/CategoryDialogs';
import { hasSeenWelcome, markWelcomeSeen } from '@/components/server/serverStorage';
import SearchDialog, { type SearchChannel } from '@/components/search/SearchDialog';
import type { ChannelRow } from '@/types/database';

type ChannelType = ChannelRow['type'];

const ChannelIcon: React.FC<{ type: ChannelType; className?: string }> = ({ type, className = 'w-4 h-4' }) => {
  if (type === 'voice') return <Volume2 className={className} />;
  if (type === 'announcement') return <Megaphone className={className} />;
  return <Hash className={className} />;
};

const channelTypes: { type: ChannelType; label: string; hint: string }[] = [
  { type: 'text', label: 'Text', hint: 'Messages & files' },
  { type: 'voice', label: 'Voice', hint: 'Talk live' },
  { type: 'announcement', label: 'Announcement', hint: 'Broadcast news' },
];

interface ChannelSidebarProps {
  onOpenSettings?: () => void;
  onOpenServerSettings?: () => void;
}

const NO_CATEGORY = 'none';

/** Row wrapper: hover gear + right-click menu (MANAGE_CHANNELS only): edit, keyboard-friendly move up/down, move to category. */
const ChannelRowShell: React.FC<{
  channel: ChannelWithCategory;
  canManage: boolean;
  categories: CategoryRow[];
  onOpenSettings: (id: string) => void;
  onMoveBy: (id: string, delta: -1 | 1) => void;
  onMoveToCategory: (id: string, categoryId: string | null) => void;
  children: React.ReactNode;
}> = ({ channel, canManage, categories, onOpenSettings, onMoveBy, onMoveToCategory, children }) => {
  if (!canManage) return <>{children}</>;
  const current = channel.category_id ?? null;
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div className="relative group/ch">
          {children}
          <button
            type="button"
            onClick={() => onOpenSettings(channel.id)}
            aria-label={`Edit channel ${channel.name}`}
            title="Edit channel"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-md flex items-center justify-center text-muted-foreground opacity-0 group-hover/ch:opacity-100 focus-visible:opacity-100 hover:text-primary hover:bg-primary/10 transition-opacity"
          >
            <Settings className="w-3.5 h-3.5" />
          </button>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-52 bg-nexus-darkest border-border/50">
        <ContextMenuItem onSelect={() => onOpenSettings(channel.id)}>Edit channel</ContextMenuItem>
        <ContextMenuItem onSelect={() => onMoveBy(channel.id, -1)}>Move up</ContextMenuItem>
        <ContextMenuItem onSelect={() => onMoveBy(channel.id, 1)}>Move down</ContextMenuItem>
        {categories.length > 0 && (
          <ContextMenuSub>
            <ContextMenuSubTrigger>Move to category</ContextMenuSubTrigger>
            <ContextMenuSubContent className="bg-nexus-darkest border-border/50">
              {current !== null && <ContextMenuItem onSelect={() => onMoveToCategory(channel.id, null)}>No category</ContextMenuItem>}
              {categories.filter(c => c.id !== current).map(c => (
                <ContextMenuItem key={c.id} onSelect={() => onMoveToCategory(channel.id, c.id)}>{c.name}</ContextMenuItem>
              ))}
            </ContextMenuSubContent>
          </ContextMenuSub>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
};

const UnreadIndicators: React.FC<{ unread: number; mentions: number }> = ({ unread, mentions }) => (
  <>
    {unread > 0 && mentions === 0 && (
      <>
        <span aria-hidden className="w-1.5 h-1.5 rounded-full bg-foreground flex-shrink-0" />
        <span className="sr-only">Unread messages</span>
      </>
    )}
    {mentions > 0 && (
      <span
        className="min-w-4 h-4 px-1 rounded-full bg-nexus-red flex items-center justify-center nexus-mono text-[10px] font-semibold text-white flex-shrink-0"
        aria-label={`${mentions > 99 ? 'More than 99' : mentions} mentions`}
      >
        {mentions > 99 ? '99+' : mentions}
      </span>
    )}
  </>
);

const ChannelSidebar: React.FC<ChannelSidebarProps> = ({ onOpenSettings, onOpenServerSettings }) => {
  const { selectedServerId, selectedChannelId, setSelectedChannel, currentUserProfile, activeVoiceChannelId, setActiveVoiceChannel, serversVersion } = useApp();
  const { user: authUser } = useAuth();
  const { channels: allChannels, loading, error: channelsError, createChannel, updatePlacements, refetch: refetchChannels } = useChannels(selectedServerId);
  const { categories, createCategory, renameCategory, deleteCategory, reorderCategories } = useCategories(selectedServerId);
  const { byChannel: unreadByChannel } = useUnread(selectedServerId);
  const perms = usePermissionResolver(selectedServerId);
  const rolesApi = useRoles(selectedServerId);
  const canManageChannels = perms.server.can(PERM.MANAGE_CHANNELS);
  const [settingsChannelId, setSettingsChannelId] = useState<string | null>(null);
  const { counts: voiceCounts } = useVoicePresenceCounts(selectedServerId);
  const { muted, deafened, toggleMute, toggleDeafen } = useVoiceControls();
  const voiceActions = useVoiceActions();
  const [serverMeta, setServerMeta] = useState<{ id: string; name: string; welcomeTitle: string | null; welcomeMessage: string | null } | null>(null);
  const serverName = serverMeta && serverMeta.id === selectedServerId ? serverMeta.name : '';
  const [searchOpen, setSearchOpen] = useState(false);
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [categoryDialog, setCategoryDialog] = useState<{ mode: 'create' } | { mode: 'rename'; category: CategoryRow } | null>(null);
  const [categoryToDelete, setCategoryToDelete] = useState<CategoryRow | null>(null);
  const [newCategoryId, setNewCategoryId] = useState<string>(NO_CATEGORY);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [profilePanelOpen, setProfilePanelOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newType, setNewType] = useState<ChannelType>('text');
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click / Escape
  useEffect(() => {
    if (!dropdownOpen) return;
    const onDown = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) setDropdownOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setDropdownOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [dropdownOpen]);

  // Fetch server name + welcome screen texts (welcome columns come with migration 0004: fall back to the name only)
  React.useEffect(() => {
    if (!selectedServerId) { setServerMeta(null); return; }
    let cancelled = false;
    const id = selectedServerId;
    import('@/lib/supabase').then(async ({ supabase }) => {
      const full = await supabase.from('servers').select('name, welcome_title, welcome_message').eq('id', id).maybeSingle();
      if (cancelled) return;
      if (!full.error && full.data) {
        const d = full.data as { name: string; welcome_title: string | null; welcome_message: string | null };
        setServerMeta({ id, name: d.name, welcomeTitle: d.welcome_title, welcomeMessage: d.welcome_message });
        return;
      }
      const basic = await supabase.from('servers').select('name').eq('id', id).maybeSingle();
      if (!cancelled && basic.data) setServerMeta({ id, name: basic.data.name, welcomeTitle: null, welcomeMessage: null });
    });
    return () => { cancelled = true; };
  }, [selectedServerId, serversVersion]);

  // Ctrl+K / Cmd+K opens the server-wide search
  useEffect(() => {
    if (!selectedServerId) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(o => !o);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [selectedServerId]);

  // Hide channels the user cannot view (RLS already filters the list; this also covers live permission changes).
  const channels = useMemo(
    () => (perms.loading ? allChannels : allChannels.filter(c => perms.channel(c.id).can(PERM.VIEW_CHANNELS))),
    [allChannels, perms],
  );
  // One-time welcome screen (per server + user)
  useEffect(() => {
    if (!serverMeta || serverMeta.id !== selectedServerId || !authUser) { setWelcomeOpen(false); return; }
    const configured = !!(serverMeta.welcomeTitle?.trim() || serverMeta.welcomeMessage?.trim());
    setWelcomeOpen(configured && !hasSeenWelcome(serverMeta.id, authUser.id));
  }, [serverMeta, selectedServerId, authUser]);
  const dismissWelcome = () => {
    if (serverMeta && authUser) markWelcomeSeen(serverMeta.id, authUser.id);
    setWelcomeOpen(false);
  };

  const searchChannels: SearchChannel[] = useMemo(() => {
    const names = new Map(categories.map(c => [c.id, c.name]));
    return channels.map(c => ({ id: c.id, name: c.name, type: c.type, categoryName: c.category_id ? names.get(c.category_id) : undefined }));
  }, [channels, categories]);

  const jumpToMessage = (channelId: string, messageId: string) => {
    setSelectedChannel(channelId);
    const hash = `#message-${messageId}`;
    // Same hash twice would not fire hashchange: clear it first.
    if (window.location.hash === hash) {
      try { window.history.replaceState(null, '', window.location.pathname + window.location.search); } catch { /* ignore */ }
    }
    window.setTimeout(() => { window.location.hash = hash; }, 0);
  };

  const isPrivate = (id: string) => isPrivateChannel(rolesApi.overwrites, rolesApi.everyoneRole?.id, id);
  const settingsChannel = allChannels.find(c => c.id === settingsChannelId) ?? null;

  // Channels hidden by RLS only come back after a refetch when permissions change.
  const accessKey = `${rolesApi.overwrites.length}|${rolesApi.myRoleIds.join(',')}|${rolesApi.roles.map(r => `${r.id}:${r.permissions}`).join(',')}`;
  const lastAccessKey = useRef(accessKey);
  useEffect(() => {
    if (lastAccessKey.current === accessKey) return;
    lastAccessKey.current = accessKey;
    if (!rolesApi.loading) void refetchChannels();
  }, [accessKey, rolesApi.loading, refetchChannels]);

  // Leave a channel that became invisible.
  useEffect(() => {
    if (!perms.loading && selectedChannelId && allChannels.some(c => c.id === selectedChannelId)
        && !perms.channel(selectedChannelId).can(PERM.VIEW_CHANNELS)) {
      setSelectedChannel(null);
    }
  }, [perms, selectedChannelId, allChannels, setSelectedChannel]);

  const q = query.trim().toLowerCase();
  const filteredChannels = useMemo(() => (q ? channels.filter(c => c.name.toLowerCase().includes(q)) : channels), [channels, q]);

  const displayName = currentUserProfile?.username ?? authUser?.username ?? 'User';
  // Privacy: never show the email here (screen sharing). Custom status first, else the presence label.
  const PRESENCE_LABELS: Record<string, string> = { online: 'Online', idle: 'Idle', dnd: 'Do not disturb', offline: 'Invisible' };
  const userId = authUser?.id ?? '0';
  const status = currentUserProfile?.status ?? 'online';
  const subtitle = currentUserProfile?.custom_status?.trim() || PRESENCE_LABELS[status] || 'Online';
  const discriminator = currentUserProfile?.discriminator ?? '0000';

  const statusColors: Record<string, string> = {
    online: 'bg-nexus-green',
    idle: 'bg-nexus-yellow',
    dnd: 'bg-nexus-red',
    offline: 'bg-muted-foreground',
  };

  const handleJoinVoice = async (ch: ChannelRow) => {
    if (!authUser) return;
    if (activeVoiceChannelId !== ch.id && !perms.channel(ch.id).can(PERM.CONNECT)) return;
    if (activeVoiceChannelId === ch.id) await voiceActions.leave();
    else await voiceActions.join(ch.id);
  };

  const openCreate = (type: ChannelType, categoryId: string | null = null) => {
    setNewType(type);
    setNewName('');
    setNewCategoryId(categoryId ?? NO_CATEGORY);
    setCreateOpen(true);
  };

  /* ---- ordering (drag & drop, keyboard menu) ---- */
  const handleMoveChannel = (id: string, categoryId: string | null, beforeId: string | null) => {
    void updatePlacements(moveChannel(channels, categories, id, categoryId, beforeId));
  };
  const handleMoveChannelBy = (id: string, delta: -1 | 1) => {
    void updatePlacements(moveChannelByOffset(channels, categories, id, delta));
  };
  const handleMoveCategory = (id: string, beforeId: string | null) => {
    void reorderCategories(moveCategory(categories, id, beforeId));
  };
  const handleMoveCategoryBy = (id: string, delta: -1 | 1) => {
    void reorderCategories(moveCategoryByOffset(categories, id, delta));
  };
  const confirmDeleteCategory = async () => {
    const cat = categoryToDelete;
    setCategoryToDelete(null);
    if (cat && await deleteCategory(cat.id)) await refetchChannels();
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newType === 'voice' ? newName.trim() : newName.trim().toLowerCase().replace(/\s+/g, '-');
    if (!clean || !selectedServerId) return;
    setCreating(true);
    try {
      const ch = await createChannel(clean, newType, newCategoryId === NO_CATEGORY ? null : newCategoryId);
      if (ch) {
        if (ch.type !== 'voice') setSelectedChannel(ch.id);
        setCreateOpen(false);
      }
    } finally {
      setCreating(false);
    }
  };

  const dropdownItems: { label: string; icon: React.ReactNode; onClick: () => void }[] = [
    { label: 'Invite people', icon: <UserPlus className="w-4 h-4" />, onClick: () => { setDropdownOpen(false); onOpenServerSettings?.(); } },
    { label: 'Server settings', icon: <Settings className="w-4 h-4" />, onClick: () => { setDropdownOpen(false); onOpenServerSettings?.(); } },
    ...(canManageChannels
      ? [
          { label: 'Create channel', icon: <Hash className="w-4 h-4" />, onClick: () => { setDropdownOpen(false); openCreate('text'); } },
          { label: 'Create category', icon: <FolderPlus className="w-4 h-4" />, onClick: () => { setDropdownOpen(false); setCategoryDialog({ mode: 'create' }); } },
        ]
      : []),
  ];

  const noResults = !loading && q && filteredChannels.length === 0;

  const shellProps = {
    canManage: canManageChannels,
    categories,
    onOpenSettings: setSettingsChannelId,
    onMoveBy: handleMoveChannelBy,
    onMoveToCategory: (id: string, categoryId: string | null) => handleMoveChannel(id, categoryId, null),
  };

  const renderChannel = (ch: ChannelWithCategory): React.ReactNode => {
    if (ch.type === 'voice') {
      const isActive = activeVoiceChannelId === ch.id;
      const isSelected = selectedChannelId === ch.id;
      const count = voiceCounts[ch.id] ?? 0;
      const canConnect = perms.channel(ch.id).can(PERM.CONNECT);
      const blocked = !isActive && !canConnect;
      // The channel you are looking at never shows a badge
      const vu = isSelected ? undefined : unreadByChannel[ch.id];
      const vUnread = vu?.unread ?? 0;
      const vMentions = vu?.mentions ?? 0;
      // Row buttons never nest: the actions sit next to the row button, and the manage gear (right-1.5) stays clear
      return (
        <>
          <ChannelRowShell channel={ch} {...shellProps}>
            <div className="relative group/vrow">
              <button
                onClick={() => handleJoinVoice(ch)}
                disabled={blocked}
                title={blocked ? 'You do not have permission to connect to this channel' : undefined}
                data-active={isActive || isSelected}
                aria-current={isSelected ? 'page' : undefined}
                className={`nexus-row group w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-sm ${canManageChannels ? 'pr-8' : ''} ${blocked ? 'opacity-50 cursor-not-allowed' : ''} ${isActive || isSelected ? 'font-medium' : vUnread > 0 ? 'font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
              >
                <ChannelIcon type={ch.type} className={`w-4 h-4 flex-shrink-0 ${isActive || isSelected ? 'text-primary' : ''}`} />
                <span className="truncate flex-1 text-left">{ch.name}</span>
                {(isPrivate(ch.id) || blocked) && <Lock className="w-3 h-3 flex-shrink-0 text-muted-foreground" aria-label={blocked ? 'No permission to connect' : 'Private channel'} />}
                {isActive && <span className="w-1.5 h-1.5 rounded-full bg-primary animate-nexus-glow-pulse flex-shrink-0" />}
                <span className="flex items-center gap-1.5 transition-opacity group-hover/vrow:opacity-0 group-focus-within/vrow:opacity-0 [@media(hover:none)]:hidden">
                  {(vUnread > 0 || vMentions > 0) && (
                    <span className={`flex items-center gap-0.5 nexus-mono text-[10px] ${vMentions > 0 ? 'text-nexus-red' : 'text-foreground'}`}>
                      <MessageSquare className="w-3 h-3" aria-hidden="true" />
                      {vMentions > 0 ? vMentions : vUnread}
                      <span className="sr-only">unread in text chat</span>
                    </span>
                  )}
                  {count > 0 && (
                    <span className="flex items-center gap-0.5 nexus-mono text-[10px] text-muted-foreground">
                      <Users className="w-3 h-3" />{count}
                    </span>
                  )}
                </span>
              </button>
              <VoiceRowActions
                channelName={ch.name}
                connected={isActive}
                canConnect={canConnect}
                unread={vUnread}
                mentions={vMentions}
                offsetClass={canManageChannels ? 'right-8' : 'right-1.5'}
                onToggleVoice={() => handleJoinVoice(ch)}
                onOpenChat={() => setSelectedChannel(ch.id)}
              />
            </div>
          </ChannelRowShell>
          <VoiceParticipants channelId={ch.id} />
        </>
      );
    }
    const active = ch.id === selectedChannelId;
    // The channel you are looking at never shows a badge
    const u = active ? undefined : unreadByChannel[ch.id];
    const unread = u?.unread ?? 0;
    const mentions = u?.mentions ?? 0;
    return (
      <ChannelRowShell channel={ch} {...shellProps}>
        <button
          onClick={() => setSelectedChannel(ch.id)}
          data-active={active}
          aria-current={active ? 'page' : undefined}
          className={`nexus-row group w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-sm ${canManageChannels ? 'pr-8' : ''} ${active ? 'font-medium' : unread > 0 ? 'font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
        >
          <ChannelIcon type={ch.type} className={`w-4 h-4 flex-shrink-0 ${active ? 'text-primary' : ''}`} />
          <span className="truncate flex-1 text-left">{ch.name}</span>
          {isPrivate(ch.id) && <Lock className="w-3 h-3 flex-shrink-0 text-muted-foreground" aria-label="Private channel" />}
          <UnreadIndicators unread={unread} mentions={mentions} />
        </button>
      </ChannelRowShell>
    );
  };

  return (
    <>
      <aside aria-label="Channels" className="nexus-panel nexus-panel-enter w-64 min-w-[256px] h-full flex flex-col" style={{ animationDelay: '60ms' }}>
        {/* Server header with dropdown */}
        <div className="relative z-20 nexus-hairline" ref={dropdownRef}>
          <div className="flex items-center border-b border-border">
            <button
              onClick={() => setDropdownOpen(p => !p)}
              aria-haspopup="menu"
              aria-expanded={dropdownOpen}
              className="flex-1 min-w-0 h-14 pl-4 pr-2 flex items-center justify-between hover:bg-nexus-light/40 transition-colors"
            >
              <span className="font-display font-semibold text-foreground text-[15px] truncate">{serverName || 'Select a server'}</span>
              <ChevronDown className={`w-4 h-4 flex-shrink-0 ml-2 text-muted-foreground transition-transform duration-200 ${dropdownOpen ? 'rotate-180 text-primary' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              disabled={!selectedServerId}
              aria-label="Search this server (Ctrl+K)"
              title="Search (Ctrl+K)"
              className="w-8 h-8 mr-3 rounded-lg flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors nexus-press disabled:opacity-40"
            >
              <Search className="w-4 h-4" />
            </button>
          </div>

          {dropdownOpen && (
            <div role="menu" className="absolute top-[58px] left-2 right-2 bg-popover border border-border rounded-xl shadow-[0_18px_40px_-12px_hsl(232_60%_2%/0.9),0_0_24px_-8px_hsl(var(--primary)/0.3)] z-30 p-1.5 animate-scale-in origin-top">
              {dropdownItems.map(item => (
                <button
                  key={item.label}
                  role="menuitem"
                  onClick={item.onClick}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] text-secondary-foreground hover:bg-primary/12 hover:text-primary transition-colors"
                >
                  <span className="flex-shrink-0">{item.icon}</span>
                  <span className="flex-1 text-left truncate">{item.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Search */}
        <div className="px-3 pt-3 pb-1">
          <label className="nexus-input nexus-ring-glow flex items-center gap-2 px-2.5 h-9">
            <Search className="w-3.5 h-3.5 text-muted-foreground flex-shrink-0" />
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search channels"
              aria-label="Search channels"
              className="flex-1 min-w-0 bg-transparent text-xs text-foreground placeholder:text-muted-foreground outline-none focus-visible:!outline-none focus-visible:!shadow-none"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="text-muted-foreground hover:text-foreground">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </label>
        </div>

        {/* Channels */}
        <div className="flex-1 overflow-y-auto px-2 py-2 space-y-4">
          {loading ? (
            <div className="space-y-2 pt-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-8 w-full rounded-lg" />
              ))}
            </div>
          ) : channelsError && allChannels.length === 0 ? (
            <RetryPanel compact message="We could not load the channels." onRetry={() => { void refetchChannels(); }} />
          ) : (
            <>
              {noResults && <p className="px-3 py-6 text-center text-xs text-muted-foreground">No channel matches “{query}”.</p>}

              {canManageChannels && !q && (
                <div className="flex items-center gap-1 px-1 pb-1">
                  <span className="nexus-tag flex-1">Channels</span>
                  <button
                    type="button"
                    onClick={() => setCategoryDialog({ mode: 'create' })}
                    aria-label="Create category"
                    title="Create category"
                    className="w-5 h-5 rounded-md flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors nexus-press"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openCreate('text')}
                    aria-label="Create channel"
                    title="Create channel"
                    className="w-5 h-5 rounded-md flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors nexus-press"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {selectedServerId && (
                <ChannelTree
                  serverId={selectedServerId}
                  channels={filteredChannels}
                  categories={categories}
                  canManage={canManageChannels}
                  searching={!!q}
                  keepVisible={ch => ch.id === selectedChannelId || ch.id === activeVoiceChannelId || (unreadByChannel[ch.id]?.unread ?? 0) > 0}
                  renderChannel={renderChannel}
                  onMoveChannel={handleMoveChannel}
                  onMoveCategory={handleMoveCategory}
                  onMoveCategoryBy={handleMoveCategoryBy}
                  onAddChannel={categoryId => openCreate('text', categoryId)}
                  onRenameCategory={category => setCategoryDialog({ mode: 'rename', category })}
                  onDeleteCategory={setCategoryToDelete}
                />
              )}
            </>
          )}
        </div>

        {/* Voice connected banner */}
        {activeVoiceChannelId && (
          <div className="mx-2 mb-2 px-3 py-2 bg-primary/8 border border-primary/30 rounded-xl flex items-center gap-2 nexus-glow-sm animate-nexus-fade-in">
            <span className="w-2 h-2 rounded-full bg-primary animate-nexus-glow-pulse flex-shrink-0" />
            <span className="nexus-tag !text-primary truncate flex-1">Voice connected</span>
            <button
              onClick={async () => {
                if (authUser) await leaveVoiceChannel(authUser.id);
                setActiveVoiceChannel(null);
              }}
              className="text-nexus-red hover:text-destructive transition-colors flex-shrink-0 nexus-press"
              title="Disconnect"
              aria-label="Disconnect from voice"
            >
              <PhoneOff className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* User panel */}
        <div className="px-2.5 py-2.5 flex items-center gap-2 border-t border-border bg-nexus-darkest/50">
          <button
            className="relative flex-shrink-0 rounded-full nexus-press"
            onClick={() => setProfilePanelOpen(true)}
            aria-label="Open profile"
          >
            {currentUserProfile?.avatar_url ? (
              <img src={currentUserProfile.avatar_url} alt="" className={`w-9 h-9 rounded-full object-cover transition-shadow ${activeVoiceChannelId ? 'ring-2 ring-primary ring-offset-2 ring-offset-nexus-darkest' : ''}`} />
            ) : (
              <div
                className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold text-primary-foreground transition-shadow ${activeVoiceChannelId ? 'ring-2 ring-primary ring-offset-2 ring-offset-nexus-darkest' : ''}`}
                style={{ background: getAvatarColor(userId) }}
              >
                {getInitials(displayName)}
              </div>
            )}
            <span className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-nexus-darkest ${statusColors[status]}`} />
          </button>
          <button className="flex-1 min-w-0 text-left" onClick={() => setProfilePanelOpen(true)}>
            <p className="text-xs font-semibold text-foreground truncate">{displayName}<span className="nexus-mono text-muted-foreground font-normal">#{discriminator}</span></p>
            <p className="text-[10px] text-muted-foreground truncate">{subtitle}</p>
          </button>
          <div className="flex items-center gap-0.5">
            <button
              onClick={toggleMute}
              aria-pressed={muted}
              aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
              title={muted ? 'Unmute' : 'Mute'}
              className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors nexus-press ${muted ? 'text-destructive bg-destructive/15' : 'text-muted-foreground hover:text-primary hover:bg-primary/10'}`}
            >
              {muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <button
              onClick={toggleDeafen}
              aria-pressed={deafened}
              aria-label={deafened ? 'Undeafen' : 'Deafen'}
              title={deafened ? 'Undeafen' : 'Deafen'}
              className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors nexus-press ${deafened ? 'text-destructive bg-destructive/15' : 'text-muted-foreground hover:text-primary hover:bg-primary/10'}`}
            >
              {deafened ? <VolumeX className="w-4 h-4" /> : <Headphones className="w-4 h-4" />}
            </button>
            <button
              onClick={onOpenSettings}
              aria-label="User settings"
              title="User settings"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors nexus-press"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Create channel dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="nexus-hairline bg-popover/95 backdrop-blur-xl border-border rounded-2xl max-w-sm shadow-[0_0_60px_-12px_hsl(var(--primary)/0.25)]">
          <DialogHeader>
            <DialogTitle className="font-display text-foreground text-lg font-bold">Create channel</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreate} className="space-y-4">
            <div className="space-y-2" role="radiogroup" aria-label="Channel type">
              <Label className="nexus-tag">Channel type</Label>
              <div className="grid gap-1.5">
                {channelTypes.map(t => (
                  <button
                    key={t.type}
                    type="button"
                    role="radio"
                    aria-checked={newType === t.type}
                    onClick={() => setNewType(t.type)}
                    className={`flex items-center gap-3 px-3 py-2 rounded-xl border text-left transition-all nexus-press ${newType === t.type ? 'border-primary/70 bg-primary/10 nexus-glow-sm' : 'border-border bg-nexus-raised hover:border-nexus-border-strong'}`}
                  >
                    <ChannelIcon type={t.type} className={`w-4 h-4 ${newType === t.type ? 'text-primary' : 'text-muted-foreground'}`} />
                    <span className="flex-1">
                      <span className="block text-sm font-medium text-foreground">{t.label}</span>
                      <span className="block text-[11px] text-muted-foreground">{t.hint}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
            {categories.length > 0 && (
              <div className="space-y-2">
                <Label htmlFor="channel-category" className="nexus-tag">Category</Label>
                <Select value={newCategoryId} onValueChange={setNewCategoryId}>
                  <SelectTrigger id="channel-category" className="nexus-input h-10">
                    <SelectValue placeholder="No category" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_CATEGORY}>No category</SelectItem>
                    {categories.map(c => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="channel-name" className="nexus-tag">Channel name</Label>
              <Input
                id="channel-name"
                value={newName}
                onChange={e => setNewName(e.target.value)}
                placeholder={newType === 'voice' ? 'General' : 'new-channel'}
                maxLength={60}
                autoFocus
                className="nexus-input h-10"
              />
            </div>
            <div className="flex gap-2 pt-1">
              <Button type="button" variant="ghost" className="flex-1" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button
                type="submit"
                disabled={!newName.trim() || creating}
                className="flex-1 nexus-gradient text-primary-foreground font-semibold hover:nexus-glow nexus-press border-0 hover:opacity-100"
              >
                {creating ? 'Creating...' : 'Create channel'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {settingsChannel && selectedServerId && (
        <ChannelSettingsDialog
          open
          onOpenChange={o => { if (!o) setSettingsChannelId(null); }}
          channel={settingsChannel}
          serverId={selectedServerId}
        />
      )}

      <SearchDialog
        open={searchOpen}
        onOpenChange={setSearchOpen}
        serverId={selectedServerId}
        channels={searchChannels}
        onOpenChannel={setSelectedChannel}
        onJumpToMessage={jumpToMessage}
      />

      <WelcomeDialog
        open={welcomeOpen}
        serverName={serverName}
        title={serverMeta?.welcomeTitle ?? null}
        message={serverMeta?.welcomeMessage ?? null}
        channels={channels.filter(c => c.type !== 'voice')}
        onOpenChannel={setSelectedChannel}
        onDismiss={dismissWelcome}
      />

      <CategoryNameDialog
        open={categoryDialog !== null}
        mode={categoryDialog?.mode ?? 'create'}
        initialName={categoryDialog?.mode === 'rename' ? categoryDialog.category.name : ''}
        onSubmit={name => (categoryDialog?.mode === 'rename' ? renameCategory(categoryDialog.category.id, name) : createCategory(name))}
        onClose={() => setCategoryDialog(null)}
      />
      <DeleteCategoryDialog name={categoryToDelete?.name ?? null} onConfirm={confirmDeleteCategory} onClose={() => setCategoryToDelete(null)} />

      {/* User Profile Panel */}
      <UserProfilePanel
        isOpen={profilePanelOpen}
        onClose={() => setProfilePanelOpen(false)}
        onOpenSettings={() => { setProfilePanelOpen(false); onOpenSettings?.(); }}
      />
    </>
  );
};

export default ChannelSidebar;
