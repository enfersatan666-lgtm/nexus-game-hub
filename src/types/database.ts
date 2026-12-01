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
