import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { purgeUserLocalData } from '@/lib/sessionCleanup';
import { clearEvents } from '@/lib/diagnostics';
import { resetAttachmentsStore } from '@/hooks/useAttachments';
import { _resetLinkPreviewCache } from '@/hooks/useLinkPreview';
import { friendlyError, imageExtension, IMAGE_EXTENSIONS, withCacheBust } from '@/lib/errors';
import type { User, Session } from '@supabase/supabase-js';
import type { Profile, ProfileUpdate } from '@/types/database';

interface AuthUser {
  id: string;
  email: string;
  username: string;
  discriminator: string;
  avatarUrl?: string;
  bannerUrl?: string;
}

interface AuthState {
  user: AuthUser | null;
  /** Ligne complete de la table profiles (source de verite pour avatar, banniere, bio, statut...). */
  profile: Profile | null;
  session: Session | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<{ error?: string }>;
  register: (email: string, password: string, username: string) => Promise<{ error?: string }>;
  logout: () => Promise<void>;
  /** Recharge la ligne profiles depuis la base et met a jour toute l'interface. */
  refreshProfile: () => Promise<Profile | null>;
  /** Met a jour le profil (colonnes autorisees) puis rafraichit le contexte. */
  updateProfile: (patch: ProfileUpdate) => Promise<{ profile?: Profile; error?: string }>;
}

/** In-memory per-user caches (attachments, link previews, diagnostics, toasts) are emptied when the session ends. */
function clearSessionCaches() {
  try { resetAttachmentsStore(); } catch { /* ignore */ }
  try { _resetLinkPreviewCache(); } catch { /* ignore */ }
  try { clearEvents(); } catch { /* ignore */ }
  try { toast.dismiss(); } catch { /* ignore */ }
}

const AuthContext = createContext<AuthState | null>(null);

function mapUser(user: User, profile: Profile | null): AuthUser {
  return {
    id: user.id,
    email: user.email ?? '',
    username: profile?.username ?? user.user_metadata?.username ?? 'User',
    discriminator: profile?.discriminator ?? '0000',
    avatarUrl: profile ? profile.avatar_url ?? undefined : user.user_metadata?.avatar_url,
    bannerUrl: profile?.banner_url ?? undefined,
  };
}

async function fetchProfileRow(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
  if (error) {
    console.error('[auth] profile fetch failed:', error.message);
    return null;
  }
  return (data as Profile | null) ?? null;
}

// ---------------------------------------------------------------- STORAGE

const BUCKET = 'avatars';

/**
 * Envoie une image dans le bucket public "avatars" sous `${userId}/${baseName}.${ext}`
 * (la policy RLS impose que le premier dossier soit auth.uid()). Retourne l'URL publique
 * avec ?v=timestamp pour contourner le cache, puis supprime les anciennes variantes
 * d'extension du meme fichier.
 */
export async function uploadPublicImage(userId: string, baseName: string, file: File): Promise<string> {
  const ext = imageExtension(file);
  const path = `${userId}/${baseName}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
    upsert: true,
    contentType: file.type,
    cacheControl: '3600',
  });
  if (error) throw error;

  // Nettoyage best-effort des anciennes extensions (ex: avatar.png quand on envoie avatar.webp)
  const stale = IMAGE_EXTENSIONS.filter(e => e !== ext).map(e => `${userId}/${baseName}.${e}`);
  void supabase.storage.from(BUCKET).remove(stale).catch(() => undefined);

  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  return withCacheBust(data.publicUrl);
}

/** Supprime (best-effort) toutes les variantes d'un fichier image du bucket. */
export async function removePublicImage(userId: string, baseName: string): Promise<void> {
  const paths = IMAGE_EXTENSIONS.map(e => `${userId}/${baseName}.${e}`);
  const { error } = await supabase.storage.from(BUCKET).remove(paths);
  if (error) console.warn('[storage] cleanup failed:', error.message);
}

// ---------------------------------------------------------------- PROVIDER

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const userIdRef = useRef<string | null>(null);

  useEffect(() => {
    const apply = (s: Session | null) => {
      setSession(s);
      setAuthUser(prev => (prev && s?.user && prev.id === s.user.id ? s.user : s?.user ?? null));
      userIdRef.current = s?.user?.id ?? null;
      if (!s?.user) setProfile(null);
      setIsLoading(false);
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'SIGNED_OUT') clearSessionCaches();
      apply(s);
    });
    supabase.auth.getSession().then(({ data: { session: s } }) => apply(s));
    return () => subscription.unsubscribe();
  }, []);

  // Charge la ligne profiles quand l'identite change (pas a chaque refresh de token).
  const userId = authUser?.id ?? null;
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      let row = await fetchProfileRow(userId);
      // le trigger handle_new_user peut avoir un leger retard juste apres l'inscription
      if (!row) {
        await new Promise(r => setTimeout(r, 800));
        row = await fetchProfileRow(userId);
      }
      if (!cancelled && row && userIdRef.current === userId) setProfile(row);
    })();
    return () => { cancelled = true; };
  }, [userId]);

  const refreshProfile = useCallback(async () => {
    const id = userIdRef.current;
    if (!id) return null;
    const row = await fetchProfileRow(id);
    if (row && userIdRef.current === id) setProfile(row);
    return row;
  }, []);

  const updateProfile = useCallback(async (patch: ProfileUpdate) => {
    const id = userIdRef.current;
    if (!id) return { error: 'You are not signed in.' };
    const { data, error } = await supabase
      .from('profiles')
      .update(patch)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) return { error: friendlyError(error) };
    if (!data) return { error: 'Your profile could not be updated (no matching row or permission denied).' };
    setProfile(data as Profile);
    return { profile: data as Profile };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return { error: error.message };
    return {};
  }, []);

  const register = useCallback(async (email: string, password: string, username: string) => {
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { username } },
    });
    if (error) return { error: error.message };
    return {};
  }, []);

  const logout = useCallback(async () => {
    // Explicit sign-out: also drop unsent drafts and read markers stored in this browser profile.
    purgeUserLocalData();
    await supabase.auth.signOut();
  }, []);

  const user = useMemo(
    () => (authUser ? mapUser(authUser, profile) : null),
    [authUser, profile],
  );

  const value = useMemo<AuthState>(() => ({
    user,
    profile,
    session,
    isAuthenticated: !!session,
    isLoading,
    login,
    register,
    logout,
    refreshProfile,
    updateProfile,
  }), [user, profile, session, isLoading, login, register, logout, refreshProfile, updateProfile]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};
