import { toast } from 'sonner';
import { voiceSession } from '@/components/voice/voiceSession';
import { leaveVoiceChannel } from '@/hooks/useVoicePresence';
import {
  CANCEL_EVENT, RING_EVENT, callRoomId, pairConversationId, type CancelMessage, type RingMessage,
} from '@/lib/webrtc/dmCall';
import { sendToUsers } from './ringTransport';

export interface CallSelf { id: string; username: string; avatarUrl: string | null }

/** What a conversation needs to start or join a call. */
export interface CallTarget {
  kind: 'dm' | 'group';
  /** 1:1: stable id of the sorted pair; group: the group id. */
  conversationId: string;
  /** Everyone else in the conversation (they are rung). */
  targets: string[];
  groupId: string | null;
  groupName: string | null;
}

export const dmCallTarget = (selfId: string, otherId: string): CallTarget => ({
  kind: 'dm', conversationId: pairConversationId(selfId, otherId), targets: [otherId], groupId: null, groupName: null,
});
export const groupCallTarget = (groupId: string, groupName: string | null, memberIds: string[], selfId: string): CallTarget => ({
  kind: 'group', conversationId: groupId, targets: memberIds.filter(id => id !== selfId), groupId, groupName,
});

/** Calls I started and that nobody may have answered yet: used to withdraw the ring when I hang up. */
const outgoing = new Map<string, string[]>();

/**
 * Joins the voice room of a private call. Leaves a server voice channel first (its presence row is cleaned by
 * leaveVoiceChannel); a DM call never writes to voice_presence.
 */
export async function enterCallRoom(room: string, self: CallSelf, inServerVoice: boolean, clearActiveVoice: () => void) {
  if (inServerVoice) {
    await leaveVoiceChannel(self.id);
    clearActiveVoice();
  }
  voiceSession.setPermissions({ canSpeak: true, canVideo: true });
  voiceSession.join({ channelId: room, userId: self.id, username: self.username, avatarUrl: self.avatarUrl });
}

export async function startCall(target: CallTarget, self: CallSelf, inServerVoice: boolean, clearActiveVoice: () => void) {
  const room = callRoomId(target.conversationId);
  await enterCallRoom(room, self, inServerVoice, clearActiveVoice);
  outgoing.set(room, target.targets);
  const ring: RingMessage = {
    t: 'ring', room, kind: target.kind, from: { id: self.id, username: self.username, avatarUrl: self.avatarUrl },
    groupId: target.groupId, groupName: target.groupName, ts: Date.now(),
  };
  const res = await sendToUsers(target.targets, RING_EVENT, ring, true);
  if (res.sent.length === 0) {
    toast.message(target.kind === 'dm' ? 'They are offline, so nobody was notified.' : 'Nobody in this group is online, so nobody was notified.');
  } else if (res.failed.length > 0 || res.offline.length > 0) {
    toast.message(`Ringing ${res.sent.length} ${res.sent.length === 1 ? 'person' : 'people'}. The others are offline.`);
  }
}

export function leaveCall(self: string) {
  const room = voiceSession.channelId;
  voiceSession.leave();
  if (!room) return;
  const targets = outgoing.get(room);
  outgoing.delete(room);
  if (targets && targets.length > 0) {
    const cancel: CancelMessage = { t: 'cancel', room, from: self, ts: Date.now() };
    void sendToUsers(targets, CANCEL_EVENT, cancel, false);
  }
}
