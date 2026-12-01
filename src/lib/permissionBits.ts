/**
 * Permission bits shared by the UI and documented in docs/schema-0003.md.
 * Values MUST match the SQL function public.perm_bit(name) in migration 0003.
 * Stored as bigint in Postgres; kept as number here (all bits < 2^31).
 */
export const PERM = {
  VIEW_CHANNELS: 1 << 0,
  SEND_MESSAGES: 1 << 1,
  MANAGE_MESSAGES: 1 << 2, // delete others' messages, pin/unpin
  MANAGE_CHANNELS: 1 << 3,
  MANAGE_ROLES: 1 << 4,
  MANAGE_SERVER: 1 << 5,
  KICK_MEMBERS: 1 << 6,
  CREATE_INVITES: 1 << 7,
  ADD_REACTIONS: 1 << 8,
  MANAGE_EMOJIS: 1 << 9,
  CONNECT: 1 << 10, // join voice channels
  SPEAK: 1 << 11,
  VIDEO: 1 << 12, // camera + screen share
  ADMINISTRATOR: 1 << 13, // bypasses every check and channel override
} as const;

export type PermName = keyof typeof PERM;

export const ALL_PERMS = Object.values(PERM).reduce((a, b) => a | b, 0);

export const DEFAULT_EVERYONE_PERMS =
  PERM.VIEW_CHANNELS | PERM.SEND_MESSAGES | PERM.ADD_REACTIONS | PERM.CREATE_INVITES |
  PERM.CONNECT | PERM.SPEAK | PERM.VIDEO;

export const PERM_LABELS: Record<PermName, { label: string; description: string; group: 'General' | 'Text' | 'Voice' | 'Admin' }> = {
  VIEW_CHANNELS: { label: 'View channels', description: 'See channels and read their history.', group: 'General' },
  SEND_MESSAGES: { label: 'Send messages', description: 'Post messages in text channels.', group: 'Text' },
  MANAGE_MESSAGES: { label: 'Manage messages', description: "Delete other people's messages and pin messages.", group: 'Text' },
  ADD_REACTIONS: { label: 'Add reactions', description: 'React to messages with emojis.', group: 'Text' },
  MANAGE_CHANNELS: { label: 'Manage channels', description: 'Create, edit and delete channels and their permissions.', group: 'Admin' },
  MANAGE_ROLES: { label: 'Manage roles', description: 'Create and edit roles below your own and assign them.', group: 'Admin' },
  MANAGE_SERVER: { label: 'Manage server', description: 'Change the server name and icon.', group: 'Admin' },
  KICK_MEMBERS: { label: 'Kick members', description: 'Remove members from the server.', group: 'Admin' },
  CREATE_INVITES: { label: 'Create invites', description: 'Create invite links.', group: 'General' },
  MANAGE_EMOJIS: { label: 'Manage emojis', description: 'Upload and delete custom emojis.', group: 'Admin' },
  CONNECT: { label: 'Connect', description: 'Join voice channels.', group: 'Voice' },
  SPEAK: { label: 'Speak', description: 'Talk in voice channels.', group: 'Voice' },
  VIDEO: { label: 'Video & screen share', description: 'Use the camera and share the screen.', group: 'Voice' },
  ADMINISTRATOR: { label: 'Administrator', description: 'Full access. Bypasses all permission checks. Grant with care.', group: 'Admin' },
};

export const hasBit = (value: number, bit: number): boolean => (value & bit) === bit;

/** Discord-style resolution: base | allow, then & ~deny. ADMINISTRATOR short-circuits. */
export function applyOverwrites(base: number, overwrites: { allow: number; deny: number }[]): number {
  if (hasBit(base, PERM.ADMINISTRATOR)) return ALL_PERMS;
  let p = base;
  for (const o of overwrites) p = (p & ~o.deny) | o.allow;
  return p;
}
