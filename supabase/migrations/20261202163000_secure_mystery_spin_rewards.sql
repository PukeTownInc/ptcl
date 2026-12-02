-- Idempotent server-authoritative Mystery Goop Vat spin reward.
create table if not exists public.reactor_reels_spin_rewards (
  request_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  spins_awarded integer not null check (spins_awarded between 15 and 25),
  created_at timestamptz not null default now()
);
alter table public.reactor_reels_spin_rewards enable row level security;
revoke all on public.reactor_reels_spin_rewards from public, anon, authenticated;
grant all on public.reactor_reels_spin_rewards to service_role;

create or replace function public.claim_reactor_reels_mystery_spins(p_user_id uuid, p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_existing public.reactor_reels_spin_rewards%rowtype;
  v_spins integer;
  v_balance integer;
  v_data jsonb;
begin
  if p_user_id is null or p_request_id is null then
    raise exception 'Player and request id are required' using errcode = '22023';
  end if;

  select * into v_existing
    from public.reactor_reels_spin_rewards
   where request_id = p_request_id;

  if found then
    if v_existing.user_id <> p_user_id then
      raise exception 'Reward request does not belong to this player' using errcode = '42501';
    end if;
    select data into v_data from public.user_profiles where id = p_user_id;
    return jsonb_build_object(
      'grantedSpins', v_existing.spins_awarded,
      'spinsRemaining', coalesce((v_data->>'spinsRemaining')::integer, 0),
      'requestId', p_request_id
    );
  end if;

  select data into v_data
    from public.user_profiles
   where id = p_user_id
   for update;
  if not found then
    raise exception 'Player profile not found' using errcode = 'P0002';
  end if;

  v_spins := 15 + floor(random() * 11)::integer;
  v_balance := greatest(0, coalesce((v_data->>'spinsRemaining')::integer, 0)) + v_spins;
  v_data := jsonb_set(v_data, '{spinsRemaining}', to_jsonb(v_balance), true);

  insert into public.reactor_reels_spin_rewards(request_id, user_id, spins_awarded)
  values (p_request_id, p_user_id, v_spins);

  update public.user_profiles
     set data = v_data, last_synced = now()
   where id = p_user_id;

  return jsonb_build_object(
    'grantedSpins', v_spins,
    'spinsRemaining', v_balance,
    'requestId', p_request_id
  );
end;
$function$;

revoke all on function public.claim_reactor_reels_mystery_spins(uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_reactor_reels_mystery_spins(uuid, uuid) to service_role;
