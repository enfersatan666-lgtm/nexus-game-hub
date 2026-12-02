-- Nexus migration 0004: replies/threads/mentions, attachments, unread, search, categories, audit log,
-- bans, timeouts, reports, notification settings, group DMs, link previews, account export/delete.
-- Paste into Supabase > SQL Editor > New query > Run. IDEMPOTENT: safe to run more than once.
-- Contract: docs/schema-0004.md. Needs 0001-0003 (uses perm_bit, has_channel_perm, has_server_perm, ...).
-- No new permission bit: ban/timeout/reports use KICK_MEMBERS (+ hierarchy via can_kick_member),
-- audit log reads need MANAGE_SERVER (owner/admin hold every bit), announcement posting needs MANAGE_MESSAGES.
-- Operators: always write "a & (~b)" with parentheses and spaces.
--
-- ONE-SHOT (production, pins the only host accepted for attachment / avatar / banner / icon / emoji URLs):
--   alter database postgres set nexus.storage_host = 'zfeiwcidonffdghnqvhj.supabase.co';
-- The last block of this file tries to run it by itself (database 'postgres' only, only if still unset).
-- Without the setting, any *.supabase.co / *.supabase.in host is accepted.

-- ============================================================ TABLES (first: FKs below need them)

create table if not exists public.channel_categories (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists channel_categories_server_idx on public.channel_categories (server_id, position);

-- ================================================================ COLUMNS ON EXISTING TABLES

alter table public.channels add column if not exists category_id uuid
  references public.channel_categories(id) on delete set null;
create index if not exists channels_category_idx on public.channels (category_id) where category_id is not null;

alter table public.messages add column if not exists reply_to uuid references public.messages(id) on delete set null;
alter table public.messages add column if not exists thread_root_id uuid references public.messages(id) on delete cascade;
alter table public.messages add column if not exists mentioned_user_ids uuid[] not null default '{}';
alter table public.messages add column if not exists mentioned_role_ids uuid[] not null default '{}';
alter table public.messages add column if not exists mention_everyone boolean not null default false;
-- partial indexes: FK cascade / "list the replies of X" lookups; most rows have NULL here
create index if not exists messages_thread_root_idx on public.messages (thread_root_id, created_at) where thread_root_id is not null;
create index if not exists messages_reply_to_idx on public.messages (reply_to) where reply_to is not null;
-- export_my_data / account deletion cascade (messages.user_id had no index)
create index if not exists messages_user_idx on public.messages (user_id, created_at desc);

alter table public.servers add column if not exists welcome_title text;
alter table public.servers add column if not exists welcome_message text;

alter table public.profiles add column if not exists activity text;
alter table public.profiles add column if not exists accent_color text;
alter table public.profiles add column if not exists links jsonb not null default '[]'::jsonb;
alter table public.profiles add column if not exists badges text[] not null default '{}';

-- validates profiles.links: array (<= 4) of {label: text 1..32, url: https}
create or replace function public.valid_profile_links(l jsonb)
returns boolean language plpgsql immutable set search_path = public, pg_temp as $$
declare e jsonb;
begin
  if l is null or jsonb_typeof(l) <> 'array' or jsonb_array_length(l) > 4 then return false; end if;
  for e in select x from jsonb_array_elements(l) as x loop
    if jsonb_typeof(e) <> 'object' then return false; end if;
    if jsonb_typeof(e -> 'label') is distinct from 'string' or jsonb_typeof(e -> 'url') is distinct from 'string' then
      return false;
    end if;
    if char_length(e ->> 'label') not between 1 and 32 then return false; end if;
    -- NB: Postgres regex repetition counts are capped at 255, so the length is checked separately
    if char_length(e ->> 'url') > 2048 or (e ->> 'url') !~* '^https://[^[:space:]]+$' then return false; end if;
  end loop;
  return true;
end;
$$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'servers_welcome_title_len' and conrelid = 'public.servers'::regclass) then
    alter table public.servers add constraint servers_welcome_title_len
      check (welcome_title is null or char_length(welcome_title) <= 100);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'servers_welcome_message_len' and conrelid = 'public.servers'::regclass) then
    alter table public.servers add constraint servers_welcome_message_len
      check (welcome_message is null or char_length(welcome_message) <= 1000);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_activity_len' and conrelid = 'public.profiles'::regclass) then
    alter table public.profiles add constraint profiles_activity_len
      check (activity is null or char_length(activity) <= 64);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_accent_color_fmt' and conrelid = 'public.profiles'::regclass) then
    alter table public.profiles add constraint profiles_accent_color_fmt
      check (accent_color is null or accent_color ~ '^#[0-9a-fA-F]{6}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'profiles_links_valid' and conrelid = 'public.profiles'::regclass) then
    alter table public.profiles add constraint profiles_links_valid check (public.valid_profile_links(links));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'messages_mention_arrays_len' and conrelid = 'public.messages'::regclass) then
    alter table public.messages add constraint messages_mention_arrays_len
      check (cardinality(mentioned_user_ids) <= 50 and cardinality(mentioned_role_ids) <= 20) not valid;
  end if;
end;
$$;

-- ================================================================ NEW TABLES

create table if not exists public.message_attachments (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  url text not null check (char_length(url) <= 2048),
  file_name text not null check (char_length(file_name) between 1 and 200),
  mime text not null check (mime in (
    'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4', 'video/webm',
    'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'application/pdf', 'text/plain',
    'application/zip', 'application/x-zip-compressed')),
  size_bytes bigint not null check (size_bytes >= 0 and size_bytes <= 10485760),
  width int check (width is null or width > 0),
  height int check (height is null or height > 0),
  created_at timestamptz not null default now()
);
create index if not exists message_attachments_message_idx on public.message_attachments (message_id);
create index if not exists message_attachments_channel_idx on public.message_attachments (channel_id);
create index if not exists message_attachments_user_idx on public.message_attachments (user_id);

do $$
begin
  -- attachment URLs must be public URLs of the 'attachments' bucket (getPublicUrl): no tracking pixels.
  -- Drops the looser first version of the check if an earlier run created it.
  if exists (select 1 from pg_constraint where conname = 'message_attachments_url_check'
             and conrelid = 'public.message_attachments'::regclass and pg_get_constraintdef(oid) like '%https%') then
    alter table public.message_attachments drop constraint message_attachments_url_check;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'message_attachments_url_fmt'
                 and conrelid = 'public.message_attachments'::regclass) then
    alter table public.message_attachments add constraint message_attachments_url_fmt
      check (url ~ '^https://[^/[:space:]]+/storage/v1/object/public/attachments/[^[:space:]]+$');
  end if;
end;
$$;

create table if not exists public.channel_reads (
  user_id uuid not null references public.profiles(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (user_id, channel_id)
);
create index if not exists channel_reads_channel_idx on public.channel_reads (channel_id);

create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null check (action in (
    'role_create', 'role_update', 'role_delete', 'role_assign', 'role_unassign', 'channel_create',
    'channel_delete', 'category_create', 'category_delete', 'member_kick', 'member_ban', 'member_unban',
    'member_timeout', 'member_timeout_clear', 'message_delete', 'invite_create', 'invite_delete', 'server_update')),
  target_type text,
  target_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_server_idx on public.audit_log (server_id, created_at desc);
create index if not exists audit_log_actor_idx on public.audit_log (actor_id) where actor_id is not null;

create table if not exists public.server_bans (
  server_id uuid not null references public.servers(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  banned_by uuid references public.profiles(id) on delete set null,
  reason text check (reason is null or char_length(reason) <= 200),
  created_at timestamptz not null default now(),
  primary key (server_id, user_id)
);
create index if not exists server_bans_user_idx on public.server_bans (user_id);

create table if not exists public.server_timeouts (
  server_id uuid not null references public.servers(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  until timestamptz not null,
  set_by uuid references public.profiles(id) on delete set null,
  reason text check (reason is null or char_length(reason) <= 200),
  created_at timestamptz not null default now(),
  primary key (server_id, user_id)
);
create index if not exists server_timeouts_user_idx on public.server_timeouts (user_id);

create table if not exists public.message_reports (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages(id) on delete cascade,
  channel_id uuid not null references public.channels(id) on delete cascade,
  server_id uuid not null references public.servers(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (char_length(reason) between 1 and 300),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  handled_by uuid,
  created_at timestamptz not null default now(),
  unique (message_id, reporter_id)
);
create index if not exists message_reports_server_status_idx on public.message_reports (server_id, status, created_at desc);
create index if not exists message_reports_reporter_idx on public.message_reports (reporter_id);
create index if not exists message_reports_channel_idx on public.message_reports (channel_id);

create table if not exists public.notification_settings (
  user_id uuid not null references public.profiles(id) on delete cascade,
  scope_type text not null check (scope_type in ('server', 'channel')),
  scope_id uuid not null,
  level text not null default 'mentions' check (level in ('all', 'mentions', 'none')),
  muted_until timestamptz,
  primary key (user_id, scope_type, scope_id)
);

create table if not exists public.dm_groups (
  id uuid primary key default gen_random_uuid(),
  name text check (name is null or char_length(name) <= 60),
  owner_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists dm_groups_owner_idx on public.dm_groups (owner_id);

create table if not exists public.dm_group_members (
  group_id uuid not null references public.dm_groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index if not exists dm_group_members_user_idx on public.dm_group_members (user_id);

create table if not exists public.group_messages (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.dm_groups(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists group_messages_group_idx on public.group_messages (group_id, created_at);
create index if not exists group_messages_sender_idx on public.group_messages (sender_id);

create table if not exists public.link_previews (
  url_hash text primary key check (url_hash ~ '^[0-9a-f]{64}$'),
  url text not null check (char_length(url) <= 2048),
  title text,
  description text,
  image_url text,
  site_name text,
  fetched_at timestamptz not null default now()
);

alter table public.channel_categories enable row level security;
alter table public.message_attachments enable row level security;
alter table public.channel_reads enable row level security;
alter table public.audit_log enable row level security;
alter table public.server_bans enable row level security;
alter table public.server_timeouts enable row level security;
alter table public.message_reports enable row level security;
alter table public.notification_settings enable row level security;
alter table public.dm_groups enable row level security;
alter table public.dm_group_members enable row level security;
alter table public.group_messages enable row level security;
alter table public.link_previews enable row level security;

-- Full-text-ish search: trigram index so ilike '%q%' does not seq-scan. Optional (skipped if pg_trgm
-- cannot be installed): search_messages works without it, only slower.
do $$
declare v_schema text;
begin
  begin
    select n.nspname into v_schema from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'pg_trgm';
    if v_schema is null then
      if exists (select 1 from pg_namespace where nspname = 'extensions') then
        create extension if not exists pg_trgm with schema extensions;
        v_schema := 'extensions';
      else
        create extension if not exists pg_trgm;
        select n.nspname into v_schema from pg_extension e join pg_namespace n on n.oid = e.extnamespace where e.extname = 'pg_trgm';
      end if;
    end if;
    if v_schema is not null and not exists (
      select 1 from pg_indexes where schemaname = 'public' and indexname = 'messages_content_trgm_idx') then
      execute format('create index messages_content_trgm_idx on public.messages using gin (content %I.gin_trgm_ops)', v_schema);
    end if;
  exception when others then
    raise notice 'pg_trgm unavailable (%), search_messages will use a sequential scan', sqlerrm;
  end;
end;
$$;

-- ============================================================ HELPER FUNCTIONS
-- SECURITY DEFINER (bypass RLS: no policy recursion), STABLE, pinned search_path.

-- true when the caller (auth.uid()) is currently timed out in the channel's server
create or replace function public.is_channel_timed_out(cid uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from channels c
    join server_timeouts t on t.server_id = c.server_id
    where c.id = cid and t.user_id = auth.uid() and t.until > now());
$$;

-- timeout status. Looking at ANOTHER user's status needs KICK_MEMBERS in that server (else false).
create or replace function public.is_timed_out(sid uuid, uid uuid default auth.uid())
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if uid is null or sid is null then return false; end if;
  if auth.uid() is not null and uid is distinct from auth.uid()
     and (coalesce(public._server_perms(sid, auth.uid()), 0) & public.perm_bit('KICK_MEMBERS')) = 0 then
    return false;
  end if;
  return exists (select 1 from server_timeouts t where t.server_id = sid and t.user_id = uid and t.until > now());
end;
$$;

create or replace function public.channel_is_announcement(cid uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from channels c where c.id = cid and c.type = 'announcement');
$$;

-- the caller authored message mid and it lives in channel cid
create or replace function public.owns_message_in_channel(mid uuid, cid uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from messages m where m.id = mid and m.channel_id = cid and m.user_id = auth.uid());
$$;

create or replace function public.is_group_member(gid uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from dm_group_members gm where gm.group_id = gid and gm.user_id = auth.uid());
$$;

-- INTERNAL. Append an audit row. Silently skips when the server is already gone (cascade deletes).
create or replace function public._audit(sid uuid, act text, ttype text, tid uuid, det jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if sid is null or not exists (select 1 from servers s where s.id = sid) then return; end if;
  insert into audit_log (server_id, actor_id, action, target_type, target_id, details)
  values (sid, (select p.id from profiles p where p.id = auth.uid()), act, ttype, tid, coalesce(det, '{}'::jsonb));
end;
$$;

-- ============================================================ MESSAGE VALIDATION TRIGGER

create or replace function public.guard_message_refs()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_sid uuid;
  v_ch uuid;
  v_root uuid;
begin
  new.mentioned_user_ids := coalesce(new.mentioned_user_ids, '{}');
  new.mentioned_role_ids := coalesce(new.mentioned_role_ids, '{}');
  new.mention_everyone := coalesce(new.mention_everyone, false);
  -- reject absurd arrays BEFORE any lookup (the CHECK below only sees the already-truncated arrays)
  if cardinality(new.mentioned_user_ids) > 200 or cardinality(new.mentioned_role_ids) > 100 then
    raise exception 'Too many mentions';
  end if;

  if new.reply_to is not null then
    select m.channel_id into v_ch from messages m where m.id = new.reply_to;
    if v_ch is null or v_ch <> new.channel_id then
      raise exception 'reply_to must reference a message of the same channel';
    end if;
  end if;
  if new.thread_root_id is not null then
    select m.channel_id, m.thread_root_id into v_ch, v_root from messages m where m.id = new.thread_root_id;
    if v_ch is null or v_ch <> new.channel_id then
      raise exception 'thread_root_id must reference a message of the same channel';
    end if;
    -- replies to replies are flattened to the root
    if v_root is not null then new.thread_root_id := v_root; end if;
  end if;

  select c.server_id into v_sid from channels c where c.id = new.channel_id;
  if v_sid is null then return new; end if;   -- the RLS check rejects it anyway

  -- mentions: silently keep only members / non-default roles of THIS server (bounded)
  if cardinality(new.mentioned_user_ids) > 0 then
    select coalesce(array_agg(x.uid), '{}') into new.mentioned_user_ids
    from (select distinct sm.user_id as uid from server_members sm
          where sm.server_id = v_sid and sm.user_id = any (new.mentioned_user_ids) limit 50) x;
  end if;
  if cardinality(new.mentioned_role_ids) > 0 then
    select coalesce(array_agg(x.rid), '{}') into new.mentioned_role_ids
    from (select distinct r.id as rid from server_roles r
          where r.server_id = v_sid and not r.is_default and r.id = any (new.mentioned_role_ids) limit 20) x;
  end if;
  if new.mention_everyone
     and (public._channel_perms(new.channel_id, v_sid, new.user_id) & public.perm_bit('MANAGE_MESSAGES')) = 0 then
    new.mention_everyone := false;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_message_refs_trg on public.messages;
create trigger guard_message_refs_trg before insert on public.messages
  for each row execute function public.guard_message_refs();

-- a channel can only be placed in a category of its own server
create or replace function public.guard_channel_category()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.category_id is not null
     and not exists (select 1 from channel_categories k where k.id = new.category_id and k.server_id = new.server_id) then
    raise exception 'Category does not belong to this server';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_channel_category_trg on public.channels;
create trigger guard_channel_category_trg before insert or update on public.channels
  for each row execute function public.guard_channel_category();

-- attachments: consistency with the message + at most 10 per message
create or replace function public.guard_message_attachment()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_host text := substring(new.url from '^https://([^/]+)/');
  v_path text := substring(new.url from '/storage/v1/object/public/attachments/(.*)$');
  v_pin text := nullif(current_setting('nexus.storage_host', true), '');
begin
  -- the URL must be a public URL of THIS project's 'attachments' bucket, inside the author's own folder.
  -- Host: exact match with the optional database setting nexus.storage_host (custom domains / self-hosting:
  --   alter database postgres set nexus.storage_host = 'xyz.supabase.co';), else any *.supabase.co / *.supabase.in.
  -- Without this anyone could attach https://evil.example/storage/v1/object/public/attachments/x.png (tracking pixel).
  if v_path is null or v_host is null
     or (v_pin is not null and lower(v_host) <> lower(v_pin))
     or (v_pin is null and lower(v_host) !~ '^[a-z0-9-]+\.supabase\.(co|in)$')
     or split_part(v_path, '/', 1) <> new.user_id::text
     or v_path ~* '(^|/)\.\.?(/|$)|%2e|%2f|%5c|\\' then
    raise exception 'Attachment URL must point to your own folder of the attachments bucket';
  end if;
  if not exists (select 1 from messages m where m.id = new.message_id and m.channel_id = new.channel_id and m.user_id = new.user_id) then
    raise exception 'Attachment must match its message (channel and author)';
  end if;
  if (select count(*) from message_attachments a where a.message_id = new.message_id) >= 10 then
    raise exception 'A message can have at most 10 attachments';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_message_attachment_trg on public.message_attachments;
create trigger guard_message_attachment_trg before insert on public.message_attachments
  for each row execute function public.guard_message_attachment();

-- reports: handled_by is always the acting moderator, never client-chosen
create or replace function public.guard_message_report()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then return new; end if;
  if new.status is distinct from old.status then
    new.handled_by := case when new.status = 'open' then null else auth.uid() end;
  else
    new.handled_by := old.handled_by;
  end if;
  return new;
end;
$$;
drop trigger if exists guard_message_report_trg on public.message_reports;
create trigger guard_message_report_trg before update on public.message_reports
  for each row execute function public.guard_message_report();

-- profiles.badges is never client-writable (defence in depth on top of the column grants)
create or replace function public.guard_profile_badges()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if current_user in ('authenticated', 'anon') and new.badges is distinct from old.badges then
    raise exception 'badges cannot be modified by clients';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_profile_badges_trg on public.profiles;
create trigger guard_profile_badges_trg before update on public.profiles
  for each row execute function public.guard_profile_badges();

-- group DMs: when a member leaves, hand the group over (or delete it when empty)
create or replace function public.dm_group_member_removed()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_next uuid;
begin
  select gm.user_id into v_next from dm_group_members gm where gm.group_id = old.group_id order by gm.joined_at, gm.user_id limit 1;
  if v_next is null then
    delete from dm_groups g where g.id = old.group_id;
  else
    update dm_groups g set owner_id = v_next where g.id = old.group_id and g.owner_id = old.user_id;
  end if;
  return null;
end;
$$;
drop trigger if exists dm_group_member_removed_trg on public.dm_group_members;
create trigger dm_group_member_removed_trg after delete on public.dm_group_members
  for each row execute function public.dm_group_member_removed();

-- ============================================================ AUDIT LOG WRITERS
-- Only DIRECT statements are logged (pg_trigger_depth() = 1): cascades (deleting a server / channel /
-- account) would otherwise write thousands of rows. All run as definer: clients cannot forge rows.

create or replace function public.audit_server_roles()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if pg_trigger_depth() <> 1 then return null; end if;
  if tg_op = 'INSERT' then
    if not new.is_default then
      perform public._audit(new.server_id, 'role_create', 'role', new.id, jsonb_build_object('name', new.name));
    end if;
  elsif tg_op = 'UPDATE' then
    if (new.name, new.color, new.position, new.permissions, new.hoist)
       is distinct from (old.name, old.color, old.position, old.permissions, old.hoist) then
      perform public._audit(new.server_id, 'role_update', 'role', new.id,
        jsonb_build_object('name', new.name, 'old_name', old.name, 'permissions', new.permissions));
    end if;
  else
    if not old.is_default then
      perform public._audit(old.server_id, 'role_delete', 'role', old.id, jsonb_build_object('name', old.name));
    end if;
  end if;
  return null;
end;
$$;
drop trigger if exists audit_server_roles_trg on public.server_roles;
create trigger audit_server_roles_trg after insert or update or delete on public.server_roles
  for each row execute function public.audit_server_roles();

create or replace function public.audit_member_roles()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_name text;
begin
  if pg_trigger_depth() <> 1 then return null; end if;
  if tg_op = 'INSERT' then
    select r.name into v_name from server_roles r where r.id = new.role_id;
    perform public._audit(new.server_id, 'role_assign', 'member', new.user_id,
      jsonb_build_object('role_id', new.role_id, 'role', v_name));
  elsif tg_op = 'DELETE' then
    select r.name into v_name from server_roles r where r.id = old.role_id;
    perform public._audit(old.server_id, 'role_unassign', 'member', old.user_id,
      jsonb_build_object('role_id', old.role_id, 'role', v_name));
  end if;
  return null;
end;
$$;
drop trigger if exists audit_member_roles_trg on public.member_roles;
create trigger audit_member_roles_trg after insert or delete on public.member_roles
  for each row execute function public.audit_member_roles();

create or replace function public.audit_channels()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if pg_trigger_depth() <> 1 then return null; end if;
  if tg_op = 'INSERT' then
    perform public._audit(new.server_id, 'channel_create', 'channel', new.id, jsonb_build_object('name', new.name, 'type', new.type));
  else
    perform public._audit(old.server_id, 'channel_delete', 'channel', old.id, jsonb_build_object('name', old.name, 'type', old.type));
  end if;
  return null;
end;
$$;
drop trigger if exists audit_channels_trg on public.channels;
create trigger audit_channels_trg after insert or delete on public.channels
  for each row execute function public.audit_channels();

create or replace function public.audit_channel_categories()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if pg_trigger_depth() <> 1 then return null; end if;
  if tg_op = 'INSERT' then
    perform public._audit(new.server_id, 'category_create', 'category', new.id, jsonb_build_object('name', new.name));
  else
    perform public._audit(old.server_id, 'category_delete', 'category', old.id, jsonb_build_object('name', old.name));
  end if;
  return null;
end;
$$;
drop trigger if exists audit_channel_categories_trg on public.channel_categories;
create trigger audit_channel_categories_trg after insert or delete on public.channel_categories
  for each row execute function public.audit_channel_categories();

-- kick = member removed by somebody else. Leaving (actor = target) is not logged. ban_member sets
-- nexus.suppress_kick_audit so a ban is logged as member_ban only.
create or replace function public.audit_server_members()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if pg_trigger_depth() <> 1 or auth.uid() is null or auth.uid() = old.user_id then return null; end if;
  if coalesce(current_setting('nexus.suppress_kick_audit', true), '') = '1' then return null; end if;
  perform public._audit(old.server_id, 'member_kick', 'member', old.user_id,
    jsonb_build_object('username', (select p.username from profiles p where p.id = old.user_id)));
  return null;
end;
$$;
drop trigger if exists audit_server_members_trg on public.server_members;
create trigger audit_server_members_trg after delete on public.server_members
  for each row execute function public.audit_server_members();

create or replace function public.audit_server_bans()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if pg_trigger_depth() <> 1 then return null; end if;
  if tg_op = 'DELETE' then
    perform public._audit(old.server_id, 'member_unban', 'member', old.user_id,
      jsonb_build_object('username', (select p.username from profiles p where p.id = old.user_id)));
  else
    perform public._audit(new.server_id, 'member_ban', 'member', new.user_id,
      jsonb_build_object('username', (select p.username from profiles p where p.id = new.user_id), 'reason', new.reason));
  end if;
  return null;
end;
$$;
drop trigger if exists audit_server_bans_trg on public.server_bans;
create trigger audit_server_bans_trg after insert or update or delete on public.server_bans
  for each row execute function public.audit_server_bans();

create or replace function public.audit_server_timeouts()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if pg_trigger_depth() <> 1 then return null; end if;
  if tg_op = 'DELETE' then
    perform public._audit(old.server_id, 'member_timeout_clear', 'member', old.user_id,
      jsonb_build_object('username', (select p.username from profiles p where p.id = old.user_id)));
  else
    perform public._audit(new.server_id, 'member_timeout', 'member', new.user_id,
      jsonb_build_object('username', (select p.username from profiles p where p.id = new.user_id),
                         'until', new.until, 'reason', new.reason));
  end if;
  return null;
end;
$$;
drop trigger if exists audit_server_timeouts_trg on public.server_timeouts;
create trigger audit_server_timeouts_trg after insert or update or delete on public.server_timeouts
  for each row execute function public.audit_server_timeouts();

-- messages deleted by somebody else (moderation). The content is NOT copied (private channels).
create or replace function public.audit_message_delete()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_sid uuid; v_name text;
begin
  if pg_trigger_depth() <> 1 or auth.uid() is null or auth.uid() = old.user_id then return null; end if;
  select c.server_id, c.name into v_sid, v_name from channels c where c.id = old.channel_id;
  perform public._audit(v_sid, 'message_delete', 'message', old.id,
    jsonb_build_object('channel_id', old.channel_id, 'channel', v_name, 'author_id', old.user_id));
  return null;
end;
$$;
drop trigger if exists audit_message_delete_trg on public.messages;
create trigger audit_message_delete_trg after delete on public.messages
  for each row when (old.user_id is distinct from auth.uid()) execute function public.audit_message_delete();

create or replace function public.audit_server_invites()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if pg_trigger_depth() <> 1 then return null; end if;
  if tg_op = 'INSERT' then
    perform public._audit(new.server_id, 'invite_create', 'invite', new.id, jsonb_build_object('code', new.code));
  else
    perform public._audit(old.server_id, 'invite_delete', 'invite', old.id, jsonb_build_object('code', old.code));
  end if;
  return null;
end;
$$;
drop trigger if exists audit_server_invites_trg on public.server_invites;
create trigger audit_server_invites_trg after insert or delete on public.server_invites
  for each row execute function public.audit_server_invites();

create or replace function public.audit_servers()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_changed text[] := '{}';
begin
  if pg_trigger_depth() <> 1 then return null; end if;
  if new.name is distinct from old.name then v_changed := array_append(v_changed, 'name'); end if;
  if new.icon_url is distinct from old.icon_url then v_changed := array_append(v_changed, 'icon_url'); end if;
  if new.welcome_title is distinct from old.welcome_title then v_changed := array_append(v_changed, 'welcome_title'); end if;
  if new.welcome_message is distinct from old.welcome_message then v_changed := array_append(v_changed, 'welcome_message'); end if;
  if cardinality(v_changed) > 0 then
    perform public._audit(new.id, 'server_update', 'server', new.id,
      jsonb_build_object('name', new.name, 'old_name', old.name, 'changed', to_jsonb(v_changed)));
  end if;
  return null;
end;
$$;
drop trigger if exists audit_servers_trg on public.servers;
create trigger audit_servers_trg after update on public.servers
  for each row execute function public.audit_servers();

-- ============================================================ RPC: invite join (adds the ban check)
-- Copied from 0001; the only change is the ban refusal.
create or replace function public.join_server_with_invite(p_code text)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  inv server_invites%rowtype;
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Non authentifie'; end if;
  -- row lock: no max_uses overflow under concurrency
  select * into inv from server_invites where code = p_code for update;
  if not found
     or (inv.expires_at is not null and inv.expires_at <= now())
     or (inv.max_uses is not null and inv.uses >= inv.max_uses) then
    raise exception 'Invitation invalide ou expiree';
  end if;
  if exists (select 1 from server_bans b where b.server_id = inv.server_id and b.user_id = v_uid) then
    raise exception 'You are banned from this server';
  end if;
  if exists (select 1 from server_members where server_id = inv.server_id and user_id = v_uid) then
    return inv.server_id;
  end if;
  insert into server_members (server_id, user_id, role) values (inv.server_id, v_uid, 'member');
  update server_invites set uses = uses + 1 where id = inv.id;
  return inv.server_id;
end;
$$;

-- ============================================================ RPC: read state, unread, search

create or replace function public.mark_channel_read(cid uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if not public.has_channel_perm(cid, public.perm_bit('VIEW_CHANNELS')) then
    raise exception 'Channel not found';
  end if;
  insert into channel_reads (user_id, channel_id, last_read_at) values (auth.uid(), cid, now())
  on conflict (user_id, channel_id) do update set last_read_at = excluded.last_read_at;
end;
$$;

create or replace function public.unread_counts(sid uuid)
returns table (channel_id uuid, unread int, mentions int)
language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_roles uuid[];
begin
  if v_uid is null or public._server_perms(sid, v_uid) is null then return; end if;
  select coalesce(array_agg(mr.role_id), '{}') into v_roles
  from member_roles mr where mr.server_id = sid and mr.user_id = v_uid;
  return query
  select c.id, x.unread, x.mentions
  from channels c
  left join channel_reads cr on cr.user_id = v_uid and cr.channel_id = c.id
  cross join lateral (
    select count(*)::int as unread,
           (count(*) filter (where v_uid = any (m.mentioned_user_ids)
                                   or m.mention_everyone
                                   or m.mentioned_role_ids && v_roles))::int as mentions
    from (select m0.mentioned_user_ids, m0.mentioned_role_ids, m0.mention_everyone
          from messages m0
          where m0.channel_id = c.id
            and m0.created_at > coalesce(cr.last_read_at, c.created_at)
            and m0.user_id <> v_uid
            and m0.thread_root_id is null
          order by m0.created_at desc
          limit 99) m
  ) x
  where c.server_id = sid
    and c.type <> 'voice'
    and (public._channel_perms(c.id, sid, v_uid) & public.perm_bit('VIEW_CHANNELS')) <> 0;
end;
$$;

create or replace function public.search_messages(sid uuid, q text, lim int default 30, before timestamptz default null)
returns table (id uuid, channel_id uuid, user_id uuid, content text, created_at timestamptz, username text, avatar_url text)
language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_q text := left(btrim(coalesce(q, '')), 100);   -- bounded: the pattern is matched against every visible message
  v_lim int := least(greatest(coalesce(lim, 30), 1), 50);
  v_ids uuid[];
  v_pat text;
begin
  if v_uid is null or char_length(v_q) < 2 or public._server_perms(sid, v_uid) is null then return; end if;
  -- escape the LIKE metacharacters (\ % _) so the query is a literal substring
  v_pat := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  select coalesce(array_agg(c.id), '{}') into v_ids
  from channels c
  where c.server_id = sid and c.type <> 'voice'
    and (public._channel_perms(c.id, sid, v_uid) & public.perm_bit('VIEW_CHANNELS')) <> 0;
  return query
  select m.id, m.channel_id, m.user_id, m.content, m.created_at, p.username, p.avatar_url
  from messages m
  join profiles p on p.id = m.user_id
  where m.channel_id = any (v_ids)
    and m.content ilike v_pat
    and ($4 is null or m.created_at < $4)
  order by m.created_at desc
  limit v_lim;
end;
$$;

-- ============================================================ RPC: moderation (ban / unban / timeout)

create or replace function public.ban_member(sid uuid, uid uuid, reason text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_actor uuid := auth.uid();
  v_reason text := left(nullif(btrim(coalesce(reason, '')), ''), 200);
begin
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if uid is null or uid = v_actor then raise exception 'You cannot target yourself'; end if;
  if (coalesce(public._server_perms(sid, v_actor), 0) & public.perm_bit('KICK_MEMBERS')) = 0 then
    raise exception 'KICK_MEMBERS permission required';
  end if;
  if exists (select 1 from servers s where s.id = sid and s.owner_id = uid)
     or exists (select 1 from server_members sm where sm.server_id = sid and sm.user_id = uid and sm.role = 'owner') then
    raise exception 'The owner cannot be targeted';
  end if;
  if not exists (select 1 from profiles p where p.id = uid) then raise exception 'Unknown user'; end if;
  -- current members: strict hierarchy (same rule as kick). Non-members can be pre-banned.
  if exists (select 1 from server_members sm where sm.server_id = sid and sm.user_id = uid)
     and not public.can_kick_member(sid, uid) then
    raise exception 'You cannot ban a member at or above your own highest role';
  end if;
  insert into server_bans (server_id, user_id, banned_by, reason)
  values (sid, uid, v_actor, v_reason)
  on conflict (server_id, user_id) do update
    set banned_by = excluded.banned_by, reason = excluded.reason, created_at = now();
  perform set_config('nexus.suppress_kick_audit', '1', true);   -- log member_ban only, not member_kick
  delete from server_members sm where sm.server_id = sid and sm.user_id = uid;
  perform set_config('nexus.suppress_kick_audit', '', true);
  delete from voice_presence vp using channels c where c.id = vp.channel_id and c.server_id = sid and vp.user_id = uid;
end;
$$;

create or replace function public.unban_member(sid uuid, uid uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare v_by uuid; v_found boolean;
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  if (coalesce(public._server_perms(sid, auth.uid()), 0) & public.perm_bit('KICK_MEMBERS')) = 0 then
    raise exception 'KICK_MEMBERS permission required';
  end if;
  select b.banned_by, true into v_by, v_found from server_bans b where b.server_id = sid and b.user_id = uid;
  if not coalesce(v_found, false) then return; end if;
  -- hierarchy: a moderator cannot lift a ban set by somebody ranked above them (admin / owner / higher role)
  if v_by is not null and v_by <> auth.uid()
     and public.member_top_position(sid, auth.uid()) < public.member_top_position(sid, v_by) then
    raise exception 'This ban was set by a higher-ranked member';
  end if;
  delete from server_bans b where b.server_id = sid and b.user_id = uid;
end;
$$;

create or replace function public.timeout_member(sid uuid, uid uuid, minutes int, reason text default null)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_actor uuid := auth.uid();
  v_reason text := left(nullif(btrim(coalesce(reason, '')), ''), 200);
begin
  if v_actor is null then raise exception 'Not authenticated'; end if;
  if uid is null or uid = v_actor then raise exception 'You cannot target yourself'; end if;
  if minutes is null or minutes < 0 or minutes > 40320 then
    raise exception 'minutes must be between 0 and 40320 (28 days)';
  end if;
  if (coalesce(public._server_perms(sid, v_actor), 0) & public.perm_bit('KICK_MEMBERS')) = 0 then
    raise exception 'KICK_MEMBERS permission required';
  end if;
  if exists (select 1 from servers s where s.id = sid and s.owner_id = uid) then
    raise exception 'The owner cannot be targeted';
  end if;
  if not public.can_kick_member(sid, uid) then
    raise exception 'You cannot timeout a member at or above your own highest role';
  end if;
  if minutes = 0 then
    delete from server_timeouts t where t.server_id = sid and t.user_id = uid;
    return;
  end if;
  insert into server_timeouts (server_id, user_id, until, set_by, reason)
  values (sid, uid, now() + make_interval(mins => minutes), v_actor, v_reason)
  on conflict (server_id, user_id) do update
    set until = excluded.until, set_by = excluded.set_by, reason = excluded.reason, created_at = now();
  delete from voice_presence vp using channels c where c.id = vp.channel_id and c.server_id = sid and vp.user_id = uid;
end;
$$;

-- ============================================================ RPC: group DMs

-- INTERNAL. a may put b into a group chat: accepted friends, or members of a common server (no unsolicited
-- group invitations from total strangers).
create or replace function public._dm_reachable(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from friends f where f.status = 'accepted'
                   and ((f.user_id = a and f.friend_id = b) or (f.user_id = b and f.friend_id = a)))
      or exists (select 1 from server_members m1 join server_members m2 on m2.server_id = m1.server_id
                  where m1.user_id = a and m2.user_id = b);
$$;

create or replace function public.create_dm_group(member_ids uuid[], group_name text default null)
returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  v_ids uuid[];
  v_all uuid[];
  v_gid uuid;
  v_name text := left(nullif(btrim(coalesce(group_name, '')), ''), 60);
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;
  select coalesce(array_agg(distinct x), '{}') into v_ids
  from unnest(coalesce(member_ids, '{}')) as x where x is not null and x <> v_uid;
  if cardinality(v_ids) < 2 or cardinality(v_ids) > 9 then
    raise exception 'A group needs 2 to 9 other members';
  end if;
  if (select count(*) from profiles p where p.id = any (v_ids)) <> cardinality(v_ids) then
    raise exception 'Unknown user';
  end if;
  v_all := v_ids || v_uid;
  if exists (select 1 from friends f where f.status = 'blocked' and f.user_id = any (v_all) and f.friend_id = any (v_all)) then
    raise exception 'Cannot create a group with these users';
  end if;
  if exists (select 1 from unnest(v_ids) as u where not public._dm_reachable(v_uid, u)) then
    raise exception 'You can only add friends or members of a server you share';
  end if;
  if (select count(*) from dm_groups g where g.owner_id = v_uid) >= 50 then
    raise exception 'You own too many group chats';
  end if;
  insert into dm_groups (name, owner_id) values (v_name, v_uid) returning id into v_gid;
  insert into dm_group_members (group_id, user_id) select v_gid, u from unnest(v_all) as u;
  return v_gid;
end;
$$;

create or replace function public.add_dm_group_member(gid uuid, uid uuid)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated'; end if;
  perform 1 from dm_groups g where g.id = gid and g.owner_id = auth.uid() for update;
  if not found then raise exception 'Only the group owner can add members'; end if;
  if not exists (select 1 from profiles p where p.id = uid) then raise exception 'Unknown user'; end if;
  if exists (select 1 from dm_group_members gm where gm.group_id = gid and gm.user_id = uid) then
    raise exception 'Already a member';
  end if;
  if (select count(*) from dm_group_members gm where gm.group_id = gid) >= 10 then
    raise exception 'A group has at most 10 members';
  end if;
  if not public._dm_reachable(auth.uid(), uid) then
    raise exception 'You can only add friends or members of a server you share';
  end if;
  if exists (select 1 from friends f
             join dm_group_members gm on gm.group_id = gid
             where f.status = 'blocked'
               and ((f.user_id = uid and f.friend_id = gm.user_id) or (f.friend_id = uid and f.user_id = gm.user_id))) then
    raise exception 'Cannot add this user';
  end if;
  insert into dm_group_members (group_id, user_id) values (gid, uid);
end;
$$;

-- ============================================================ RPC: account (export / delete)

create or replace function public.export_my_data()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;
  return jsonb_build_object(
    'exported_at', now(),
    'account', (select jsonb_build_object('id', u.id, 'email', u.email) from auth.users u where u.id = v_uid),
    'profile', (select to_jsonb(p) from profiles p where p.id = v_uid),
    'server_memberships', (select coalesce(jsonb_agg(jsonb_build_object(
        'server_id', sm.server_id, 'server_name', s.name, 'role', sm.role, 'joined_at', sm.joined_at)), '[]'::jsonb)
      from server_members sm join servers s on s.id = sm.server_id where sm.user_id = v_uid),
    'messages', (select coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb) from (
        select id, channel_id, content, edited, reply_to, thread_root_id, created_at
        from messages where user_id = v_uid order by created_at desc limit 10000) m),
    'direct_messages', (select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb) from (
        select id, sender_id, receiver_id, content, created_at from direct_messages
        where sender_id = v_uid or receiver_id = v_uid order by created_at desc limit 10000) d),
    'group_messages', (select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb) from (
        select id, group_id, content, created_at from group_messages
        where sender_id = v_uid order by created_at desc limit 10000) g),
    'friends', (select coalesce(jsonb_agg(to_jsonb(f)), '[]'::jsonb) from (
        select user_id, friend_id, status, created_at from friends
        where user_id = v_uid or (friend_id = v_uid and status <> 'blocked')) f),
    'reactions', (select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) from (
        select message_id, emoji, created_at from message_reactions where user_id = v_uid
        order by created_at desc limit 10000) r),
    'notification_settings', (select coalesce(jsonb_agg(to_jsonb(n)), '[]'::jsonb)
        from notification_settings n where n.user_id = v_uid)
  );
end;
$$;

create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid uuid := auth.uid();
  g record;
  v_next uuid;
  v_billing boolean := false;
begin
  if v_uid is null then raise exception 'Not authenticated'; end if;
  if exists (select 1 from servers s where s.id is not null and s.owner_id = v_uid)
     or exists (select 1 from server_members sm where sm.user_id = v_uid and sm.role = 'owner') then
    raise exception 'Transfer or delete the servers you own first';
  end if;
  -- Deleting the row would orphan a LIVE Stripe subscription (the customer would keep being charged and every
  -- later webhook would fail on the missing user). subscriptions exists from 0005 on: dynamic SQL keeps 0004 standalone.
  if to_regclass('public.subscriptions') is not null then
    execute 'select exists (select 1 from public.subscriptions s where s.user_id = $1
                            and s.status in (''active'', ''trialing'', ''past_due'') and not s.cancel_at_period_end)'
      into v_billing using v_uid;
    if v_billing then
      raise exception 'Cancel your subscription first (Settings > Subscription > Manage), then delete your account';
    end if;
  end if;
  -- do not destroy other people's group chats: hand the groups I own over first
  for g in select dg.id from dm_groups dg where dg.owner_id = v_uid loop
    select gm.user_id into v_next from dm_group_members gm
      where gm.group_id = g.id and gm.user_id <> v_uid order by gm.joined_at, gm.user_id limit 1;
    if v_next is null then
      delete from dm_groups where id = g.id;
    else
      update dm_groups set owner_id = v_next where id = g.id;
    end if;
  end loop;
  -- personal data that is not an FK (audit details, report handler) or lives in storage
  update audit_log set details = details - 'username' where target_id = v_uid and details ? 'username';
  update audit_log set details = details - 'author_id' where details ->> 'author_id' = v_uid::text;
  update message_reports set handled_by = null where handled_by = v_uid;
  delete from notification_settings where user_id = v_uid;
  -- Uploaded files: removing the metadata row makes the public URL stop working immediately. Newer Storage
  -- versions block direct deletes unless storage.allow_delete_query is set; the bytes themselves are only freed
  -- by the Storage API / its pruning job. Best effort: never prevent the account deletion.
  begin
    perform set_config('storage.allow_delete_query', 'true', true);
    delete from storage.objects o
     where o.bucket_id in ('attachments', 'avatars')
       and (storage.foldername(o.name))[1] = v_uid::text
       and o.name not like v_uid::text || '/server-%';   -- server icons belong to servers that may outlive the owner
  exception when others then
    raise notice 'storage cleanup skipped: %', sqlerrm;
  end;
  perform set_config('storage.allow_delete_query', '', true);
  delete from auth.users where id = v_uid;   -- cascades profiles and everything that references them
end;
$$;

-- ============================================================ IMAGE URL GUARD
-- profiles.avatar_url / banner_url, servers.icon_url, server_emojis.image_url: NULL or an https URL of OUR storage
-- (no whitespace, <= 2048, no user:pass@, no port). Host = nexus.storage_host when set, else *.supabase.co / .in.
-- Enforced by a trigger that only looks at a value when it is inserted or CHANGES: legacy rows stay valid and
-- can still be updated on other columns.
create or replace function public._valid_public_image_url(u text)
returns boolean language plpgsql stable set search_path = public, pg_temp as $$
declare
  v_host text;
  v_pin text := nullif(current_setting('nexus.storage_host', true), '');
begin
  if u is null then return true; end if;
  if char_length(u) > 2048 or u !~ '^https://[^[:space:]]+$' then return false; end if;
  v_host := lower(substring(u from '^https://([^/?#]+)'));
  if v_host is null or v_host ~ '[@:]' then return false; end if;   -- credentials / port
  if v_pin is not null then return v_host = lower(v_pin); end if;
  return v_host ~ '^[a-z0-9-]+\.supabase\.(co|in)$';
end;
$$;

create or replace function public.guard_image_urls()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  col text;
  v_new text;
  v_old text;
begin
  foreach col in array tg_argv loop
    v_new := to_jsonb(new) ->> col;
    v_old := case when tg_op = 'UPDATE' then to_jsonb(old) ->> col else null end;
    if (tg_op = 'INSERT' or v_new is distinct from v_old) and not public._valid_public_image_url(v_new) then
      raise exception 'Invalid image URL for %: it must be an https URL of the project storage', col;
    end if;
  end loop;
  return new;
end;
$$;
drop trigger if exists guard_image_urls_trg on public.profiles;
create trigger guard_image_urls_trg before insert or update on public.profiles
  for each row execute function public.guard_image_urls('avatar_url', 'banner_url');
drop trigger if exists guard_image_urls_trg on public.servers;
create trigger guard_image_urls_trg before insert or update on public.servers
  for each row execute function public.guard_image_urls('icon_url');
drop trigger if exists guard_image_urls_trg on public.server_emojis;
create trigger guard_image_urls_trg before insert or update on public.server_emojis
  for each row execute function public.guard_image_urls('image_url');

-- ============================================================ ABUSE GUARDS

-- notification_settings.scope_id is not an FK (server OR channel): cap the rows per user
create or replace function public.guard_notification_settings()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if (select count(*) from notification_settings n where n.user_id = new.user_id) >= 1000 then
    raise exception 'Too many notification settings';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_notification_settings_trg on public.notification_settings;
create trigger guard_notification_settings_trg before insert on public.notification_settings
  for each row execute function public.guard_notification_settings();

-- link_previews: bounded columns (written by the service role only, defence in depth) ...
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'link_previews_lengths' and conrelid = 'public.link_previews'::regclass) then
    alter table public.link_previews add constraint link_previews_lengths check (
      char_length(coalesce(title, '')) <= 300 and char_length(coalesce(description, '')) <= 600
      and char_length(coalesce(site_name, '')) <= 160 and char_length(coalesce(image_url, '')) <= 2048
      and (image_url is null or image_url ~ '^https://[^[:space:]]+$')) not valid;
  end if;
end;
$$;

-- ... and a per-user quota for the link-preview Edge Function: every cache miss makes OUR server fetch an
-- arbitrary third-party URL on behalf of a signed-in user. Fixed windows (per minute / per day), service role only.
create table if not exists public.link_preview_usage (
  user_id uuid not null references public.profiles(id) on delete cascade,
  bucket text not null,
  n int not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, bucket)
);
alter table public.link_preview_usage enable row level security;   -- no policy: invisible to clients

-- true = allowed. Counts the attempt either way (a hammering client stays blocked for the window).
create or replace function public.link_preview_take(p_user uuid, p_per_minute int default 20, p_per_day int default 300)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_now bigint := extract(epoch from now())::bigint;
  v_m int;
  v_d int;
begin
  if p_user is null then return false; end if;
  insert into link_preview_usage as u (user_id, bucket, n) values (p_user, 'm' || (v_now / 60), 1)
  on conflict (user_id, bucket) do update set n = u.n + 1, updated_at = now() returning u.n into v_m;
  insert into link_preview_usage as u (user_id, bucket, n) values (p_user, 'd' || (v_now / 86400), 1)
  on conflict (user_id, bucket) do update set n = u.n + 1, updated_at = now() returning u.n into v_d;
  if random() < 0.02 then
    delete from link_preview_usage where updated_at < now() - interval '2 days';
  end if;
  return v_m <= p_per_minute and v_d <= p_per_day;
end;
$$;

-- ============================================================ RLS

-- channel_categories
drop policy if exists categories_select on public.channel_categories;
drop policy if exists categories_insert on public.channel_categories;
drop policy if exists categories_update on public.channel_categories;
drop policy if exists categories_delete on public.channel_categories;
create policy categories_select on public.channel_categories for select to authenticated
  using (public.is_server_member(server_id));
create policy categories_insert on public.channel_categories for insert to authenticated
  with check (public.has_server_perm(server_id, public.perm_bit('MANAGE_CHANNELS')));
create policy categories_update on public.channel_categories for update to authenticated
  using (public.has_server_perm(server_id, public.perm_bit('MANAGE_CHANNELS')))
  with check (public.has_server_perm(server_id, public.perm_bit('MANAGE_CHANNELS')));
create policy categories_delete on public.channel_categories for delete to authenticated
  using (public.has_server_perm(server_id, public.perm_bit('MANAGE_CHANNELS')));

-- message_attachments
drop policy if exists attachments_select on public.message_attachments;
drop policy if exists attachments_insert on public.message_attachments;
drop policy if exists attachments_delete on public.message_attachments;
create policy attachments_select on public.message_attachments for select to authenticated
  using (public.has_channel_perm(channel_id, public.perm_bit('VIEW_CHANNELS')));
create policy attachments_insert on public.message_attachments for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.owns_message_in_channel(message_id, channel_id)
    and public.has_channel_perm(channel_id, public.perm_bit('VIEW_CHANNELS') | public.perm_bit('SEND_MESSAGES'))
    and not public.is_channel_timed_out(channel_id)
  );
create policy attachments_delete on public.message_attachments for delete to authenticated
  using (user_id = auth.uid() or public.has_channel_perm(channel_id, public.perm_bit('MANAGE_MESSAGES')));

-- channel_reads: own rows only
drop policy if exists channel_reads_select on public.channel_reads;
drop policy if exists channel_reads_insert on public.channel_reads;
drop policy if exists channel_reads_update on public.channel_reads;
drop policy if exists channel_reads_delete on public.channel_reads;
create policy channel_reads_select on public.channel_reads for select to authenticated
  using (user_id = auth.uid());
create policy channel_reads_insert on public.channel_reads for insert to authenticated
  with check (user_id = auth.uid() and public.has_channel_perm(channel_id, public.perm_bit('VIEW_CHANNELS')));
create policy channel_reads_update on public.channel_reads for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy channel_reads_delete on public.channel_reads for delete to authenticated
  using (user_id = auth.uid());

-- audit_log: read-only for MANAGE_SERVER / owner / admin; no client write policy at all
drop policy if exists audit_select on public.audit_log;
create policy audit_select on public.audit_log for select to authenticated
  using (public.has_server_perm(server_id, public.perm_bit('MANAGE_SERVER')));

-- server_bans / server_timeouts: read only (writes go through the RPCs)
drop policy if exists bans_select on public.server_bans;
create policy bans_select on public.server_bans for select to authenticated
  using (public.has_server_perm(server_id, public.perm_bit('KICK_MEMBERS')));
drop policy if exists timeouts_select on public.server_timeouts;
create policy timeouts_select on public.server_timeouts for select to authenticated
  using (user_id = auth.uid() or public.has_server_perm(server_id, public.perm_bit('KICK_MEMBERS')));

-- message_reports
drop policy if exists reports_select on public.message_reports;
drop policy if exists reports_insert on public.message_reports;
drop policy if exists reports_update on public.message_reports;
create policy reports_select on public.message_reports for select to authenticated
  using (reporter_id = auth.uid()
         or public.has_server_perm(server_id, public.perm_bit('KICK_MEMBERS'))
         or public.has_server_perm(server_id, public.perm_bit('MANAGE_MESSAGES')));
create policy reports_insert on public.message_reports for insert to authenticated
  with check (
    reporter_id = auth.uid()
    and status = 'open' and handled_by is null
    and channel_id = public.message_channel(message_id)
    and server_id = public.channel_server(channel_id)
    and public.has_channel_perm(channel_id, public.perm_bit('VIEW_CHANNELS'))
  );
create policy reports_update on public.message_reports for update to authenticated
  using (public.has_server_perm(server_id, public.perm_bit('KICK_MEMBERS'))
         or public.has_server_perm(server_id, public.perm_bit('MANAGE_MESSAGES')))
  with check (public.has_server_perm(server_id, public.perm_bit('KICK_MEMBERS'))
              or public.has_server_perm(server_id, public.perm_bit('MANAGE_MESSAGES')));

-- notification_settings: own rows only
drop policy if exists notif_select on public.notification_settings;
drop policy if exists notif_insert on public.notification_settings;
drop policy if exists notif_update on public.notification_settings;
drop policy if exists notif_delete on public.notification_settings;
create policy notif_select on public.notification_settings for select to authenticated using (user_id = auth.uid());
create policy notif_insert on public.notification_settings for insert to authenticated with check (user_id = auth.uid());
create policy notif_update on public.notification_settings for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy notif_delete on public.notification_settings for delete to authenticated using (user_id = auth.uid());

-- group DMs: members only; creation / adding go through the RPCs
drop policy if exists dm_groups_select on public.dm_groups;
drop policy if exists dm_groups_update on public.dm_groups;
create policy dm_groups_select on public.dm_groups for select to authenticated
  using (public.is_group_member(id));
create policy dm_groups_update on public.dm_groups for update to authenticated
  using (owner_id = auth.uid() and public.is_group_member(id))
  with check (owner_id = auth.uid() and public.is_group_member(id));
drop policy if exists dm_group_members_select on public.dm_group_members;
drop policy if exists dm_group_members_delete on public.dm_group_members;
create policy dm_group_members_select on public.dm_group_members for select to authenticated
  using (public.is_group_member(group_id));
create policy dm_group_members_delete on public.dm_group_members for delete to authenticated
  using (user_id = auth.uid());
drop policy if exists group_messages_select on public.group_messages;
drop policy if exists group_messages_insert on public.group_messages;
create policy group_messages_select on public.group_messages for select to authenticated
  using (public.is_group_member(group_id));
create policy group_messages_insert on public.group_messages for insert to authenticated
  with check (sender_id = auth.uid() and public.is_group_member(group_id));

-- link_previews: NO client access at all (the cache holds every URL anybody previewed, invite links and secret
-- share links included). Only the Edge Function reads / writes it with the service role (it bypasses RLS).
drop policy if exists link_previews_select on public.link_previews;

-- ---- replaced policies (copied from 0003, new conditions marked NEW)

-- messages_insert: + not timed out; + announcement channels need MANAGE_MESSAGES; + reply/thread validated
drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.has_channel_perm(channel_id, public.perm_bit('VIEW_CHANNELS') | public.perm_bit('SEND_MESSAGES'))
    and not public.is_channel_timed_out(channel_id)                                        -- NEW
    and (not public.channel_is_announcement(channel_id)                                    -- NEW
         or public.has_channel_perm(channel_id, public.perm_bit('MANAGE_MESSAGES')))
    and (reply_to is null or public.message_channel(reply_to) = channel_id)                -- NEW
    and (thread_root_id is null or public.message_channel(thread_root_id) = channel_id)    -- NEW
  );

-- messages_update (0001: user_id = auth.uid() only): + the author must still be allowed to write in the channel
-- (not timed out, still has VIEW+SEND). Otherwise a timed-out / muted user keeps rewriting history.
-- Deleting one's own messages stays allowed (messages_delete).
drop policy if exists messages_update on public.messages;
create policy messages_update on public.messages for update to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and public.has_channel_perm(channel_id, public.perm_bit('VIEW_CHANNELS') | public.perm_bit('SEND_MESSAGES'))
    and not public.is_channel_timed_out(channel_id)
  );

-- reactions_insert: + not timed out
drop policy if exists reactions_insert on public.message_reactions;
create policy reactions_insert on public.message_reactions for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.has_channel_perm(public.message_channel(message_id),
                                public.perm_bit('VIEW_CHANNELS') | public.perm_bit('ADD_REACTIONS'))
    and not public.is_channel_timed_out(public.message_channel(message_id))                -- NEW
  );

-- voice_insert: + not timed out
drop policy if exists voice_insert on public.voice_presence;
create policy voice_insert on public.voice_presence for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.has_channel_perm(channel_id, public.perm_bit('VIEW_CHANNELS') | public.perm_bit('CONNECT'))
    and not public.is_channel_timed_out(channel_id)                                        -- NEW
  );

-- ============================================================ GRANTS
-- Supabase default privileges grant ALL on new tables to anon/authenticated: revoke, then grant exactly.

revoke all on table public.channel_categories, public.message_attachments, public.channel_reads,
  public.audit_log, public.server_bans, public.server_timeouts, public.message_reports,
  public.notification_settings, public.dm_groups, public.dm_group_members, public.group_messages,
  public.link_previews, public.link_preview_usage from anon, authenticated;

grant select, insert, delete on public.channel_categories to authenticated;
grant update (name, position) on public.channel_categories to authenticated;
grant select, insert, delete on public.message_attachments to authenticated;           -- no UPDATE
grant select, insert, delete on public.channel_reads to authenticated;
grant update (last_read_at) on public.channel_reads to authenticated;
grant select on public.audit_log to authenticated;
grant select on public.server_bans to authenticated;
grant select on public.server_timeouts to authenticated;
grant select, insert on public.message_reports to authenticated;
grant update (status, handled_by) on public.message_reports to authenticated;
grant select, insert, delete on public.notification_settings to authenticated;
grant update (level, muted_until) on public.notification_settings to authenticated;
grant select on public.dm_groups to authenticated;
grant update (name) on public.dm_groups to authenticated;
grant select, delete on public.dm_group_members to authenticated;
grant select, insert on public.group_messages to authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on public.link_previews to service_role;
    grant select, insert, update, delete on public.link_preview_usage to service_role;
    grant execute on function public.link_preview_take(uuid, int, int) to service_role;
  end if;
end;
$$;

-- columns writable by clients on the existing tables (re-issued with the new columns)
revoke update on public.channels from authenticated;
grant update (name, type, topic, position, category_id) on public.channels to authenticated;
revoke update on public.servers from authenticated;
grant update (name, icon_url, welcome_title, welcome_message) on public.servers to authenticated;
revoke update on public.profiles from authenticated;
grant update (username, discriminator, avatar_url, banner_url, bio, pronouns, status, custom_status,
              activity, accent_color, links) on public.profiles to authenticated;   -- badges: NOT writable
-- messages: UPDATE stays (content, edited) as in 0001; the new columns are insert-only.

-- Functions: nobody anonymous. Client-callable RPCs + policy helpers -> authenticated.
-- Internal helpers and trigger functions are not executable by clients.
revoke execute on function
  public.valid_profile_links(jsonb),
  public.is_channel_timed_out(uuid), public.is_timed_out(uuid, uuid), public.channel_is_announcement(uuid),
  public.owns_message_in_channel(uuid, uuid), public.is_group_member(uuid),
  public._audit(uuid, text, text, uuid, jsonb),
  public.guard_message_refs(), public.guard_channel_category(), public.guard_message_attachment(),
  public.guard_message_report(), public.guard_profile_badges(), public.dm_group_member_removed(),
  public.audit_server_roles(), public.audit_member_roles(), public.audit_channels(),
  public.audit_channel_categories(), public.audit_server_members(), public.audit_server_bans(),
  public.audit_server_timeouts(), public.audit_message_delete(), public.audit_server_invites(),
  public.audit_servers(),
  public._dm_reachable(uuid, uuid), public.guard_notification_settings(), public.link_preview_take(uuid, int, int),
  public._valid_public_image_url(text), public.guard_image_urls(),
  public.join_server_with_invite(text),
  public.mark_channel_read(uuid), public.unread_counts(uuid),
  public.search_messages(uuid, text, int, timestamptz),
  public.ban_member(uuid, uuid, text), public.unban_member(uuid, uuid), public.timeout_member(uuid, uuid, int, text),
  public.create_dm_group(uuid[], text), public.add_dm_group_member(uuid, uuid),
  public.export_my_data(), public.delete_my_account()
  from public, anon;
revoke execute on function
  public.valid_profile_links(jsonb), public._audit(uuid, text, text, uuid, jsonb),
  public.guard_message_refs(), public.guard_channel_category(), public.guard_message_attachment(),
  public.guard_message_report(), public.guard_profile_badges(), public.dm_group_member_removed(),
  public.audit_server_roles(), public.audit_member_roles(), public.audit_channels(),
  public.audit_channel_categories(), public.audit_server_members(), public.audit_server_bans(),
  public.audit_server_timeouts(), public.audit_message_delete(), public.audit_server_invites(),
  public.audit_servers(),
  public._dm_reachable(uuid, uuid), public.guard_notification_settings(), public.link_preview_take(uuid, int, int),
  public._valid_public_image_url(text), public.guard_image_urls()
  from authenticated;
grant execute on function
  public.is_channel_timed_out(uuid), public.is_timed_out(uuid, uuid), public.channel_is_announcement(uuid),
  public.owns_message_in_channel(uuid, uuid), public.is_group_member(uuid),
  public.join_server_with_invite(text),
  public.mark_channel_read(uuid), public.unread_counts(uuid),
  public.search_messages(uuid, text, int, timestamptz),
  public.ban_member(uuid, uuid, text), public.unban_member(uuid, uuid), public.timeout_member(uuid, uuid, int, text),
  public.create_dm_group(uuid[], text), public.add_dm_group_member(uuid, uuid),
  public.export_my_data(), public.delete_my_account()
  to authenticated;
-- profiles.links CHECK calls valid_profile_links as the writing user: it must stay executable
grant execute on function public.valid_profile_links(jsonb) to authenticated;

-- ============================================================ REALTIME

do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['channel_categories', 'message_attachments', 'audit_log', 'server_bans',
                             'server_timeouts', 'message_reports', 'notification_settings', 'dm_groups',
                             'dm_group_members', 'group_messages'] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
      ) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end;
$$;

alter table public.channel_categories replica identity full;
alter table public.message_attachments replica identity full;
alter table public.server_bans replica identity full;
alter table public.server_timeouts replica identity full;
alter table public.message_reports replica identity full;
alter table public.notification_settings replica identity full;
alter table public.dm_groups replica identity full;
alter table public.dm_group_members replica identity full;
alter table public.group_messages replica identity full;

-- ============================================================ STORAGE: bucket "attachments"

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'attachments', 'attachments', true, 10485760,
  array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4', 'video/webm',
        'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'application/pdf', 'text/plain',
        'application/zip', 'application/x-zip-compressed']
)
on conflict (id) do update
  set public = true,
      file_size_limit = 10485760,
      allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4', 'video/webm',
        'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'application/pdf', 'text/plain',
        'application/zip', 'application/x-zip-compressed'];

-- Public bucket: public URLs work without any policy. These policies only let each user
-- manage the files of their own folder `<uid>/...` (no global listing).
-- Object names must not contain '.' / '..' path segments (traversal into a neighbour's folder if a storage
-- backend ever normalizes keys) nor empty segments.
drop policy if exists attachments_read on storage.objects;
drop policy if exists attachments_write on storage.objects;
drop policy if exists attachments_update on storage.objects;
drop policy if exists attachments_delete on storage.objects;
create policy attachments_read on storage.objects for select to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text);
create policy attachments_write on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text
              and name !~ '(^|/)\.{1,2}(/|$)' and name !~ '//');
create policy attachments_update on storage.objects for update to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text
              and name !~ '(^|/)\.{1,2}(/|$)' and name !~ '//');
create policy attachments_delete on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and (storage.foldername(name))[1] = auth.uid()::text);

-- same hardening for the 'avatars' bucket (policies created by 0002)
drop policy if exists avatars_write on storage.objects;
drop policy if exists avatars_update on storage.objects;
create policy avatars_write on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text
              and name !~ '(^|/)\.{1,2}(/|$)' and name !~ '//');
create policy avatars_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text
              and name !~ '(^|/)\.{1,2}(/|$)' and name !~ '//');

-- ============================================================ PIN THE STORAGE HOST (production only)
-- Best effort: ALTER DATABASE may be refused (permissions / environment). Never fails the migration.
-- Takes effect for NEW connections. Elsewhere (local, staging) the block does nothing.
do $$
begin
  if current_database() = 'postgres' and coalesce(current_setting('nexus.storage_host', true), '') = '' then
    begin
      execute format('alter database %I set nexus.storage_host = %L', current_database(), 'zfeiwcidonffdghnqvhj.supabase.co');
    exception when others then
      raise notice 'could not set nexus.storage_host (%): run the ONE-SHOT command from the header of this file', sqlerrm;
    end;
  end if;
end;
$$;
