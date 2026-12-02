alter table public.reactor_reels_state
  add column if not exists pending_risk_outcome text,
  add column if not exists pending_risk_request_id uuid;

alter table public.reactor_reels_state
  drop constraint if exists reactor_reels_pending_outcome_check;
alter table public.reactor_reels_state
  add constraint reactor_reels_pending_outcome_check
  check (pending_risk_outcome is null or pending_risk_outcome in ('double','half','lose','safe'));

create table if not exists public.reactor_reels_wheel_requests (
  request_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  outcome text not null check (outcome in ('double','half','lose','safe')),
  stake bigint not null check (stake >= 10),
  prepared_response jsonb not null,
  claim_response jsonb,
  created_at timestamptz not null default now(),
  claimed_at timestamptz
);

alter table public.reactor_reels_wheel_requests enable row level security;
revoke all on public.reactor_reels_wheel_requests from anon, authenticated;
grant all on public.reactor_reels_wheel_requests to service_role;

create or replace function public.prepare_reactor_reels_wheel(
  p_user_id uuid, p_request_id uuid, p_outcome text
) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp
as $$
declare
  v_state public.reactor_reels_state%rowtype;
  v_existing public.reactor_reels_wheel_requests%rowtype;
  v_response jsonb;
begin
  if p_user_id is null or p_request_id is null
     or p_outcome not in ('double','half','lose','safe') then
    raise exception 'Invalid Risk Wheel request' using errcode = '22023';
  end if;

  select * into v_existing
    from public.reactor_reels_wheel_requests
   where request_id = p_request_id and user_id = p_user_id;
  if found then return v_existing.prepared_response; end if;

  select * into v_state
    from public.reactor_reels_state
   where user_id = p_user_id
   for update;
  if not found or v_state.pending_risk_stake is null or v_state.pending_risk_stake < 10 then
    raise exception 'No pending Risk Wheel stake' using errcode = '55000';
  end if;
  if v_state.pending_risk_request_id = p_request_id then
    select prepared_response into v_response
      from public.reactor_reels_wheel_requests
     where request_id = p_request_id and user_id = p_user_id;
    if v_response is not null then return v_response; end if;
  end if;
  if v_state.pending_risk_outcome is not null or v_state.pending_risk_request_id is not null then
    raise exception 'Risk Wheel outcome already prepared' using errcode = '55000';
  end if;

  v_response := jsonb_build_object(
    'requestId', p_request_id,
    'outcome', p_outcome,
    'stake', v_state.pending_risk_stake
  );

  insert into public.reactor_reels_wheel_requests(
    request_id, user_id, outcome, stake, prepared_response
  ) values (
    p_request_id, p_user_id, p_outcome, v_state.pending_risk_stake, v_response
  );

  update public.reactor_reels_state
     set pending_risk_outcome = p_outcome,
         pending_risk_request_id = p_request_id,
         updated_at = now()
   where user_id = p_user_id;

  return v_response;
end;
$$;

create or replace function public.claim_reactor_reels_wheel(
  p_user_id uuid, p_request_id uuid
) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp
as $$
declare
  v_request public.reactor_reels_wheel_requests%rowtype;
  v_state public.reactor_reels_state%rowtype;
  v_data jsonb;
  v_payout bigint;
  v_new_pot bigint;
  v_response jsonb;
begin
  select * into v_request
    from public.reactor_reels_wheel_requests
   where request_id = p_request_id and user_id = p_user_id
   for update;
  if not found then raise exception 'Risk Wheel request not found' using errcode = 'P0002'; end if;
  if v_request.claim_response is not null then return v_request.claim_response; end if;

  select * into v_state
    from public.reactor_reels_state
   where user_id = p_user_id
   for update;
  if not found or v_state.pending_risk_request_id is distinct from p_request_id
     or v_state.pending_risk_stake is distinct from v_request.stake
     or v_state.pending_risk_outcome is distinct from v_request.outcome then
    raise exception 'Risk Wheel claim is no longer pending' using errcode = '55000';
  end if;

  select data into v_data
    from public.user_profiles
   where id = p_user_id
   for update;
  if not found then raise exception 'Player profile not found' using errcode = 'P0002'; end if;

  v_payout := case v_request.outcome
    when 'double' then v_request.stake * 2
    when 'half' then floor(v_request.stake / 2.0)::bigint
    when 'safe' then v_request.stake
    else 0
  end;
  v_new_pot := least(500000, greatest(0, coalesce((v_data->>'lockedPotPP')::bigint, 0)) + v_payout);
  v_data := jsonb_set(v_data, '{lockedPotPP}', to_jsonb(v_new_pot), true);
  v_data := jsonb_set(v_data, '{totalEarnedPP}', to_jsonb(greatest(0, coalesce((v_data->>'totalEarnedPP')::bigint, 0)) + v_payout), true);
  v_data := jsonb_set(v_data, '{ppEarnedToday}', to_jsonb(greatest(0, coalesce((v_data->>'ppEarnedToday')::bigint, 0)) + v_payout), true);
  v_data := jsonb_set(v_data, '{doubleUpPending}', 'null'::jsonb, true);
  v_data := jsonb_set(v_data, '{missions,wheelSpins}', to_jsonb(greatest(0, coalesce((v_data#>>'{missions,wheelSpins}')::integer, 0) + 1)), true);

  update public.user_profiles set data = v_data, last_synced = now() where id = p_user_id;
  update public.reactor_reels_state
     set pending_risk_stake = null,
         pending_risk_outcome = null,
         pending_risk_request_id = null,
         updated_at = now()
   where user_id = p_user_id;

  v_response := jsonb_build_object(
    'outcome', v_request.outcome,
    'stake', v_request.stake,
    'amount', v_payout,
    'lockedPotPP', v_new_pot,
    'totalEarnedPP', v_data->'totalEarnedPP',
    'ppEarnedToday', v_data->'ppEarnedToday'
  );
  update public.reactor_reels_wheel_requests
     set claim_response = v_response, claimed_at = now()
   where request_id = p_request_id and user_id = p_user_id;
  return v_response;
end;
$$;

create or replace function public.forfeit_reactor_reels_wheel(
  p_user_id uuid
) returns boolean
language plpgsql security invoker set search_path = public, pg_temp
as $$
declare
  v_state public.reactor_reels_state%rowtype;
  v_data jsonb;
begin
  select * into v_state from public.reactor_reels_state where user_id = p_user_id for update;
  if not found or v_state.pending_risk_stake is null then return false; end if;

  select data into v_data from public.user_profiles where id = p_user_id for update;
  if not found then raise exception 'Player profile not found' using errcode = 'P0002'; end if;
  v_data := jsonb_set(v_data, '{doubleUpPending}', 'null'::jsonb, true);
  v_data := jsonb_set(v_data, '{missions,wheelSpins}', to_jsonb(greatest(0, coalesce((v_data#>>'{missions,wheelSpins}')::integer, 0) + 1)), true);
  update public.user_profiles set data = v_data, last_synced = now() where id = p_user_id;
  update public.reactor_reels_state
     set pending_risk_stake = null,
         pending_risk_outcome = null,
         pending_risk_request_id = null,
         updated_at = now()
   where user_id = p_user_id;
  return true;
end;
$$;

revoke all on function public.prepare_reactor_reels_wheel(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.claim_reactor_reels_wheel(uuid, uuid) from public, anon, authenticated;
revoke all on function public.forfeit_reactor_reels_wheel(uuid) from public, anon, authenticated;
grant execute on function public.prepare_reactor_reels_wheel(uuid, uuid, text) to service_role;
grant execute on function public.claim_reactor_reels_wheel(uuid, uuid) to service_role;
grant execute on function public.forfeit_reactor_reels_wheel(uuid) to service_role;
