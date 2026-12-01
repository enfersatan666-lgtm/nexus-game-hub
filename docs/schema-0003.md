# Schema contract — migration 0003 (roles, permissions, pins, reactions, emojis)

All UI code is written against this contract. Migration: `supabase/migrations/0003_roles_permissions.sql`.
Permission bits: `src/lib/permissionBits.ts` (must equal SQL `perm_bit`).

## Tables (public schema, all RLS enabled, all in `supabase_realtime`)

- `server_roles(id uuid pk, server_id uuid fk servers, name text 1..32, color text null  -- '#rrggbb', position int  -- higher = more power, permissions bigint default 0, hoist bool default false, is_default bool default false  -- the @everyone role, created by trigger for every server, cannot be deleted, created_at)`
- `member_roles(server_id uuid, user_id uuid, role_id uuid fk server_roles, pk(role_id, user_id))`
- `channel_overwrites(id uuid pk, channel_id uuid fk channels, target_type text check in ('role','member'), target_id uuid  -- role id or user id, allow bigint default 0, deny bigint default 0, unique(channel_id, target_type, target_id))`
- `pinned_messages(id uuid pk, channel_id uuid fk channels, message_id uuid unique fk messages on delete cascade, pinned_by uuid fk profiles, created_at)`
- `message_reactions(id uuid pk, message_id uuid fk messages on delete cascade, user_id uuid fk profiles, emoji text  -- unicode char(s) OR 'custom:<server_emojis.id>', created_at, unique(message_id, user_id, emoji))`
- `server_emojis(id uuid pk, server_id uuid fk servers, name text  -- [a-z0-9_]{2,32}, unique per server, image_url text, created_by uuid, created_at)`
- Existing `server_members.role` ('owner'|'admin'|'moderator'|'member') stays as the BASE role. owner/admin are treated as ADMINISTRATOR; moderator gets MANAGE_MESSAGES|KICK_MEMBERS|CREATE_INVITES on top of @everyone.

## Functions (security definer, STABLE, `search_path = public`, execute for `authenticated`)

- `perm_bit(name text) returns bigint`
- `server_permissions(sid uuid, uid uuid default auth.uid()) returns bigint`  -- base: legacy role + @everyone + all member_roles OR'd
- `channel_permissions(cid uuid, uid uuid default auth.uid()) returns bigint`  -- applies overwrites: @everyone role overwrite, then role overwrites (OR'd allow / OR'd deny), then member overwrite
- `has_server_perm(sid uuid, bit bigint) returns boolean`
- `has_channel_perm(cid uuid, bit bigint) returns boolean`

Client can call them via `supabase.rpc('channel_permissions', { cid })` (returns number) or compute locally from the rows with `applyOverwrites`.

## RLS changes
- `channels`: select requires member AND `VIEW_CHANNELS` on that channel (private channels). Insert/update/delete require `MANAGE_CHANNELS`.
- `messages`: select requires VIEW_CHANNELS; insert requires SEND_MESSAGES (and author = self); delete own OR MANAGE_MESSAGES.
- `voice_presence`: insert requires CONNECT.
- `server_roles` / `member_roles` / `channel_overwrites`: readable by members; writes require MANAGE_ROLES (roles) / MANAGE_CHANNELS (overwrites); a user can never grant a role/permission above their own (position check; non-admins cannot set ADMINISTRATOR); the default role cannot be deleted.
- `pinned_messages`: read with VIEW_CHANNELS; insert/delete require MANAGE_MESSAGES.
- `message_reactions`: read with VIEW_CHANNELS of the message's channel; insert requires ADD_REACTIONS and user_id = self; delete own.
- `server_emojis`: read by members; write requires MANAGE_EMOJIS. Images are stored in bucket `avatars` under `${uid}/emoji-<id>.<ext>`.

## Client hooks (contract)
- `src/hooks/usePermissions.ts`: `useServerPermissions(serverId): { perms: number; can: (bit:number)=>boolean; loading: boolean }` and `useChannelPermissions(serverId, channelId): same shape`. Admin/owner => all bits.
- `src/hooks/useRoles.ts` (roles CRUD + assignments), `src/hooks/useEmojis.ts` (custom emojis), `src/hooks/useReactions.ts`, `src/hooks/usePins.ts`.
