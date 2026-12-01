// STUB — implemented by the Messaging agent. Contract: docs/schema-0004.md.
export interface UnreadMap { [channelId: string]: { unread: number; mentions: number } }

export function useUnread(_serverId: string | null): {
  byChannel: UnreadMap;
  markRead: (channelId: string) => Promise<void>;
  totalMentions: number;
} {
  return { byChannel: {}, markRead: async () => undefined, totalMentions: 0 };
}
