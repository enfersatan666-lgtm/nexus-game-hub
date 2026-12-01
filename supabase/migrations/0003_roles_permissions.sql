-- Nexus migration 0003: roles, permissions, channel overwrites, pins, reactions, custom emojis.
-- Paste into Supabase > SQL Editor > New query > Run. IDEMPOTENT: safe to run more than once.
-- Contract: docs/schema-0003.md. Permission bits MUST match src/lib/permissionBits.ts:
--   VIEW_CHANNELS=1 SEND_MESSAGES=2 MANAGE_MESSAGES=4 MANAGE_CHANNELS=8 MANAGE_ROLES=16
--   MANAGE_SERVER=32 KICK_MEMBERS=64 CREATE_INVITES=128 ADD_REACTIONS=256 MANAGE_EMOJIS=512
--   CONNECT=1024 SPEAK=2048 VIDEO=4096 ADMINISTRATOR=8192   (ALL = 16383)
-- Existing data is kept: every existing server gets an "@everyone" default role.
-- Base role server_members.role stays: owner/admin = ADMINISTRATOR, moderator = @everyone +
-- MANAGE_MESSAGES|KICK_MEMBERS|CREATE_INVITES.
-- Operators: always write "a & (~b)" with parentheses and spaces ("&~" would lex as ONE operator).

-- =============================================================== TABLES

create table if not exists public.server_roles (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 32),
  color text check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
  position int not null default 1,
  permissions bigint not null default 0,
  hoist boolean not null default false,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  constraint server_roles_position_chk
    check ((is_default and "position" = 0) or (not is_default and "position" >= 1))
);
create index if not exists server_roles_server_idx on public.server_roles (server_id, position desc);
create unique index if not exists server_roles_default_uidx on public.server_roles (server_id) where is_default;

create table if not exists public.member_roles (
  server_id uuid not null references public.servers(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role_id uuid not null references public.server_roles(id) on delete cascade,
  primary key (role_id, user_id)
);
create index if not exists member_roles_member_idx on public.member_roles (server_id, user_id);

create table if not exists public.channel_overwrites (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete cascade,
  target_type text not null check (target_type in ('role', 'member')),
  target_id uuid not null,
  allow bigint not null default 0,
  deny bigint not null default 0,
  unique (channel_id, target_type, target_id)
);
create index if not exists channel_overwrites_target_idx on public.channel_overwrites (target_type, target_id);

create table if not exists public.pinned_messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete cascade,
  message_id uuid not null unique references public.messages(id) on delete cascade,
  pinned_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists pinned_messages_channel_idx on public.pinned_messages (channel_id, created_at desc);

create table if not exists public.message_reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 64),
  created_at timestamptz not null default now(),
  unique (message_id, user_id, emoji)
);
create index if not exists message_reactions_user_idx on public.message_reactions (user_id);

create table if not exists public.server_emojis (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  name text not null check (name ~ '^[a-z0-9_]{2,32}$'),
  image_url text not null check (char_length(image_url) <= 2048),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (server_id, name)
);

-- Emoji images must be https URLs (blocks javascript:/data:/http tracking pixels). Idempotent.
do $$
begin
  if not exists (select 1 from pg_constraint
                 where conname = 'server_emojis_image_https' and conrelid = 'public.server_emojis'::regclass) then
    alter table public.server_emojis
      add constraint server_emojis_image_https check (image_url ~* '^https://[^[:space:]]+$') not valid;
  end if;
end;
$$;

alter table public.server_roles enable row level security;
alter table public.member_roles enable row level security;
alter table public.channel_overwrites enable row level security;
alter table public.pinned_messages enable row level security;
alter table public.message_reactions enable row level security;
alter table public.server_emojis enable row level security;

-- ============================================================ FUNCTIONS
-- Helpers are SECURITY DEFINER (they bypass RLS, so policies using them cannot recurse),
-- STABLE, with a pinned search_path.

create or replace function public.perm_bit(name text)
returns bigint language plpgsql immutable set search_path = public, pg_temp as $$
declare v bigint;
begin
  v := case name
    when 'VIEW_CHANNELS'   then 1::bigint
    when 'SEND_MESSAGES'   then 2::bigint
    when 'MANAGE_MESSAGES' then 4::bigint
    when 'MANAGE_CHANNELS' then 8::bigint
    when 'MANAGE_ROLES'    then 16::bigint
    when 'MANAGE_SERVER'   then 32::bigint
    when 'KICK_MEMBERS'    then 64::bigint
    when 'CREATE_INVITES'  then 128::bigint
    when 'ADD_REACTIONS'   then 256::bigint
    when 'MANAGE_EMOJIS'   then 512::bigint
    when 'CONNECT'         then 1024::bigint
    when 'SPEAK'           then 2048::bigint
    when 'VIDEO'           then 4096::bigint
    when 'ADMINISTRATOR'   then 8192::bigint
    when 'ALL'             then 16383::bigint   -- extra name (not in the contract): every bit
    else null
  end;
  if v is null then raise exception 'Unknown permission name: %', name; end if;
  return v;
end;
$$;

-- Permissions of the @everyone role (= DEFAULT_EVERYONE_PERMS in permissionBits.ts = 7555).
create or replace function public.perm_default_everyone()
returns bigint language sql immutable set search_path = public, pg_temp as $$
  select public.perm_bit('VIEW_CHANNELS') | public.perm_bit('SEND_MESSAGES')
       | public.perm_bit('ADD_REACTIONS') | public.perm_bit('CREATE_INVITES')
       | public.perm_bit('CONNECT') | public.perm_bit('SPEAK') | public.perm_bit('VIDEO');
$$;

-- INTERNAL. Server-level permissions of uid, or NULL when uid is not a member (nor the owner).
create or replace function public._server_perms(sid uuid, uid uuid)
returns bigint language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_role text;
  v_p bigint;
begin
  if sid is null or uid is null then return null; end if;
  select sm.role into v_role from server_members sm where sm.server_id = sid and sm.user_id = uid;
  if v_role is null then
    if exists (select 1 from servers s where s.id = sid and s.owner_id = uid) then
      return public.perm_bit('ALL');
    end if;
    return null;
  end if;
  if v_role in ('owner', 'admin') then return public.perm_bit('ALL'); end if;
  select coalesce(bit_or(r.permissions), 0) into v_p
  from server_roles r
  where r.server_id = sid
    and (r.is_default
         or exists (select 1 from member_roles mr where mr.role_id = r.id and mr.user_id = uid));
  if v_role = 'moderator' then
    v_p := v_p | public.perm_bit('MANAGE_MESSAGES') | public.perm_bit('KICK_MEMBERS') | public.perm_bit('CREATE_INVITES');
  end if;
  if (v_p & public.perm_bit('ADMINISTRATOR')) <> 0 then return public.perm_bit('ALL'); end if;
  return v_p;
end;
$$;

-- INTERNAL. Highest role position of uid in the server (owner above admin above any role).
create or replace function public.member_top_position(sid uuid, uid uuid)
returns int language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_role text;
  v_pos int;
begin
  if exists (select 1 from servers s where s.id = sid and s.owner_id = uid) then return 2147483647; end if;
  select sm.role into v_role from server_members sm where sm.server_id = sid and sm.user_id = uid;
  if v_role = 'owner' then return 2147483647; end if;
  if v_role = 'admin' then return 2147483646; end if;
  select coalesce(max(r.position), 0) into v_pos
  from member_roles mr join server_roles r on r.id = mr.role_id
  where mr.server_id = sid and mr.user_id = uid;
  return coalesce(v_pos, 0);
end;
$$;

-- INTERNAL. Channel permissions given the channel AND its server (does not read `channels`,
-- so it also works for a row being inserted in the same statement, e.g. INSERT ... RETURNING).
create or replace function public._channel_perms(cid uuid, sid uuid, uid uuid)
returns bigint language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_base bigint;
  v_def uuid;
  v_allow bigint;
  v_deny bigint;
  v_p bigint;
begin
  v_base := public._server_perms(sid, uid);
  if v_base is null then return 0; end if;
  if (v_base & public.perm_bit('ADMINISTRATOR')) <> 0 then return public.perm_bit('ALL'); end if;
  -- fast path: no overwrite on this channel
  if not exists (select 1 from channel_overwrites o where o.channel_id = cid) then return v_base; end if;
  v_p := v_base;
  -- 1) @everyone role overwrite
  select r.id into v_def from server_roles r where r.server_id = sid and r.is_default;
  select o.allow, o.deny into v_allow, v_deny
  from channel_overwrites o
  where o.channel_id = cid and o.target_type = 'role' and o.target_id = v_def;
  if found then v_p := (v_p & (~v_deny)) | v_allow; end if;
  -- 2) overwrites of the member's other roles (allow OR'd, deny OR'd)
  select coalesce(bit_or(o.allow), 0), coalesce(bit_or(o.deny), 0) into v_allow, v_deny
  from channel_overwrites o
  join member_roles mr on mr.role_id = o.target_id and mr.user_id = uid and mr.server_id = sid
  where o.channel_id = cid and o.target_type = 'role';
  v_p := (v_p & (~v_deny)) | v_allow;
  -- 3) member overwrite
  select o.allow, o.deny into v_allow, v_deny
  from channel_overwrites o
  where o.channel_id = cid and o.target_type = 'member' and o.target_id = uid;
  if found then v_p := (v_p & (~v_deny)) | v_allow; end if;
  return v_p;
end;
$$;

-- PUBLIC API (contract). A caller may only inspect another user's permissions in a server
-- where the caller is a member.
-- Inspecting ANOTHER user's permissions (uid <> caller) is reserved to members holding
-- MANAGE_ROLES or MANAGE_CHANNELS in that server (admins/owner included); anyone else gets 0.
-- Otherwise a plain member could learn who can see a private channel.
create or replace function public.server_permissions(sid uuid, uid uuid default auth.uid())
returns bigint language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is not null and uid is distinct from auth.uid()
     and (coalesce(public._server_perms(sid, auth.uid()), 0)
          & (public.perm_bit('MANAGE_ROLES') | public.perm_bit('MANAGE_CHANNELS'))) = 0 then
    return 0;
  end if;
  return coalesce(public._server_perms(sid, uid), 0);
end;
$$;

create or replace function public.channel_permissions(cid uuid, uid uuid default auth.uid())
returns bigint language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_sid uuid;
begin
  select c.server_id into v_sid from channels c where c.id = cid;
  if v_sid is null then return 0; end if;
  if auth.uid() is not null and uid is distinct from auth.uid()
     and (coalesce(public._server_perms(v_sid, auth.uid()), 0)
          & (public.perm_bit('MANAGE_ROLES') | public.perm_bit('MANAGE_CHANNELS'))) = 0 then
    return 0;
  end if;
  return public._channel_perms(cid, v_sid, uid);
end;
$$;

-- NOTE: the second parameter is named p_bit (not "bit": reserved-ish type keyword in SQL).
create or replace function public.has_server_perm(sid uuid, p_bit bigint)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return (coalesce(public._server_perms(sid, auth.uid()), 0) & p_bit) = p_bit;
end;
$$;

-- Hot path (evaluated per row by the messages / reactions / voice policies): no intermediate wrapper.
create or replace function public.has_channel_perm(cid uuid, p_bit bigint)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_sid uuid;
begin
  select c.server_id into v_sid from channels c where c.id = cid;
  if v_sid is null then return false; end if;
  return (public._channel_perms(cid, v_sid, auth.uid()) & p_bit) = p_bit;
end;
$$;

-- Variant for policies on `channels` itself (cid/sid come from the row, no table read).
create or replace function public.has_channel_perm_sid(cid uuid, sid uuid, p_bit bigint)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return (public._channel_perms(cid, sid, auth.uid()) & p_bit) = p_bit;
end;
$$;

create or replace function public.message_channel(mid uuid)
returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select m.channel_id from messages m where m.id = mid;
$$;

-- Kick rule: needs KICK_MEMBERS; owner can kick any non-owner; admin can kick member/moderator;
-- anyone else can only kick plain 'member' base roles whose top role position is 0 or lower
-- than their own. The owner can never be kicked.
create or replace function public.can_kick_member(sid uuid, target uuid)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_actor uuid := auth.uid();
  v_arole text;
  v_trole text;
  v_ttop int;
  v_atop int;
begin
  if v_actor is null or target is null or v_actor = target then return false; end if;
  if (coalesce(public._server_perms(sid, v_actor), 0) & public.perm_bit('KICK_MEMBERS')) = 0 then return false; end if;
  select sm.role into v_trole from server_members sm where sm.server_id = sid and sm.user_id = target;
  if v_trole is null or v_trole = 'owner' then return false; end if;
  if exists (select 1 from servers s where s.id = sid and s.owner_id = target) then return false; end if;
  if exists (select 1 from servers s where s.id = sid and s.owner_id = v_actor) then return true; end if;
  select sm.role into v_arole from server_members sm where sm.server_id = sid and sm.user_id = v_actor;
  if v_arole = 'owner' then return true; end if;
  if v_arole = 'admin' then return v_trole in ('member', 'moderator'); end if;
  if v_trole <> 'member' then return false; end if;
  v_ttop := public.member_top_position(sid, target);
  v_atop := public.member_top_position(sid, v_actor);
  return v_ttop = 0 or v_ttop < v_atop;
end;
$$;

-- ===================================================== TRIGGER FUNCTIONS

-- Every new server gets its @everyone role (runs as definer, bypasses RLS).
create or replace function public.create_default_role()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into server_roles (server_id, name, position, permissions, is_default)
  values (new.id, '@everyone', 0, public.perm_default_everyone(), true)
  on conflict do nothing;
  return new;
end;
$$;

-- Privilege-escalation guard for server_roles.
-- Bypass: auth.uid() is null (SQL Editor / service role) for hierarchy checks; the default role
-- is still protected from deletion and renaming for everybody.
create or replace function public.guard_server_role()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_actor uuid := auth.uid();
  v_is_owner boolean;
  v_top int;
  v_perms bigint;
  v_changed bigint;
begin
  if tg_op = 'DELETE' then
    if old.is_default and pg_trigger_depth() = 1 then
      raise exception 'The default role cannot be deleted';
    end if;
    if v_actor is null or pg_trigger_depth() > 1 then return old; end if;
    v_top := public.member_top_position(old.server_id, v_actor);
    if old.position >= v_top then
      raise exception 'You cannot delete a role at or above your own highest role';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' and new.is_default then
    -- only the servers trigger (nested, depth > 1) or an SQL Editor session may create it
    if v_actor is null or pg_trigger_depth() > 1 then
      new.position := 0;
      return new;
    end if;
    raise exception 'The default role is created automatically';
  end if;

  if tg_op = 'UPDATE' then
    if new.server_id is distinct from old.server_id or new.is_default is distinct from old.is_default then
      raise exception 'server_id and is_default are immutable';
    end if;
    if old.is_default and new.name is distinct from old.name then
      raise exception 'The default role cannot be renamed';
    end if;
    if old.is_default then new.position := 0; end if;
  end if;

  if (new.permissions & (~public.perm_bit('ALL'))) <> 0 then
    raise exception 'Unknown permission bits';
  end if;

  if v_actor is null then return new; end if;

  v_is_owner := exists (select 1 from servers s where s.id = new.server_id and s.owner_id = v_actor);
  v_top := public.member_top_position(new.server_id, v_actor);
  v_perms := coalesce(public._server_perms(new.server_id, v_actor), 0);

  if (v_perms & public.perm_bit('MANAGE_ROLES')) = 0 then
    raise exception 'MANAGE_ROLES permission required';
  end if;
  if new.position >= v_top then
    raise exception 'You cannot create or move a role to a position at or above your own highest role';
  end if;
  if tg_op = 'UPDATE' then
    if old.position >= v_top then
      raise exception 'You cannot edit a role at or above your own highest role';
    end if;
    v_changed := old.permissions # new.permissions;   -- bitwise XOR = bits that changed
  else
    v_changed := new.permissions;
  end if;
  if (v_changed & public.perm_bit('ADMINISTRATOR')) <> 0 and not v_is_owner then
    raise exception 'Only the owner can grant or revoke ADMINISTRATOR';
  end if;
  if not v_is_owner and (v_changed & (~v_perms)) <> 0 then
    raise exception 'You cannot grant or revoke permissions you do not have yourself';
  end if;
  return new;
end;
$$;

-- Privilege-escalation guard for role assignments (member_roles).
create or replace function public.guard_member_role_assignment()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_actor uuid := auth.uid();
  v_role server_roles%rowtype;
  v_is_owner boolean;
  v_top int;
  v_perms bigint;
begin
  if tg_op = 'UPDATE' then
    raise exception 'member_roles rows are immutable: delete and insert instead';
  end if;

  if tg_op = 'DELETE' then
    if v_actor is null or pg_trigger_depth() > 1 then return old; end if;
    select * into v_role from server_roles where id = old.role_id;
    if found then
      v_perms := coalesce(public._server_perms(old.server_id, v_actor), 0);
      if (v_perms & public.perm_bit('MANAGE_ROLES')) = 0 then
        raise exception 'MANAGE_ROLES permission required';
      end if;
      if v_role.position >= public.member_top_position(old.server_id, v_actor) then
        raise exception 'You cannot remove a role at or above your own highest role';
      end if;
    end if;
    return old;
  end if;

  -- INSERT
  select * into v_role from server_roles where id = new.role_id;
  if not found then raise exception 'Unknown role'; end if;
  if v_role.server_id <> new.server_id then raise exception 'Role belongs to another server'; end if;
  if v_role.is_default then raise exception 'The default role is implicit and cannot be assigned'; end if;
  if not exists (select 1 from server_members sm where sm.server_id = new.server_id and sm.user_id = new.user_id) then
    raise exception 'Target user is not a member of this server';
  end if;
  if v_actor is null then return new; end if;

  v_is_owner := exists (select 1 from servers s where s.id = new.server_id and s.owner_id = v_actor);
  v_perms := coalesce(public._server_perms(new.server_id, v_actor), 0);
  if (v_perms & public.perm_bit('MANAGE_ROLES')) = 0 then
    raise exception 'MANAGE_ROLES permission required';
  end if;
  v_top := public.member_top_position(new.server_id, v_actor);
  if v_role.position >= v_top then
    raise exception 'You cannot assign a role at or above your own highest role';
  end if;
  if not v_is_owner then
    if (v_role.permissions & public.perm_bit('ADMINISTRATOR')) <> 0 then
      raise exception 'Only the owner can assign an ADMINISTRATOR role';
    end if;
    if (v_role.permissions & (~v_perms)) <> 0 then
      raise exception 'You cannot assign a role holding permissions you do not have yourself';
    end if;
  end if;
  return new;
end;
$$;

-- Guard for channel_overwrites (validates targets, bits, and non-escalation).
create or replace function public.guard_channel_overwrite()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_actor uuid := auth.uid();
  v_sid uuid;
  v_perms bigint;
  v_top int;
  v_chan bigint;
  v_added bigint;
  v_role server_roles%rowtype;
  v_released bigint;
begin
  if tg_op = 'DELETE' then
    -- cascades (channel / role / member / server deleted) run nested: nothing to check
    if v_actor is null or pg_trigger_depth() > 1 then return old; end if;
    v_sid := public.channel_server(old.channel_id);
    if v_sid is null then return old; end if;
    v_perms := coalesce(public._server_perms(v_sid, v_actor), 0);
    if (v_perms & public.perm_bit('MANAGE_CHANNELS')) = 0 then
      raise exception 'MANAGE_CHANNELS permission required';
    end if;
    v_top := public.member_top_position(v_sid, v_actor);
    if v_top >= 2147483646 then return old; end if;   -- owner / admin
    v_chan := public._channel_perms(old.channel_id, v_sid, v_actor);
    if (v_chan & public.perm_bit('VIEW_CHANNELS')) = 0 then
      raise exception 'You cannot edit overwrites of a channel you cannot view';
    end if;
    if old.target_type = 'role' then
      select * into v_role from server_roles where id = old.target_id;
      if found and not v_role.is_default and v_role.position >= v_top then
        raise exception 'You cannot edit overwrites of a role at or above your own highest role';
      end if;
    elsif old.target_id <> v_actor and public.member_top_position(v_sid, old.target_id) >= v_top then
      raise exception 'You cannot edit overwrites of a member at or above your own highest role';
    end if;
    -- removing a deny = granting that bit: you cannot lift a deny on bits you lack yourself
    if (old.deny & (~v_chan)) <> 0 then
      raise exception 'You cannot lift a deny on permissions you do not have in this channel';
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if new.channel_id is distinct from old.channel_id
       or new.target_type is distinct from old.target_type
       or new.target_id is distinct from old.target_id then
      raise exception 'channel_id / target_type / target_id are immutable';
    end if;
  end if;
  v_sid := public.channel_server(new.channel_id);
  if v_sid is null then raise exception 'Unknown channel'; end if;
  if ((new.allow | new.deny) & (~(public.perm_bit('ALL') & (~public.perm_bit('ADMINISTRATOR'))))) <> 0 then
    raise exception 'Overwrites cannot contain unknown bits or ADMINISTRATOR';
  end if;
  if new.target_type = 'role' then
    select * into v_role from server_roles where id = new.target_id and server_id = v_sid;
    if not found then raise exception 'Role does not belong to this server'; end if;
  elsif not exists (select 1 from server_members sm where sm.server_id = v_sid and sm.user_id = new.target_id) then
    raise exception 'Target user is not a member of this server';
  end if;
  if v_actor is null then return new; end if;

  v_perms := coalesce(public._server_perms(v_sid, v_actor), 0);
  if (v_perms & public.perm_bit('MANAGE_CHANNELS')) = 0 then
    raise exception 'MANAGE_CHANNELS permission required';
  end if;
  v_top := public.member_top_position(v_sid, v_actor);
  if v_top >= 2147483646 then return new; end if;   -- owner / admin: unrestricted
  if new.target_type = 'role' and not v_role.is_default and v_role.position >= v_top then
    raise exception 'You cannot edit overwrites of a role at or above your own highest role';
  end if;
  if new.target_type = 'member' and new.target_id <> v_actor
     and public.member_top_position(v_sid, new.target_id) >= v_top then
    raise exception 'You cannot edit overwrites of a member at or above your own highest role';
  end if;
  if tg_op = 'UPDATE' then
    v_added := new.allow & (~old.allow);
    v_released := old.deny & (~new.deny);
  else
    v_added := new.allow;
    v_released := 0;
  end if;
  v_chan := public._channel_perms(new.channel_id, v_sid, v_actor);
  if (v_chan & public.perm_bit('VIEW_CHANNELS')) = 0 then
    raise exception 'You cannot edit overwrites of a channel you cannot view';
  end if;
  if (v_added & (~v_chan)) <> 0 then
    raise exception 'You cannot allow permissions you do not have in this channel';
  end if;
  if (v_released & (~v_chan)) <> 0 then
    raise exception 'You cannot lift a deny on permissions you do not have in this channel';
  end if;
  return new;
end;
$$;

-- Custom emoji reactions must reference an emoji of the message's own server.
create or replace function public.guard_message_reaction()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.emoji like 'custom:%' then
    if new.emoji !~ '^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Invalid custom emoji reference';
    end if;
    if not exists (
      select 1 from server_emojis e
      where e.id = substr(new.emoji, 8)::uuid
        and e.server_id = public.channel_server(public.message_channel(new.message_id))
    ) then
      raise exception 'Unknown custom emoji for this server';
    end if;
  end if;
  return new;
end;
$$;

-- When a member leaves / is kicked: drop their role assignments and member overwrites.
create or replace function public.cleanup_member_refs()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from member_roles where server_id = old.server_id and user_id = old.user_id;
  delete from channel_overwrites o
  using channels c
  where c.id = o.channel_id and c.server_id = old.server_id
    and o.target_type = 'member' and o.target_id = old.user_id;
  return old;
end;
$$;

-- When a role is deleted: drop the overwrites that targeted it.
create or replace function public.cleanup_role_refs()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from channel_overwrites where target_type = 'role' and target_id = old.id;
  return old;
end;
$$;

-- ================================================================ TRIGGERS

drop trigger if exists create_default_role_trg on public.servers;
create trigger create_default_role_trg after insert on public.servers
  for each row execute function public.create_default_role();

drop trigger if exists guard_server_role_trg on public.server_roles;
create trigger guard_server_role_trg before insert or update or delete on public.server_roles
  for each row execute function public.guard_server_role();

drop trigger if exists cleanup_role_refs_trg on public.server_roles;
create trigger cleanup_role_refs_trg after delete on public.server_roles
  for each row execute function public.cleanup_role_refs();

drop trigger if exists guard_member_role_assignment_trg on public.member_roles;
create trigger guard_member_role_assignment_trg before insert or update or delete on public.member_roles
  for each row execute function public.guard_member_role_assignment();

drop trigger if exists guard_channel_overwrite_trg on public.channel_overwrites;
create trigger guard_channel_overwrite_trg before insert or update or delete on public.channel_overwrites
  for each row execute function public.guard_channel_overwrite();

drop trigger if exists guard_message_reaction_trg on public.message_reactions;
create trigger guard_message_reaction_trg before insert on public.message_reactions
  for each row execute function public.guard_message_reaction();

drop trigger if exists cleanup_member_refs_trg on public.server_members;
create trigger cleanup_member_refs_trg after delete on public.server_members
  for each row execute function public.cleanup_member_refs();

-- ================================================ BACKFILL (existing servers)

insert into public.server_roles (server_id, name, position, permissions, is_default)
select s.id, '@everyone', 0, public.perm_default_everyone(), true
from public.servers s
where not exists (select 1 from public.server_roles r where r.server_id = s.id and r.is_default)
on conflict do nothing;

-- ====================================================== RLS: NEW TABLES

-- server_roles
drop policy if exists server_roles_select on public.server_roles;
drop policy if exists server_roles_insert on public.server_roles;
drop policy if exists server_roles_update on public.server_roles;
drop policy if exists server_roles_delete on public.server_roles;
create policy server_roles_select on public.server_roles for select to authenticated
  using (public.is_server_member(server_id));
create policy server_roles_insert on public.server_roles for insert to authenticated
  with check (is_default = false and public.has_server_perm(server_id, public.perm_bit('MANAGE_ROLES')));
create policy server_roles_update on public.server_roles for update to authenticated
  using (public.has_server_perm(server_id, public.perm_bit('MANAGE_ROLES')))
  with check (public.has_server_perm(server_id, public.perm_bit('MANAGE_ROLES')));
create policy server_roles_delete on public.server_roles for delete to authenticated
  using (is_default = false and public.has_server_perm(server_id, public.perm_bit('MANAGE_ROLES')));

-- member_roles
drop policy if exists member_roles_select on public.member_roles;
drop policy if exists member_roles_insert on public.member_roles;
drop policy if exists member_roles_delete on public.member_roles;
create policy member_roles_select on public.member_roles for select to authenticated
  using (public.is_server_member(server_id));
create policy member_roles_insert on public.member_roles for insert to authenticated
  with check (public.has_server_perm(server_id, public.perm_bit('MANAGE_ROLES')));
create policy member_roles_delete on public.member_roles for delete to authenticated
  using (public.has_server_perm(server_id, public.perm_bit('MANAGE_ROLES')));

-- channel_overwrites (readable by members who can see the channel, or manage channels)
drop policy if exists overwrites_select on public.channel_overwrites;
drop policy if exists overwrites_insert on public.channel_overwrites;
drop policy if exists overwrites_update on public.channel_overwrites;
drop policy if exists overwrites_delete on public.channel_overwrites;
create policy overwrites_select on public.channel_overwrites for select to authenticated
  using (public.has_channel_perm(channel_id, public.perm_bit('VIEW_CHANNELS'))
         or public.has_server_perm(public.channel_server(channel_id), public.perm_bit('MANAGE_CHANNELS')));
create policy overwrites_insert on public.channel_overwrites for insert to authenticated
  with check (public.has_server_perm(public.channel_server(channel_id), public.perm_bit('MANAGE_CHANNELS')));
create policy overwrites_update on public.channel_overwrites for update to authenticated
  using (public.has_server_perm(public.channel_server(channel_id), public.perm_bit('MANAGE_CHANNELS')))
  with check (public.has_server_perm(public.channel_server(channel_id), public.perm_bit('MANAGE_CHANNELS')));
create policy overwrites_delete on public.channel_overwrites for delete to authenticated
  using (public.has_server_perm(public.channel_server(channel_id), public.perm_bit('MANAGE_CHANNELS')));

-- pinned_messages
drop policy if exists pins_select on public.pinned_messages;
drop policy if exists pins_insert on public.pinned_messages;
drop policy if exists pins_delete on public.pinned_messages;
create policy pins_select on public.pinned_messages for select to authenticated
  using (public.has_channel_perm(channel_id, public.perm_bit('VIEW_CHANNELS')));
create policy pins_insert on public.pinned_messages for insert to authenticated
  with check (
    pinned_by = auth.uid()
    and channel_id = public.message_channel(message_id)
    and public.has_channel_perm(channel_id, public.perm_bit('VIEW_CHANNELS') | public.perm_bit('MANAGE_MESSAGES'))
  );
create policy pins_delete on public.pinned_messages for delete to authenticated
  using (public.has_channel_perm(channel_id, public.perm_bit('MANAGE_MESSAGES')));

-- message_reactions
drop policy if exists reactions_select on public.message_reactions;
drop policy if exists reactions_insert on public.message_reactions;
drop policy if exists reactions_delete on public.message_reactions;
create policy reactions_select on public.message_reactions for select to authenticated
  using (public.has_channel_perm(public.message_channel(message_id), public.perm_bit('VIEW_CHANNELS')));
create policy reactions_insert on public.message_reactions for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.has_channel_perm(public.message_channel(message_id),
                                public.perm_bit('VIEW_CHANNELS') | public.perm_bit('ADD_REACTIONS'))
  );
create policy reactions_delete on public.message_reactions for delete to authenticated
  using (user_id = auth.uid());

-- server_emojis
drop policy if exists emojis_select on public.server_emojis;
drop policy if exists emojis_insert on public.server_emojis;
drop policy if exists emojis_update on public.server_emojis;
drop policy if exists emojis_delete on public.server_emojis;
create policy emojis_select on public.server_emojis for select to authenticated
  using (public.is_server_member(server_id));
create policy emojis_insert on public.server_emojis for insert to authenticated
  with check (created_by = auth.uid() and public.has_server_perm(server_id, public.perm_bit('MANAGE_EMOJIS')));
create policy emojis_update on public.server_emojis for update to authenticated
  using (public.has_server_perm(server_id, public.perm_bit('MANAGE_EMOJIS')))
  with check (public.has_server_perm(server_id, public.perm_bit('MANAGE_EMOJIS')));
create policy emojis_delete on public.server_emojis for delete to authenticated
  using (public.has_server_perm(server_id, public.perm_bit('MANAGE_EMOJIS')));

-- ============================================ RLS: REPLACED EXISTING POLICIES

-- servers: renaming / icon requires MANAGE_SERVER
drop policy if exists servers_update on public.servers;
create policy servers_update on public.servers for update to authenticated
  using (public.has_server_perm(id, public.perm_bit('MANAGE_SERVER')))
  with check (public.has_server_perm(id, public.perm_bit('MANAGE_SERVER')));

-- server_members: leave yourself, or kick according to KICK_MEMBERS + hierarchy
drop policy if exists members_delete on public.server_members;
create policy members_delete on public.server_members for delete to authenticated
  using (
    (user_id = auth.uid() and role <> 'owner')
    or public.can_kick_member(server_id, user_id)
  );

-- channels (private channels via VIEW_CHANNELS; the row's own server_id is used so that
-- INSERT ... RETURNING works for a channel that is being created)
drop policy if exists channels_select on public.channels;
drop policy if exists channels_insert on public.channels;
drop policy if exists channels_update on public.channels;
drop policy if exists channels_delete on public.channels;
create policy channels_select on public.channels for select to authenticated
  using (public.has_channel_perm_sid(id, server_id, public.perm_bit('VIEW_CHANNELS')));
create policy channels_insert on public.channels for insert to authenticated
  with check (public.has_server_perm(server_id, public.perm_bit('MANAGE_CHANNELS')));
create policy channels_update on public.channels for update to authenticated
  using (public.has_server_perm(server_id, public.perm_bit('MANAGE_CHANNELS')))
  with check (public.has_server_perm(server_id, public.perm_bit('MANAGE_CHANNELS')));
create policy channels_delete on public.channels for delete to authenticated
  using (public.has_server_perm(server_id, public.perm_bit('MANAGE_CHANNELS')));

-- messages (messages_update from 0001 is unchanged: authors edit their own)
drop policy if exists messages_select on public.messages;
drop policy if exists messages_insert on public.messages;
drop policy if exists messages_delete on public.messages;
create policy messages_select on public.messages for select to authenticated
  using (public.has_channel_perm(channel_id, public.perm_bit('VIEW_CHANNELS')));
create policy messages_insert on public.messages for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.has_channel_perm(channel_id, public.perm_bit('VIEW_CHANNELS') | public.perm_bit('SEND_MESSAGES'))
  );
create policy messages_delete on public.messages for delete to authenticated
  using (user_id = auth.uid()
         or public.has_channel_perm(channel_id, public.perm_bit('MANAGE_MESSAGES')));

-- voice_presence (voice_delete from 0001 is unchanged)
drop policy if exists voice_select on public.voice_presence;
drop policy if exists voice_insert on public.voice_presence;
create policy voice_select on public.voice_presence for select to authenticated
  using (public.has_channel_perm(channel_id, public.perm_bit('VIEW_CHANNELS')));
create policy voice_insert on public.voice_presence for insert to authenticated
  with check (
    user_id = auth.uid()
    and public.has_channel_perm(channel_id, public.perm_bit('VIEW_CHANNELS') | public.perm_bit('CONNECT'))
  );

-- server_invites: creating needs CREATE_INVITES. Creators can always read / revoke their own
-- invites (needed for INSERT ... RETURNING by plain members); staff / MANAGE_SERVER see all.
drop policy if exists invites_select on public.server_invites;
drop policy if exists invites_insert on public.server_invites;
drop policy if exists invites_delete on public.server_invites;
create policy invites_select on public.server_invites for select to authenticated
  using ((creator_id = auth.uid() and public.is_server_member(server_id))
         or public.is_server_staff(server_id)
         or public.has_server_perm(server_id, public.perm_bit('MANAGE_SERVER')));
create policy invites_insert on public.server_invites for insert to authenticated
  with check (creator_id = auth.uid() and uses = 0
              and public.has_server_perm(server_id, public.perm_bit('CREATE_INVITES')));
create policy invites_delete on public.server_invites for delete to authenticated
  using ((creator_id = auth.uid() and public.is_server_member(server_id))
         or public.is_server_staff(server_id)
         or public.has_server_perm(server_id, public.perm_bit('MANAGE_SERVER')));

-- ============================================================ GRANTS

revoke all on table public.server_roles, public.member_roles, public.channel_overwrites,
  public.pinned_messages, public.message_reactions, public.server_emojis from anon;
revoke all on table public.server_roles, public.member_roles, public.channel_overwrites,
  public.pinned_messages, public.message_reactions, public.server_emojis from authenticated;

grant select, insert, delete on public.server_roles to authenticated;
grant update (name, color, position, permissions, hoist) on public.server_roles to authenticated;

grant select, insert, delete on public.member_roles to authenticated;        -- no UPDATE: immutable

grant select, insert, delete on public.channel_overwrites to authenticated;
grant update (allow, deny) on public.channel_overwrites to authenticated;

grant select, insert, delete on public.pinned_messages to authenticated;      -- no UPDATE
grant select, insert, delete on public.message_reactions to authenticated;    -- no UPDATE

grant select, insert, delete on public.server_emojis to authenticated;
grant update (name) on public.server_emojis to authenticated;

-- Functions: nobody anonymous; policy helpers executable by authenticated.
-- Internal helpers and trigger functions are NOT executable by clients (definer chains do not need it).
revoke execute on function
  public.perm_bit(text), public.perm_default_everyone(),
  public._server_perms(uuid, uuid), public.member_top_position(uuid, uuid),
  public._channel_perms(uuid, uuid, uuid),
  public.server_permissions(uuid, uuid), public.channel_permissions(uuid, uuid),
  public.has_server_perm(uuid, bigint), public.has_channel_perm(uuid, bigint),
  public.has_channel_perm_sid(uuid, uuid, bigint), public.message_channel(uuid),
  public.can_kick_member(uuid, uuid),
  public.create_default_role(), public.guard_server_role(), public.guard_member_role_assignment(),
  public.guard_channel_overwrite(), public.guard_message_reaction(),
  public.cleanup_member_refs(), public.cleanup_role_refs()
  from public, anon;
revoke execute on function
  public._server_perms(uuid, uuid), public.member_top_position(uuid, uuid),
  public._channel_perms(uuid, uuid, uuid), public.perm_default_everyone(),
  public.create_default_role(), public.guard_server_role(), public.guard_member_role_assignment(),
  public.guard_channel_overwrite(), public.guard_message_reaction(),
  public.cleanup_member_refs(), public.cleanup_role_refs()
  from authenticated;
grant execute on function
  public.perm_bit(text),
  public.server_permissions(uuid, uuid), public.channel_permissions(uuid, uuid),
  public.has_server_perm(uuid, bigint), public.has_channel_perm(uuid, bigint),
  public.has_channel_perm_sid(uuid, uuid, bigint), public.message_channel(uuid),
  public.can_kick_member(uuid, uuid)
  to authenticated;

-- ========================================================== REALTIME

do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['server_roles', 'member_roles', 'channel_overwrites',
                             'pinned_messages', 'message_reactions', 'server_emojis'] loop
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

alter table public.server_roles replica identity full;
alter table public.member_roles replica identity full;
alter table public.channel_overwrites replica identity full;
alter table public.pinned_messages replica identity full;
alter table public.message_reactions replica identity full;
alter table public.server_emojis replica identity full;

-- ================================================================== SMOKE TEST
-- Run these one by one in the SQL Editor after the migration (read-only unless stated):
--
-- 1) Every server has exactly one @everyone role with permissions 7555 (expect 0 rows):
--      select s.id from public.servers s
--      where (select count(*) from public.server_roles r where r.server_id = s.id and r.is_default and r.permissions = 7555) <> 1;
--
-- 2) Bit table sanity (expect 8192, 16383, 7555):
--      select public.perm_bit('ADMINISTRATOR'), public.perm_bit('ALL'), public.perm_default_everyone();
--
-- 3) Owner has every bit, a plain member has 7555 (replace the two uuids; expect 16383 then 7555):
--      select public.server_permissions('<server_id>', '<owner_user_id>'),
--             public.server_permissions('<server_id>', '<plain_member_user_id>');
--
-- 4) The 6 new tables are in the realtime publication (expect 6 rows):
--      select tablename from pg_publication_tables
--      where pubname = 'supabase_realtime' and tablename in
--        ('server_roles','member_roles','channel_overwrites','pinned_messages','message_reactions','server_emojis');
--
-- 5) Policies replaced / created (expect rows for channels, messages, voice_presence, server_invites,
--    server_members, servers and the 6 new tables):
--      select tablename, policyname from pg_policies where schemaname = 'public'
--      and tablename in ('channels','messages','voice_presence','server_invites','server_members','servers',
--        'server_roles','member_roles','channel_overwrites','pinned_messages','message_reactions','server_emojis')
--      order by tablename, policyname;
--
-- 6) The default role cannot be deleted (expect ERROR "The default role cannot be deleted"; nothing is changed):
--      delete from public.server_roles where id = (select id from public.server_roles where is_default limit 1);
