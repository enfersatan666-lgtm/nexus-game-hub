import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import {
  GLOBAL_ENABLED_KEY, getPermissionState, readGlobalEnabled, requestPermission, settingKey, showNotification,
  writeGlobalEnabled, type MuteDuration, type NotificationLevel, type NotificationScopeType,
  type NotificationSetting, type PermissionState, type SettingsMap, muteUntil,
} from '@/lib/notifications';

/* ------------------------------------------------------------------ */
/* Shared global state (enabled flag + permission), no provider needed */
/* ------------------------------------------------------------------ */

interface GlobalState { enabled: boolean; permission: PermissionState | 'unknown' }
let state: GlobalState = { enabled: readGlobalEnabled(), permission: 'unknown' };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());
const setState = (patch: Partial<GlobalState>) => {
  state = { ...state, ...patch };
  emit();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => { listeners.delete(l); };
};
const getSnapshot = () => state;

if (typeof window !== 'undefined') {
  // Keep several windows / tabs in sync.
  window.addEventListener('storage', e => {
    if (e.key === GLOBAL_ENABLED_KEY) setState({ enabled: readGlobalEnabled() });
  });
}

/** Non-hook accessor for the listener's event handlers. */
export const getNotificationState = () => state;

export async function refreshPermission(): Promise<PermissionState> {
  const p = await getPermissionState();
  setState({ permission: p });
  return p;
}

export function useNotifications() {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    if (state.permission === 'unknown') void refreshPermission();
  }, []);

  const setEnabled = useCallback((value: boolean) => {
    writeGlobalEnabled(value);
    setState({ enabled: value });
  }, []);

  /** Call from a click handler (browsers need a user gesture). */
  const askPermission = useCallback(async () => {
    const p = await requestPermission();
    setState({ permission: p });
    return p;
  }, []);

  const sendTest = useCallback(async () => {
    return showNotification({
      title: 'Nexus notifications',
      body: 'This is a test notification. Everything works!',
      tag: 'nexus-test',
    });
  }, []);

  return {
    enabled: snap.enabled,
    permission: snap.permission,
    setEnabled,
    askPermission,
    sendTest,
  };
}

/* ------------------------------------------------------------------ */
/* notification_settings (cached, realtime, optimistic upsert)         */
/* ------------------------------------------------------------------ */

type Row = NotificationSetting & { user_id: string };

export function useNotificationSettings() {
  const { user } = useAuth();
  const userId = user?.id;
  const [settings, setSettings] = useState<SettingsMap>({});
  const [loaded, setLoaded] = useState(false);
  const settingsRef = useRef<SettingsMap>({});
  settingsRef.current = settings;
  const instance = useRef(Math.random().toString(36).slice(2, 8)).current;

  useEffect(() => {
    if (!userId) { setSettings({}); setLoaded(false); return; }
    let cancelled = false;

    void (async () => {
      const { data, error } = await supabase
        .from('notification_settings')
        .select('scope_type, scope_id, level, muted_until')
        .eq('user_id', userId);
      if (cancelled) return;
      if (error) { console.error('[notifications] settings load failed:', error.message); return; }
      const next: SettingsMap = {};
      for (const r of (data ?? []) as NotificationSetting[]) next[settingKey(r.scope_type, r.scope_id)] = r;
      setSettings(next);
      setLoaded(true);
    })();

    const ch = supabase
      .channel(`notif-settings-${userId}-${instance}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notification_settings', filter: `user_id=eq.${userId}` },
        payload => {
          if (payload.eventType === 'DELETE') {
            const old = payload.old as Partial<Row>;
            if (old.scope_type && old.scope_id) {
              setSettings(prev => {
                const { [settingKey(old.scope_type!, old.scope_id!)]: _drop, ...rest } = prev;
                return rest;
              });
            }
            return;
          }
          const r = payload.new as Row;
          setSettings(prev => ({
            ...prev,
            [settingKey(r.scope_type, r.scope_id)]: {
              scope_type: r.scope_type, scope_id: r.scope_id, level: r.level, muted_until: r.muted_until,
            },
          }));
        },
      )
      .subscribe();

    return () => { cancelled = true; void supabase.removeChannel(ch); };
  }, [userId, instance]);

  /** Optimistic upsert of one scope; rolls back on error. */
  const update = useCallback(async (
    scopeType: NotificationScopeType,
    scopeId: string,
    patch: { level?: NotificationLevel; mute?: MuteDuration },
  ): Promise<boolean> => {
    if (!userId) return false;
    const key = settingKey(scopeType, scopeId);
    const prev = settingsRef.current[key];
    const next: NotificationSetting = {
      scope_type: scopeType,
      scope_id: scopeId,
      level: patch.level ?? prev?.level ?? 'mentions',
      muted_until: patch.mute !== undefined ? muteUntil(patch.mute, Date.now()) : prev?.muted_until ?? null,
    };
    setSettings(s => ({ ...s, [key]: next }));
    const { error } = await supabase
      .from('notification_settings')
      .upsert({ user_id: userId, ...next }, { onConflict: 'user_id,scope_type,scope_id' });
    if (error) {
      console.error('[notifications] settings save failed:', error.message);
      setSettings(s => {
        const copy = { ...s };
        if (prev) copy[key] = prev; else delete copy[key];
        return copy;
      });
      return false;
    }
    return true;
  }, [userId]);

  /** Removes the row so the scope falls back to its parent / default. */
  const reset = useCallback(async (scopeType: NotificationScopeType, scopeId: string): Promise<boolean> => {
    if (!userId) return false;
    const key = settingKey(scopeType, scopeId);
    const prev = settingsRef.current[key];
    setSettings(s => { const c = { ...s }; delete c[key]; return c; });
    const { error } = await supabase
      .from('notification_settings')
      .delete()
      .eq('user_id', userId).eq('scope_type', scopeType).eq('scope_id', scopeId);
    if (error) {
      if (prev) setSettings(s => ({ ...s, [key]: prev }));
      return false;
    }
    return true;
  }, [userId]);

  return useMemo(() => ({ settings, loaded, update, reset }), [settings, loaded, update, reset]);
}
