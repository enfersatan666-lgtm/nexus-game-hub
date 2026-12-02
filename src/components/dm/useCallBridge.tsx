import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { Phone, PhoneOff } from 'lucide-react';
import { useApp } from '@/contexts/AppContext';
import { useAuth } from '@/contexts/AuthContext';
import { useVoiceSession } from '@/components/voice/useVoiceSession';
import { voiceSession } from '@/components/voice/voiceSession';
import { useGroupConversations } from '@/hooks/useGroupDMs';
import {
  RING_TTL_MS, createRingLimiter, groupSelectionId, isCallRoom, isFreshRing, ringTargetsMe, type RingMessage,
} from '@/lib/webrtc/dmCall';
import { supabase } from '@/lib/supabase';
import { verifyRingCaller } from './ringTrust';
import { enterCallRoom, leaveCall, type CallSelf } from './callActions';
import { IncomingCallToast } from './IncomingCallToast';
import { listenForRings } from './ringTransport';

/* Several components call useDMConversations; only the first mounted one (the "leader") owns the listener and toasts. */
const instances: symbol[] = [];
const subs = new Set<() => void>();
const notify = () => subs.forEach(l => l());
const subscribe = (l: () => void) => { subs.add(l); return () => { subs.delete(l); }; };

function useIsLeader(): boolean {
  const id = useRef(Symbol('call-bridge')).current;
  useEffect(() => {
    instances.push(id);
    notify();
    return () => {
      const i = instances.indexOf(id);
      if (i >= 0) instances.splice(i, 1);
      notify();
    };
  }, [id]);
  return useSyncExternalStore(subscribe, () => instances[0] === id);
}

const ACTIVE_CALL_TOAST = 'dm-active-call';
const ringToastId = (room: string) => `ring:${room}`;

/** Where a call room lives: a user id (1:1) or `group:<id>` (the key DirectMessagesPage uses for its selection). */
function selectionForRoom(room: string, selfId: string): string | null {
  const conv = room.slice(3);
  if (conv.includes('_')) return conv.split('_').find(id => id !== selfId) ?? null;
  return conv ? groupSelectionId(conv) : null;
}

/**
 * App-wide plumbing for private calls: listens for rings on `user:<me>`, shows the incoming-call banner,
 * and keeps a small "in call" toast while the user is away from the conversation.
 * Mounted through useDMConversations (always used by the server sidebar).
 */
export function useCallBridge() {
  const leader = useIsLeader();
  const { user } = useAuth();
  const app = useApp();
  const { groups } = useGroupConversations();
  const voice = useVoiceSession();
  const uid = user?.id ?? '';

  const ctx = useRef({ app, groups, user, profile: app.currentUserProfile });
  ctx.current = { app, groups, user, profile: app.currentUserProfile };
  const ringFrom = useRef(new Map<string, string>()); // room -> caller id of the live ring toast
  const limiter = useRef(createRingLimiter()).current;

  const selfOf = (): CallSelf | null => {
    const { user: u, profile } = ctx.current;
    if (!u) return null;
    return { id: u.id, username: profile?.username ?? u.username, avatarUrl: profile?.avatar_url ?? u.avatarUrl ?? null };
  };

  const accept = async (ring: RingMessage) => {
    const self = selfOf();
    if (!self) return;
    const a = ctx.current.app;
    a.setSelectedDMUser(ring.kind === 'group' && ring.groupId ? groupSelectionId(ring.groupId) : ring.from.id);
    await enterCallRoom(ring.room, self, !!a.activeVoiceChannelId, () => a.setActiveVoiceChannel(null));
  };

  // 1) incoming rings
  useEffect(() => {
    if (!leader || !uid) return;
    const stop = listenForRings(
      uid,
      ring => {
        const myGroups = new Set(ctx.current.groups.map(g => g.id));
        if (!isFreshRing(ring, Date.now()) || !ringTargetsMe(ring, uid, myGroups)) return;
        if (ringFrom.current.has(ring.room)) return; // already ringing
        if (ring.room === voiceSession.channelId) return; // already in that call
        if (!limiter.allow(ring, Date.now(), ringFrom.current.size)) return; // spam / replay
        const id = ringToastId(ring.room);
        ringFrom.current.set(ring.room, ring.from.id); // reserved while the caller is being verified
        const group = ring.kind === 'group' ? ctx.current.groups.find(g => g.id === ring.groupId) : undefined;
        const members = group?.members.map(m => m.user_id);
        void verifyRingCaller(supabase, uid, ring, members).then(caller => {
          if (!caller || ringFrom.current.get(ring.room) !== ring.from.id) {
            if (!caller) ringFrom.current.delete(ring.room);
            return;
          }
          // Identity shown to the user comes from the database, never from the broadcast payload.
          const trusted: RingMessage = {
            ...ring,
            from: { id: caller.id, username: caller.username, avatarUrl: caller.avatarUrl },
            groupName: group ? group.name : null,
          };
          const done = () => { ringFrom.current.delete(ring.room); toast.dismiss(id); };
          toast.custom(
            () => <IncomingCallToast ring={trusted} onAccept={() => { done(); void accept(trusted); }} onDecline={done} />,
            { id, duration: RING_TTL_MS, onAutoClose: () => ringFrom.current.delete(ring.room), onDismiss: () => ringFrom.current.delete(ring.room) },
          );
        });
      },
      cancel => {
        if (ringFrom.current.get(cancel.room) !== cancel.from) return;
        ringFrom.current.delete(cancel.room);
        toast.dismiss(ringToastId(cancel.room));
      },
    );
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leader, uid]);

  // 2) "in call" reminder when the call is not on screen
  const inRoom = isCallRoom(voice.channelId) ? voice.channelId : null;
  const callSelection = inRoom ? selectionForRoom(inRoom, uid) : null;
  const onScreen = app.appView === 'dms' && app.selectedDMUserId === callSelection;
  useEffect(() => {
    if (!leader) return;
    if (!inRoom || onScreen || !callSelection) { toast.dismiss(ACTIVE_CALL_TOAST); return; }
    toast.custom(
      () => (
        <div role="status" className="flex items-center gap-3 rounded-xl border border-primary/50 bg-popover px-3 py-2 shadow-lg w-[320px] max-w-[calc(100vw-2rem)]">
          <span className="w-2 h-2 rounded-full bg-primary animate-nexus-glow-pulse flex-shrink-0" aria-hidden />
          <span className="text-xs text-foreground flex-1 min-w-0 truncate">In a private call</span>
          <button
            type="button"
            onClick={() => ctx.current.app.setSelectedDMUser(callSelection)}
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-border text-[11px] hover:border-primary/50 hover:text-primary transition-colors"
          >
            <Phone className="w-3 h-3" /> Return
          </button>
          <button
            type="button"
            onClick={() => leaveCall(uid)}
            aria-label="Leave call"
            className="inline-flex items-center gap-1 h-7 px-2.5 rounded-md border border-destructive/50 text-destructive text-[11px] hover:bg-destructive hover:text-destructive-foreground transition-colors"
          >
            <PhoneOff className="w-3 h-3" /> Leave
          </button>
        </div>
      ),
      { id: ACTIVE_CALL_TOAST, duration: Infinity },
    );
  }, [leader, inRoom, onScreen, callSelection, uid]);

  useEffect(() => {
    if (!leader) return;
    return () => { toast.dismiss(ACTIVE_CALL_TOAST); };
  }, [leader]);
}
