export interface Profile {
  id: string;
  username: string;
  discriminator: string;
  avatar_url: string | null;
  banner_url: string | null;
  bio: string | null;
  pronouns: string | null;
  status: 'online' | 'idle' | 'dnd' | 'offline';
  custom_status: string | null;
  created_at: string;
}

export type PresenceStatus = Profile['status'];

/** Colonnes de profiles modifiables par le client (cf. GRANT UPDATE dans 0001_init.sql). */
export type ProfileUpdate = Partial<
  Pick<Profile, 'username' | 'avatar_url' | 'banner_url' | 'bio' | 'pronouns' | 'status' | 'custom_status'>
>;

export interface ServerInvite {
  id: string;
  server_id: string;
  code: string;
  creator_id: string;
  expires_at: string | null;
  max_uses: number | null;
  uses: number;
  created_at: string;
}

export interface ServerRow {
  id: string;
  name: string;
  icon_url: string | null;
  owner_id: string;
  created_at: string;
}

export type MemberRole = 'owner' | 'admin' | 'moderator' | 'member';

export interface ServerMember {
  id: string;
  server_id: string;
  user_id: string;
  role: MemberRole;
  joined_at: string;
}

export interface MemberWithProfile extends ServerMember {
  profiles: Pick<Profile, 'username' | 'discriminator' | 'avatar_url' | 'status'> | null;
}

export interface ChannelRow {
  id: string;
  server_id: string;
  name: string;
  type: 'text' | 'voice' | 'announcement';
  topic: string | null;
  position: number;
  created_at: string;
}

export interface MessageRow {
  id: string;
  channel_id: string;
  user_id: string;
  content: string;
  edited: boolean;
  created_at: string;
}

export interface MessageWithProfile extends MessageRow {
  profiles: Pick<Profile, 'username' | 'discriminator' | 'avatar_url' | 'status'> | null;
}

/* ------------------------------------------------------------------ */
/* Migration 0003 : roles, permissions, epingles, reactions, emojis    */
/* Les colonnes bigint (permissions, allow, deny) arrivent en number.  */
/* ------------------------------------------------------------------ */

export interface ServerRole {
  id: string;
  server_id: string;
  name: string;
  color: string | null; // '#rrggbb'
  position: number; // higher = more power; the default role is 0
  permissions: number; // bitfield, see src/lib/permissionBits.ts
  hoist: boolean;
  is_default: boolean; // the @everyone role
  created_at: string;
}

/** Colonnes de server_roles modifiables par le client (GRANT UPDATE dans 0003). */
export type ServerRoleUpdate = Partial<Pick<ServerRole, 'name' | 'color' | 'position' | 'permissions' | 'hoist'>>;

/** Assignation d'un role a un membre (table member_roles). Distinct de l'union MemberRole. */
export interface MemberRoleRow {
  server_id: string;
  user_id: string;
  role_id: string;
}

export interface ChannelOverwrite {
  id: string;
  channel_id: string;
  target_type: 'role' | 'member';
  target_id: string; // role id or user id
  allow: number;
  deny: number;
}

export interface PinnedMessage {
  id: string;
  channel_id: string;
  message_id: string;
  pinned_by: string;
  created_at: string;
}

export interface MessageReaction {
  id: string;
  message_id: string;
  user_id: string;
  emoji: string; // unicode char(s) or 'custom:<server_emojis.id>'
  created_at: string;
}

export interface ServerEmoji {
  id: string;
  server_id: string;
  name: string; // [a-z0-9_]{2,32}
  image_url: string;
  created_by: string | null;
  created_at: string;
}
