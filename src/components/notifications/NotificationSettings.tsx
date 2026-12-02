import React, { useState } from 'react';
import { Bell, BellOff, Check, Hash, Loader2, Send, Server } from 'lucide-react';
import { toast } from 'sonner';
import { useApp } from '@/contexts/AppContext';
import { useServers } from '@/hooks/useServers';
import { useChannels } from '@/hooks/useChannels';
import { useNotifications, useNotificationSettings } from '@/hooks/useNotifications';
import { readHideContent, writeHideContent } from '@/lib/notifications';
import { Switch } from '@/components/ui/switch';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  DEFAULT_LEVEL, isMuted, muteLabel, settingKey, type MuteDuration, type NotificationLevel, type NotificationScopeType,
  type NotificationSetting, type SettingsMap,
} from '@/lib/notifications';

const LEVELS: { value: NotificationLevel; label: string }[] = [
  { value: 'all', label: 'All messages' },
  { value: 'mentions', label: 'Only @mentions' },
  { value: 'none', label: 'Nothing' },
];

const MUTES: { value: MuteDuration; label: string }[] = [
  { value: '1h', label: 'Mute for 1 hour' },
  { value: '8h', label: 'Mute for 8 hours' },
  { value: '24h', label: 'Mute for 24 hours' },
  { value: 'forever', label: 'Mute until I unmute' },
];

type Updater = ReturnType<typeof useNotificationSettings>['update'];

const SegmentedLevel: React.FC<{
  value: NotificationLevel;
  onChange: (v: NotificationLevel) => void;
  label: string;
}> = ({ value, onChange, label }) => (
  <div role="radiogroup" aria-label={label} className="inline-flex rounded-md border border-border bg-nexus-darkest p-0.5">
    {LEVELS.map(l => {
      const active = l.value === value;
      return (
        <button
          key={l.value}
          type="button"
          role="radio"
          aria-checked={active}
          onClick={() => onChange(l.value)}
          className={`rounded px-2.5 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
            active ? 'bg-primary/20 text-primary shadow-sm' : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          {l.label}
        </button>
      );
    })}
  </div>
);

const MuteSelect: React.FC<{
  setting: NotificationSetting | undefined;
  onMute: (d: MuteDuration) => void;
  name: string;
}> = ({ setting, onMute, name }) => {
  const now = Date.now();
  const muted = isMuted(setting, now);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Mute options for ${name}`}
        className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${
          muted ? 'border-nexus-yellow/50 text-nexus-yellow' : 'border-border text-muted-foreground hover:text-foreground'
        }`}
      >
        {muted ? <BellOff className="h-3.5 w-3.5" /> : <Bell className="h-3.5 w-3.5" />}
        {muted ? muteLabel(setting, now) : 'Mute'}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {MUTES.map(m => (
          <DropdownMenuItem key={m.value} onSelect={() => onMute(m.value)}>{m.label}</DropdownMenuItem>
        ))}
        {muted && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => onMute('off')}>Unmute</DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

const ScopeRow: React.FC<{
  icon: React.ReactNode;
  name: string;
  scopeType: NotificationScopeType;
  scopeId: string;
  settings: SettingsMap;
  update: Updater;
  inherited?: NotificationLevel;
}> = ({ icon, name, scopeType, scopeId, settings, update, inherited }) => {
  const setting = settings[settingKey(scopeType, scopeId)];
  const level = setting?.level ?? inherited ?? DEFAULT_LEVEL;
  const run = async (patch: Parameters<Updater>[2]) => {
    if (!(await update(scopeType, scopeId, patch))) toast.error('Could not save notification settings');
  };
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-nexus-surface px-3 py-2.5">
      <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-foreground">
        <span className="text-muted-foreground">{icon}</span>
        <span className="truncate">{name}</span>
      </span>
      <span className="flex flex-wrap items-center gap-2">
        <SegmentedLevel value={level} label={`Notification level for ${name}`} onChange={v => void run({ level: v })} />
        <MuteSelect setting={setting} name={name} onMute={d => void run({ mute: d })} />
      </span>
    </li>
  );
};

const CurrentServerChannels: React.FC<{
  serverId: string;
  serverName: string;
  settings: SettingsMap;
  update: Updater;
}> = ({ serverId, serverName, settings, update }) => {
  const { channels, loading } = useChannels(serverId);
  const text = channels.filter(c => c.type !== 'voice');
  const serverLevel = settings[settingKey('server', serverId)]?.level ?? DEFAULT_LEVEL;
  return (
    <div className="space-y-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
        Channel overrides in {serverName}
      </h3>
      <p className="text-xs text-muted-foreground">
        A channel setting overrides the server setting, including its mute.
      </p>
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Loading channels" />
      ) : text.length === 0 ? (
        <p className="text-sm text-muted-foreground">No text channels.</p>
      ) : (
        <ul className="space-y-2">
          {text.map(c => (
            <ScopeRow
              key={c.id}
              icon={<Hash className="h-4 w-4" />}
              name={c.name}
              scopeType="channel"
              scopeId={c.id}
              settings={settings}
              update={update}
              inherited={serverLevel}
            />
          ))}
        </ul>
      )}
    </div>
  );
};

/** User settings section "Notifications". */
export const NotificationSettings: React.FC = () => {
  const { enabled, permission, setEnabled, askPermission, sendTest } = useNotifications();
  const { settings, loaded, update } = useNotificationSettings();
  const { servers } = useServers();
  const { selectedServerId } = useApp();
  const [testing, setTesting] = useState(false);
  const [hideContent, setHideContent] = useState(readHideContent);

  const current = servers.find(s => s.id === selectedServerId);

  const onToggle = async (value: boolean) => {
    setEnabled(value);
    if (value && permission === 'default') await askPermission();
  };

  const onTest = async () => {
    setTesting(true);
    try {
      let perm = permission;
      if (perm === 'default') perm = await askPermission();
      if (perm !== 'granted') {
        toast.error('Notifications are blocked. Allow them in your system or browser settings.');
        return;
      }
      if (!(await sendTest())) toast.error('The test notification could not be sent');
    } finally {
      setTesting(false);
    }
  };

  const permissionText: Record<string, { text: string; cls: string }> = {
    granted: { text: 'Allowed', cls: 'text-nexus-green' },
    denied: { text: 'Blocked by the system', cls: 'text-nexus-red' },
    default: { text: 'Not asked yet', cls: 'text-nexus-yellow' },
    unsupported: { text: 'Not supported here', cls: 'text-muted-foreground' },
    unknown: { text: 'Checking...', cls: 'text-muted-foreground' },
  };
  const perm = permissionText[permission] ?? permissionText.unknown;

  return (
    <section aria-labelledby="notif-settings-title" className="space-y-6">
      <header>
        <h2 id="notif-settings-title" className="text-lg font-bold text-foreground">Notifications</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Desktop notifications for mentions and direct messages. Message previews never show more than 100 characters.
        </p>
      </header>

      <div className="space-y-3 rounded-lg border border-border bg-nexus-surface p-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <label htmlFor="notif-global" className="text-sm font-semibold text-foreground">Desktop notifications</label>
            <p className="text-xs text-muted-foreground">Turn all desktop notifications on or off on this device.</p>
          </div>
          <Switch id="notif-global" checked={enabled} onCheckedChange={v => void onToggle(v)} />
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-border pt-3">
          <div>
            <label htmlFor="notif-hide-content" className="text-sm font-semibold text-foreground">Hide message content</label>
            <p className="text-xs text-muted-foreground">Notifications only say "You have a new message": no sender, channel name or text on your lock screen or shared screen.</p>
          </div>
          <Switch id="notif-hide-content" checked={hideContent} onCheckedChange={v => { setHideContent(v); writeHideContent(v); }} />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
          <p className="text-sm text-muted-foreground">
            Permission: <span className={`font-medium ${perm.cls}`}>{perm.text}</span>
          </p>
          <div className="flex gap-2">
            {permission === 'default' && (
              <button
                type="button"
                onClick={() => void askPermission()}
                className="inline-flex items-center gap-1.5 rounded-md border border-primary/50 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                <Check className="h-3.5 w-3.5" /> Allow notifications
              </button>
            )}
            <button
              type="button"
              onClick={() => void onTest()}
              disabled={testing || permission === 'unsupported'}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
            >
              {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              Send test notification
            </button>
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Servers</h3>
        {!loaded ? (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Loading settings" />
        ) : servers.length === 0 ? (
          <p className="text-sm text-muted-foreground">You have not joined any server yet.</p>
        ) : (
          <ul className="space-y-2">
            {servers.map(s => (
              <ScopeRow
                key={s.id}
                icon={<Server className="h-4 w-4" />}
                name={s.name}
                scopeType="server"
                scopeId={s.id}
                settings={settings}
                update={update}
              />
            ))}
          </ul>
        )}
      </div>

      {loaded && current && (
        <CurrentServerChannels serverId={current.id} serverName={current.name} settings={settings} update={update} />
      )}
    </section>
  );
};

/* ------------------------------------------------------------------ */
/* Bell dropdown for the sidebar                                       */
/* ------------------------------------------------------------------ */

/** Body is mounted only while the menu is open, so closed bells cost nothing (no fetch / realtime). */
const MenuBody: React.FC<{ scopeType: NotificationScopeType; scopeId: string }> = ({ scopeType, scopeId }) => {
  const { settings, loaded, update, reset } = useNotificationSettings();
  const setting = settings[settingKey(scopeType, scopeId)];
  const level = setting?.level;
  const run = async (patch: Parameters<Updater>[2]) => {
    if (!(await update(scopeType, scopeId, patch))) toast.error('Could not save notification settings');
  };
  const muted = isMuted(setting, Date.now());

  if (!loaded) {
    return <div className="flex items-center gap-2 px-2 py-1.5 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading...</div>;
  }
  return (
    <>
      <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-muted-foreground">Notify me</DropdownMenuLabel>
      {LEVELS.map(l => (
        <DropdownMenuItem key={l.value} onSelect={() => void run({ level: l.value })}>
          <span className="flex-1">{l.label}</span>
          {level === l.value && <Check className="h-3.5 w-3.5 text-primary" />}
        </DropdownMenuItem>
      ))}
      <DropdownMenuSeparator />
      {MUTES.map(m => (
        <DropdownMenuItem key={m.value} onSelect={() => void run({ mute: m.value })}>{m.label}</DropdownMenuItem>
      ))}
      {muted && <DropdownMenuItem onSelect={() => void run({ mute: 'off' })}>Unmute</DropdownMenuItem>}
      {setting && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void reset(scopeType, scopeId)}>
            {scopeType === 'channel' ? 'Use server default' : 'Reset to default'}
          </DropdownMenuItem>
        </>
      )}
    </>
  );
};

export const ChannelNotificationMenu: React.FC<{
  scopeType: NotificationScopeType;
  scopeId: string;
  className?: string;
}> = ({ scopeType, scopeId, className }) => (
  <DropdownMenu>
    <DropdownMenuTrigger
      aria-label="Notification settings"
      onClick={e => e.stopPropagation()}
      className={`rounded p-1 text-muted-foreground transition-colors hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${className ?? ''}`}
    >
      <Bell className="h-3.5 w-3.5" />
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start" className="min-w-[200px]" onClick={e => e.stopPropagation()}>
      <MenuBody scopeType={scopeType} scopeId={scopeId} />
    </DropdownMenuContent>
  </DropdownMenu>
);

export default NotificationSettings;
