-- Nexus migration 0005: billing (Stripe subscriptions) + profiles.tier.
-- Paste into Supabase > SQL Editor > New query > Run. IDEMPOTENT: safe to run more than once.
-- Contract: docs/schema-0004.md (section 0005). Needs 0001-0004.
-- Clients can only READ their own subscription row. Writes come from the Edge Functions (service role).
-- profiles.tier is NOT client-writable: no column grant + guard trigger; maintained by a trigger on subscriptions.

create table if not exists public.subscriptions (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  stripe_customer_id text,
  stripe_subscription_id text unique,
  tier text not null check (tier in ('plus', 'pro')),
  status text not null,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  updated_at timestamptz not null default now()
);
create index if not exists subscriptions_customer_idx on public.subscriptions (stripe_customer_id)
  where stripe_customer_id is not null;

alter table public.profiles add column if not exists tier text not null default 'free';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_tier_chk' and conrelid = 'public.profiles'::regclass) then
    alter table public.profiles add constraint profiles_tier_chk check (tier in ('free', 'plus', 'pro'));
  end if;
end;
$$;

alter table public.subscriptions enable row level security;
drop policy if exists subscriptions_select on public.subscriptions;
create policy subscriptions_select on public.subscriptions for select to authenticated
  using (user_id = auth.uid());

revoke all on table public.subscriptions from anon, authenticated;
grant select on public.subscriptions to authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on public.subscriptions to service_role;
  end if;
end;
$$;
-- profiles: UPDATE stays column-restricted (0004 grant list); `tier` and `badges` are not in it.

-- tier effective for a subscription row: paid tier while active/trialing and within the period (+2 days grace)
create or replace function public._effective_tier(p_tier text, p_status text, p_period_end timestamptz)
returns text language sql stable set search_path = public, pg_temp as $$
  select case when p_status in ('active', 'trialing')
               and p_period_end is not null
               and now() < p_period_end + interval '2 days'
              then p_tier else 'free' end;
$$;

create or replace function public.sync_profile_tier()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    update profiles set tier = 'free' where id = old.user_id and tier <> 'free';
    return null;
  end if;
  update profiles
     set tier = public._effective_tier(new.tier, new.status, new.current_period_end)
   where id = new.user_id
     and tier is distinct from public._effective_tier(new.tier, new.status, new.current_period_end);
  return null;
end;
$$;
drop trigger if exists sync_profile_tier_trg on public.subscriptions;
create trigger sync_profile_tier_trg after insert or update or delete on public.subscriptions
  for each row execute function public.sync_profile_tier();

-- defence in depth: a client request (auth.uid() not null) can never change profiles.tier
create or replace function public.guard_profile_tier()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  -- SECURITY INVOKER on purpose: current_user is the role running the UPDATE. A client statement runs as
  -- 'authenticated'; the sync trigger (definer, owner role) and the service role are not blocked.
  if current_user in ('authenticated', 'anon') and new.tier is distinct from old.tier then
    raise exception 'tier cannot be modified by clients';
  end if;
  return new;
end;
$$;
drop trigger if exists guard_profile_tier_trg on public.profiles;
create trigger guard_profile_tier_trg before update on public.profiles
  for each row execute function public.guard_profile_tier();

-- Expiry sweep for lapsed subscriptions whose webhook never arrived (service role / pg_cron only):
--   select cron.schedule('nexus-expire-subs', '17 * * * *', 'select public.expire_subscriptions()');
create or replace function public.expire_subscriptions()
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  update profiles p set tier = 'free'
  where p.tier <> 'free'
    and not exists (select 1 from subscriptions s
                    where s.user_id = p.id
                      and public._effective_tier(s.tier, s.status, s.current_period_end) <> 'free');
  get diagnostics n = row_count;
  return n;
end;
$$;

revoke execute on function public._effective_tier(text, text, timestamptz), public.sync_profile_tier(),
  public.guard_profile_tier(), public.expire_subscriptions() from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.expire_subscriptions() to service_role;
  end if;
end;
$$;

-- realtime: the user sees their own row change (RLS applies)
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'subscriptions') then
    alter publication supabase_realtime add table public.subscriptions;
  end if;
end;
$$;
alter table public.subscriptions replica identity full;

-- export_my_data / delete_my_account (0004) need no change: subscriptions cascades with the profile.
