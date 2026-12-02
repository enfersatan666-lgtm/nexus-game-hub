-- OPTIONAL (not part of supabase/migrations, never applied by CI): Realtime Authorization for PRIVATE channels.
--
-- WHY: today `user:<id>` (call ring), `voice:*` (WebRTC signaling) and `typing:*` are PUBLIC broadcast topics: any
-- signed-in account that knows a uuid can listen to or inject into them. With these policies a client that joins
-- with `config: { private: true }` is only admitted where the rules below say so.
--
-- HOW TO APPLY (order matters):
--   1. Supabase dashboard > SQL Editor > paste this whole file > Run. It is idempotent. Needs 0001-0004 applied.
--   2. Check it BEFORE switching the client: Dashboard > Realtime > Settings: "Allow public access" may stay ON
--      (public channels keep working: the policies below only govern PRIVATE channels).
--   3. Switch the client: build with VITE_REALTIME_PRIVATE=true (GitHub secret/var + redeploy the desktop build).
--      Clients built with the flag OFF keep using public channels, so old installs are not broken.
--      Joining a private channel WITHOUT these policies is refused by the server: do step 1 first.
--   4. Later, once all clients are updated, turn "Allow public access" OFF in the Realtime settings.
--
-- ROLLBACK (instant, no data involved): run
--     drop policy if exists nexus_rt_receive on realtime.messages;
--     drop policy if exists nexus_rt_send on realtime.messages;
--     drop function if exists public._rt_topic_allowed(text, uuid, boolean);
--   and rebuild the client with VITE_REALTIME_PRIVATE=false.
--
-- RULES (uid = auth.uid(); "read" = receive/presence, "write" = broadcast send):
--   user:<uid>                 read: only the owner.  write: the owner, or anybody who may ring them (_dm_reachable:
--                              accepted friends or members of a common server). Nobody else can listen to a ring channel.
--   voice:dm:<a>_<b>           1:1 call; read+write only for a or b (the two uuids of the pair).
--   voice:dm:<groupId>         group call; read+write only for members of that dm_group.
--   voice:<channelId>          server voice channel; read+write need CONNECT on the channel.
--   typing:<channelId>         read+write need VIEW_CHANNELS on the channel.
--   typing:<messageId>         thread typing (root message id): VIEW_CHANNELS on the message's channel.
--   anything else              denied.
-- KNOWN LIMIT: a ringer only holds the WRITE right on the target's user channel; whether Realtime lets a client join a
-- private channel with write-only access must be verified on the real project (staging) before enabling the flag.
-- Not tested here against the real realtime schema (only against a stub: realtime.messages(topic, extension) +
-- realtime.topic()); the policy shape follows https://supabase.com/docs/guides/realtime/authorization.

create or replace function public._rt_topic_allowed(p_topic text, p_uid uuid, p_write boolean)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  c_uuid constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  m text[];
  v_id uuid;
  v_ch uuid;
begin
  if p_uid is null or p_topic is null or char_length(p_topic) > 120 then return false; end if;

  -- user:<uuid>
  m := regexp_match(p_topic, '^user:(' || c_uuid || ')$');
  if m is not null then
    v_id := m[1]::uuid;
    if v_id = p_uid then return true; end if;
    return p_write and public._dm_reachable(p_uid, v_id);
  end if;

  -- voice:dm:<a>_<b>  (1:1 call, the caller is one of the two)
  m := regexp_match(p_topic, '^voice:dm:(' || c_uuid || ')_(' || c_uuid || ')$');
  if m is not null then
    return m[1]::uuid = p_uid or m[2]::uuid = p_uid;
  end if;

  -- voice:dm:<groupId>
  m := regexp_match(p_topic, '^voice:dm:(' || c_uuid || ')$');
  if m is not null then
    return exists (select 1 from dm_group_members gm where gm.group_id = m[1]::uuid and gm.user_id = p_uid);
  end if;

  -- voice:<channelId>
  m := regexp_match(p_topic, '^voice:(' || c_uuid || ')$');
  if m is not null then
    return public.has_channel_perm(m[1]::uuid, public.perm_bit('CONNECT'));
  end if;

  -- typing:<channelId | thread root message id>
  m := regexp_match(p_topic, '^typing:(' || c_uuid || ')$');
  if m is not null then
    v_id := m[1]::uuid;
    if public.has_channel_perm(v_id, public.perm_bit('VIEW_CHANNELS')) then return true; end if;
    v_ch := public.message_channel(v_id);
    return v_ch is not null and public.has_channel_perm(v_ch, public.perm_bit('VIEW_CHANNELS'));
  end if;

  return false;
end;
$$;
revoke execute on function public._rt_topic_allowed(text, uuid, boolean) from public, anon;
grant execute on function public._rt_topic_allowed(text, uuid, boolean) to authenticated;

drop policy if exists nexus_rt_receive on realtime.messages;
create policy nexus_rt_receive on realtime.messages for select to authenticated
  using (realtime.messages.extension in ('broadcast', 'presence')
         and public._rt_topic_allowed(realtime.topic(), auth.uid(), false));

drop policy if exists nexus_rt_send on realtime.messages;
create policy nexus_rt_send on realtime.messages for insert to authenticated
  with check (realtime.messages.extension in ('broadcast', 'presence')
              and public._rt_topic_allowed(realtime.topic(), auth.uid(), true));
