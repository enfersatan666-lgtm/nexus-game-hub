/**
 * "X is typing…" over Supabase Realtime broadcast on channel `typing:<channelId>` (no database).
 *
 *   const { typingUsers, notifyTyping } = useTyping(channelId);
 *   notifyTyping()  -> call on every composer keystroke; sends at most 1 event / 3 s
 *   typingUsers     -> people (never me) who sent an event in the last 5 s
 */
import { PRIVATE_CHANNELS } from '@/lib/realtimePrivate';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';

export const TYPING_THROTTLE_MS = 3000;
export const TYPING_EXPIRE_MS = 5000;
export const TYPING_MAX_USERS = 20;

/** Name of a typing peer (untrusted): control / bidi characters removed, at most 40 characters, null when empty. */
export function sanitizeTypingName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const t = raw.slice(0, 200).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  return t || null;
}

export interface TypingUser { id: string; username: string }

export function useTyping(channelId: string | null): {
  typingUsers: TypingUser[];
  notifyTyping: () => void;
} {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const username = user?.username ?? '';
  const [typing, setTyping] = useState<Map<string, { username: string; expiresAt: number }>>(new Map());
  const chRef = useRef<RealtimeChannel | null>(null);
  const readyRef = useRef(false);
  const lastSentRef = useRef(0);
  const identityRef = useRef({ userId, username });
  identityRef.current = { userId, username };

  useEffect(() => {
    setTyping(new Map());
    lastSentRef.current = 0;
    readyRef.current = false;
    if (!channelId) return;

    const ch = supabase.channel(`typing:${channelId}`, { config: { broadcast: { self: false }, private: PRIVATE_CHANNELS } });
    chRef.current = ch;
    ch.on('broadcast', { event: 'typing' }, ({ payload }) => {
      const p = payload as { id?: unknown; username?: unknown } | null;
      if (!p || typeof p.id !== 'string' || p.id.length === 0 || p.id.length > 80) return;
      if (p.id === identityRef.current.userId) return;
      const name = sanitizeTypingName(p.username);
      if (!name) return;
      const entry = { username: name, expiresAt: Date.now() + TYPING_EXPIRE_MS };
      setTyping(prev => {
        // Anyone can publish on `typing:<channelId>`: cap the table so a flood of fake ids cannot grow it without bound.
        if (!prev.has(p.id as string) && prev.size >= TYPING_MAX_USERS) return prev;
        return new Map(prev).set(p.id as string, entry);
      });
    }).subscribe(status => { readyRef.current = status === 'SUBSCRIBED'; });

    return () => {
      readyRef.current = false;
      chRef.current = null;
      void supabase.removeChannel(ch);
    };
  }, [channelId]);

  // Expire entries: wake up exactly when the next one is due
  useEffect(() => {
    if (typing.size === 0) return;
    const next = Math.min(...[...typing.values()].map(t => t.expiresAt));
    const t = setTimeout(() => {
      const now = Date.now();
      setTyping(prev => {
        const kept = new Map([...prev].filter(([, v]) => v.expiresAt > now));
        return kept.size === prev.size ? prev : kept;
      });
    }, Math.max(0, next - Date.now()) + 20);
    return () => clearTimeout(t);
  }, [typing]);

  const notifyTyping = useCallback(() => {
    const ch = chRef.current;
    const { userId: uid, username: name } = identityRef.current;
    if (!ch || !readyRef.current || !uid) return;
    const now = Date.now();
    if (now - lastSentRef.current < TYPING_THROTTLE_MS) return;
    lastSentRef.current = now;
    void ch.send({ type: 'broadcast', event: 'typing', payload: { id: uid, username: name } });
  }, []);

  const typingUsers: TypingUser[] = [...typing].map(([id, v]) => ({ id, username: v.username }));
  return { typingUsers, notifyTyping };
}
