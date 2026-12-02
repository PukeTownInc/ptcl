create table if not exists public.reactor_reels_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  free_spins_remaining integer not null default 0 check (free_spins_remaining >= 0),
  sticky_wild_positions jsonb not null default '[]'::jsonb check (jsonb_typeof(sticky_wild_positions) = 'array'),
  pending_risk_stake bigint,
  updated_at timestamptz not null default now(),
  constraint reactor_reels_pending_nonnegative check (pending_risk_stake is null or pending_risk_stake >= 0)
);

create table if not exists public.reactor_reels_spin_requests (
  request_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  response jsonb,
  created_at timestamptz not null default now()
);

alter table public.reactor_reels_state enable row level security;
alter table public.reactor_reels_spin_requests enable row level security;
revoke all on public.reactor_reels_state from anon, authenticated;
revoke all on public.reactor_reels_spin_requests from anon, authenticated;
grant all on public.reactor_reels_state to service_role;
grant all on public.reactor_reels_spin_requests to service_role;

create or replace function public.settle_reactor_reels_spin(
  p_user_id uuid, p_request_id uuid, p_result jsonb,
  p_sticky_wild_positions jsonb, p_free_spins_awarded integer,
  p_pending_risk_stake bigint
) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp
as $$
declare
  v_response jsonb;
  v_data jsonb;
  v_state public.reactor_reels_state%rowtype;
  v_use_free boolean;
  v_immediate_payout bigint := 0;
  v_stake bigint := greatest(0, coalesce(p_pending_risk_stake, 0));
  v_new_pot bigint;
begin
  if p_user_id is null or p_request_id is null
     or jsonb_typeof(p_result) <> 'object'
     or jsonb_typeof(p_sticky_wild_positions) <> 'array'
     or p_free_spins_awarded not between 0 and 15
     or v_stake > 10000000 then
    raise exception 'Invalid Reactor Reels settlement request' using errcode = '22023';
  end if;

  insert into public.reactor_reels_spin_requests(request_id, user_id)
  values (p_request_id, p_user_id) on conflict (request_id) do nothing;
  if not found then
    select response into v_response from public.reactor_reels_spin_requests
     where request_id = p_request_id and user_id = p_user_id;
    if v_response is null then
      raise exception 'Request id already used' using errcode = '23505';
    end if;
    return v_response;
  end if;

  insert into public.reactor_reels_state(user_id)
  values (p_user_id) on conflict (user_id) do nothing;

  select data into v_data from public.user_profiles where id = p_user_id for update;
  if not found then raise exception 'Player profile not found' using errcode = 'P0002'; end if;

  select * into v_state from public.reactor_reels_state where user_id = p_user_id for update;
  if v_state.pending_risk_stake is not null then
    raise exception 'Resolve the pending Risk Wheel before spinning' using errcode = '55000';
  end if;

  v_use_free := v_state.free_spins_remaining > 0;
  if not v_use_free and greatest(0, coalesce((v_data->>'spinsRemaining')::integer, 0)) <= 0 then
    raise exception 'No Toxic Twists remaining' using errcode = 'P0001';
  end if;

  if v_stake >= 10 then
    update public.reactor_reels_state
       set free_spins_remaining = greatest(0, free_spins_remaining - case when v_use_free then 1 else 0 end) + p_free_spins_awarded,
           sticky_wild_positions = p_sticky_wild_positions,
           pending_risk_stake = v_stake, updated_at = now()
     where user_id = p_user_id;
  else
    v_immediate_payout := v_stake;
    v_new_pot := least(500000, greatest(0, coalesce((v_data->>'lockedPotPP')::bigint, 0)) + v_immediate_payout);
    v_data := jsonb_set(v_data, '{lockedPotPP}', to_jsonb(v_new_pot), true);
    v_data := jsonb_set(v_data, '{totalEarnedPP}', to_jsonb(greatest(0, coalesce((v_data->>'totalEarnedPP')::bigint, 0)) + v_immediate_payout), true);
    v_data := jsonb_set(v_data, '{ppEarnedToday}', to_jsonb(greatest(0, coalesce((v_data->>'ppEarnedToday')::bigint, 0)) + v_immediate_payout), true);
    update public.reactor_reels_state
       set free_spins_remaining = greatest(0, free_spins_remaining - case when v_use_free then 1 else 0 end) + p_free_spins_awarded,
           sticky_wild_positions = p_sticky_wild_positions, updated_at = now()
     where user_id = p_user_id;
  end if;

  if not v_use_free then
    v_data := jsonb_set(v_data, '{spinsRemaining}', to_jsonb(greatest(0, coalesce((v_data->>'spinsRemaining')::integer, 0) - 1)), true);
  end if;
  v_data := jsonb_set(v_data, '{spinsToday}', to_jsonb(greatest(0, coalesce((v_data->>'spinsToday')::integer, 0) + 1)), true);
  v_data := jsonb_set(v_data, '{totalSpins}', to_jsonb(greatest(0, coalesce((v_data->>'totalSpins')::integer, 0) + 1)), true);
  v_data := jsonb_set(v_data, '{xp}', to_jsonb(greatest(0, coalesce((v_data->>'xp')::integer, 0) + 1)), true);
  v_data := jsonb_set(v_data, '{dailyXpFree}', to_jsonb(greatest(0, coalesce((v_data->>'dailyXpFree')::integer, 0) + 1)), true);
  v_data := jsonb_set(v_data, '{missions,spins}', to_jsonb(greatest(0, coalesce((v_data#>>'{missions,spins}')::integer, 0) + 1)), true);

  if coalesce(p_result->'jackpot', 'null'::jsonb) <> 'null'::jsonb then
    v_data := jsonb_set(v_data, '{jackpotWins}', to_jsonb(greatest(0, coalesce((v_data->>'jackpotWins')::integer, 0) + 1)), true);
  end if;
  if v_stake >= 10 then
    v_data := jsonb_set(v_data, '{doubleUpPending}', to_jsonb(v_stake), true);
  else
    v_data := jsonb_set(v_data, '{doubleUpPending}', 'null'::jsonb, true);
  end if;

  update public.user_profiles set data = v_data, last_synced = now() where id = p_user_id;
  select * into v_state from public.reactor_reels_state where user_id = p_user_id;

  v_response := p_result || jsonb_build_object(
    'payoutPP', v_immediate_payout,
    'pendingRiskStake', case when v_stake >= 10 then v_stake else null end,
    'usedFreeSpin', v_use_free,
    'freeSpinsRemaining', v_state.free_spins_remaining,
    'stickyWildPositions', v_state.sticky_wild_positions,
    'spinsRemaining', v_data->'spinsRemaining',
    'lockedPotPP', v_data->'lockedPotPP',
    'xp', v_data->'xp'
  );
  update public.reactor_reels_spin_requests set response = v_response
   where request_id = p_request_id and user_id = p_user_id;
  return v_response;
end;
$$;

revoke all on function public.settle_reactor_reels_spin(uuid, uuid, jsonb, jsonb, integer, bigint) from public, anon, authenticated;
grant execute on function public.settle_reactor_reels_spin(uuid, uuid, jsonb, jsonb, integer, bigint) to service_role;
