// STUB — implemented by the Messaging agent. Contract: docs/schema-0004.md.
export function useTyping(_channelId: string | null): {
  typingUsers: { id: string; username: string }[];
  notifyTyping: () => void;
} {
  return { typingUsers: [], notifyTyping: () => undefined };
}
