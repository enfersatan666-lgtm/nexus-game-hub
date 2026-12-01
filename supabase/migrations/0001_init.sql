-- Nexus : schema initial (tables, securite RLS, temps reel, stockage)
-- A coller dans Supabase > SQL Editor > New query > Run.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- TABLES

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null check (char_length(username) between 2 and 32),
  discriminator text not null default lpad((floor(random()*10000))::int::text, 4, '0'),
  avatar_url text,
  banner_url text,
  bio text check (char_length(bio) <= 500),
  pronouns text,
  status text not null default 'online' check (status in ('online','idle','dnd','offline')),
  custom_status text check (char_length(custom_status) <= 128),
  created_at timestamptz not null default now()
);
create index profiles_username_idx on public.profiles (lower(username));
create unique index profiles_username_disc_uidx on public.profiles (lower(username), discriminator);

create table public.servers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 100),
  icon_url text,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.server_members (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','admin','moderator','member')),
  joined_at timestamptz not null default now(),
  unique (server_id, user_id)
);
create index server_members_user_idx on public.server_members (user_id);

create table public.channels (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  type text not null default 'text' check (type in ('text','voice','announcement')),
  topic text,
  position int not null default 0,
  created_at timestamptz not null default now()
);
create index channels_server_idx on public.channels (server_id, position);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 4000),
  edited boolean not null default false,
  created_at timestamptz not null default now()
);
create index messages_channel_idx on public.messages (channel_id, created_at);

create table public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  receiver_id uuid not null references public.profiles(id) on delete cascade,
  content text not null check (char_length(content) between 1 and 4000),
  read boolean not null default false,
  created_at timestamptz not null default now(),
  check (sender_id <> receiver_id)
);
create index dm_pair_idx on public.direct_messages (sender_id, receiver_id, created_at);
create index dm_receiver_idx on public.direct_messages (receiver_id, created_at);

create table public.friends (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  friend_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','blocked')),
  created_at timestamptz not null default now(),
  unique (user_id, friend_id),
  check (user_id <> friend_id)
);
create index friends_friend_idx on public.friends (friend_id);

create table public.server_invites (
  id uuid primary key default gen_random_uuid(),
  server_id uuid not null references public.servers(id) on delete cascade,
  code text not null unique,
  creator_id uuid not null references public.profiles(id) on delete cascade,
  expires_at timestamptz,
  max_uses int,
  uses int not null default 0,
  created_at timestamptz not null default now()
);

create table public.voice_presence (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.channels(id) on delete cascade,
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  username text not null,
  avatar_url text,
  joined_at timestamptz not null default now()
);
create index voice_channel_idx on public.voice_presence (channel_id);

-- ------------------------------------------------- FONCTIONS UTILITAIRES

create or replace function public.is_server_member(sid uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (select 1 from server_members where server_id = sid and user_id = auth.uid());
$$;

create or replace function public.server_role(sid uuid)
returns text language sql security definer stable set search_path = public as $$
  select role from server_members where server_id = sid and user_id = auth.uid();
$$;

create or replace function public.is_server_staff(sid uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select coalesce(public.server_role(sid) in ('owner','admin','moderator'), false);
$$;

create or replace function public.is_server_admin(sid uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select coalesce(public.server_role(sid) in ('owner','admin'), false);
$$;

create or replace function public.channel_server(cid uuid)
returns uuid language sql security definer stable set search_path = public as $$
  select server_id from channels where id = cid;
$$;

create or replace function public.is_blocked_between(a uuid, b uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from friends
    where status = 'blocked'
      and ((user_id = a and friend_id = b) or (user_id = b and friend_id = a))
  );
$$;

-- --------------------------------------- CREATION AUTOMATIQUE DU PROFIL

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_name text;
  v_try int := 0;
begin
  v_name := left(coalesce(nullif(new.raw_user_meta_data->>'username', ''), nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'User'), 32);
  -- la contrainte exige >= 2 caracteres : evite de bloquer l'inscription
  if char_length(v_name) < 2 then v_name := rpad(v_name, 2, '_'); end if;
  loop
    begin
      insert into public.profiles (id, username) values (new.id, v_name);
      exit;
    exception when unique_violation then
      -- collision (username, discriminator) : nouveau discriminateur aleatoire
      v_try := v_try + 1;
      if v_try > 20 then raise; end if;
      begin
        insert into public.profiles (id, username, discriminator)
        values (new.id, v_name, lpad((floor(random()*10000))::int::text, 4, '0'));
        exit;
      exception when unique_violation then
        if exists (select 1 from public.profiles where id = new.id) then raise; end if;
      end;
    end;
  end loop;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Empeche l'escalade de privileges sur server_members
create or replace function public.guard_member_role()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.server_id is distinct from old.server_id or new.user_id is distinct from old.user_id then
    raise exception 'server_id / user_id sont immuables';
  end if;
  if new.role is distinct from old.role then
    if new.role = 'owner' or old.role = 'owner' then
      raise exception 'Le role owner ne peut pas etre modifie';
    end if;
    if not public.is_server_admin(new.server_id) then
      raise exception 'Droits insuffisants pour changer un role';
    end if;
    -- seuls le owner peut promouvoir/destituer un admin
    if (new.role = 'admin' or old.role = 'admin') and public.server_role(new.server_id) <> 'owner' then
      raise exception 'Seul le proprietaire peut gerer les admins';
    end if;
  end if;
  return new;
end;
$$;

create trigger guard_member_role_trg
  before update on public.server_members
  for each row execute function public.guard_member_role();

-- servers.owner_id est immuable (sinon un admin pourrait s'approprier le serveur)
create or replace function public.guard_server_owner()
returns trigger language plpgsql as $$
begin
  if new.owner_id is distinct from old.owner_id then
    raise exception 'owner_id est immuable';
  end if;
  return new;
end;
$$;
create trigger guard_server_owner_trg before update on public.servers
  for each row execute function public.guard_server_owner();

-- voice_presence : nom/avatar toujours pris depuis le profil (anti-usurpation)
create or replace function public.fill_voice_presence()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select p.username, p.avatar_url into new.username, new.avatar_url
  from profiles p where p.id = new.user_id;
  return new;
end;
$$;
create trigger fill_voice_presence_trg before insert on public.voice_presence
  for each row execute function public.fill_voice_presence();

-- Un blocage supprime la relation inverse (demande en attente ou amitie)
create or replace function public.friends_on_block()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'blocked' then
    delete from friends where user_id = new.friend_id and friend_id = new.user_id and status <> 'blocked';
  end if;
  return new;
end;
$$;
create trigger friends_on_block_trg after insert or update on public.friends
  for each row execute function public.friends_on_block();

-- true si "src" a envoye une demande (ou est deja ami) vers "dst"
create or replace function public.has_friend_request(src uuid, dst uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from friends
    where user_id = src and friend_id = dst and status in ('pending','accepted')
  );
$$;

-- Invitations : acces uniquement via RPC (le code fait office de secret)
create or replace function public.get_invite_preview(p_code text)
returns table (server_id uuid, name text, icon_url text, member_count bigint)
language sql security definer stable set search_path = public as $$
  select s.id, s.name, s.icon_url,
         (select count(*) from server_members m where m.server_id = s.id)
  from server_invites i join servers s on s.id = i.server_id
  where i.code = p_code
    and (i.expires_at is null or i.expires_at > now())
    and (i.max_uses is null or i.uses < i.max_uses);
$$;

create or replace function public.join_server_with_invite(p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  inv server_invites%rowtype;
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Non authentifie'; end if;
  -- verrou de ligne : evite de depasser max_uses en concurrence
  select * into inv from server_invites where code = p_code for update;
  if not found
     or (inv.expires_at is not null and inv.expires_at <= now())
     or (inv.max_uses is not null and inv.uses >= inv.max_uses) then
    raise exception 'Invitation invalide ou expiree';
  end if;
  if exists (select 1 from server_members where server_id = inv.server_id and user_id = v_uid) then
    return inv.server_id;
  end if;
  insert into server_members (server_id, user_id, role) values (inv.server_id, v_uid, 'member');
  update server_invites set uses = uses + 1 where id = inv.id;
  return inv.server_id;
end;
$$;

-- Marque un message comme modifie
create or replace function public.mark_edited()
returns trigger language plpgsql as $$
begin
  if new.content is distinct from old.content then new.edited := true; end if;
  return new;
end;
$$;
create trigger mark_edited_trg before update on public.messages
  for each row execute function public.mark_edited();

-- ------------------------------------------------------------------ RLS

alter table public.profiles enable row level security;
alter table public.servers enable row level security;
alter table public.server_members enable row level security;
alter table public.channels enable row level security;
alter table public.messages enable row level security;
alter table public.direct_messages enable row level security;
alter table public.friends enable row level security;
alter table public.server_invites enable row level security;
alter table public.voice_presence enable row level security;

-- profiles : lisibles par les utilisateurs connectes, modifiables par soi
create policy profiles_select on public.profiles for select to authenticated using (true);
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- servers
create policy servers_select on public.servers for select to authenticated
  using (owner_id = auth.uid() or public.is_server_member(id));
create policy servers_insert on public.servers for insert to authenticated
  with check (owner_id = auth.uid());
create policy servers_update on public.servers for update to authenticated
  using (public.is_server_admin(id)) with check (public.is_server_admin(id));
create policy servers_delete on public.servers for delete to authenticated
  using (owner_id = auth.uid());

-- server_members
create policy members_select on public.server_members for select to authenticated
  using (user_id = auth.uid() or public.is_server_member(server_id));
create policy members_insert on public.server_members for insert to authenticated
  with check (
    user_id = auth.uid() and (
      (role = 'owner' and exists (select 1 from servers s where s.id = server_id and s.owner_id = auth.uid()))
    )
  );
create policy members_update on public.server_members for update to authenticated
  using (public.is_server_admin(server_id)) with check (public.is_server_admin(server_id));
create policy members_delete on public.server_members for delete to authenticated
  using (
    (user_id = auth.uid() and role <> 'owner')
    or (public.server_role(server_id) = 'owner' and role <> 'owner')
    or (public.server_role(server_id) = 'admin' and role in ('member','moderator'))
    or (public.server_role(server_id) = 'moderator' and role = 'member')
  );

-- channels
create policy channels_select on public.channels for select to authenticated
  using (public.is_server_member(server_id));
create policy channels_insert on public.channels for insert to authenticated
  with check (public.is_server_admin(server_id)
              or exists (select 1 from servers s where s.id = server_id and s.owner_id = auth.uid()));
create policy channels_update on public.channels for update to authenticated
  using (public.is_server_admin(server_id)) with check (public.is_server_admin(server_id));
create policy channels_delete on public.channels for delete to authenticated
  using (public.is_server_admin(server_id));

-- messages
create policy messages_select on public.messages for select to authenticated
  using (public.is_server_member(public.channel_server(channel_id)));
create policy messages_insert on public.messages for insert to authenticated
  with check (user_id = auth.uid() and public.is_server_member(public.channel_server(channel_id)));
create policy messages_update on public.messages for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy messages_delete on public.messages for delete to authenticated
  using (user_id = auth.uid() or public.is_server_staff(public.channel_server(channel_id)));

-- direct_messages
create policy dm_select on public.direct_messages for select to authenticated
  using (sender_id = auth.uid() or receiver_id = auth.uid());
create policy dm_insert on public.direct_messages for insert to authenticated
  with check (sender_id = auth.uid() and not public.is_blocked_between(sender_id, receiver_id));
create policy dm_update on public.direct_messages for update to authenticated
  using (receiver_id = auth.uid()) with check (receiver_id = auth.uid());

-- friends
-- Le bloque ne voit pas la ligne de blocage (confidentialite)
create policy friends_select on public.friends for select to authenticated
  using (user_id = auth.uid() or (friend_id = auth.uid() and status <> 'blocked'));
-- Demande (pending), blocage, ou acceptation reciproque d'une demande recue
create policy friends_insert on public.friends for insert to authenticated
  with check (
    user_id = auth.uid() and (
      status = 'blocked'
      or (status = 'pending' and not public.is_blocked_between(user_id, friend_id))
      or (status = 'accepted' and public.has_friend_request(friend_id, user_id))
    )
  );
-- Le destinataire accepte une demande en attente
create policy friends_update_recipient on public.friends for update to authenticated
  using (friend_id = auth.uid() and status = 'pending')
  with check (friend_id = auth.uid() and status = 'accepted');
-- L'auteur de la ligne peut bloquer, ou accepter si une demande inverse existe
create policy friends_update_owner on public.friends for update to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid() and (
      status = 'blocked'
      or (status = 'accepted' and public.has_friend_request(friend_id, user_id))
    )
  );
-- Un utilisateur bloque ne peut pas supprimer son propre blocage
create policy friends_delete on public.friends for delete to authenticated
  using (user_id = auth.uid() or (friend_id = auth.uid() and status <> 'blocked'));

-- server_invites : visibles uniquement par le staff ; les non-membres passent par
-- get_invite_preview / join_server_with_invite (le code est le secret)
create policy invites_select on public.server_invites for select to authenticated
  using (public.is_server_staff(server_id));
create policy invites_insert on public.server_invites for insert to authenticated
  with check (creator_id = auth.uid() and public.is_server_staff(server_id) and uses = 0);
create policy invites_delete on public.server_invites for delete to authenticated
  using (public.is_server_staff(server_id));

-- voice_presence
create policy voice_select on public.voice_presence for select to authenticated
  using (public.is_server_member(public.channel_server(channel_id)));
create policy voice_insert on public.voice_presence for insert to authenticated
  with check (user_id = auth.uid() and public.is_server_member(public.channel_server(channel_id)));
create policy voice_delete on public.voice_presence for delete to authenticated
  using (user_id = auth.uid());

-- ------------------------------------------------ DROITS DE L'API (GRANT)

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on all tables in schema public from anon;

-- Colonnes modifiables (le reste est immuable cote client)
revoke update on public.server_invites from authenticated;
revoke update on public.servers from authenticated;
grant update (name, icon_url) on public.servers to authenticated;
revoke update on public.messages from authenticated;
grant update (content, edited) on public.messages to authenticated;
revoke update on public.direct_messages from authenticated;
grant update (read) on public.direct_messages to authenticated;
revoke update on public.friends from authenticated;
grant update (status) on public.friends to authenticated;
revoke update on public.server_members from authenticated;
grant update (role) on public.server_members to authenticated;
revoke update on public.profiles from authenticated;
grant update (username, discriminator, avatar_url, banner_url, bio, pronouns, status, custom_status)
  on public.profiles to authenticated;
revoke update on public.channels from authenticated;
grant update (name, type, topic, position) on public.channels to authenticated;
revoke update on public.voice_presence from authenticated;

-- Fonctions : pas d'execution anonyme
revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.is_server_member(uuid), public.server_role(uuid), public.is_server_staff(uuid),
  public.is_server_admin(uuid), public.channel_server(uuid), public.is_blocked_between(uuid, uuid),
  public.has_friend_request(uuid, uuid), public.get_invite_preview(text),
  public.join_server_with_invite(text)
  to authenticated;
-- apercu d'invitation pour visiteurs non connectes
grant execute on function public.get_invite_preview(text) to anon;

-- -------------------------------------------------------------- TEMPS REEL

alter publication supabase_realtime add table
  public.messages, public.direct_messages, public.friends,
  public.server_members, public.channels, public.voice_presence;

alter table public.voice_presence replica identity full;
alter table public.channels replica identity full;
alter table public.server_members replica identity full;

-- ---------------------------------------------------------------- STOCKAGE

insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do nothing;
update storage.buckets set file_size_limit = 5242880,
  allowed_mime_types = array['image/png','image/jpeg','image/webp','image/gif']
  where id = 'avatars';

-- bucket public : les URLs publiques fonctionnent sans policy ; on evite le listing
create policy avatars_read on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy avatars_write on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy avatars_update on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy avatars_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
