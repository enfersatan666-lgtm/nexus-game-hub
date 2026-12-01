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
  // 0004 / 0005 (optional: absent until the migrations are applied)
  activity?: string | null;
  accent_color?: string | null; // '#rrggbb'
  links?: ProfileLink[];
  badges?: string[]; // NOT client-writable
  tier?: 'free' | 'plus' | 'pro'; // NOT client-writable (maintained from subscriptions)
}

export type PresenceStatus = Profile['status'];

/** Colonnes de profiles modifiables par le client (cf. GRANT UPDATE dans 0001_init.sql). */
export type ProfileUpdate = Partial<
  Pick<
    Profile,
    'username' | 'avatar_url' | 'banner_url' | 'bio' | 'pronouns' | 'status' | 'custom_status' | 'activity' | 'accent_color' | 'links'
  >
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
  welcome_title?: string | null;
  welcome_message?: string | null;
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
  category_id?: string | null;
}

export interface MessageRow {
  id: string;
  channel_id: string;
  user_id: string;
  content: string;
  edited: boolean;
  created_at: string;
  reply_to?: string | null;
  thread_root_id?: string | null;
  mentioned_user_ids?: string[];
  mentioned_role_ids?: string[];
  mention_everyone?: boolean;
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

// ---------------------------------------------------------------- 0004 / 0005 (docs/schema-0004.md)
export interface ChannelCategory { id: string; server_id: string; name: string; position: number; created_at: string }
export interface MessageAttachment {
  id: string; message_id: string; channel_id: string; user_id: string; url: string; file_name: string;
  mime: string; size_bytes: number; width: number | null; height: number | null; created_at: string;
}
export interface ChannelRead { user_id: string; channel_id: string; last_read_at: string }
export interface AuditLogEntry {
  id: string; server_id: string; actor_id: string | null; action: string; target_type: string | null;
  target_id: string | null; details: Record<string, unknown>; created_at: string;
}
export interface ServerBan { server_id: string; user_id: string; banned_by: string | null; reason: string | null; created_at: string }
export interface ServerTimeout { server_id: string; user_id: string; until: string; set_by: string | null; reason: string | null; created_at: string }
export interface MessageReport {
  id: string; message_id: string; channel_id: string; server_id: string; reporter_id: string; reason: string;
  status: 'open' | 'resolved' | 'dismissed'; handled_by: string | null; created_at: string;
}
export interface NotificationSetting {
  user_id: string; scope_type: 'server' | 'channel'; scope_id: string; level: 'all' | 'mentions' | 'none'; muted_until: string | null;
}
export interface DmGroup { id: string; name: string | null; owner_id: string; created_at: string }
export interface DmGroupMember { group_id: string; user_id: string; joined_at: string }
export interface GroupMessage { id: string; group_id: string; sender_id: string; content: string; created_at: string }
export interface LinkPreview { url_hash: string; url: string; title: string | null; description: string | null; image_url: string | null; site_name: string | null; fetched_at: string }
export interface Subscription {
  user_id: string; stripe_customer_id: string | null; stripe_subscription_id: string | null; tier: 'plus' | 'pro';
  status: string; current_period_end: string | null; cancel_at_period_end: boolean; updated_at: string;
}
export interface ProfileLink { label: string; url: string }
export interface UnreadCount { channel_id: string; unread: number; mentions: number }
export interface SearchHit {
  id: string; channel_id: string; user_id: string; content: string; created_at: string; username: string; avatar_url: string | null;
}
